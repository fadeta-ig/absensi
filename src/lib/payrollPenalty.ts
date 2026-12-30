/**
 * Pure helpers & types untuk aturan penalti potongan kehadiran (Alpa / Tidak Masuk)
 * pada Master Payroll & halaman Payroll. Client- & server-safe (tanpa import Prisma/Node).
 */

import { LEAVE_TYPES, type LeaveType } from "@/lib/constants/leaveLabels";

export type AttendancePenaltyMode = "disabled" | "fixed" | "prorata";

export interface AttendancePenaltyEmployeeOverride {
    mode: AttendancePenaltyMode;
    /** Nominal IDR per hari tidak masuk (dipakai saat mode === "fixed") */
    fixedAmountPerDay: number;
}

export interface AttendancePenaltyConfig {
    /** Mode global penalti ketidakhadiran (Alpa / Tidak Masuk) */
    mode: AttendancePenaltyMode;
    /** Nominal IDR per hari tidak masuk saat mode global === "fixed" */
    fixedAmountPerDay: number;
    /** Kecualikan hari libur nasional / cuti bersama dari kalender WITS (`holidayService`) */
    excludeNationalHolidays: boolean;
    /** Jenis cuti berstatus `approved` yang dibebaskan dari potongan kehadiran */
    exemptLeaveTypes: LeaveType[];
    /** Nama komponen potongan tujuan pada slip gaji (default: "Potongan Kehadiran") */
    componentName: string;
    /** Override tarif/mode khusus per karyawan (key = employeeId, mis. "ID-25060054") */
    employeeOverrides: Record<string, AttendancePenaltyEmployeeOverride>;
}

export interface EffectivePenaltyRule {
    mode: AttendancePenaltyMode;
    fixedAmountPerDay: number;
    isOverride: boolean;
}

export interface EmployeeAttendancePayrollSummary {
    employeeId: string;
    periodStart: string;
    periodEnd: string;
    /** Jumlah hari kerja terjadwal sesuai shift (sudah dikurangi libur shift & libur nasional bila diaktifkan) */
    scheduledWorkDays: number;
    /** Jumlah hari kerja efektif pada slip: max(0, scheduledWorkDays - absentDays) */
    effectiveWorkingDays: number;
    /** Jumlah hari kerja yang tercatat clock-in */
    presentDays: number;
    /** Jumlah hari kerja dengan cuti approved */
    approvedLeaveDays: number;
    /** Jumlah hari libur nasional/cuti bersama yang jatuh pada hari kerja shift */
    holidayDays: number;
    /** Jumlah hari tidak masuk (alpa) pada hari kerja yang sudah lewat (< todayWib) */
    absentDays: number;
    /** Daftar tanggal YYYY-MM-DD tidak masuk (terurut menaik) */
    absentDates: string[];
    penaltyMode: AttendancePenaltyMode;
    isOverride: boolean;
    dailyRate: number;
    penaltyAmount: number;
    componentName: string;
    formulaLabel: string;
}

export const DEFAULT_ATTENDANCE_PENALTY_CONFIG: AttendancePenaltyConfig = {
    mode: "disabled",
    fixedAmountPerDay: 0,
    excludeNationalHolidays: true,
    exemptLeaveTypes: [...LEAVE_TYPES],
    componentName: "Potongan Kehadiran",
    employeeOverrides: {},
};

const VALID_MODES = new Set<string>(["disabled", "fixed", "prorata"]);
const VALID_LEAVE_TYPES = new Set<string>(LEAVE_TYPES);

function sanitizeAmount(value: unknown): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
    return Math.round(value);
}

export function normalizeAttendancePenaltyConfig(raw: unknown): AttendancePenaltyConfig {
    if (!raw || typeof raw !== "object") {
        return {
            ...DEFAULT_ATTENDANCE_PENALTY_CONFIG,
            exemptLeaveTypes: [...DEFAULT_ATTENDANCE_PENALTY_CONFIG.exemptLeaveTypes],
            employeeOverrides: {},
        };
    }

    const obj = raw as Record<string, unknown>;
    const mode: AttendancePenaltyMode =
        typeof obj.mode === "string" && VALID_MODES.has(obj.mode)
            ? (obj.mode as AttendancePenaltyMode)
            : DEFAULT_ATTENDANCE_PENALTY_CONFIG.mode;

    const fixedAmountPerDay = sanitizeAmount(obj.fixedAmountPerDay);
    const excludeNationalHolidays =
        typeof obj.excludeNationalHolidays === "boolean"
            ? obj.excludeNationalHolidays
            : DEFAULT_ATTENDANCE_PENALTY_CONFIG.excludeNationalHolidays;

    const exemptLeaveTypes: LeaveType[] = Array.isArray(obj.exemptLeaveTypes)
        ? Array.from(
              new Set(
                  obj.exemptLeaveTypes.filter(
                      (item): item is LeaveType => typeof item === "string" && VALID_LEAVE_TYPES.has(item)
                  )
              )
          )
        : [...DEFAULT_ATTENDANCE_PENALTY_CONFIG.exemptLeaveTypes];

    const componentName =
        typeof obj.componentName === "string" && obj.componentName.trim().length > 0
            ? obj.componentName.trim()
            : DEFAULT_ATTENDANCE_PENALTY_CONFIG.componentName;

    const employeeOverrides: Record<string, AttendancePenaltyEmployeeOverride> = {};
    if (obj.employeeOverrides && typeof obj.employeeOverrides === "object" && !Array.isArray(obj.employeeOverrides)) {
        for (const [empId, val] of Object.entries(obj.employeeOverrides as Record<string, unknown>)) {
            const cleanId = empId.trim();
            if (!cleanId || !val || typeof val !== "object") continue;
            const entry = val as Record<string, unknown>;
            const entryMode: AttendancePenaltyMode =
                typeof entry.mode === "string" && VALID_MODES.has(entry.mode)
                    ? (entry.mode as AttendancePenaltyMode)
                    : "disabled";
            employeeOverrides[cleanId] = {
                mode: entryMode,
                fixedAmountPerDay: sanitizeAmount(entry.fixedAmountPerDay),
            };
        }
    }

    return {
        mode,
        fixedAmountPerDay,
        excludeNationalHolidays,
        exemptLeaveTypes,
        componentName,
        employeeOverrides,
    };
}

export function resolveEffectivePenaltyRule(
    config: AttendancePenaltyConfig,
    employeeId: string
): EffectivePenaltyRule {
    const override = config.employeeOverrides[employeeId];
    if (override) {
        return {
            mode: override.mode,
            fixedAmountPerDay: override.fixedAmountPerDay,
            isOverride: true,
        };
    }
    return {
        mode: config.mode,
        fixedAmountPerDay: config.fixedAmountPerDay,
        isOverride: false,
    };
}

function fmtIdr(amount: number): string {
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(amount);
}

/**
 * Hitung tarif harian, total potongan kehadiran, dan label rumus transparan untuk UI.
 */
export function computeAttendancePenaltyAmount(params: {
    rule: EffectivePenaltyRule;
    basicSalary: number;
    scheduledWorkDays: number;
    absentDays: number;
}): { dailyRate: number; penaltyAmount: number; formulaLabel: string } {
    const absentDays = Math.max(0, Math.round(params.absentDays));
    const scheduledWorkDays = Math.max(0, Math.round(params.scheduledWorkDays));
    const basicSalary = Number.isFinite(params.basicSalary) && params.basicSalary > 0 ? params.basicSalary : 0;

    if (params.rule.mode === "disabled") {
        return {
            dailyRate: 0,
            penaltyAmount: 0,
            formulaLabel: "Penalti kehadiran otomatis non-aktif (input manual)",
        };
    }

    if (params.rule.mode === "fixed") {
        const dailyRate = sanitizeAmount(params.rule.fixedAmountPerDay);
        const penaltyAmount = absentDays * dailyRate;
        const formulaLabel =
            absentDays === 0
                ? `0 hari tidak masuk (tarif ${fmtIdr(dailyRate)}/hari)`
                : `${absentDays} hari tidak masuk × ${fmtIdr(dailyRate)} = ${fmtIdr(penaltyAmount)}`;
        return { dailyRate, penaltyAmount, formulaLabel };
    }

    // mode === "prorata"
    const dailyRate = scheduledWorkDays > 0 ? Math.round(basicSalary / scheduledWorkDays) : 0;
    const penaltyAmount =
        scheduledWorkDays > 0 && absentDays > 0
            ? Math.round((basicSalary / scheduledWorkDays) * absentDays)
            : 0;
    const formulaLabel =
        absentDays === 0
            ? `0 hari tidak masuk (prorata ${fmtIdr(dailyRate)}/hari)`
            : `${absentDays} hari tidak masuk × (${fmtIdr(basicSalary)} ÷ ${scheduledWorkDays} HK) = ${fmtIdr(penaltyAmount)}`;
    return { dailyRate, penaltyAmount, formulaLabel };
}

function normalizeComponentName(name: string): string {
    return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Menggabungkan potongan kehadiran otomatis ke daftar potongan slip gaji tanpa duplikasi.
 * - Jika aturan aktif (`fixed` / `prorata`): menggantikan item dengan nama komponen target
 *   (mis. "Potongan Kehadiran") dengan hasil perhitungan otomatis (hanya disisipkan jika > 0).
 * - Jika aturan `disabled`: daftar potongan tetap tidak diubah (mode manual).
 */
export function mergeAttendancePenaltyDeduction<T extends { name: string; amount: number }>(
    deductions: T[],
    summary?: Pick<EmployeeAttendancePayrollSummary, "penaltyMode" | "penaltyAmount" | "componentName"> | null
): Array<{ name: string; amount: number }> {
    const cloned = deductions.map((d) => ({ name: d.name, amount: d.amount }));
    if (!summary || summary.penaltyMode === "disabled") {
        return cloned;
    }

    const targetNorm = normalizeComponentName(summary.componentName || DEFAULT_ATTENDANCE_PENALTY_CONFIG.componentName);
    const filtered = cloned.filter((d) => normalizeComponentName(d.name) !== targetNorm);

    if (summary.penaltyAmount > 0) {
        filtered.unshift({
            name: summary.componentName || DEFAULT_ATTENDANCE_PENALTY_CONFIG.componentName,
            amount: summary.penaltyAmount,
        });
    }
    return filtered;
}

export function getPenaltyModeLabel(mode: AttendancePenaltyMode): string {
    if (mode === "fixed") return "Nominal Tetap (Rp/hari)";
    if (mode === "prorata") return "Prorata Gaji Pokok";
    return "Manual (Non-aktif)";
}
