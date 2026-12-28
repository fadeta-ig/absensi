import { describe, it, expect } from "vitest";
import {
    getHourlyRate,
    getMultipliers,
    getHolidayTierLabels,
    calculateOvertimePay,
    resolveOvertimeBaseMonthlyWage,
    deriveShiftWorkDayContext,
    evaluateOvertimePasal26Limits,
    type OvertimeShiftDayLike,
} from "../overtimeCalcService";

describe("overtimeCalcService — PP No. 35 Tahun 2021", () => {
    const MONTHLY_SALARY = 5_000_000; // Rp 5.000.000
    const HOURLY_RATE = Math.round(MONTHLY_SALARY / 173); // ~Rp 28.902

    // ─── Hourly Rate ─────────────────────────────────────────────
    describe("getHourlyRate", () => {
        it("should calculate 1/173 of monthly salary", () => {
            expect(getHourlyRate(MONTHLY_SALARY)).toBeCloseTo(MONTHLY_SALARY / 173, 0);
        });

        it("should return 0 for zero salary", () => {
            expect(getHourlyRate(0)).toBe(0);
        });

        it("should return 0 for negative salary", () => {
            expect(getHourlyRate(-100)).toBe(0);
        });
    });

    // ─── Workday Multipliers ─────────────────────────────────────
    describe("getMultipliers — Hari Kerja", () => {
        it("should return 1.5x for first hour", () => {
            const result = getMultipliers(1, false);
            expect(result).toEqual([1.5]);
        });

        it("should return 1.5x, 2x for 2 hours", () => {
            const result = getMultipliers(2, false);
            expect(result).toEqual([1.5, 2]);
        });

        it("should return 1.5x, 2x, 2x, 2x for 4 hours", () => {
            const result = getMultipliers(4, false);
            expect(result).toEqual([1.5, 2, 2, 2]);
        });
    });

    // ─── Holiday Multipliers (5-day week) ────────────────────────
    describe("getMultipliers — Hari Libur (5-day)", () => {
        it("should return 2x for hours 1-8", () => {
            const result = getMultipliers(8, true, 5);
            expect(result).toEqual([2, 2, 2, 2, 2, 2, 2, 2]);
        });

        it("should return 3x for hour 9", () => {
            const result = getMultipliers(9, true, 5);
            expect(result[8]).toBe(3);
        });

        it("should return 4x for hours 10+", () => {
            const result = getMultipliers(11, true, 5);
            expect(result[9]).toBe(4);
            expect(result[10]).toBe(4);
        });
    });

    // ─── Holiday Multipliers (6-day week) ────────────────────────
    describe("getMultipliers — Hari Libur (6-day)", () => {
        it("should return 2x for hours 1-7", () => {
            const result = getMultipliers(7, true, 6);
            expect(result).toEqual([2, 2, 2, 2, 2, 2, 2]);
        });

        it("should return 3x for hour 8", () => {
            const result = getMultipliers(8, true, 6);
            expect(result[7]).toBe(3);
        });

        it("should return 4x for hours 9+", () => {
            const result = getMultipliers(10, true, 6);
            expect(result[8]).toBe(4);
            expect(result[9]).toBe(4);
        });
    });

    // ─── Full Calculation ────────────────────────────────────────
    describe("calculateOvertimePay", () => {
        it("should return correct total for 2 workday hours", () => {
            const result = calculateOvertimePay({
                monthlySalary: MONTHLY_SALARY,
                hours: 2,
                isHoliday: false,
            });

            expect(result.hourlyRate).toBe(HOURLY_RATE);
            expect(result.breakdown).toHaveLength(2);
            expect(result.breakdown[0].multiplier).toBe(1.5);
            expect(result.breakdown[1].multiplier).toBe(2);
            // The service rounds per-hour, so total = sum of individually rounded amounts
            const expectedTotal = result.breakdown.reduce((sum, h) => sum + h.amount, 0);
            expect(result.totalPay).toBe(expectedTotal);
            // Verify it's in the expected ballpark (1.5x + 2x = 3.5x hourly)
            expect(result.totalPay).toBeCloseTo(3.5 * HOURLY_RATE, -1);
        });

        it("should return zero for zero hours", () => {
            const result = calculateOvertimePay({
                monthlySalary: MONTHLY_SALARY,
                hours: 0,
                isHoliday: false,
            });
            expect(result.totalPay).toBe(0);
            expect(result.breakdown).toHaveLength(0);
        });

        it("should return zero for zero salary", () => {
            const result = calculateOvertimePay({
                monthlySalary: 0,
                hours: 3,
                isHoliday: false,
            });
            expect(result.totalPay).toBe(0);
        });

        it("should calculate holiday overtime correctly (5-day)", () => {
            const result = calculateOvertimePay({
                monthlySalary: MONTHLY_SALARY,
                hours: 9,
                isHoliday: true,
                workDaySystem: 5,
            });

            // The service rounds per-hour individually
            const expectedTotal = result.breakdown.reduce((sum, h) => sum + h.amount, 0);
            expect(result.totalPay).toBe(expectedTotal);
            // Verify it's in the expected ballpark (8×2x + 1×3x = 19x hourly)
            expect(result.totalPay).toBeCloseTo(19 * HOURLY_RATE, -2);
        });

        it("should handle fractional hours (e.g. 1.5 hours workday)", () => {
            const result = calculateOvertimePay({
                monthlySalary: MONTHLY_SALARY,
                hours: 1.5,
                isHoliday: false,
            });

            // Hour 1 full (1.5x) + Hour 2 half (0.5 × 2x)
            expect(result.breakdown).toHaveLength(2);
            expect(result.breakdown[0].amount).toBe(Math.round(1.5 * HOURLY_RATE));
            expect(result.breakdown[1].amount).toBe(Math.round(2 * HOURLY_RATE * 0.5));
        });

        it("matches all three official PP 35/2021 examples (Rp 5.190.000 -> Rp 30.000/jam)", () => {
            const salary = 5_190_000;
            expect(getHourlyRate(salary)).toBe(30_000);

            // 1. 3 jam hari kerja biasa = Rp 165.000
            const ex1 = calculateOvertimePay({ monthlySalary: salary, hours: 3, isHoliday: false });
            expect(ex1.totalPay).toBe(165_000);
            expect(ex1.tiers.workdayFirstPayExact).toBe(45_000);
            expect(ex1.tiers.workdayNextPayExact).toBe(120_000);
            expect(ex1.tiers.totalPayExact).toBe(165_000);

            // 2. 10 jam hari libur resmi (5 hari kerja) = Rp 690.000
            const ex2 = calculateOvertimePay({
                monthlySalary: salary,
                hours: 10,
                isHoliday: true,
                workDaySystem: 5,
            });
            expect(ex2.totalPay).toBe(690_000);
            expect(ex2.tiers.holidayTier1PayExact).toBe(480_000);
            expect(ex2.tiers.holidayTier2PayExact).toBe(90_000);
            expect(ex2.tiers.holidayTier3PayExact).toBe(120_000);

            // 3. 7 jam hari libur resmi pada hari kerja terpendek (6 hari kerja) = Rp 510.000
            const ex3 = calculateOvertimePay({
                monthlySalary: salary,
                hours: 7,
                isHoliday: true,
                workDaySystem: 6,
                isShortestWorkday: true,
            });
            expect(ex3.totalPay).toBe(510_000);
            expect(ex3.tiers.scheme).toBe("holiday_6day_short");
            expect(ex3.tiers.holidayTier1PayExact).toBe(300_000);
            expect(ex3.tiers.holidayTier2PayExact).toBe(90_000);
            expect(ex3.tiers.holidayTier3PayExact).toBe(120_000);
        });

        it("matches Sudirman reference spreadsheet exact tier values (Rp 3.750.000, 6 hari kerja)", () => {
            const salary = 3_750_000;
            // 3 jam hari kerja
            const wd = calculateOvertimePay({ monthlySalary: salary, hours: 3, isHoliday: false, workDaySystem: 6 });
            expect(wd.hourlyRateExact).toBeCloseTo(21_676.30, 2);
            expect(wd.tiers.workdayFirstPayExact).toBeCloseTo(32_514.45, 2);
            expect(wd.tiers.workdayNextPayExact).toBeCloseTo(86_705.20, 2);
            expect(wd.tiers.totalPayExact).toBeCloseTo(119_219.65, 2);

            // 11 jam hari libur (6 hari kerja): 7x2 + 1x3 + 3x4 = 29x hourly
            const hol = calculateOvertimePay({ monthlySalary: salary, hours: 11, isHoliday: true, workDaySystem: 6 });
            expect(hol.tiers.holidayTier1PayExact).toBeCloseTo(303_468.21, 2);
            expect(hol.tiers.holidayTier2PayExact).toBeCloseTo(65_028.90, 2);
            expect(hol.tiers.holidayTier3PayExact).toBeCloseTo(260_115.61, 2);
            expect(hol.tiers.totalPayExact).toBeCloseTo(628_612.72, 2);
        });
    });

    // ─── Pasal 31(2)(b) Shortest Workday Holiday Multipliers ────
    describe("getMultipliers & getHolidayTierLabels — Hari Kerja Terpendek (6 hari kerja)", () => {
        it("returns 2x (1-5), 3x (6), 4x (7-9) on shortest workday holiday", () => {
            expect(getMultipliers(9, true, 6, true)).toEqual([2, 2, 2, 2, 2, 3, 4, 4, 4]);
            expect(getHolidayTierLabels(5)).toEqual({ tier1: "1-8", tier2: "9", tier3: "10-dst" });
            expect(getHolidayTierLabels(6, false)).toEqual({ tier1: "1-7", tier2: "8", tier3: "9-dst" });
            expect(getHolidayTierLabels(6, true)).toEqual({ tier1: "1-5", tier2: "6", tier3: "7-dst" });
        });
    });

    // ─── Pasal 32 & 33 Wage Basis Rules ──────────────────────────
    describe("resolveOvertimeBaseMonthlyWage — Pasal 32 & 33", () => {
        it("uses 100% of basic + fixed allowances when no variable allowance or fixed >= 75%", () => {
            const res = resolveOvertimeBaseMonthlyWage({
                mode: "monthly",
                basicSalary: 4_000_000,
                fixedAllowances: 1_000_000,
                variableAllowances: 1_000_000, // fixed = 5/6 = 83.3% >= 75%
            });
            expect(res.appliedRule).toBe("full_fixed_100");
            expect(res.baseMonthlyWage).toBe(5_000_000);
        });

        it("applies 75% floor when basic + fixed < 75% of total wage (Pasal 32 ayat 4)", () => {
            const res = resolveOvertimeBaseMonthlyWage({
                mode: "monthly",
                basicSalary: 3_000_000,
                fixedAllowances: 0,
                variableAllowances: 3_000_000, // fixed = 50% < 75%
            });
            expect(res.appliedRule).toBe("floor_75_percent");
            expect(res.baseMonthlyWage).toBe(4_500_000);
        });

        it("converts daily wage with x25 (6-day) and x21 (5-day) (Pasal 33 ayat 1)", () => {
            const d6 = resolveOvertimeBaseMonthlyWage({ mode: "daily", dailyWage: 200_000, workDaySystem: 6 });
            expect(d6.appliedRule).toBe("daily_x25");
            expect(d6.baseMonthlyWage).toBe(5_000_000);

            const d5 = resolveOvertimeBaseMonthlyWage({ mode: "daily", dailyWage: 200_000, workDaySystem: 5 });
            expect(d5.appliedRule).toBe("daily_x21");
            expect(d5.baseMonthlyWage).toBe(4_200_000);
        });

        it("uses minimum wage floor for piece-rate workers when 12m avg < UMK (Pasal 33 ayat 2-3)", () => {
            const below = resolveOvertimeBaseMonthlyWage({
                mode: "piece_rate",
                pieceRateMonthlyAverage: 2_000_000,
                minimumWage: 2_600_000,
            });
            expect(below.appliedRule).toBe("piece_rate_min_wage");
            expect(below.baseMonthlyWage).toBe(2_600_000);

            const above = resolveOvertimeBaseMonthlyWage({
                mode: "piece_rate",
                pieceRateMonthlyAverage: 3_800_000,
                minimumWage: 2_600_000,
            });
            expect(above.appliedRule).toBe("piece_rate_avg");
            expect(above.baseMonthlyWage).toBe(3_800_000);
        });
    });

    // ─── Shift 5/6-Day & Shortest Workday Detection ──────────────
    describe("deriveShiftWorkDayContext", () => {
        const operational6Day: OvertimeShiftDayLike[] = [
            { dayOfWeek: 0, startTime: "08:00", endTime: "16:00", isOff: true },
            { dayOfWeek: 1, startTime: "08:00", endTime: "16:00", isOff: false },
            { dayOfWeek: 2, startTime: "08:00", endTime: "16:00", isOff: false },
            { dayOfWeek: 3, startTime: "08:00", endTime: "16:00", isOff: false },
            { dayOfWeek: 4, startTime: "08:00", endTime: "16:00", isOff: false },
            { dayOfWeek: 5, startTime: "08:00", endTime: "16:00", isOff: false },
            { dayOfWeek: 6, startTime: "08:00", endTime: "13:00", isOff: false }, // Sabtu 5 jam (terpendek)
        ];

        const nonOperational5Day: OvertimeShiftDayLike[] = [
            { dayOfWeek: 0, startTime: "08:00", endTime: "16:00", isOff: true },
            { dayOfWeek: 1, startTime: "08:00", endTime: "17:00", isOff: false },
            { dayOfWeek: 2, startTime: "08:00", endTime: "17:00", isOff: false },
            { dayOfWeek: 3, startTime: "08:00", endTime: "17:00", isOff: false },
            { dayOfWeek: 4, startTime: "08:00", endTime: "17:00", isOff: false },
            { dayOfWeek: 5, startTime: "08:00", endTime: "17:00", isOff: false },
            { dayOfWeek: 6, startTime: "08:00", endTime: "13:00", isOff: true },
        ];

        it("detects 6-day system and Saturday as shortest workday on Operational shift", () => {
            // 2026-12-19 = Sabtu, 2026-12-20 = Minggu, 2026-12-17 = Kamis
            expect(deriveShiftWorkDayContext(operational6Day, "2026-12-19")).toEqual({
                workDaySystem: 6,
                isShortestWorkday: true,
                isScheduledOffDay: false,
            });
            expect(deriveShiftWorkDayContext(operational6Day, "2026-12-20")).toEqual({
                workDaySystem: 6,
                isShortestWorkday: false,
                isScheduledOffDay: true,
            });
            expect(deriveShiftWorkDayContext(operational6Day, "2026-12-17")).toEqual({
                workDaySystem: 6,
                isShortestWorkday: false,
                isScheduledOffDay: false,
            });
        });

        it("detects 5-day system and never flags shortest workday on Non-Operational shift", () => {
            expect(deriveShiftWorkDayContext(nonOperational5Day, "2026-12-19")).toEqual({
                workDaySystem: 5,
                isShortestWorkday: false,
                isScheduledOffDay: true,
            });
        });
    });

    // ─── Pasal 26 Non-Blocking Limit Warnings ────────────────────
    describe("evaluateOvertimePasal26Limits", () => {
        it("flags > 4 hours/day and > 18 hours/week on workdays while ignoring holiday & rejected records", () => {
            const existing = [
                { id: "r1", date: "2026-12-14", hours: 4, isHoliday: false, status: "approved" }, // Sen
                { id: "r2", date: "2026-12-15", hours: 4, isHoliday: false, status: "approved" }, // Sel
                { id: "r3", date: "2026-12-16", hours: 4, isHoliday: false, status: "approved" }, // Rab
                { id: "r4", date: "2026-12-17", hours: 4, isHoliday: false, status: "approved" }, // Kam (total 16j)
                { id: "r5", date: "2026-12-17", hours: 8, isHoliday: false, status: "rejected" }, // diabaikan
                { id: "r6", date: "2026-12-20", hours: 10, isHoliday: true, status: "approved" }, // libur diabaikan
            ];

            // Tambah 3 jam di Kamis 2026-12-17 -> harian 7j (>4), mingguan 19j (>18)
            const over = evaluateOvertimePasal26Limits({
                date: "2026-12-17",
                hours: 3,
                isHoliday: false,
                existingRecords: existing,
            });
            expect(over.exceedsDailyLimit).toBe(true);
            expect(over.exceedsWeeklyLimit).toBe(true);
            expect(over.projectedDailyHours).toBe(7);
            expect(over.projectedWeeklyHours).toBe(19);
            expect(over.warnings).toHaveLength(2);

            // Hari libur 10 jam -> bebas dari batas Pasal 26 ayat (1)
            const holiday = evaluateOvertimePasal26Limits({
                date: "2026-12-20",
                hours: 10,
                isHoliday: true,
                existingRecords: existing,
            });
            expect(holiday.exceedsDailyLimit).toBe(false);
            expect(holiday.exceedsWeeklyLimit).toBe(false);
            expect(holiday.warnings).toHaveLength(0);
        });
    });
});
