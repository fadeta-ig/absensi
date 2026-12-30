import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageHr } from "@/lib/permissions";
import { isValidCalendarDate } from "@/lib/timezone";
import { getPayrollAttendanceSummaryForEmployee } from "@/lib/services/payrollAttendanceService";

/**
 * GET /api/payslips/working-days?employeeId=ID-25020044&periodStart=2026-07-29&periodEnd=2026-08-28
 * Menghitung jumlah hari kerja efektif karyawan (`scheduledWorkDays - absentDays`) serta
 * ringkasan potongan kehadiran otomatis berdasarkan master shift, libur nasional, cuti, & presensi.
 */
export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageHr(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const employeeId = searchParams.get("employeeId")?.trim() || "";
        const periodStart = searchParams.get("periodStart")?.trim() || "";
        const periodEnd = searchParams.get("periodEnd")?.trim() || "";

        if (!employeeId) {
            return NextResponse.json({ error: "Parameter employeeId wajib diisi." }, { status: 400 });
        }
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

        const summary = await getPayrollAttendanceSummaryForEmployee(employeeId, periodStart, periodEnd);
        return NextResponse.json(
            {
                employeeId,
                periodStart,
                periodEnd,
                workingDays: summary?.effectiveWorkingDays ?? 0,
                scheduledWorkDays: summary?.scheduledWorkDays ?? 0,
                absentDays: summary?.absentDays ?? 0,
                absentDates: summary?.absentDates ?? [],
                presentDays: summary?.presentDays ?? 0,
                approvedLeaveDays: summary?.approvedLeaveDays ?? 0,
                holidayDays: summary?.holidayDays ?? 0,
                penaltyMode: summary?.penaltyMode ?? "disabled",
                dailyRate: summary?.dailyRate ?? 0,
                penaltyAmount: summary?.penaltyAmount ?? 0,
                componentName: summary?.componentName ?? "Potongan Kehadiran",
                formulaLabel: summary?.formulaLabel ?? "",
            },
            { headers: { "Cache-Control": "private, no-store" } }
        );
    } catch (err) {
        return serverErrorResponse("PayslipsWorkingDaysGET", err);
    }
}
