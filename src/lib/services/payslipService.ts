import { prisma } from "@/lib/prisma";
import { PayslipRecord } from "@/types";
import logger from "@/lib/logger";
import { toDateString } from "@/lib/utils";
import { addCalendarDays, isValidCalendarDate, toUTCDateKey } from "@/lib/timezone";
import { getDefaultPayrollCutoffRange } from "@/lib/payslipFormat";
import { getPayrollAttendanceSummaryForEmployee } from "@/lib/services/payrollAttendanceService";

type ShiftDayMinimal = {
    dayOfWeek: number;
    isOff: boolean;
};

type ShiftMinimal = {
    days: ShiftDayMinimal[];
};

const MAX_PAYROLL_RANGE_DAYS = 62;

/**
 * Hitung jumlah hari kerja efektif untuk sekumpulan karyawan pada rentang kalender inklusif
 * `[startDateKey, endDateKey]` dalam maksimal 3 query database (tanpa N+1).
 *
 * Prioritas jadwal per tanggal sama dengan `shiftAssignmentService`:
 * 1. `ShiftAssignment` aktif terbaru pada tanggal tersebut (`effectiveFrom <= d < effectiveTo`).
 * 2. Shift melekat pada karyawan (`Employee.shift`).
 * 3. Shift default perusahaan (`WorkShift.isDefault = true`).
 * 4. Fallback standar bila tidak ada jadwal sama sekali: Minggu libur (`dayOfWeek !== 0`).
 */
export async function countWorkingDaysBatch(
    employeeIds: string[],
    startDateKey: string,
    endDateKey: string
): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    const uniqueIds = Array.from(new Set(employeeIds.filter(Boolean)));
    if (uniqueIds.length === 0) return result;
    if (!isValidCalendarDate(startDateKey) || !isValidCalendarDate(endDateKey) || endDateKey < startDateKey) {
        return result;
    }

    const startDate = toUTCDateKey(startDateKey);
    const endDate = toUTCDateKey(endDateKey);

    // Batasi iterasi maksimum agar aman dari input rentang ekstrem
    const dateKeys: string[] = [];
    let cursor = startDateKey;
    while (cursor <= endDateKey && dateKeys.length <= MAX_PAYROLL_RANGE_DAYS) {
        dateKeys.push(cursor);
        if (cursor === endDateKey) break;
        cursor = addCalendarDays(cursor, 1);
    }
    const utcDates = dateKeys.map((dk) => ({
        date: toUTCDateKey(dk),
        dayOfWeek: toUTCDateKey(dk).getUTCDay(),
    }));

    const [assignments, employees] = await Promise.all([
        prisma.shiftAssignment.findMany({
            where: {
                employeeId: { in: uniqueIds },
                effectiveFrom: { lte: endDate },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: startDate } }],
            },
            orderBy: { effectiveFrom: "desc" },
            select: {
                employeeId: true,
                effectiveFrom: true,
                effectiveTo: true,
                shift: { select: { days: { select: { dayOfWeek: true, isOff: true } } } },
            },
        }),
        prisma.employee.findMany({
            where: { employeeId: { in: uniqueIds } },
            select: {
                employeeId: true,
                shift: { select: { days: { select: { dayOfWeek: true, isOff: true } } } },
            },
        }),
    ]);

    const assignmentsByEmp = new Map<string, typeof assignments>();
    for (const row of assignments) {
        const list = assignmentsByEmp.get(row.employeeId) ?? [];
        list.push(row);
        assignmentsByEmp.set(row.employeeId, list);
    }

    const baseShiftByEmp = new Map<string, ShiftMinimal | null>();
    let needsDefaultShift = false;
    for (const emp of employees) {
        baseShiftByEmp.set(emp.employeeId, emp.shift ?? null);
        if (!emp.shift) needsDefaultShift = true;
    }
    if (employees.length < uniqueIds.length) {
        needsDefaultShift = true;
    }

    const defaultShift: ShiftMinimal | null = needsDefaultShift
        ? await prisma.workShift.findFirst({
              where: { isDefault: true },
              select: { days: { select: { dayOfWeek: true, isOff: true } } },
          })
        : null;

    for (const empId of uniqueIds) {
        const empAssignments = assignmentsByEmp.get(empId) ?? [];
        const fallbackShift = baseShiftByEmp.get(empId) ?? defaultShift;

        let workingCount = 0;
        for (const { date, dayOfWeek } of utcDates) {
            const covering = empAssignments.find(
                (a) => a.effectiveFrom <= date && (!a.effectiveTo || date < a.effectiveTo)
            );
            const effectiveShift = covering?.shift ?? fallbackShift;
            const scheduleDay = effectiveShift?.days.find((d) => d.dayOfWeek === dayOfWeek) ?? null;
            const isOff = scheduleDay ? scheduleDay.isOff : dayOfWeek === 0;
            if (!isOff) workingCount++;
        }
        result.set(empId, workingCount);
    }

    return result;
}

export async function countWorkingDaysForEmployeeRange(
    employeeId: string,
    startDateKey: string,
    endDateKey: string
): Promise<number> {
    const map = await countWorkingDaysBatch([employeeId], startDateKey, endDateKey);
    return map.get(employeeId) ?? 0;
}

interface PayslipRowWithRelations {
    id: string;
    employeeId: string;
    period: string;
    periodStart: string | null;
    periodEnd: string | null;
    workingDays: number | null;
    basicSalary: number;
    overtime: number;
    netSalary: number;
    issuedDate: Date;
    notes: string | null;
    items: { id: string; type: "ALLOWANCE" | "DEDUCTION"; name: string; amount: number }[];
    employee?: {
        name: string;
        positionRel?: { name: string } | null;
    } | null;
}

function toPayslipRecord(
    row: PayslipRowWithRelations,
    fallbackWorkingDays?: number | null
): PayslipRecord {
    const defaultRange = getDefaultPayrollCutoffRange(row.period);
    const resolvedStart = row.periodStart || defaultRange.periodStart || null;
    const resolvedEnd = row.periodEnd || defaultRange.periodEnd || null;
    const resolvedWorkingDays =
        typeof row.workingDays === "number"
            ? row.workingDays
            : typeof fallbackWorkingDays === "number"
              ? fallbackWorkingDays
              : null;

    return {
        id: row.id,
        employeeId: row.employeeId,
        employeeName: row.employee?.name ?? undefined,
        employeePosition: row.employee?.positionRel?.name ?? undefined,
        period: row.period,
        periodStart: resolvedStart,
        periodEnd: resolvedEnd,
        workingDays: resolvedWorkingDays,
        basicSalary: row.basicSalary,
        items: row.items || [],
        overtime: row.overtime,
        netSalary: row.netSalary,
        issuedDate: toDateString(row.issuedDate),
        notes: row.notes ?? null,
    };
}

export async function getPayslips(employeeId?: string): Promise<PayslipRecord[]> {
    const rows = await prisma.payslipRecord.findMany({
        where: employeeId ? { employeeId } : undefined,
        orderBy: { issuedDate: "desc" },
        include: {
            items: true,
            employee: {
                select: {
                    name: true,
                    positionRel: { select: { name: true } },
                },
            },
        },
    });

    // Untuk slip lama (sebelum kolom working_days ditambahkan), hitung otomatis per grup rentang tanpa N+1
    const missingByRange = new Map<string, { start: string; end: string; empIds: Set<string> }>();
    for (const row of rows) {
        if (typeof row.workingDays === "number") continue;
        const fallback = getDefaultPayrollCutoffRange(row.period);
        const start = row.periodStart || fallback.periodStart;
        const end = row.periodEnd || fallback.periodEnd;
        if (!start || !end) continue;
        const key = `${start}|${end}`;
        const bucket = missingByRange.get(key) ?? { start, end, empIds: new Set<string>() };
        bucket.empIds.add(row.employeeId);
        missingByRange.set(key, bucket);
    }

    const workingDaysFallback = new Map<string, number>();
    await Promise.all(
        Array.from(missingByRange.entries()).map(async ([rangeKey, bucket]) => {
            const counts = await countWorkingDaysBatch(Array.from(bucket.empIds), bucket.start, bucket.end);
            for (const [empId, count] of counts.entries()) {
                workingDaysFallback.set(`${empId}|${rangeKey}`, count);
            }
        })
    );

    return rows.map((row) => {
        const fallbackRange = getDefaultPayrollCutoffRange(row.period);
        const start = row.periodStart || fallbackRange.periodStart;
        const end = row.periodEnd || fallbackRange.periodEnd;
        const fallbackCount =
            typeof row.workingDays === "number"
                ? row.workingDays
                : start && end
                  ? workingDaysFallback.get(`${row.employeeId}|${start}|${end}`) ?? null
                  : null;
        return toPayslipRecord(row, fallbackCount);
    });
}

export interface CreatePayslipInput {
    employeeId: string;
    period: string;
    periodStart?: string | null;
    periodEnd?: string | null;
    workingDays?: number | null;
    basicSalary: number;
    overtime: number;
    netSalary?: number;
    issuedDate: string;
    notes?: string | null;
    allowances: { name: string; amount: number }[];
    deductions: { name: string; amount: number }[];
}

export async function createPayslip(data: CreatePayslipInput): Promise<PayslipRecord> {
    const defaultRange = getDefaultPayrollCutoffRange(data.period);
    const resolvedPeriodStart = data.periodStart?.trim() || defaultRange.periodStart || null;
    const resolvedPeriodEnd = data.periodEnd?.trim() || defaultRange.periodEnd || null;

    let resolvedWorkingDays: number | null =
        typeof data.workingDays === "number" && Number.isFinite(data.workingDays)
            ? Math.max(0, Math.round(data.workingDays))
            : null;

    if (resolvedWorkingDays === null && resolvedPeriodStart && resolvedPeriodEnd) {
        const summary = await getPayrollAttendanceSummaryForEmployee(
            data.employeeId,
            resolvedPeriodStart,
            resolvedPeriodEnd
        );
        resolvedWorkingDays = summary?.effectiveWorkingDays ?? await countWorkingDaysForEmployeeRange(
            data.employeeId,
            resolvedPeriodStart,
            resolvedPeriodEnd
        );
    }

    const totalAllowances = data.allowances.reduce((sum, a) => sum + (a.amount || 0), 0);
    const totalDeductions = data.deductions.reduce((sum, d) => sum + (d.amount || 0), 0);
    // Hitung ulang di server agar Take Home Pay tidak bisa dimanipulasi dari client
    const computedNetSalary = Math.max(
        0,
        (data.basicSalary || 0) + totalAllowances + (data.overtime || 0) - totalDeductions
    );

    logger.info("Payslip dibuat", {
        employeeId: data.employeeId,
        period: data.period,
        periodStart: resolvedPeriodStart,
        periodEnd: resolvedPeriodEnd,
        workingDays: resolvedWorkingDays,
        netSalary: computedNetSalary,
    });

    const itemsPayload = [
        ...data.allowances.map((a) => ({ type: "ALLOWANCE" as const, name: a.name, amount: a.amount })),
        ...data.deductions.map((d) => ({ type: "DEDUCTION" as const, name: d.name, amount: d.amount })),
    ];

    const row = await prisma.payslipRecord.create({
        data: {
            employeeId: data.employeeId,
            period: data.period,
            periodStart: resolvedPeriodStart,
            periodEnd: resolvedPeriodEnd,
            workingDays: resolvedWorkingDays,
            basicSalary: data.basicSalary,
            overtime: data.overtime,
            netSalary: computedNetSalary,
            issuedDate: new Date(data.issuedDate),
            notes: data.notes,
            items: {
                create: itemsPayload,
            },
        },
        include: {
            items: true,
            employee: {
                select: {
                    name: true,
                    positionRel: { select: { name: true } },
                },
            },
        },
    });
    return toPayslipRecord(row);
}

export async function deletePayslip(id: string): Promise<boolean> {
    const existing = await prisma.payslipRecord.findUnique({ where: { id } });
    if (!existing) {
        return false;
    }

    await prisma.$transaction([
        prisma.payslipItem.deleteMany({ where: { payslipId: id } }),
        prisma.payslipRecord.delete({ where: { id } }),
    ]);

    logger.info("Payslip dihapus", { id, employeeId: existing.employeeId, period: existing.period });
    return true;
}
