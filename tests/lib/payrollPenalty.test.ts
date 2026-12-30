import { describe, expect, it } from "vitest";
import {
    computeAttendancePenaltyAmount,
    DEFAULT_ATTENDANCE_PENALTY_CONFIG,
    mergeAttendancePenaltyDeduction,
    normalizeAttendancePenaltyConfig,
    resolveEffectivePenaltyRule,
} from "@/lib/payrollPenalty";

describe("payrollPenalty pure helpers", () => {
    it("menormalisasi konfigurasi parsial atau tidak valid dengan fallback aman", () => {
        expect(normalizeAttendancePenaltyConfig(null)).toEqual(DEFAULT_ATTENDANCE_PENALTY_CONFIG);

        const parsed = normalizeAttendancePenaltyConfig({
            mode: "fixed",
            fixedAmountPerDay: 150000.4,
            excludeNationalHolidays: false,
            exemptLeaveTypes: ["annual", "sick", "invalid_type", "annual"],
            componentName: "  Potongan Kehadiran  ",
            employeeOverrides: {
                "ID-25060054": { mode: "prorata", fixedAmountPerDay: -100 },
                "ID-23120011": { mode: "fixed", fixedAmountPerDay: 200000 },
            },
        });

        expect(parsed.mode).toBe("fixed");
        expect(parsed.fixedAmountPerDay).toBe(150000);
        expect(parsed.excludeNationalHolidays).toBe(false);
        expect(parsed.exemptLeaveTypes).toEqual(["annual", "sick"]);
        expect(parsed.componentName).toBe("Potongan Kehadiran");
        expect(parsed.employeeOverrides["ID-25060054"]).toEqual({ mode: "prorata", fixedAmountPerDay: 0 });
        expect(parsed.employeeOverrides["ID-23120011"]).toEqual({ mode: "fixed", fixedAmountPerDay: 200000 });
    });

    it("memilih override khusus karyawan dibanding aturan global", () => {
        const config = normalizeAttendancePenaltyConfig({
            mode: "fixed",
            fixedAmountPerDay: 100000,
            employeeOverrides: {
                "ID-25060054": { mode: "prorata", fixedAmountPerDay: 0 },
            },
        });

        expect(resolveEffectivePenaltyRule(config, "ID-25060054")).toEqual({
            mode: "prorata",
            fixedAmountPerDay: 0,
            isOverride: true,
        });
        expect(resolveEffectivePenaltyRule(config, "ID-23120011")).toEqual({
            mode: "fixed",
            fixedAmountPerDay: 100000,
            isOverride: false,
        });
    });

    it("menghitung potongan mode fixed, prorata, dan disabled secara presisi", () => {
        const fixed = computeAttendancePenaltyAmount({
            rule: { mode: "fixed", fixedAmountPerDay: 150000, isOverride: false },
            basicSalary: 3450000,
            scheduledWorkDays: 23,
            absentDays: 5,
        });
        expect(fixed.dailyRate).toBe(150000);
        expect(fixed.penaltyAmount).toBe(750000);
        expect(fixed.formulaLabel).toContain("5 hari tidak masuk");

        const prorata = computeAttendancePenaltyAmount({
            rule: { mode: "prorata", fixedAmountPerDay: 0, isOverride: false },
            basicSalary: 3450000,
            scheduledWorkDays: 23,
            absentDays: 5,
        });
        expect(prorata.dailyRate).toBe(150000);
        expect(prorata.penaltyAmount).toBe(750000);

        const disabled = computeAttendancePenaltyAmount({
            rule: { mode: "disabled", fixedAmountPerDay: 150000, isOverride: false },
            basicSalary: 3450000,
            scheduledWorkDays: 23,
            absentDays: 5,
        });
        expect(disabled.dailyRate).toBe(0);
        expect(disabled.penaltyAmount).toBe(0);
    });

    it("menggabungkan potongan kehadiran otomatis tanpa dobel dengan komponen tetap", () => {
        const base = [
            { name: "Potongan Kehadiran", amount: 500000 },
            { name: "Iuran BPJS Ketenagakerjaan", amount: 198400 },
            { name: "Iuran BPJS Kesehatan", amount: 135000 },
        ];

        // Mode aktif & alpa > 0 -> ganti nominal statis dengan hasil otomatis (anti-dobel)
        const merged = mergeAttendancePenaltyDeduction(base, {
            penaltyMode: "fixed",
            penaltyAmount: 750000,
            componentName: "Potongan Kehadiran",
        });
        expect(merged).toEqual([
            { name: "Potongan Kehadiran", amount: 750000 },
            { name: "Iuran BPJS Ketenagakerjaan", amount: 198400 },
            { name: "Iuran BPJS Kesehatan", amount: 135000 },
        ]);

        // Mode aktif & 0 hari alpa -> hapus baris statis agar tidak salah potong
        const zeroAbsent = mergeAttendancePenaltyDeduction(base, {
            penaltyMode: "prorata",
            penaltyAmount: 0,
            componentName: "Potongan Kehadiran",
        });
        expect(zeroAbsent).toEqual([
            { name: "Iuran BPJS Ketenagakerjaan", amount: 198400 },
            { name: "Iuran BPJS Kesehatan", amount: 135000 },
        ]);

        // Mode disabled -> tidak menyentuh potongan manual
        const manual = mergeAttendancePenaltyDeduction(base, {
            penaltyMode: "disabled",
            penaltyAmount: 0,
            componentName: "Potongan Kehadiran",
        });
        expect(manual).toEqual(base);
    });
});
