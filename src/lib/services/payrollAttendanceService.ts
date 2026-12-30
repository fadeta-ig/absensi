import { prisma } from "@/lib/prisma";
import { addCalendarDays, isValidCalendarDate, toUTCDateKey, toWIBDateString } from "@/lib/timezone";
import { findHolidaysInDates } from "@/lib/services/holidayService";
import { getAttendancePenaltyConfig } from "@/lib/services/payrollSettingsService";
import {
    computeAttendancePenaltyAmount,
    resolveEffectivePenaltyRule,
    type AttendancePenaltyConfig,
    type EmployeeAttendancePayrollSummary,
} from "@/lib/payrollPenalty";
import type { LeaveType } from "@/lib/constants/leaveLabels";

const MAX_RANGE_DAYS = 62;

type ShiftMinimal = {
    days: { dayOfWeek: number; isOff: boolean }[];
};

/**
 * Menghitung ringkasan kehadiran, jumlah hari kerja efektif, hari tidak masuk (Alpa),
 * dan nominal Potongan Kehadiran untuk sekumpulan karyawan pada rentang inklusif
 * `[periodStart, periodEnd]` dalam jumlah query tetap (tanpa N+1).
 *
 * Aturan bisnis:
 * - Libur mingguan sesuai master shift / `ShiftAssignment` tidak dihitung hari kerja.
 * - Hari libur nasional / cuti bersama (`holidayService`) dikecualikan bila `excludeNationalHolidays = true`.
 * - Cuti berstatus `approved` yang jenisnya ada di `exemptLeaveTypes` tidak dihitung tidak masuk.
 * - Tanggal yang belum berlalu (`dateKey >= todayWib`) tidak pernah dihitung tidak masuk.
 * - `effectiveWorkingDays = max(0, scheduledWorkDays - absentDays)`.
 */
export async function getPayrollAttendanceSummaryBatch(
    employeeIds: string[],
    periodStart: string,
    periodEnd: string,
    options?: {
        config?: AttendancePenaltyConfig;
        todayWib?: string;
    }
): Promise<Map<string, EmployeeAttendancePayrollSummary>> {
    const result = new Map<string, EmployeeAttendancePayrollSummary>();
    const uniqueIds = Array.from(new Set(employeeIds.filter(Boolean)));
    if (uniqueIds.length === 0) return result;
    if (!isValidCalendarDate(periodStart) || !isValidCalendarDate(periodEnd) || periodEnd < periodStart) {
        return result;
    }

    const todayWib = options?.todayWib && isValidCalendarDate(options.todayWib)
        ? options.todayWib
        : toWIBDateString();

    const dateKeys: string[] = [];
    let cursor = periodStart;
    while (cursor <= periodEnd && dateKeys.length <= MAX_RANGE_DAYS) {
        dateKeys.push(cursor);
        if (cursor === periodEnd) break;
        cursor = addCalendarDays(cursor, 1);
    }

    const utcDates = dateKeys.map((dateKey) => {
        const utc = toUTCDateKey(dateKey);
        return { dateKey, utc, dayOfWeek: utc.getUTCDay() };
    });

    const startUtc = toUTCDateKey(periodStart);
    const endUtc = toUTCDateKey(periodEnd);

    const [config, assignments, employees, attendances, approvedLeaves, holidays] = await Promise.all([
        options?.config ? Promise.resolve(options.config) : getAttendancePenaltyConfig(),
        prisma.shiftAssignment.findMany({
            where: {
                employeeId: { in: uniqueIds },
                effectiveFrom: { lte: endUtc },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: startUtc } }],
            },
            orderBy: { effectiveFrom: "desc" },
            select: {
                employeeId: true,
                effectiveFrom: true,
                effectiveTo: true,
                shift: { select: { days: { select: { dayOfWeek: true, isOff: true } } } },
            },
        }),
        prisma.employee.findMany({
            where: { employeeId: { in: uniqueIds } },
            select: {
                employeeId: true,
                basicSalary: true,
                shift: { select: { days: { select: { dayOfWeek: true, isOff: true } } } },
            },
        }),
        prisma.attendanceRecord.findMany({
            where: {
                employeeId: { in: uniqueIds },
                date: { gte: startUtc, lte: endUtc },
                clockIn: { not: null },
            },
            select: {
                employeeId: true,
                date: true,
            },
        }),
        prisma.leaveRequest.findMany({
            where: {
                employeeId: { in: uniqueIds },
                status: "approved",
                startDate: { lte: endUtc },
                endDate: { gte: startUtc },
            },
            select: {
                employeeId: true,
                type: true,
                startDate: true,
                endDate: true,
            },
        }),
        findHolidaysInDates(dateKeys).catch(() => []),
    ]);

    const holidaySet = new Set(config.excludeNationalHolidays ? holidays.map((h) => h.date) : []);
    const exemptLeaveSet = new Set<string>(config.exemptLeaveTypes);

    const assignmentsByEmp = new Map<string, typeof assignments>();
    for (const row of assignments) {
        const list = assignmentsByEmp.get(row.employeeId) ?? [];
        list.push(row);
        assignmentsByEmp.set(row.employeeId, list);
    }

    const empInfoById = new Map<string, { basicSalary: number; shift: ShiftMinimal | null }>();
    let needsDefaultShift = false;
    for (const emp of employees) {
        empInfoById.set(emp.employeeId, { basicSalary: emp.basicSalary || 0, shift: emp.shift ?? null });
        if (!emp.shift) needsDefaultShift = true;
    }
    if (employees.length < uniqueIds.length) {
        needsDefaultShift = true;
    }

    const defaultShift: ShiftMinimal | null = needsDefaultShift
        ? await prisma.workShift.findFirst({
              where: { isDefault: true },
              select: { days: { select: { dayOfWeek: true, isOff: true } } },
          })
        : null;

    const presentDatesByEmp = new Map<string, Set<string>>();
    for (const att of attendances) {
        const key = att.date.toISOString().slice(0, 10);
        const set = presentDatesByEmp.get(att.employeeId) ?? new Set<string>();
        set.add(key);
        presentDatesByEmp.set(att.employeeId, set);
    }

    const leavesByEmp = new Map<string, Array<{ type: string; startKey: string; endKey: string }>>();
    for (const lv of approvedLeaves) {
        const list = leavesByEmp.get(lv.employeeId) ?? [];
        list.push({
            type: lv.type,
            startKey: lv.startDate.toISOString().slice(0, 10),
            endKey: lv.endDate.toISOString().slice(0, 10),
        });
        leavesByEmp.set(lv.employeeId, list);
    }

    for (const empId of uniqueIds) {
        const empAssignments = assignmentsByEmp.get(empId) ?? [];
        const empInfo = empInfoById.get(empId);
        const fallbackShift = empInfo?.shift ?? defaultShift;
        const basicSalary = empInfo?.basicSalary ?? 0;
        const presentSet = presentDatesByEmp.get(empId) ?? new Set<string>();
        const empLeaves = leavesByEmp.get(empId) ?? [];

        let scheduledWorkDays = 0;
        let presentDays = 0;
        let approvedLeaveDays = 0;
        let holidayDays = 0;
        const absentDates: string[] = [];

        for (const { dateKey, utc, dayOfWeek } of utcDates) {
            const covering = empAssignments.find(
                (a) => a.effectiveFrom <= utc && (!a.effectiveTo || utc < a.effectiveTo)
            );
            const effectiveShift = covering?.shift ?? fallbackShift;
            const scheduleDay = effectiveShift?.days.find((d) => d.dayOfWeek === dayOfWeek) ?? null;
            const isOff = scheduleDay ? scheduleDay.isOff : dayOfWeek === 0;
            if (isOff) continue;

            if (holidaySet.has(dateKey)) {
                holidayDays++;
                continue;
            }

            scheduledWorkDays++;

            if (presentSet.has(dateKey)) {
                presentDays++;
                continue;
            }

            const matchedLeave = empLeaves.find((lv) => dateKey >= lv.startKey && dateKey <= lv.endKey);
            if (matchedLeave) {
                approvedLeaveDays++;
                if (exemptLeaveSet.has(matchedLeave.type as LeaveType)) {
                    continue;
                }
            }

            // Hanya hari kerja yang sudah berlalu (< todayWib) yang dihitung tidak masuk
            if (dateKey < todayWib) {
                absentDates.push(dateKey);
            }
        }

        const absentDays = absentDates.length;
        const effectiveWorkingDays = Math.max(0, scheduledWorkDays - absentDays);
        const rule = resolveEffectivePenaltyRule(config, empId);
        const { dailyRate, penaltyAmount, formulaLabel } = computeAttendancePenaltyAmount({
            rule,
            basicSalary,
            scheduledWorkDays,
            absentDays,
        });

        result.set(empId, {
            employeeId: empId,
            periodStart,
            periodEnd,
            scheduledWorkDays,
            effectiveWorkingDays,
            presentDays,
            approvedLeaveDays,
            holidayDays,
            absentDays,
            absentDates,
            penaltyMode: rule.mode,
            isOverride: rule.isOverride,
            dailyRate,
            penaltyAmount,
            componentName: config.componentName,
            formulaLabel,
        });
    }

    return result;
}

export async function getPayrollAttendanceSummaryForEmployee(
    employeeId: string,
    periodStart: string,
    periodEnd: string,
    options?: {
        config?: AttendancePenaltyConfig;
        todayWib?: string;
    }
): Promise<EmployeeAttendancePayrollSummary | null> {
    const map = await getPayrollAttendanceSummaryBatch([employeeId], periodStart, periodEnd, options);
    return map.get(employeeId) ?? null;
}
