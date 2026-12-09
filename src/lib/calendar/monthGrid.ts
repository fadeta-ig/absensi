import {
    CALENDAR_MAX_YEAR,
    CALENDAR_MIN_YEAR,
    type CalendarEvent,
} from "@/lib/calendar/types";
import { INDONESIAN_MONTHS } from "@/lib/birthdayUtils";
import type { IndonesianHoliday } from "@/lib/services/holidayService";
import {
    addCalendarDays,
    formatWIBDateTime,
    isValidCalendarDate,
    wibDateTimeToDate,
} from "@/lib/timezone";

export const WEEKDAY_HEADERS_SHORT = [
    "Min",
    "Sen",
    "Sel",
    "Rab",
    "Kam",
    "Jum",
    "Sab",
] as const;

export interface MonthBounds {
    year: number;
    month: number; // 1..12
    daysInMonth: number;
    firstWeekday: number; // 0 (Min) .. 6 (Sab)
    totalRows: number;
    paddedMonth: string;
    monthStartKey: string; // YYYY-MM-01
    monthEndKey: string; // YYYY-MM-DD
}

export interface MonthGridCell {
    dateKey: string; // YYYY-MM-DD
    day: number;
    inCurrentMonth: boolean;
    weekday: number; // 0..6
    isSunday: boolean;
    isSaturday: boolean;
}

export function getMonthKey(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, "0")}`;
}

export function parseDateParts(dateKey: string): { year: number; month: number; day: number } {
    const [year, month, day] = dateKey.split("-").map(Number);
    return { year, month, day };
}

export function getMonthBounds(year: number, month: number): MonthBounds {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const totalRows = Math.ceil((firstWeekday + daysInMonth) / 7);
    const paddedMonth = String(month).padStart(2, "0");
    return {
        year,
        month,
        daysInMonth,
        firstWeekday,
        totalRows,
        paddedMonth,
        monthStartKey: `${year}-${paddedMonth}-01`,
        monthEndKey: `${year}-${paddedMonth}-${String(daysInMonth).padStart(2, "0")}`,
    };
}

export function stepYearMonth(
    year: number,
    month: number,
    delta: -1 | 1,
): { year: number; month: number } {
    let nextYear = year;
    let nextMonth = month + delta;
    if (nextMonth < 1) {
        nextMonth = 12;
        nextYear -= 1;
    } else if (nextMonth > 12) {
        nextMonth = 1;
        nextYear += 1;
    }
    return { year: nextYear, month: nextMonth };
}

/**
 * Bangun matriks sel 7-kolom (Min–Sab) yang selalu konsisten terhadap kalender WIB/UTC
 * tanpa bergantung pada timezone perangkat browser.
 */
export function buildMonthMatrix(
    year: number,
    month: number,
    options?: { includeAdjacentDays?: boolean },
): MonthGridCell[] {
    const bounds = getMonthBounds(year, month);
    const cells: MonthGridCell[] = [];

    if (options?.includeAdjacentDays) {
        const prev = stepYearMonth(year, month, -1);
        const prevDays = new Date(Date.UTC(prev.year, prev.month, 0)).getUTCDate();
        const prevPadded = String(prev.month).padStart(2, "0");
        for (let i = 0; i < bounds.firstWeekday; i++) {
            const day = prevDays - bounds.firstWeekday + i + 1;
            const weekday = i;
            cells.push({
                dateKey: `${prev.year}-${prevPadded}-${String(day).padStart(2, "0")}`,
                day,
                inCurrentMonth: false,
                weekday,
                isSunday: weekday === 0,
                isSaturday: weekday === 6,
            });
        }
    }

    for (let i = 0; i < bounds.daysInMonth; i++) {
        const day = i + 1;
        const weekday = (bounds.firstWeekday + i) % 7;
        cells.push({
            dateKey: `${year}-${bounds.paddedMonth}-${String(day).padStart(2, "0")}`,
            day,
            inCurrentMonth: true,
            weekday,
            isSunday: weekday === 0,
            isSaturday: weekday === 6,
        });
    }

    if (options?.includeAdjacentDays) {
        const next = stepYearMonth(year, month, 1);
        const nextPadded = String(next.month).padStart(2, "0");
        let nextDay = 1;
        while (cells.length % 7 !== 0) {
            const weekday = cells.length % 7;
            cells.push({
                dateKey: `${next.year}-${nextPadded}-${String(nextDay).padStart(2, "0")}`,
                day: nextDay,
                inCurrentMonth: false,
                weekday,
                isSunday: weekday === 0,
                isSaturday: weekday === 6,
            });
            nextDay += 1;
        }
    }

    return cells;
}

/**
 * Indeks O(1) seluruh item berentang tanggal (`startDate..endDate`) ke setiap hari
 * yang masuk ke bulan aktif `[monthStartKey, monthEndKey]`.
 */
export function indexEventsByDate<T extends { startDate: string; endDate: string }>(
    items: readonly T[],
    monthStartKey: string,
    monthEndKey: string,
): Map<string, T[]> {
    const index = new Map<string, T[]>();

    for (const item of items) {
        if (!isValidCalendarDate(item.startDate) || !isValidCalendarDate(item.endDate)) {
            continue;
        }
        const effectiveStart = item.startDate < monthStartKey ? monthStartKey : item.startDate;
        const effectiveEnd = item.endDate > monthEndKey ? monthEndKey : item.endDate;
        if (effectiveStart > effectiveEnd) continue;

        let cursor = effectiveStart;
        while (cursor <= effectiveEnd) {
            const bucket = index.get(cursor);
            if (bucket) {
                bucket.push(item);
            } else {
                index.set(cursor, [item]);
            }
            if (cursor === effectiveEnd) break;
            cursor = addCalendarDays(cursor, 1);
        }
    }

    return index;
}

export function isCalendarYearInBounds(dateKey: string): boolean {
    if (!isValidCalendarDate(dateKey)) return false;
    const year = Number(dateKey.slice(0, 4));
    return year >= CALENDAR_MIN_YEAR && year <= CALENDAR_MAX_YEAR;
}

export interface PartitionedCalendarEvents {
    news: CalendarEvent[];
    birthdays: CalendarEvent[];
    leaves: CalendarEvent[];
    others: CalendarEvent[];
}

/** Partisi event per sumber dalam 1 kali iterasi O(N) (hindari 4x .filter() per sel). */
export function partitionCalendarEvents(
    events: readonly CalendarEvent[],
): PartitionedCalendarEvents {
    const news: CalendarEvent[] = [];
    const birthdays: CalendarEvent[] = [];
    const leaves: CalendarEvent[] = [];
    const others: CalendarEvent[] = [];

    for (const event of events) {
        if (event.source === "news") news.push(event);
        else if (event.source === "birthday") birthdays.push(event);
        else if (event.source === "leave") leaves.push(event);
        else others.push(event);
    }

    return { news, birthdays, leaves, others };
}

/**
 * Pilih maksimal `maxDots` event untuk indikator titik sel tanggal,
 * memprioritaskan 1 perwakilan per sumber berbeda lebih dulu agar
 * tanggal yang memiliki Agenda + Cuti sekaligus tetap menampilkan kedua warna titik.
 */
export function pickCellDotEvents(
    events: readonly CalendarEvent[],
    maxDots = 3,
): CalendarEvent[] {
    if (events.length <= maxDots) return [...events];

    const picked: CalendarEvent[] = [];
    const pickedIds = new Set<string>();
    const seenSources = new Set<string>();

    for (const event of events) {
        if (picked.length >= maxDots) break;
        if (!seenSources.has(event.source)) {
            seenSources.add(event.source);
            picked.push(event);
            pickedIds.add(event.id);
        }
    }

    for (const event of events) {
        if (picked.length >= maxDots) break;
        if (!pickedIds.has(event.id)) {
            picked.push(event);
            pickedIds.add(event.id);
        }
    }

    return picked;
}

export function getMonthDisplayName(month: number): string {
    return INDONESIAN_MONTHS[month - 1] ?? "";
}

export function formatCalendarDateHeading(
    dateKey: string,
    todayWib: string,
    tomorrowWib: string,
): string {
    const dateObj = wibDateTimeToDate(dateKey, "12:00:00");
    if (dateKey === todayWib) {
        const shortLabel = formatWIBDateTime(dateObj, {
            weekday: "long",
            day: "numeric",
            month: "short",
        });
        return `Hari Ini, ${shortLabel}`;
    }
    if (dateKey === tomorrowWib) {
        const shortLabel = formatWIBDateTime(dateObj, {
            weekday: "long",
            day: "numeric",
            month: "short",
        });
        return `Besok, ${shortLabel}`;
    }
    return formatWIBDateTime(dateObj, {
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

export function formatHolidayDisplayText(holiday: IndonesianHoliday): string {
    if (holiday.type === "joint-leave") {
        return /^cuti bersama/i.test(holiday.name)
            ? holiday.name
            : `Cuti Bersama: ${holiday.name}`;
    }
    return `Libur Nasional: ${holiday.name}`;
}

/**
 * Format rentang tanggal agenda secara ringkas dalam bahasa Indonesia (WIB).
 * Contoh: "15 Des 2026", "15–17 Des 2026", atau "30 Des 2026 – 2 Jan 2027".
 */
export function formatAgendaDateRange(
    startDate: string,
    endDate?: string | null,
): string {
    if (!isValidCalendarDate(startDate)) return "";
    const resolvedEnd = endDate && isValidCalendarDate(endDate) && endDate >= startDate
        ? endDate
        : startDate;

    const startObj = wibDateTimeToDate(startDate, "12:00:00");
    if (startDate === resolvedEnd) {
        return formatWIBDateTime(startObj, {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    }

    const startParts = parseDateParts(startDate);
    const endParts = parseDateParts(resolvedEnd);
    const endObj = wibDateTimeToDate(resolvedEnd, "12:00:00");

    if (startParts.year === endParts.year && startParts.month === endParts.month) {
        const endFormatted = formatWIBDateTime(endObj, {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
        return `${startParts.day}–${endFormatted}`;
    }

    if (startParts.year === endParts.year) {
        const startFormatted = formatWIBDateTime(startObj, {
            day: "numeric",
            month: "short",
        });
        const endFormatted = formatWIBDateTime(endObj, {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
        return `${startFormatted} – ${endFormatted}`;
    }

    const startFull = formatWIBDateTime(startObj, {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
    const endFull = formatWIBDateTime(endObj, {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
    return `${startFull} – ${endFull}`;
}
