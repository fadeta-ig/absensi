import { prisma } from "@/lib/prisma";
import { toEmployeeBirthday } from "@/lib/services/birthdayService";
import { stripGelar } from "@/lib/utils/formatters";
import { getMonthBounds } from "@/lib/calendar/monthGrid";
import type {
    CalendarEvent,
    CalendarEventProvider,
    CalendarProviderContext,
} from "@/lib/calendar/types";

async function fetchHrBirthdays(ctx: CalendarProviderContext): Promise<CalendarEvent[]> {
    if (ctx.scope !== "hr" || !ctx.isHr) {
        return [];
    }

    const employees = await prisma.employee.findMany({
        where: {
            isActive: true,
            privateProfile: { is: { birthDate: { not: null } } },
        },
        select: {
            employeeId: true,
            name: true,
            privateProfile: { select: { birthDate: true } },
        },
        orderBy: { name: "asc" },
    });

    const { daysInMonth, paddedMonth } = getMonthBounds(ctx.year, ctx.month);
    const events: CalendarEvent[] = [];

    for (const employee of employees) {
        const birthDate = employee.privateProfile?.birthDate;
        if (!birthDate) continue;

        const parsed = toEmployeeBirthday(employee.employeeId, employee.name, birthDate);
        if (parsed.month !== ctx.month) continue;

        // Tangani 29 Februari pada tahun non-kabisat agar tetap tampil di hari terakhir bulan.
        const clampedDay = Math.min(parsed.day, daysInMonth);
        const dateKey = `${ctx.year}-${paddedMonth}-${String(clampedDay).padStart(2, "0")}`;

        events.push({
            id: `birthday:${employee.employeeId}:${ctx.year}`,
            source: "birthday",
            title: stripGelar(employee.name) || employee.name,
            startDate: dateKey,
            endDate: dateKey,
            tone: "success",
            badge: "Ulang Tahun",
            subtitle: "Ulang tahun karyawan",
            href: "/dashboard/birthdays",
            meta: {
                employeeId: employee.employeeId,
            },
        });
    }

    return events;
}

export const birthdayCalendarProvider: CalendarEventProvider = {
    source: "birthday",
    allowedScopes: ["hr"],
    fetchEvents: fetchHrBirthdays,
};
