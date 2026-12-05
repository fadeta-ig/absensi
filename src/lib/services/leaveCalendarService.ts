import { prisma } from "@/lib/prisma";
import { addCalendarDays, toUTCDateKey } from "@/lib/timezone";
import { toDateString } from "@/lib/utils";
import { stripGelar } from "@/lib/utils/formatters";

export const TEAM_LEAVE_CALENDAR_MIN_YEAR = 1995;
export const TEAM_LEAVE_CALENDAR_MAX_YEAR = 2100;

export interface TeamLeaveCalendarItem {
    id: string;
    name: string;
    type: string;
    startDate: string; // YYYY-MM-DD (WIB)
    endDate: string; // YYYY-MM-DD (WIB)
}

/**
 * Ambil daftar cuti/izin yang sudah disetujui (`status = "approved"`) untuk
 * bulan tertentu, khusus tampilan kalender tim di beranda karyawan.
 *
 * Privasi & performa:
 * - Query terikat ke rentang tanggal bulan yang diminta.
 * - Hanya memilih `id`, `type`, `startDate`, `endDate`, dan `employee.name`
 *   (tidak pernah membaca `reason`, lampiran, jabatan, atau NIP/PII).
 * - Nama karyawan dipotong gelarnya di server melalui `stripGelar`.
 */
export async function getApprovedTeamLeaveCalendar(
    year: number,
    month: number,
): Promise<TeamLeaveCalendarItem[]> {
    const paddedMonth = String(month).padStart(2, "0");
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthStartKey = `${year}-${paddedMonth}-01`;
    const monthEndKey = `${year}-${paddedMonth}-${String(lastDay).padStart(2, "0")}`;

    // Buffer 1 hari pada query DB agar record dengan timestamp non-midnight
    // tetap tertangkap, lalu disaring presisi memakai tanggal WIB di aplikasi.
    const queryRangeStart = toUTCDateKey(addCalendarDays(monthStartKey, -1));
    const queryRangeEnd = new Date(toUTCDateKey(addCalendarDays(monthEndKey, 1)).getTime() - 1);

    const rows = await prisma.leaveRequest.findMany({
        where: {
            status: "approved",
            startDate: { lte: queryRangeEnd },
            endDate: { gte: queryRangeStart },
        },
        select: {
            id: true,
            type: true,
            startDate: true,
            endDate: true,
            employee: {
                select: {
                    name: true,
                },
            },
        },
        orderBy: [
            { startDate: "asc" },
            { employee: { name: "asc" } },
        ],
    });

    const items: TeamLeaveCalendarItem[] = [];

    for (const row of rows) {
        const startDate = toDateString(row.startDate);
        const endDate = toDateString(row.endDate);
        if (!startDate || !endDate) continue;
        if (startDate > monthEndKey || endDate < monthStartKey) continue;

        items.push({
            id: row.id,
            name: stripGelar(row.employee?.name) || "Karyawan",
            type: row.type,
            startDate,
            endDate,
        });
    }

    items.sort(
        (a, b) =>
            a.startDate.localeCompare(b.startDate)
            || a.name.localeCompare(b.name, "id-ID")
            || a.id.localeCompare(b.id),
    );

    return items;
}
