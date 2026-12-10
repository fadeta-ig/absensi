/**
 * Kontrak sapaan beranda employee.
 *
 * Modul ini bebas dari Prisma/Node agar dapat dipakai halaman client, service
 * server, dan test. Sapaan dikelola dalam 3 lapis prioritas:
 * 1. Quotes kiriman karyawan yang telah disetujui (`APPROVED`) dan aktif pada
 *    tanggal & jam WIB saat ini (jadwal tanggal/jam spesifik diprioritaskan di
 *    atas quote selamanya/semua waktu; tumpukan selevel berotasi deterministik).
 * 2. Aturan sapaan terjadwal (`GreetingRule`, prioritas tertinggi yang cocok).
 * 3. Teks bawaan per jam (`DEFAULT_GREETING_COPY`) atau netral (`FALLBACK_GREETING`).
 *
 * "Waktu server belum tersedia" BUKAN sapaan. Kondisi itu dikomunikasikan lewat
 * banner peringatan di beranda; saat jam server belum diketahui, kartu memakai
 * sapaan netral `FALLBACK_GREETING`.
 */

export type GreetingSlot = "pagi" | "siang" | "sore" | "malam";

export type GreetingQuoteSlotValue = "ALL" | "PAGI" | "SIANG" | "SORE" | "MALAM";

export type GreetingQuoteStatusValue = "PENDING" | "APPROVED" | "REJECTED";

export type GreetingQuoteScheduleState =
    | "PENDING"
    | "ACTIVE"
    | "SCHEDULED"
    | "EXPIRED"
    | "REJECTED";

export type RollingSkipDaysMode = "NONE" | "SUNDAY" | "WEEKEND";

export interface GreetingCopy {
    greeting: string;
    subGreeting: string;
    authorName?: string | null;
}

export type GreetingCopyMap = Record<GreetingSlot, GreetingCopy>;

export const MAX_GREETING_NAME_LENGTH = 100;
export const MAX_GREETING_LENGTH = 120;
export const MAX_SUB_GREETING_LENGTH = 500;
export const MAX_GREETING_AUTHOR_LENGTH = 120;
export const MAX_GREETING_QUOTE_LENGTH = 500;
export const MAX_GREETING_PRIORITY = 9999;
export const MAX_GREETING_BULK_IDS = 50;
export const MAX_ROLLING_DAYS_PER_QUOTE = 30;

export const GREETING_DAYS = [
    { value: 0, short: "Min", label: "Minggu" },
    { value: 1, short: "Sen", label: "Senin" },
    { value: 2, short: "Sel", label: "Selasa" },
    { value: 3, short: "Rab", label: "Rabu" },
    { value: 4, short: "Kam", label: "Kamis" },
    { value: 5, short: "Jum", label: "Jumat" },
    { value: 6, short: "Sab", label: "Sabtu" },
] as const;

export const GREETING_QUOTE_SLOTS: readonly {
    value: GreetingQuoteSlotValue;
    label: string;
    shortLabel: string;
    hours: string;
}[] = [
    { value: "ALL", label: "Semua Waktu", shortLabel: "Semua Waktu", hours: "00.00–23.59 WIB" },
    { value: "PAGI", label: "Pagi (05.00–10.59 WIB)", shortLabel: "Pagi", hours: "05.00–10.59 WIB" },
    { value: "SIANG", label: "Siang (11.00–14.59 WIB)", shortLabel: "Siang", hours: "11.00–14.59 WIB" },
    { value: "SORE", label: "Sore (15.00–17.59 WIB)", shortLabel: "Sore", hours: "15.00–17.59 WIB" },
    { value: "MALAM", label: "Malam (18.00–04.59 WIB)", shortLabel: "Malam", hours: "18.00–04.59 WIB" },
] as const;

export const GREETING_QUOTE_STATUSES: readonly {
    value: GreetingQuoteStatusValue;
    label: string;
    badgeClass: string;
}[] = [
    {
        value: "PENDING",
        label: "Menunggu",
        badgeClass: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
    },
    {
        value: "APPROVED",
        label: "Ditampilkan",
        badgeClass: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
    },
    {
        value: "REJECTED",
        label: "Tidak Ditampilkan",
        badgeClass: "bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    },
] as const;

export const GREETING_QUOTE_SCHEDULE_META: Record<
    GreetingQuoteScheduleState,
    { label: string; shortLabel: string }
> = {
    PENDING: { label: "Menunggu", shortLabel: "Menunggu" },
    ACTIVE: { label: "Sedang Tayang", shortLabel: "Sedang Tayang" },
    SCHEDULED: { label: "Terjadwal", shortLabel: "Terjadwal" },
    EXPIRED: { label: "Selesai Tayang", shortLabel: "Selesai Tayang" },
    REJECTED: { label: "Tidak Ditampilkan", shortLabel: "Tidak Ditampilkan" },
};

export function getGreetingQuoteSlotMeta(slot: string) {
    return GREETING_QUOTE_SLOTS.find((item) => item.value === slot) ?? GREETING_QUOTE_SLOTS[0];
}

export function getGreetingQuoteStatusMeta(status: string) {
    return GREETING_QUOTE_STATUSES.find((item) => item.value === status) ?? GREETING_QUOTE_STATUSES[0];
}

/** Teks bawaan saat tidak ada quotes karyawan atau aturan sapaan yang cocok. */
export const DEFAULT_GREETING_COPY: GreetingCopyMap = {
    pagi: {
        greeting: "Selamat Pagi!",
        subGreeting: "Awali hari dengan semangat dan senyuman. Siap untuk mencapai target hari ini!",
    },
    siang: {
        greeting: "Selamat Siang!",
        subGreeting: "Tetap fokus dan produktif di tengah hari. Jangan lupa luangkan waktu sejenak untuk istirahat.",
    },
    sore: {
        greeting: "Selamat Sore!",
        subGreeting: "Terus melangkah walau lelah mulai terasa. Selesaikan tugas hari ini dengan standar kualitas tertinggi dan dedikasi penuh!",
    },
    malam: {
        greeting: "Selamat Malam!",
        subGreeting: "Waktunya istirahat dan persiapkan diri untuk hari esok yang lebih baik.",
    },
};

/**
 * Sapaan netral saat jam server belum diketahui. Bukan pesan error dan tidak
 * dapat diedit lewat GUI karena bukan bagian dari pembagian waktu.
 */
export const FALLBACK_GREETING: GreetingCopy = {
    greeting: "Selamat Datang!",
    subGreeting: "Semoga aktivitas Anda hari ini berjalan lancar dan menyenangkan.",
};

export interface GreetingRuleView {
    id: string;
    name: string;
    greeting: string;
    subGreeting: string;
    authorName?: string | null;
    startTime: string;
    endTime: string;
    repeatWeekly: boolean;
    daysOfWeek: number[];
    specificDate: string | null;
    priority: number;
    isActive: boolean;
}

export type GreetingRuleInput = Omit<GreetingRuleView, "id">;

export type GreetingRuleLike = Pick<
    GreetingRuleView,
    | "greeting"
    | "subGreeting"
    | "authorName"
    | "startTime"
    | "endTime"
    | "repeatWeekly"
    | "daysOfWeek"
    | "specificDate"
    | "priority"
>;

export interface GreetingQuoteLike {
    id: string;
    greeting: string | null;
    quote: string;
    authorName: string | null;
    slot: GreetingQuoteSlotValue;
    startTime?: string | null;
    endTime?: string | null;
    displayStartDate?: string | null;
    displayEndDate?: string | null;
}

export interface EmployeeGreetingQuoteView extends GreetingQuoteLike {
    employeeId: string;
    submitterName: string;
    departmentName: string;
    shiftDate: string;
    startTime: string | null;
    endTime: string | null;
    displayStartDate: string | null;
    displayEndDate: string | null;
    status: GreetingQuoteStatusValue;
    scheduleState: GreetingQuoteScheduleState;
    overlapCount?: number;
    reviewedAt: string | null;
    createdAt: string;
}

export interface GreetingQuoteUpdateInput {
    quote: string;
    greeting?: string | null;
    authorName?: string | null;
    slot: GreetingQuoteSlotValue;
    startTime?: string | null;
    endTime?: string | null;
    displayStartDate?: string | null;
    displayEndDate?: string | null;
    status: GreetingQuoteStatusValue;
}

export interface GreetingQuoteBulkRollingInput {
    mode: "rolling";
    ids: string[];
    startDate: string;
    daysPerQuote: number;
    skipDaysMode?: RollingSkipDaysMode;
    slot: GreetingQuoteSlotValue;
    startTime?: string | null;
    endTime?: string | null;
}

export interface GreetingQuoteBulkUniformInput {
    mode: "uniform";
    ids: string[];
    status: GreetingQuoteStatusValue;
    slot: GreetingQuoteSlotValue;
    startTime?: string | null;
    endTime?: string | null;
    displayStartDate?: string | null;
    displayEndDate?: string | null;
}

export interface GreetingQuoteBulkStatusInput {
    mode: "status_only";
    ids: string[];
    status: GreetingQuoteStatusValue;
}

export type GreetingQuoteBulkUpdateInput =
    | GreetingQuoteBulkRollingInput
    | GreetingQuoteBulkUniformInput
    | GreetingQuoteBulkStatusInput;

export interface RollingSchedulePlanItem {
    id: string;
    displayStartDate: string;
    displayEndDate: string;
}

export interface GreetingUpcomingQuoteItem {
    id: string;
    employeeId: string;
    submitterName: string;
    departmentName: string;
    shiftDate: string;
    greeting: string | null;
    quote: string;
    authorName: string | null;
    slot: GreetingQuoteSlotValue;
    startTime: string | null;
    endTime: string | null;
    displayStartDate: string | null;
    displayEndDate: string | null;
    status: GreetingQuoteStatusValue;
    scheduleState: GreetingQuoteScheduleState;
    reviewedAt: string | null;
    createdAt: string;
    isBoundedDate: boolean;
}

export interface GreetingUpcomingDayPreview {
    date: string;
    dayOfWeek: number;
    quotes: GreetingUpcomingQuoteItem[];
    hasActiveRule: boolean;
}

export interface GreetingMoment {
    /** Tanggal WIB `YYYY-MM-DD`. */
    wibDate: string;
    /** Jam WIB 0–23. */
    hour: number;
    /** Menit WIB 0–59. */
    minute: number;
}

/** Pilih slot fallback dari jam WIB. `null` berarti jam belum diketahui. */
export function resolveGreetingSlot(hour: number | null): GreetingSlot | null {
    if (hour === null) return null;
    if (hour >= 5 && hour < 11) return "pagi";
    if (hour >= 11 && hour < 15) return "siang";
    if (hour >= 15 && hour < 18) return "sore";
    return "malam";
}

export function slotToQuoteSlot(slot: GreetingSlot): GreetingQuoteSlotValue {
    switch (slot) {
        case "pagi":
            return "PAGI";
        case "siang":
            return "SIANG";
        case "sore":
            return "SORE";
        case "malam":
            return "MALAM";
    }
}

const SLOT_ROTATION_OFFSET: Record<GreetingSlot, number> = {
    pagi: 0,
    siang: 1,
    sore: 2,
    malam: 3,
};

/** `HH:mm` → menit sejak 00.00; `null` bila format tidak valid. */
export function parseTimeToMinutes(value: string): number | null {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

/** Validasi tanggal kalender ketat `YYYY-MM-DD`. */
export function isValidWibDateString(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

/** Hari dalam minggu untuk tanggal WIB `YYYY-MM-DD` (0=Minggu). */
export function wibDayOfWeek(wibDate: string): number {
    const [year, month, day] = wibDate.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Nomor hari deterministik (hari sejak epoch UTC) dari tanggal WIB `YYYY-MM-DD`. */
export function wibDateToDayNumber(wibDate: string): number {
    const [year, month, day] = wibDate.split("-").map(Number);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return 0;
    return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/** Geser tanggal WIB `YYYY-MM-DD` sebanyak `days` hari. */
export function shiftDateString(wibDate: string, days: number): string {
    const [year, month, day] = wibDate.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/** Tanggal terakhir pada bulan dari `wibDate` (`YYYY-MM-DD`). */
export function endOfMonthDateString(wibDate: string): string {
    const [year, month] = wibDate.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0));
    return lastDay.toISOString().slice(0, 10);
}

/** Apakah aturan cocok dengan jam/hari WIB saat ini. */
export function greetingRuleMatches(rule: GreetingRuleLike, moment: GreetingMoment): boolean {
    const start = parseTimeToMinutes(rule.startTime);
    const end = parseTimeToMinutes(rule.endTime);
    if (start === null || end === null || start === end) return false;

    const now = moment.hour * 60 + moment.minute;
    const overnight = start > end;
    const inWindow = overnight ? now >= start || now < end : now >= start && now < end;
    if (!inWindow) return false;

    // Lintas hari: jam setelah tengah malam masih milik hari keberangkatan.
    const effectiveDate = overnight && now < end ? shiftDateString(moment.wibDate, -1) : moment.wibDate;

    if (rule.repeatWeekly) {
        return rule.daysOfWeek.includes(wibDayOfWeek(effectiveDate));
    }
    return rule.specificDate === effectiveDate;
}

/** Apakah quote memiliki jendela jam custom valid (`startTime` dan `endTime`). */
export function hasCustomQuoteTimeWindow(
    quote: Pick<GreetingQuoteLike, "startTime" | "endTime">
): boolean {
    if (!quote.startTime || !quote.endTime) return false;
    const start = parseTimeToMinutes(quote.startTime);
    const end = parseTimeToMinutes(quote.endTime);
    return start !== null && end !== null && start !== end;
}

/** Apakah quote memiliki batas rentang tanggal tayang. */
export function hasBoundedQuoteDates(
    quote: Pick<GreetingQuoteLike, "displayStartDate" | "displayEndDate">
): boolean {
    return Boolean(quote.displayStartDate || quote.displayEndDate);
}

/**
 * Apakah satu quotes karyawan yang disetujui cocok dengan tanggal & jam WIB saat ini.
 * Mendukung jam custom (termasuk lintas hari), preset slot, serta batas tanggal
 * inklusif `displayStartDate` s.d. `displayEndDate`.
 */
export function greetingQuoteMatches(
    quote: GreetingQuoteLike,
    moment: GreetingMoment
): boolean {
    let effectiveDate = moment.wibDate;

    if (quote.startTime && quote.endTime) {
        const start = parseTimeToMinutes(quote.startTime);
        const end = parseTimeToMinutes(quote.endTime);
        if (start === null || end === null || start === end) return false;

        const now = moment.hour * 60 + moment.minute;
        const overnight = start > end;
        const inWindow = overnight ? now >= start || now < end : now >= start && now < end;
        if (!inWindow) return false;

        if (overnight && now < end) {
            effectiveDate = shiftDateString(moment.wibDate, -1);
        }
    } else {
        const currentSlot = resolveGreetingSlot(moment.hour);
        if (!currentSlot) return false;
        const targetSlot = slotToQuoteSlot(currentSlot);
        if (quote.slot !== "ALL" && quote.slot !== targetSlot) return false;

        // Slot MALAM (18.00–04.59) lintas tengah malam: jam 00.00–04.59 milik hari keberangkatan.
        if (quote.slot === "MALAM" && moment.hour < 5) {
            effectiveDate = shiftDateString(moment.wibDate, -1);
        }
    }

    if (quote.displayStartDate && effectiveDate < quote.displayStartDate) {
        return false;
    }
    if (quote.displayEndDate && effectiveDate > quote.displayEndDate) {
        return false;
    }

    return true;
}

/**
 * Tingkat spesifisitas quote (angka lebih besar menang):
 * 3 = bertanggal spesifik + jam custom/slot khusus
 * 2 = bertanggal spesifik + Semua Waktu
 * 1 = selamanya + jam custom/slot khusus
 * 0 = selamanya + Semua Waktu
 */
export function getGreetingQuoteSpecificity(quote: GreetingQuoteLike): number {
    const boundedDate = hasBoundedQuoteDates(quote);
    const specificTime = hasCustomQuoteTimeWindow(quote) || quote.slot !== "ALL";
    if (boundedDate && specificTime) return 3;
    if (boundedDate) return 2;
    if (specificTime) return 1;
    return 0;
}

/**
 * Status jadwal live untuk UI kurasi berdasarkan status DB + rentang tanggal terhadap `todayWib`.
 * Status DB tetap `APPROVED` saat kedaluwarsa agar riwayat tidak bercampur dengan `REJECTED`.
 */
export function getGreetingQuoteScheduleState(
    quote: Pick<EmployeeGreetingQuoteView, "status" | "displayStartDate" | "displayEndDate">,
    todayWib: string
): GreetingQuoteScheduleState {
    if (quote.status === "PENDING") return "PENDING";
    if (quote.status === "REJECTED") return "REJECTED";
    if (quote.displayStartDate && todayWib < quote.displayStartDate) return "SCHEDULED";
    if (quote.displayEndDate && todayWib > quote.displayEndDate) return "EXPIRED";
    return "ACTIVE";
}

/**
 * Pilih 1 quotes karyawan yang disetujui untuk tanggal & jam WIB saat ini:
 * - Hanya mempertimbangkan quote yang cocok waktu & rentang tanggalnya.
 * - Quote bertanggal/jam spesifik diprioritaskan di atas quote selamanya/semua waktu.
 * - Jika >1 quote berada di tingkat prioritas tertinggi yang sama, berotasi deterministik.
 */
export function pickDailyGreetingQuote(
    approvedQuotes: readonly GreetingQuoteLike[],
    moment: GreetingMoment
): GreetingQuoteLike | null {
    if (approvedQuotes.length === 0) return null;

    const matched = approvedQuotes.filter((item) => greetingQuoteMatches(item, moment));
    if (matched.length === 0) return null;

    let highestTier = -1;
    for (const item of matched) {
        const tier = getGreetingQuoteSpecificity(item);
        if (tier > highestTier) highestTier = tier;
    }
    const pool = matched.filter((item) => getGreetingQuoteSpecificity(item) === highestTier);
    if (pool.length === 0) return null;

    const slot = resolveGreetingSlot(moment.hour);
    const dayNumber = wibDateToDayNumber(moment.wibDate);
    const offset = slot ? SLOT_ROTATION_OFFSET[slot] : 0;
    const index = (((dayNumber + offset) % pool.length) + pool.length) % pool.length;
    return pool[index] ?? null;
}

/**
 * Pilih sapaan aktif:
 * 1. Quotes karyawan disetujui (`APPROVED`) yang aktif pada tanggal & jam WIB saat ini.
 * 2. Aturan sapaan terjadwal (`GreetingRule`) prioritas tertinggi yang cocok.
 * 3. Teks bawaan per jam (`DEFAULT_GREETING_COPY`) atau netral (`FALLBACK_GREETING`).
 */
export function resolveGreetingForMoment(
    rules: readonly GreetingRuleLike[],
    moment: GreetingMoment,
    approvedQuotes: readonly GreetingQuoteLike[] = []
): GreetingCopy {
    const slot = resolveGreetingSlot(moment.hour);

    const pickedQuote = pickDailyGreetingQuote(approvedQuotes, moment);
    if (pickedQuote) {
        return {
            greeting:
                pickedQuote.greeting?.trim() ||
                (slot ? DEFAULT_GREETING_COPY[slot].greeting : FALLBACK_GREETING.greeting),
            subGreeting: pickedQuote.quote,
            authorName: pickedQuote.authorName?.trim() || null,
        };
    }

    const sorted = [...rules].sort((a, b) => b.priority - a.priority);
    for (const rule of sorted) {
        if (greetingRuleMatches(rule, moment)) {
            return {
                greeting: rule.greeting,
                subGreeting: rule.subGreeting,
                authorName: rule.authorName?.trim() || null,
            };
        }
    }

    if (slot) {
        return DEFAULT_GREETING_COPY[slot];
    }

    return FALLBACK_GREETING;
}

/** Apakah tanggal WIB tertentu dilewati pada mode Rolling Estafet. */
function isRollingDateSkipped(wibDate: string, skipMode: RollingSkipDaysMode): boolean {
    if (skipMode === "NONE") return false;
    const dow = wibDayOfWeek(wibDate);
    if (skipMode === "SUNDAY") return dow === 0;
    return dow === 0 || dow === 6;
}

/**
 * Hitung jadwal tanggal estafet berurutan untuk Mode Rolling Bulk Edit.
 * Dipakai bersama oleh live preview client dan transaksi server agar hasil identik 100%.
 */
export function computeRollingQuoteSchedules(
    ids: readonly string[],
    startDate: string,
    daysPerQuote: number,
    skipMode: RollingSkipDaysMode = "NONE"
): RollingSchedulePlanItem[] {
    if (ids.length === 0 || !isValidWibDateString(startDate)) return [];
    const safeDays = Math.min(
        MAX_ROLLING_DAYS_PER_QUOTE,
        Math.max(1, Math.floor(daysPerQuote))
    );

    const result: RollingSchedulePlanItem[] = [];
    let cursor = startDate;

    for (const id of ids) {
        let guard = 0;
        while (isRollingDateSkipped(cursor, skipMode) && guard < 10) {
            cursor = shiftDateString(cursor, 1);
            guard++;
        }
        const itemStart = cursor;
        let itemEnd = itemStart;
        let activeDays = 1;
        let innerGuard = 0;

        while (activeDays < safeDays && innerGuard < 100) {
            itemEnd = shiftDateString(itemEnd, 1);
            if (!isRollingDateSkipped(itemEnd, skipMode)) {
                activeDays++;
            }
            innerGuard++;
        }

        result.push({
            id,
            displayStartDate: itemStart,
            displayEndDate: itemEnd,
        });
        cursor = shiftDateString(itemEnd, 1);
    }

    return result;
}

/** Cek apakah 2 rentang tanggal inklusif (null = tak terbatas) saling beririsan. */
export function doDateRangesOverlap(
    aStart: string | null | undefined,
    aEnd: string | null | undefined,
    bStart: string | null | undefined,
    bEnd: string | null | undefined
): boolean {
    if (aEnd && bStart && aEnd < bStart) return false;
    if (bEnd && aStart && bEnd < aStart) return false;
    return true;
}

/** Cek apakah 2 quote bertanggal/aktif beririsan waktunya (slot / jam custom). */
export function doQuoteTimeWindowsOverlap(
    a: Pick<GreetingQuoteLike, "slot" | "startTime" | "endTime">,
    b: Pick<GreetingQuoteLike, "slot" | "startTime" | "endTime">
): boolean {
    const aCustom = hasCustomQuoteTimeWindow(a);
    const bCustom = hasCustomQuoteTimeWindow(b);

    if (!aCustom && !bCustom) {
        return a.slot === "ALL" || b.slot === "ALL" || a.slot === b.slot;
    }

    const toSegments = (q: Pick<GreetingQuoteLike, "slot" | "startTime" | "endTime">): [number, number][] => {
        if (q.startTime && q.endTime) {
            const s = parseTimeToMinutes(q.startTime);
            const e = parseTimeToMinutes(q.endTime);
            if (s !== null && e !== null && s !== e) {
                return s < e ? [[s, e]] : [[s, 1440], [0, e]];
            }
        }
        switch (q.slot) {
            case "PAGI":
                return [[300, 660]];
            case "SIANG":
                return [[660, 900]];
            case "SORE":
                return [[900, 1080]];
            case "MALAM":
                return [[1080, 1440], [0, 300]];
            default:
                return [[0, 1440]];
        }
    };

    const segA = toSegments(a);
    const segB = toSegments(b);
    for (const [s1, e1] of segA) {
        for (const [s2, e2] of segB) {
            if (s1 < e2 && s2 < e1) return true;
        }
    }
    return false;
}

/** Cek apakah suatu aturan sapaan aktif pada tanggal WIB tertentu (minimal 1 menit). */
export function greetingRuleMatchesDate(rule: GreetingRuleLike, wibDate: string): boolean {
    if (rule.repeatWeekly) {
        return rule.daysOfWeek.includes(wibDayOfWeek(wibDate));
    }
    return rule.specificDate === wibDate;
}

/** Label hari untuk daftar aturan, mis. "Sen, Sel, Rab". */
export function formatGreetingDays(days: readonly number[]): string {
    if (days.length === 0) return "Tidak ada hari";
    if (days.length >= 7) return "Setiap hari";
    return GREETING_DAYS.filter((day) => days.includes(day.value))
        .map((day) => day.short)
        .join(", ");
}

/** Label jendela jam, menandai lintas hari bila `endTime < startTime`. */
export function formatGreetingWindow(startTime: string, endTime: string): string {
    const start = parseTimeToMinutes(startTime);
    const end = parseTimeToMinutes(endTime);
    const overnight = start !== null && end !== null && start > end;
    return `${startTime}–${endTime} WIB${overnight ? " (lintas hari)" : ""}`;
}

/** Label waktu ringkas untuk badge kartu quotes (jam custom atau preset slot). */
export function formatGreetingQuoteTimeLabel(
    quote: Pick<GreetingQuoteLike, "slot" | "startTime" | "endTime">
): string {
    if (hasCustomQuoteTimeWindow(quote) && quote.startTime && quote.endTime) {
        return formatGreetingWindow(quote.startTime, quote.endTime);
    }
    const meta = getGreetingQuoteSlotMeta(quote.slot);
    return quote.slot === "ALL" ? meta.shortLabel : `${meta.shortLabel} (${meta.hours})`;
}
