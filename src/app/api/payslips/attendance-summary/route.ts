import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageHr } from "@/lib/permissions";
import { isValidCalendarDate } from "@/lib/timezone";
import { prisma } from "@/lib/prisma";
import { getAttendancePenaltyConfig } from "@/lib/services/payrollSettingsService";
import {
    getPayrollAttendanceSummaryBatch,
    getPayrollAttendanceSummaryForEmployee,
} from "@/lib/services/payrollAttendanceService";
import type { EmployeeAttendancePayrollSummary } from "@/lib/payrollPenalty";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

/**
 * GET /api/payslips/attendance-summary?periodStart=YYYY-MM-DD&periodEnd=YYYY-MM-DD[&employeeId=ID-...]
 * - Dengan `employeeId`: mengembalikan `{ config, summary }` untuk 1 karyawan (Tab Buat Slip).
 * - Tanpa `employeeId`: mengembalikan `{ config, summaries }` seluruh karyawan aktif secara batch (Tab Rekap).
 */
export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const periodStart = searchParams.get("periodStart")?.trim() || "";
        const periodEnd = searchParams.get("periodEnd")?.trim() || "";
        const employeeId = searchParams.get("employeeId")?.trim() || "";

        if (!isValidCalendarDate(periodStart) || !isValidCalendarDate(periodEnd)) {
            return NextResponse.json(
                { error: "Parameter periodStart dan periodEnd harus berformat YYYY-MM-DD yang valid." },
                { status: 400 }
            );
        }
        if (periodEnd < periodStart) {
            return NextResponse.json(
                { error: "Tanggal akhir periode tidak boleh sebelum tanggal mulai." },
                { status: 400 }
            );
        }

        const config = await getAttendancePenaltyConfig();

        if (employeeId) {
            const summary = await getPayrollAttendanceSummaryForEmployee(employeeId, periodStart, periodEnd, { config });
            return NextResponse.json({ config, summary }, { headers: NO_STORE_HEADERS });
        }

        const activeEmployees = await prisma.employee.findMany({
            where: { isActive: true },
            select: { employeeId: true },
        });
        const map = await getPayrollAttendanceSummaryBatch(
            activeEmployees.map((e) => e.employeeId),
            periodStart,
            periodEnd,
            { config }
        );

        const summaries: Record<string, EmployeeAttendancePayrollSummary> = {};
        for (const [empId, value] of map.entries()) {
            summaries[empId] = value;
        }

        return NextResponse.json({ config, summaries }, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("PayslipsAttendanceSummaryGET", err);
    }
}
