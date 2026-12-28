/**
 * Overtime Calculation Service — PP No. 35 Tahun 2021 (Pasal 26 – Pasal 33)
 *
 * Dasar Upah Bulanan (Pasal 32 – 33):
 *   - Upah pokok + tunjangan tetap → 100% dasar upah lembur
 *   - Bila ada tunjangan tidak tetap & (pokok + tunjangan tetap) < 75% total upah → 75% total upah
 *   - Upah harian → ×25 (6 hari kerja) atau ×21 (5 hari kerja)
 *   - Satuan hasil → rata-rata 12 bulan terakhir (minimal UMK/UMP)
 *   - Upah Sejam = 1/173 × Dasar Upah Bulanan
 *
 * Tarif Pengali (Pasal 31):
 *   - Hari Kerja Biasa (5 atau 6 hari kerja):
 *       Jam ke-1 → 1.5× | Jam ke-2 dst → 2×
 *   - Hari Istirahat Mingguan / Libur Resmi (5 hari kerja):
 *       Jam 1–8 → 2× | Jam 9 → 3× | Jam 10–12+ → 4×
 *   - Hari Istirahat Mingguan / Libur Resmi (6 hari kerja):
 *       Jam 1–7 → 2× | Jam 8 → 3× | Jam 9–11+ → 4×
 *   - Hari Libur Resmi jatuh pada Hari Kerja Terpendek (6 hari kerja, mis. Sabtu 5 jam):
 *       Jam 1–5 → 2× | Jam 6 → 3× | Jam 7–9+ → 4×
 *
 * Batas Waktu Kerja Lembur (Pasal 26):
 *   - Hari kerja biasa: maks 4 jam/hari dan 18 jam/minggu
 *   - Tidak termasuk lembur pada hari istirahat mingguan / hari libur resmi
 *
 * Pure module (tanpa dependensi Prisma/Node-only) agar dapat dipakai bersama
 * oleh server service, kalkulator HR, form lembur, dan modul ekspor PDF/Excel.
 */

export const OVERTIME_HOURLY_DIVISOR = 173;
export const PP35_MAX_WORKDAY_HOURS_PER_DAY = 4;
export const PP35_MAX_WORKDAY_HOURS_PER_WEEK = 18;
export const PP35_MIN_FIXED_WAGE_RATIO = 0.75;
export const PP35_DAILY_MULTIPLIER_6_DAYS = 25;
export const PP35_DAILY_MULTIPLIER_5_DAYS = 21;

/** Work-day system type */
export type WorkDaySystem = 5 | 6;

/** Pay basis type according to PP 35/2021 Pasal 32–33 */
export type OvertimeWageBasisMode = "monthly" | "daily" | "piece_rate";

export interface OvertimeWageBasisInput {
    mode?: OvertimeWageBasisMode;
    /** Upah pokok (bulanan) */
    basicSalary?: number;
    /** Tunjangan tetap bulanan */
    fixedAllowances?: number;
    /** Tunjangan tidak tetap bulanan (untuk pengecekan aturan 75% Pasal 32 ayat 4) */
    variableAllowances?: number;
    /** Upah harian (Pasal 33 ayat 1) */
    dailyWage?: number;
    /** Sistem hari kerja (5 atau 6 hari/minggu) untuk konversi upah harian */
    workDaySystem?: WorkDaySystem;
    /** Rata-rata penghasilan 12 bulan terakhir untuk satuan hasil (Pasal 33 ayat 2) */
    pieceRateMonthlyAverage?: number;
    /** Upah minimum wilayah UMK/UMP sebagai batas bawah satuan hasil (Pasal 33 ayat 3) */
    minimumWage?: number;
}

export type OvertimeWageBasisRule =
    | "none"
    | "full_fixed_100"
    | "floor_75_percent"
    | "daily_x25"
    | "daily_x21"
    | "piece_rate_avg"
    | "piece_rate_min_wage";

export interface OvertimeWageBasisResult {
    baseMonthlyWage: number;
    totalMonthlyWage: number;
    fixedRatio: number;
    appliedRule: OvertimeWageBasisRule;
}

/**
 * Menghitung dasar upah bulanan lembur sesuai PP 35/2021 Pasal 32 & 33.
 */
export function resolveOvertimeBaseMonthlyWage(input: OvertimeWageBasisInput): OvertimeWageBasisResult {
    const mode = input.mode ?? "monthly";

    if (mode === "daily") {
        const daily = Math.max(0, Number.isFinite(input.dailyWage) ? (input.dailyWage as number) : 0);
        if (daily <= 0) {
            return { baseMonthlyWage: 0, totalMonthlyWage: 0, fixedRatio: 0, appliedRule: "none" };
        }
        const system = input.workDaySystem === 6 ? 6 : 5;
        const mult = system === 6 ? PP35_DAILY_MULTIPLIER_6_DAYS : PP35_DAILY_MULTIPLIER_5_DAYS;
        const monthly = daily * mult;
        return {
            baseMonthlyWage: monthly,
            totalMonthlyWage: monthly,
            fixedRatio: 1,
            appliedRule: system === 6 ? "daily_x25" : "daily_x21",
        };
    }

    if (mode === "piece_rate") {
        const avg = Math.max(0, Number.isFinite(input.pieceRateMonthlyAverage) ? (input.pieceRateMonthlyAverage as number) : 0);
        const minWage = Math.max(0, Number.isFinite(input.minimumWage) ? (input.minimumWage as number) : 0);
        if (avg <= 0 && minWage <= 0) {
            return { baseMonthlyWage: 0, totalMonthlyWage: 0, fixedRatio: 0, appliedRule: "none" };
        }
        if (minWage > avg) {
            return {
                baseMonthlyWage: minWage,
                totalMonthlyWage: avg,
                fixedRatio: 1,
                appliedRule: "piece_rate_min_wage",
            };
        }
        return {
            baseMonthlyWage: avg,
            totalMonthlyWage: avg,
            fixedRatio: 1,
            appliedRule: "piece_rate_avg",
        };
    }

    const basic = Math.max(0, Number.isFinite(input.basicSalary) ? (input.basicSalary as number) : 0);
    const fixed = Math.max(0, Number.isFinite(input.fixedAllowances) ? (input.fixedAllowances as number) : 0);
    const variable = Math.max(0, Number.isFinite(input.variableAllowances) ? (input.variableAllowances as number) : 0);

    const fixedPart = basic + fixed;
    const totalWage = fixedPart + variable;

    if (totalWage <= 0) {
        return { baseMonthlyWage: 0, totalMonthlyWage: 0, fixedRatio: 0, appliedRule: "none" };
    }

    const fixedRatio = fixedPart / totalWage;
    if (variable > 0 && fixedRatio < PP35_MIN_FIXED_WAGE_RATIO) {
        return {
            baseMonthlyWage: totalWage * PP35_MIN_FIXED_WAGE_RATIO,
            totalMonthlyWage: totalWage,
            fixedRatio,
            appliedRule: "floor_75_percent",
        };
    }

    return {
        baseMonthlyWage: fixedPart,
        totalMonthlyWage: totalWage,
        fixedRatio,
        appliedRule: "full_fixed_100",
    };
}

/** Jadwal harian minimal dari WorkShiftDay untuk deteksi 5 vs 6 hari kerja & hari terpendek */
export interface OvertimeShiftDayLike {
    dayOfWeek: number; // 0 = Minggu ... 6 = Sabtu
    startTime: string;
    endTime: string;
    isOff: boolean;
}

export interface ShiftWorkDayContext {
    workDaySystem: WorkDaySystem;
    /** True jika sistem 6 hari kerja dan tanggal jatuh pada hari kerja terpendek (mis. Sabtu 5 jam) */
    isShortestWorkday: boolean;
    /** True jika pada tanggal tersebut jadwal shift menandai libur mingguan (`isOff = true`) */
    isScheduledOffDay: boolean;
}

function parseClockToMinutes(timeStr: string): number | null {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeStr.trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

function getScheduleDayDurationMinutes(day: OvertimeShiftDayLike): number | null {
    const start = parseClockToMinutes(day.startTime);
    const end = parseClockToMinutes(day.endTime);
    if (start === null || end === null || start === end) return null;
    return end > start ? end - start : end + 24 * 60 - start;
}

function parseYmdToUtcDayOfWeek(dateStr: string): number | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim().slice(0, 10));
    if (!match) return null;
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
}

/**
 * Menurunkan konteks sistem hari kerja (5 vs 6 hari) & deteksi hari kerja terpendek
 * langsung dari konfigurasi `WorkShiftDay` karyawan untuk tanggal tertentu (`YYYY-MM-DD`).
 */
export function deriveShiftWorkDayContext(
    days: readonly OvertimeShiftDayLike[] | null | undefined,
    dateStr?: string,
    fallbackSystem: WorkDaySystem = 5,
): ShiftWorkDayContext {
    if (!days || days.length === 0) {
        return {
            workDaySystem: fallbackSystem,
            isShortestWorkday: false,
            isScheduledOffDay: false,
        };
    }

    const activeDays = days.filter((d) => !d.isOff);
    const workDaySystem: WorkDaySystem = activeDays.length >= 6 ? 6 : 5;
    const dow = dateStr ? parseYmdToUtcDayOfWeek(dateStr) : null;
    const matchingDay = dow !== null ? days.find((d) => d.dayOfWeek === dow) : undefined;
    const isScheduledOffDay = Boolean(matchingDay?.isOff);

    let isShortestWorkday = false;
    if (workDaySystem === 6 && matchingDay && !matchingDay.isOff) {
        const durations = activeDays
            .map((d) => ({ dayOfWeek: d.dayOfWeek, minutes: getScheduleDayDurationMinutes(d) }))
            .filter((d): d is { dayOfWeek: number; minutes: number } => d.minutes !== null && d.minutes > 0);

        if (durations.length >= 2) {
            const minDuration = Math.min(...durations.map((d) => d.minutes));
            const maxDuration = Math.max(...durations.map((d) => d.minutes));
            const currentDuration = durations.find((d) => d.dayOfWeek === matchingDay.dayOfWeek)?.minutes;
            if (minDuration < maxDuration && currentDuration === minDuration) {
                isShortestWorkday = true;
            }
        }
    }

    return {
        workDaySystem,
        isShortestWorkday,
        isScheduledOffDay,
    };
}

/** Parameters for overtime calculation */
export interface OvertimeCalcParams {
    /** Monthly salary basis (gaji pokok + tunjangan tetap, atau hasil resolveOvertimeBaseMonthlyWage) */
    monthlySalary: number;
    /** Number of overtime hours (can be fractional, e.g. 2.5) */
    hours: number;
    /** Whether the overtime occurs on a holiday / rest day */
    isHoliday: boolean;
    /** 5-day or 6-day work-week system */
    workDaySystem?: WorkDaySystem;
    /** True jika hari libur resmi jatuh pada hari kerja terpendek pada skema 6 hari kerja (Pasal 31 ayat 2 huruf b) */
    isShortestWorkday?: boolean;
}

/** Single-hour breakdown row */
export interface HourBreakdown {
    /** 1-indexed hour number */
    hourNumber: number;
    /** Multiplier applied to this hour */
    multiplier: number;
    /** Effective hour duration (1 for full hour, <1 for partial last hour) */
    effectiveHours: number;
    /** Upah for this hour (rounded integer Rupiah) */
    amount: number;
    /** Exact unrounded Rupiah amount for this hour */
    amountExact: number;
}

export type OvertimeCalculationScheme =
    | "workday"
    | "holiday_5day"
    | "holiday_6day"
    | "holiday_6day_short";

export interface OvertimeTierBreakdown {
    scheme: OvertimeCalculationScheme;
    /** Jam pada kolom Hari Kerja: Jam ke-1 (1.5×) */
    workdayFirstHours: number;
    /** Jam pada kolom Hari Kerja: Jam ke-2 dst (2×) */
    workdayNextHours: number;
    /** Nominal exact Hari Kerja Jam ke-1 */
    workdayFirstPayExact: number;
    /** Nominal exact Hari Kerja Jam ke-2 dst */
    workdayNextPayExact: number;
    /** Jam pada kolom Hari Libur Tier 1 (2×): 1–8 (5h) / 1–7 (6h) / 1–5 (6h terpendek) */
    holidayTier1Hours: number;
    /** Jam pada kolom Hari Libur Tier 2 (3×): jam 9 (5h) / jam 8 (6h) / jam 6 (6h terpendek) */
    holidayTier2Hours: number;
    /** Jam pada kolom Hari Libur Tier 3 (4×): jam 10+ (5h) / jam 9+ (6h) / jam 7+ (6h terpendek) */
    holidayTier3Hours: number;
    /** Nominal exact Hari Libur Tier 1 (2×) */
    holidayTier1PayExact: number;
    /** Nominal exact Hari Libur Tier 2 (3×) */
    holidayTier2PayExact: number;
    /** Nominal exact Hari Libur Tier 3 (4×) */
    holidayTier3PayExact: number;
    /** Total bobot jam pengali (mis. 3 jam hari kerja = 1.5 + 2 + 2 = 5.5×) */
    totalMultiplierHours: number;
    /** Total upah exact (tanpa pembulatan integer per jam) */
    totalPayExact: number;
}

/** Full calculation result */
export interface OvertimeCalcResult {
    /** Base hourly rate rounded to integer Rupiah */
    hourlyRate: number;
    /** Exact unrounded hourly rate (monthlySalary / 173) */
    hourlyRateExact: number;
    /** Per-hour breakdown */
    breakdown: HourBreakdown[];
    /** Per-tier breakdown (Hari Kerja & Hari Libur sesuai Pasal 31) */
    tiers: OvertimeTierBreakdown;
    /** Total overtime pay (rounded integer Rupiah) */
    totalPay: number;
}

/** Get the exact hourly rate (1/173 × monthlySalary) */
export function getHourlyRate(monthlySalary: number): number {
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) return 0;
    return monthlySalary / OVERTIME_HOURLY_DIVISOR;
}

/** Label sub-kolom tarif hari libur sesuai sistem hari kerja & hari terpendek */
export function getHolidayTierLabels(
    workDaySystem: WorkDaySystem,
    isShortestWorkday = false,
): { tier1: string; tier2: string; tier3: string } {
    if (workDaySystem === 5) {
        return { tier1: "1-8", tier2: "9", tier3: "10-dst" };
    }
    if (isShortestWorkday) {
        return { tier1: "1-5", tier2: "6", tier3: "7-dst" };
    }
    return { tier1: "1-7", tier2: "8", tier3: "9-dst" };
}

/**
 * Get multipliers for each full/partial hour according to PP 35/2021 Pasal 31.
 * Returns an array where index 0 = 1st hour, index 1 = 2nd hour, etc.
 */
export function getMultipliers(
    hours: number,
    isHoliday: boolean,
    workDaySystem: WorkDaySystem = 5,
    isShortestWorkday = false,
): number[] {
    if (!Number.isFinite(hours) || hours <= 0) return [];
    const fullHours = Math.ceil(hours);
    const multipliers: number[] = [];

    for (let h = 1; h <= fullHours; h++) {
        if (!isHoliday) {
            // Pasal 31 ayat (1): Hari Kerja Biasa (5 maupun 6 hari kerja)
            multipliers.push(h === 1 ? 1.5 : 2);
        } else if (workDaySystem === 5) {
            // Pasal 31 ayat (3): Hari Istirahat Mingguan / Libur Resmi (5 hari kerja)
            if (h <= 8) multipliers.push(2);
            else if (h === 9) multipliers.push(3);
            else multipliers.push(4); // jam 10–12 dst
        } else if (isShortestWorkday) {
            // Pasal 31 ayat (2) huruf b: Hari Libur Resmi jatuh pada Hari Kerja Terpendek (6 hari kerja)
            if (h <= 5) multipliers.push(2);
            else if (h === 6) multipliers.push(3);
            else multipliers.push(4); // jam 7–9 dst
        } else {
            // Pasal 31 ayat (2) huruf a: Hari Istirahat Mingguan / Libur Resmi (6 hari kerja)
            if (h <= 7) multipliers.push(2);
            else if (h === 8) multipliers.push(3);
            else multipliers.push(4); // jam 9–11 dst
        }
    }

    return multipliers;
}

function buildEmptyTiers(scheme: OvertimeCalculationScheme): OvertimeTierBreakdown {
    return {
        scheme,
        workdayFirstHours: 0,
        workdayNextHours: 0,
        workdayFirstPayExact: 0,
        workdayNextPayExact: 0,
        holidayTier1Hours: 0,
        holidayTier2Hours: 0,
        holidayTier3Hours: 0,
        holidayTier1PayExact: 0,
        holidayTier2PayExact: 0,
        holidayTier3PayExact: 0,
        totalMultiplierHours: 0,
        totalPayExact: 0,
    };
}

function resolveScheme(
    isHoliday: boolean,
    workDaySystem: WorkDaySystem,
    isShortestWorkday: boolean,
): OvertimeCalculationScheme {
    if (!isHoliday) return "workday";
    if (workDaySystem === 5) return "holiday_5day";
    return isShortestWorkday ? "holiday_6day_short" : "holiday_6day";
}

/**
 * Calculate the full overtime pay with both per-hour and per-tier breakdowns (PP No. 35 Tahun 2021).
 */
export function calculateOvertimePay(params: OvertimeCalcParams): OvertimeCalcResult {
    const {
        monthlySalary,
        hours,
        isHoliday,
        workDaySystem = 5,
        isShortestWorkday = false,
    } = params;

    const effectiveShortest = workDaySystem === 6 && Boolean(isShortestWorkday);
    const scheme = resolveScheme(isHoliday, workDaySystem, effectiveShortest);

    if (!Number.isFinite(hours) || hours <= 0 || !Number.isFinite(monthlySalary) || monthlySalary <= 0) {
        return {
            hourlyRate: 0,
            hourlyRateExact: 0,
            breakdown: [],
            tiers: buildEmptyTiers(scheme),
            totalPay: 0,
        };
    }

    const hourlyRateExact = getHourlyRate(monthlySalary);
    const multipliers = getMultipliers(hours, isHoliday, workDaySystem, effectiveShortest);

    let totalPay = 0;
    const breakdown: HourBreakdown[] = [];

    for (let i = 0; i < multipliers.length; i++) {
        const isLastHour = i === multipliers.length - 1;
        const fraction = isLastHour ? hours - Math.floor(hours) : 0;
        const effectiveHours = isLastHour && fraction > 0 ? fraction : 1;
        const amountExact = multipliers[i] * hourlyRateExact * effectiveHours;
        const amount = Math.round(amountExact);

        breakdown.push({
            hourNumber: i + 1,
            multiplier: multipliers[i],
            effectiveHours,
            amount,
            amountExact,
        });

        totalPay += amount;
    }

    const tiers = buildEmptyTiers(scheme);
    if (!isHoliday) {
        tiers.workdayFirstHours = Math.min(hours, 1);
        tiers.workdayNextHours = Math.max(0, hours - 1);
        tiers.workdayFirstPayExact = tiers.workdayFirstHours * 1.5 * hourlyRateExact;
        tiers.workdayNextPayExact = tiers.workdayNextHours * 2 * hourlyRateExact;
        tiers.totalMultiplierHours = Number((tiers.workdayFirstHours * 1.5 + tiers.workdayNextHours * 2).toFixed(4));
        tiers.totalPayExact = tiers.workdayFirstPayExact + tiers.workdayNextPayExact;
    } else {
        const tier1Cap = workDaySystem === 5 ? 8 : effectiveShortest ? 5 : 7;
        tiers.holidayTier1Hours = Math.min(hours, tier1Cap);
        tiers.holidayTier2Hours = Math.min(Math.max(0, hours - tier1Cap), 1);
        tiers.holidayTier3Hours = Math.max(0, hours - (tier1Cap + 1));
        tiers.holidayTier1PayExact = tiers.holidayTier1Hours * 2 * hourlyRateExact;
        tiers.holidayTier2PayExact = tiers.holidayTier2Hours * 3 * hourlyRateExact;
        tiers.holidayTier3PayExact = tiers.holidayTier3Hours * 4 * hourlyRateExact;
        tiers.totalMultiplierHours = Number(
            (tiers.holidayTier1Hours * 2 + tiers.holidayTier2Hours * 3 + tiers.holidayTier3Hours * 4).toFixed(4),
        );
        tiers.totalPayExact =
            tiers.holidayTier1PayExact + tiers.holidayTier2PayExact + tiers.holidayTier3PayExact;
    }

    return {
        hourlyRate: Math.round(hourlyRateExact),
        hourlyRateExact,
        breakdown,
        tiers,
        totalPay,
    };
}

// ─── Peringatan Batas Waktu Lembur (Pasal 26 — Non-Blocking) ──

export interface OvertimeRecordLimitLike {
    id?: string;
    employeeId?: string;
    date: string;
    hours: number;
    approvedHours?: number | null;
    isHoliday?: boolean;
    status: string;
}

export interface Pasal26LimitEvaluation {
    projectedDailyHours: number;
    projectedWeeklyHours: number;
    exceedsDailyLimit: boolean;
    exceedsWeeklyLimit: boolean;
    warnings: string[];
}

function getIsoWeekBoundsYmd(dateStr: string): { start: string; end: string } | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim().slice(0, 10));
    if (!match) return null;
    const base = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    const dow = base.getUTCDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(base.getTime() + diffToMonday * 86_400_000);
    const sunday = new Date(monday.getTime() + 6 * 86_400_000);
    return {
        start: monday.toISOString().slice(0, 10),
        end: sunday.toISOString().slice(0, 10),
    };
}

function roundHours2(val: number): number {
    return Number(val.toFixed(2));
}

/**
 * Mengevaluasi batas waktu lembur PP 35/2021 Pasal 26 (maks 4 jam/hari dan 18 jam/minggu
 * pada hari kerja biasa; dikecualikan untuk hari istirahat mingguan / libur resmi).
 * Bersifat informatif (non-blocking warning).
 */
export function evaluateOvertimePasal26Limits(params: {
    date: string;
    hours: number;
    isHoliday: boolean;
    existingRecords?: readonly OvertimeRecordLimitLike[];
    excludeId?: string;
}): Pasal26LimitEvaluation {
    const { date, hours, isHoliday, existingRecords = [], excludeId } = params;

    if (isHoliday || !Number.isFinite(hours) || hours <= 0) {
        return {
            projectedDailyHours: 0,
            projectedWeeklyHours: 0,
            exceedsDailyLimit: false,
            exceedsWeeklyLimit: false,
            warnings: [],
        };
    }

    const cleanDate = date.trim().slice(0, 10);
    const weekBounds = getIsoWeekBoundsYmd(cleanDate);

    let sameDayExisting = 0;
    let sameWeekExisting = 0;

    for (const r of existingRecords) {
        if (excludeId && r.id === excludeId) continue;
        if (r.status === "rejected") continue;
        if (r.isHoliday) continue;

        const rDate = r.date.trim().slice(0, 10);
        const eff = r.approvedHours ?? r.hours;
        if (!Number.isFinite(eff) || eff <= 0) continue;

        if (rDate === cleanDate) {
            sameDayExisting += eff;
        }
        if (weekBounds && rDate >= weekBounds.start && rDate <= weekBounds.end) {
            sameWeekExisting += eff;
        }
    }

    const projectedDailyHours = roundHours2(sameDayExisting + hours);
    const projectedWeeklyHours = roundHours2(sameWeekExisting + hours);
    const exceedsDailyLimit = projectedDailyHours > PP35_MAX_WORKDAY_HOURS_PER_DAY;
    const exceedsWeeklyLimit = projectedWeeklyHours > PP35_MAX_WORKDAY_HOURS_PER_WEEK;

    const warnings: string[] = [];
    if (exceedsDailyLimit) {
        warnings.push(
            sameDayExisting > 0
                ? `Total lembur hari kerja pada tanggal ini menjadi ${projectedDailyHours} jam (${roundHours2(sameDayExisting)} jam tercatat + ${roundHours2(hours)} jam), melebihi batas 4 jam/hari sesuai PP No. 35 Tahun 2021 Pasal 26.`
                : `Durasi lembur hari kerja ${projectedDailyHours} jam melebihi batas 4 jam/hari sesuai PP No. 35 Tahun 2021 Pasal 26.`,
        );
    }
    if (exceedsWeeklyLimit) {
        warnings.push(
            `Akumulasi lembur hari kerja minggu ini menjadi ${projectedWeeklyHours} jam, melebihi batas 18 jam/minggu sesuai PP No. 35 Tahun 2021 Pasal 26.`,
        );
    }

    return {
        projectedDailyHours,
        projectedWeeklyHours,
        exceedsDailyLimit,
        exceedsWeeklyLimit,
        warnings,
    };
}
