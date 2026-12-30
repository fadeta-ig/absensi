import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { LEAVE_TYPES } from "@/lib/constants/leaveLabels";
import {
    DEFAULT_ATTENDANCE_PENALTY_CONFIG,
    normalizeAttendancePenaltyConfig,
    type AttendancePenaltyConfig,
    type AttendancePenaltyEmployeeOverride,
} from "@/lib/payrollPenalty";

export const PAYROLL_ATTENDANCE_PENALTY_KEY = "payroll.attendance_penalty";

const CACHE_TTL_MS = 60_000;
let cachedConfig: { value: AttendancePenaltyConfig; loadedAt: number } | null = null;

export const employeePenaltyOverrideSchema = z.object({
    mode: z.enum(["disabled", "fixed", "prorata"]),
    fixedAmountPerDay: z.number().min(0, "Tarif penalti tidak boleh negatif").max(100_000_000, "Tarif penalti terlalu besar").default(0),
});

export const attendancePenaltyConfigSchema = z.object({
    mode: z.enum(["disabled", "fixed", "prorata"]),
    fixedAmountPerDay: z.number().min(0, "Tarif penalti tidak boleh negatif").max(100_000_000, "Tarif penalti terlalu besar").default(0),
    excludeNationalHolidays: z.boolean().default(true),
    exemptLeaveTypes: z.array(z.enum(LEAVE_TYPES)).default([...LEAVE_TYPES]),
    componentName: z
        .string()
        .trim()
        .min(1, "Nama komponen potongan wajib diisi")
        .max(100)
        .refine(
            (val) => /kehadiran|absen/i.test(val),
            "Komponen target penalti harus khusus komponen kehadiran (mis. Potongan Kehadiran)"
        )
        .default("Potongan Kehadiran"),
    employeeOverrides: z.record(z.string().min(1), employeePenaltyOverrideSchema).optional(),
});

export function invalidateAttendancePenaltyConfigCache(): void {
    cachedConfig = null;
}

export async function getAttendancePenaltyConfig(): Promise<AttendancePenaltyConfig> {
    const now = Date.now();
    if (cachedConfig && now - cachedConfig.loadedAt < CACHE_TTL_MS) {
        return {
            ...cachedConfig.value,
            exemptLeaveTypes: [...cachedConfig.value.exemptLeaveTypes],
            employeeOverrides: { ...cachedConfig.value.employeeOverrides },
        };
    }

    const row = await prisma.appSetting.findUnique({
        where: { key: PAYROLL_ATTENDANCE_PENALTY_KEY },
    });

    let parsed: unknown = null;
    if (row?.value) {
        try {
            parsed = JSON.parse(row.value);
        } catch {
            parsed = null;
        }
    }

    const normalized = parsed
        ? normalizeAttendancePenaltyConfig(parsed)
        : normalizeAttendancePenaltyConfig(DEFAULT_ATTENDANCE_PENALTY_CONFIG);

    cachedConfig = { value: normalized, loadedAt: now };
    return {
        ...normalized,
        exemptLeaveTypes: [...normalized.exemptLeaveTypes],
        employeeOverrides: { ...normalized.employeeOverrides },
    };
}

export async function saveAttendancePenaltyConfig(
    input: z.infer<typeof attendancePenaltyConfigSchema>,
    updatedByUserId?: string | null
): Promise<AttendancePenaltyConfig> {
    const current = await getAttendancePenaltyConfig();
    const merged = normalizeAttendancePenaltyConfig({
        mode: input.mode,
        fixedAmountPerDay: input.fixedAmountPerDay,
        excludeNationalHolidays: input.excludeNationalHolidays,
        exemptLeaveTypes: input.exemptLeaveTypes,
        componentName: input.componentName,
        employeeOverrides: input.employeeOverrides !== undefined ? input.employeeOverrides : current.employeeOverrides,
    });

    await prisma.appSetting.upsert({
        where: { key: PAYROLL_ATTENDANCE_PENALTY_KEY },
        create: {
            key: PAYROLL_ATTENDANCE_PENALTY_KEY,
            value: JSON.stringify(merged),
            updatedByUserId: updatedByUserId ?? null,
        },
        update: {
            value: JSON.stringify(merged),
            updatedByUserId: updatedByUserId ?? null,
        },
    });

    invalidateAttendancePenaltyConfigCache();
    return merged;
}

export async function setEmployeePenaltyOverride(
    employeeId: string,
    override: AttendancePenaltyEmployeeOverride | null,
    updatedByUserId?: string | null
): Promise<AttendancePenaltyConfig> {
    const current = await getAttendancePenaltyConfig();
    const nextOverrides = { ...current.employeeOverrides };

    if (override === null) {
        delete nextOverrides[employeeId];
    } else {
        nextOverrides[employeeId] = {
            mode: override.mode,
            fixedAmountPerDay: Math.max(0, Math.round(override.fixedAmountPerDay || 0)),
        };
    }

    return saveAttendancePenaltyConfig(
        {
            mode: current.mode,
            fixedAmountPerDay: current.fixedAmountPerDay,
            excludeNationalHolidays: current.excludeNationalHolidays,
            exemptLeaveTypes: current.exemptLeaveTypes,
            componentName: current.componentName,
            employeeOverrides: nextOverrides,
        },
        updatedByUserId
    );
}
