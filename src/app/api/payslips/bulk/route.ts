import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse, validateBody } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { canManageHr } from "@/lib/permissions";
import { isValidCalendarDate, toUTCDateKey } from "@/lib/timezone";
import { getDefaultPayrollCutoffRange } from "@/lib/payslipFormat";
import { mergeAttendancePenaltyDeduction } from "@/lib/payrollPenalty";
import { getPayrollAttendanceSummaryBatch } from "@/lib/services/payrollAttendanceService";
import { z } from "zod";
import logger from "@/lib/logger";

// ─── Schema ───────────────────────────────────────────────────────────────────

const bulkPayslipSchema = z.object({
    period: z.string().regex(/^\d{4}-\d{2}$/, "Format periode harus YYYY-MM"),
    periodStart: z.string().refine(isValidCalendarDate, "Tanggal mulai periode harus berformat YYYY-MM-DD").nullable().optional(),
    periodEnd: z.string().refine(isValidCalendarDate, "Tanggal akhir periode harus berformat YYYY-MM-DD").nullable().optional(),
    workingDaysOverride: z.number().int().min(0).max(62).nullable().optional(),
    employeeIds: z.array(z.string().min(1)).min(1, "Minimal 1 karyawan harus dipilih"),
}).refine((val) => {
    if (val.periodStart && val.periodEnd) {
        return val.periodEnd >= val.periodStart;
    }
    return true;
}, {
    message: "Tanggal akhir periode tidak boleh sebelum tanggal mulai",
    path: ["periodEnd"],
});

// ─── POST: Generate payslip massal ────────────────────────────────────────────

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    const failureContext: { period?: string; currentEmployeeId?: string; createdCount?: number } = {};

    try {
        const result = await validateBody(request, bulkPayslipSchema);
        if ("error" in result) return result.error;

        const { period, employeeIds, workingDaysOverride } = result.data;
        const defaultRange = getDefaultPayrollCutoffRange(period);
        const resolvedPeriodStart = result.data.periodStart?.trim() || defaultRange.periodStart;
        const resolvedPeriodEnd = result.data.periodEnd?.trim() || defaultRange.periodEnd;

        failureContext.period = period;
        failureContext.createdCount = 0;

        // Check already existing payslips for this period
        const existingPayslips = await prisma.payslipRecord.findMany({
            where: { period, employeeId: { in: employeeIds } },
            select: { employeeId: true },
        });
        const existingSet = new Set(existingPayslips.map((p) => p.employeeId));

        // Filter only employees that don't have payslips yet
        const toProcess = employeeIds.filter((id) => !existingSet.has(id));

        if (toProcess.length === 0) {
            return NextResponse.json({
                created: 0,
                skipped: existingPayslips.length,
                results: [],
                message: "Semua karyawan yang dipilih sudah memiliki payslip untuk periode ini.",
            });
        }

        const startUtc = toUTCDateKey(resolvedPeriodStart);
        const endUtc = toUTCDateKey(resolvedPeriodEnd);

        // Fetch employee data, approved overtime, master fallback, & batch attendance penalty summary (zero N+1)
        const [employees, overtimeRequests, masterComponents, attendanceSummaryMap] = await Promise.all([
            prisma.employee.findMany({
                where: { employeeId: { in: toProcess }, isActive: true },
                include: {
                    payrollComponents: {
                        include: { component: true },
                    },
                },
            }),
            prisma.overtimeRequest.findMany({
                where: {
                    employeeId: { in: toProcess },
                    status: "approved",
                    date: { gte: startUtc, lte: endUtc },
                },
            }),
            prisma.payrollComponent.findMany({
                where: { isActive: true },
            }),
            getPayrollAttendanceSummaryBatch(toProcess, resolvedPeriodStart, resolvedPeriodEnd),
        ]);

        // Build overtime map: employeeId -> total overtimePay
        const overtimeMap = new Map<string, number>();
        for (const ot of overtimeRequests) {
            const current = overtimeMap.get(ot.employeeId) ?? 0;
            overtimeMap.set(ot.employeeId, current + (ot.overtimePay ?? 0));
        }

        const createdPayslips: { employeeId: string; name: string; netSalary: number }[] = [];

        for (const emp of employees) {
            failureContext.currentEmployeeId = emp.employeeId;
            let allowances: { name: string; amount: number }[];
            let baseDeductions: { name: string; amount: number }[];

            if (emp.payrollComponents.length > 0) {
                allowances = emp.payrollComponents
                    .filter((pc) => pc.component.type === "earning")
                    .map((pc) => ({ name: pc.component.name, amount: pc.amount }));
                baseDeductions = emp.payrollComponents
                    .filter((pc) => pc.component.type === "deduction")
                    .map((pc) => ({ name: pc.component.name, amount: pc.amount }));
            } else {
                allowances = masterComponents
                    .filter((c) => c.type === "earning")
                    .map((c) => ({ name: c.name, amount: c.defaultAmount }));
                baseDeductions = masterComponents
                    .filter((c) => c.type === "deduction")
                    .map((c) => ({ name: c.name, amount: c.defaultAmount }));
            }

            const attendanceSummary = attendanceSummaryMap.get(emp.employeeId) ?? null;
            // Gabungkan potongan kehadiran otomatis tanpa dobel dengan komponen tetap
            const deductions = mergeAttendancePenaltyDeduction(baseDeductions, attendanceSummary);

            const totalAllowances = allowances.reduce((sum, a) => sum + a.amount, 0);
            const totalDeductions = deductions.reduce((sum, d) => sum + d.amount, 0);
            const overtime = overtimeMap.get(emp.employeeId) ?? 0;
            const netSalary = Math.max(0, emp.basicSalary + totalAllowances + overtime - totalDeductions);
            const workingDays =
                typeof workingDaysOverride === "number"
                    ? workingDaysOverride
                    : (attendanceSummary?.effectiveWorkingDays ?? null);

            const items = [
                ...allowances.filter((a) => a.amount > 0).map((a) => ({ type: "ALLOWANCE" as const, name: a.name, amount: a.amount })),
                ...deductions.filter((d) => d.amount > 0).map((d) => ({ type: "DEDUCTION" as const, name: d.name, amount: d.amount })),
            ];

            await prisma.payslipRecord.create({
                data: {
                    employeeId: emp.employeeId,
                    period,
                    periodStart: resolvedPeriodStart,
                    periodEnd: resolvedPeriodEnd,
                    workingDays,
                    basicSalary: emp.basicSalary,
                    overtime,
                    netSalary,
                    issuedDate: new Date(),
                    items: { create: items },
                },
            });

            createdPayslips.push({
                employeeId: emp.employeeId,
                name: emp.name,
                netSalary,
            });
            failureContext.createdCount = createdPayslips.length;
        }

        logger.info("Bulk payslip generated", {
            period,
            periodStart: resolvedPeriodStart,
            periodEnd: resolvedPeriodEnd,
            created: createdPayslips.length,
            skipped: existingPayslips.length,
            by: session.username,
        });

        return NextResponse.json({
            created: createdPayslips.length,
            skipped: existingPayslips.length,
            results: createdPayslips,
            message: `${createdPayslips.length} payslip berhasil dibuat. ${existingPayslips.length} dilewati (sudah ada).`,
        }, { status: 201 });

    } catch (err) {
        return serverErrorResponse("BulkPayslipPOST", err, failureContext);
    }
}
