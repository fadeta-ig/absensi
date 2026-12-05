import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import {
    getApprovedTeamLeaveCalendar,
    TEAM_LEAVE_CALENDAR_MAX_YEAR,
    TEAM_LEAVE_CALENDAR_MIN_YEAR,
} from "@/lib/services/leaveCalendarService";
import { LEAVE_NO_STORE_HEADERS } from "@/lib/services/leaveRouteHelpers";
import { toWIBDateString } from "@/lib/timezone";

/**
 * GET /api/employee/leave-calendar?year=YYYY&month=MM
 *
 * Kalender cuti tim lintas karyawan (hanya yang berstatus `approved`) untuk
 * beranda portal karyawan. Tidak mengembalikan alasan, lampiran, jabatan, atau
 * data pengajuan yang masih pending/ditolak.
 */
export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const serverWibDate = toWIBDateString();
        const [defaultYear, defaultMonth] = serverWibDate.split("-").map(Number);

        const searchParams = request.nextUrl?.searchParams ?? new URL(request.url).searchParams;
        const rawYear = searchParams.get("year");
        const rawMonth = searchParams.get("month");

        const year = rawYear === null || rawYear === "" ? defaultYear : Number(rawYear);
        if (
            !Number.isInteger(year)
            || year < TEAM_LEAVE_CALENDAR_MIN_YEAR
            || year > TEAM_LEAVE_CALENDAR_MAX_YEAR
        ) {
            return NextResponse.json(
                {
                    error: `Tahun harus berupa angka antara ${TEAM_LEAVE_CALENDAR_MIN_YEAR} dan ${TEAM_LEAVE_CALENDAR_MAX_YEAR}.`,
                },
                { status: 400, headers: LEAVE_NO_STORE_HEADERS },
            );
        }

        const month = rawMonth === null || rawMonth === "" ? defaultMonth : Number(rawMonth);
        if (!Number.isInteger(month) || month < 1 || month > 12) {
            return NextResponse.json(
                { error: "Bulan harus berupa angka antara 1 sampai 12." },
                { status: 400, headers: LEAVE_NO_STORE_HEADERS },
            );
        }

        const items = await getApprovedTeamLeaveCalendar(year, month);

        return NextResponse.json(
            {
                year,
                month,
                serverWibDate,
                items,
            },
            { headers: LEAVE_NO_STORE_HEADERS },
        );
    } catch (err) {
        return serverErrorResponse("EmployeeLeaveCalendarGET", err);
    }
}
