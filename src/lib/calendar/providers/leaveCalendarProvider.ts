import { prisma } from "@/lib/prisma";
import {
    LEAVE_TYPE_LABELS,
    LEAVE_TYPE_SHORT_LABELS,
    type LeaveType,
} from "@/lib/constants/leaveLabels";
import { getApprovedTeamLeaveCalendar } from "@/lib/services/leaveCalendarService";
import { addCalendarDays, toUTCDateKey } from "@/lib/timezone";
import { toDateString } from "@/lib/utils";
import { stripGelar } from "@/lib/utils/formatters";
import type {
    CalendarEvent,
    CalendarEventProvider,
    CalendarEventTone,
    CalendarProviderContext,
} from "@/lib/calendar/types";

function getHrLeaveTone(type: string, status: string): CalendarEventTone {
    if (status === "pending") return "warning";
    if (type === "sick") return "danger";
    return "info";
}

function getLeaveTypeLabel(type: string): string {
    return LEAVE_TYPE_LABELS[type as LeaveType] ?? type;
}

function getLeaveTypeShortLabel(type: string): string {
    return LEAVE_TYPE_SHORT_LABELS[type as LeaveType] ?? type;
}

async function fetchEmployeeLeaves(ctx: CalendarProviderContext): Promise<CalendarEvent[]> {
    // Delegasikan langsung ke SSOT privacy-safe: hanya approved, hanya nama tanpa gelar, tanpa jenis/alasan/PII.
    const items = await getApprovedTeamLeaveCalendar(ctx.year, ctx.month);
    return items.map((item) => ({
        id: `leave:${item.id}`,
        source: "leave",
        title: item.name,
        startDate: item.startDate,
        endDate: item.endDate,
        tone: "info",
        badge: "(CUTI)",
    }));
}

async function fetchHrLeaves(ctx: CalendarProviderContext): Promise<CalendarEvent[]> {
    const queryRangeStart = toUTCDateKey(addCalendarDays(ctx.monthStartKey, -1));
    const queryRangeEnd = new Date(
        toUTCDateKey(addCalendarDays(ctx.monthEndKey, 1)).getTime() - 1,
    );

    const rows = await prisma.leaveRequest.findMany({
        where: {
            status: { in: ["approved", "pending"] },
            startDate: { lte: queryRangeEnd },
            endDate: { gte: queryRangeStart },
        },
        select: {
            id: true,
            employeeId: true,
            type: true,
            status: true,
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

    const events: CalendarEvent[] = [];

    for (const row of rows) {
        const startDate = toDateString(row.startDate);
        const endDate = toDateString(row.endDate);
        if (!startDate || !endDate) continue;
        if (startDate > ctx.monthEndKey || endDate < ctx.monthStartKey) continue;

        const displayName = stripGelar(row.employee?.name) || row.employeeId;
        const shortType = getLeaveTypeShortLabel(row.type);
        const fullType = getLeaveTypeLabel(row.type);

        events.push({
            id: `leave:${row.id}`,
            source: "leave",
            title: displayName,
            startDate,
            endDate,
            tone: getHrLeaveTone(row.type, row.status),
            badge: row.status === "pending" ? "Pending" : shortType,
            subtitle: row.status === "pending" ? `${fullType} (Menunggu persetujuan)` : fullType,
            href: "/dashboard/leave",
            meta: {
                leaveType: row.type,
                status: row.status,
                employeeId: row.employeeId,
            },
        });
    }

    return events;
}

export const leaveCalendarProvider: CalendarEventProvider = {
    source: "leave",
    allowedScopes: ["employee", "hr"],
    fetchEvents: async (ctx) => {
        if (ctx.scope === "hr" && ctx.isHr) {
            return fetchHrLeaves(ctx);
        }
        return fetchEmployeeLeaves(ctx);
    },
};
