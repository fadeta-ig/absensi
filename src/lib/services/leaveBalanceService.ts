import { prisma } from "@/lib/prisma";
import { validateLeaveDateRange } from "@/lib/services/leaveDateRange";
import { addCalendarDays, toUTCDateKey, toWIBDateString } from "@/lib/timezone";
import { toDateString } from "@/lib/utils";
import { isQuotaConsumingLeaveType, type LeaveLedgerEntryTypeCode } from "@/lib/constants/leaveLabels";
import type { Prisma } from "@prisma/client";

export class LeaveValidationError extends Error {
    readonly statusCode = 400;
    readonly code = "LEAVE_VALIDATION_ERROR";
    constructor(message: string) {
        super(message);
        this.name = "LeaveValidationError";
    }
}

/**
 * Kontrak tunggal (Single Source of Truth) untuk saldo Cuti Tahunan karyawan.
 * Seluruh portal (Employee, HR, Edit Karyawan, 360 View, Monitoring Atasan) wajib
 * membaca saldo melalui service ini agar tidak ada rumus paralel yang menyimpang.
 */
export interface EmployeeLeaveBalance {
    totalLeave: number;
    usedLeave: number;
    pendingAnnualDays: number;
    remainingLeave: number;
    availableAnnualLeave: number;
}

export interface NonAnnualLeaveBreakdown {
    sick: number;
    personal: number;
    maternity: number;
    paternity: number;
}

export interface EmployeeLeaveSummary extends EmployeeLeaveBalance {
    nonAnnualApprovedDays: number;
    nonAnnualBreakdown: NonAnnualLeaveBreakdown;
}

export interface LeaveBalanceLedgerItem {
    id: string;
    employeeId: string;
    leaveRequestId: string | null;
    entryType: LeaveLedgerEntryTypeCode;
    periodYear: number;
    entitlementBefore: number;
    entitlementAfter: number;
    usedBefore: number;
    usedAfter: number;
    deltaDays: number;
    note: string | null;
    actorIdentifier: string | null;
    createdAt: string;
}

export interface PrefetchedLeaveRowForBalance {
    id?: string;
    employeeId?: string;
    type: string;
    status: string;
    startDate: Date | string;
    endDate: Date | string;
    reason?: string;
    createdAt?: Date | string;
    workingDays?: number | null;
    employee?: {
        name?: string;
        employeeId?: string;
        totalLeave: number;
        usedLeave: number;
    };
}

export interface LeaveBalanceLedgerWriteInput {
    employeeId: string;
    leaveRequestId?: string | null;
    entryType: LeaveLedgerEntryTypeCode;
    periodYear?: number;
    entitlementBefore: number;
    entitlementAfter: number;
    usedBefore: number;
    usedAfter: number;
    deltaDays: number;
    note?: string | null;
    actorUserId?: string | null;
    actorIdentifier?: string | null;
}

type PrismaLikeClient = Prisma.TransactionClient | typeof prisma;

export function currentLeavePeriodYear(now: Date = new Date()): number {
    return Number(toWIBDateString(now).slice(0, 4));
}

/**
 * Rumus tunggal (pure function) perhitungan saldo cuti tahunan.
 * Dipakai oleh seluruh jalur baca (tunggal, batch, list HR, dan profil) agar tidak ada duplikasi rumus.
 */
export function buildEmployeeLeaveBalance(
    totalLeave: number,
    usedLeave: number,
    pendingAnnualDays: number,
): EmployeeLeaveBalance {
    const normalizedTotal = Number.isFinite(totalLeave) ? Math.max(0, totalLeave) : 0;
    const normalizedUsed = Number.isFinite(usedLeave) ? Math.max(0, usedLeave) : 0;
    const normalizedPending = Number.isFinite(pendingAnnualDays) ? Math.max(0, pendingAnnualDays) : 0;
    const remainingLeave = Math.max(0, normalizedTotal - normalizedUsed);
    const availableAnnualLeave = Math.max(0, remainingLeave - normalizedPending);

    return {
        totalLeave: normalizedTotal,
        usedLeave: normalizedUsed,
        pendingAnnualDays: normalizedPending,
        remainingLeave,
        availableAnnualLeave,
    };
}

function toCalendarKey(value: Date | string): string {
    return value instanceof Date ? value.toISOString().split("T")[0] : toDateString(value);
}

/**
 * Hitung total hari kerja pada daftar rentang cuti secara efisien (bebas N+1 query):
 * - Memakai snapshot `workingDays` jika sudah tersimpan (non-null dan >= 0).
 * - Untuk rentang lama yang belum memiliki snapshot dan >1 rentang dalam <=366 hari,
 *   melakukan 1x `resolveShiftsForRange` lalu menghitung di memori.
 */
export async function countWorkingDaysAcrossRanges(
    employeeId: string,
    ranges: Array<{ startDate: string; endDate: string; workingDays?: number | null }>,
    client: PrismaLikeClient = prisma,
): Promise<number> {
    if (ranges.length === 0) return 0;

    let snapshottedTotal = 0;
    const unbackfilledRanges: Array<{ startDate: string; endDate: string }> = [];

    for (const r of ranges) {
        if (typeof r.workingDays === "number" && Number.isFinite(r.workingDays) && r.workingDays >= 0) {
            snapshottedTotal += r.workingDays;
        } else {
            unbackfilledRanges.push({ startDate: r.startDate, endDate: r.endDate });
        }
    }

    if (unbackfilledRanges.length === 0) {
        return snapshottedTotal;
    }

    const shiftModule = await import("@/lib/services/shiftAssignmentService");
    if (unbackfilledRanges.length > 1 && typeof shiftModule.resolveShiftsForRange === "function") {
        let minStart = unbackfilledRanges[0].startDate;
        let maxEnd = unbackfilledRanges[0].endDate;
        for (const r of unbackfilledRanges) {
            if (r.startDate < minStart) minStart = r.startDate;
            if (r.endDate > maxEnd) maxEnd = r.endDate;
        }
        if (validateLeaveDateRange(minStart, maxEnd).success) {
            const resolvedDays = await shiftModule.resolveShiftsForRange(client, employeeId, minStart, maxEnd);
            const workingByDate = new Map<string, number>();
            for (const { date, shift } of resolvedDays) {
                const dayOfWeek = toUTCDateKey(date).getUTCDay();
                const scheduleDay = shift?.days.find((d) => d.dayOfWeek === dayOfWeek) ?? null;
                const isOff = scheduleDay ? scheduleDay.isOff : dayOfWeek === 0;
                workingByDate.set(date, isOff ? 0 : 1);
            }
            let total = snapshottedTotal;
            for (const r of unbackfilledRanges) {
                let cur = r.startDate;
                while (cur <= r.endDate) {
                    total += workingByDate.get(cur) ?? 0;
                    if (cur === r.endDate) break;
                    cur = addCalendarDays(cur, 1);
                }
            }
            return total;
        }
    }

    let total = snapshottedTotal;
    for (const r of unbackfilledRanges) {
        total += await shiftModule.countWorkingDaysForEmployee(client, employeeId, r.startDate, r.endDate);
    }
    return total;
}

/**
 * Saldo cuti tahunan otoritatif untuk satu karyawan (Single Source of Truth):
 * - `totalLeave` & `usedLeave` dibaca dari `employees` (tersinkron transaksi + `LeaveBalanceLedger`)
 * - `pendingAnnualDays` dihitung dari pengajuan `annual` berstatus `pending` (snapshot `workingDays` atau roster efektif)
 * - `remainingLeave = max(0, totalLeave - usedLeave)`
 * - `availableAnnualLeave = max(0, remainingLeave - pendingAnnualDays)`
 * - Izin sakit, izin pribadi, cuti melahirkan, dan cuti ayah TIDAK pernah memotong saldo tahunan.
 */
export async function getEmployeeLeaveBalance(
    employeeId: string,
    prefetchedLeaves?: PrefetchedLeaveRowForBalance[],
    prefetchedEmployee?: { totalLeave: number; usedLeave: number } | null,
): Promise<EmployeeLeaveBalance> {
    let totalLeave: number;
    let usedLeave: number;
    let pendingRanges: Array<{ startDate: string; endDate: string; workingDays?: number | null }>;

    if (Array.isArray(prefetchedLeaves)) {
        const firstEmp = prefetchedEmployee ?? prefetchedLeaves[0]?.employee;
        if (firstEmp && typeof firstEmp.totalLeave === "number" && typeof firstEmp.usedLeave === "number") {
            totalLeave = firstEmp.totalLeave;
            usedLeave = firstEmp.usedLeave;
        } else {
            const employee = await prisma.employee.findUnique({
                where: { employeeId },
                select: { totalLeave: true, usedLeave: true },
            });
            if (!employee) {
                throw new LeaveValidationError("Data karyawan tidak ditemukan.");
            }
            totalLeave = employee.totalLeave;
            usedLeave = employee.usedLeave;
        }
        pendingRanges = prefetchedLeaves
            .filter((l) => isQuotaConsumingLeaveType(l.type) && l.status === "pending")
            .map((l) => ({
                startDate: toCalendarKey(l.startDate),
                endDate: toCalendarKey(l.endDate),
                workingDays: l.workingDays ?? null,
            }));
    } else {
        const employeePromise =
            prefetchedEmployee && typeof prefetchedEmployee.totalLeave === "number" && typeof prefetchedEmployee.usedLeave === "number"
                ? Promise.resolve(prefetchedEmployee)
                : prisma.employee.findUnique({
                    where: { employeeId },
                    select: { totalLeave: true, usedLeave: true },
                });

        const [employee, pendingAnnualRows] = await Promise.all([
            employeePromise,
            prisma.leaveRequest.findMany({
                where: {
                    employeeId,
                    type: "annual",
                    status: "pending",
                },
                select: {
                    startDate: true,
                    endDate: true,
                    workingDays: true,
                },
            }),
        ]);

        if (!employee) {
            throw new LeaveValidationError("Data karyawan tidak ditemukan.");
        }

        totalLeave = employee.totalLeave;
        usedLeave = employee.usedLeave;
        pendingRanges = (pendingAnnualRows ?? []).map((item) => ({
            startDate: toCalendarKey(item.startDate),
            endDate: toCalendarKey(item.endDate),
            workingDays: (item as { workingDays?: number | null }).workingDays ?? null,
        }));
    }

    const pendingAnnualDays = await countWorkingDaysAcrossRanges(employeeId, pendingRanges);
    return buildEmployeeLeaveBalance(totalLeave, usedLeave, pendingAnnualDays);
}

/**
 * Ringkasan lengkap saldo cuti tahunan + statistik izin/cuti non-tahunan (informasional)
 * untuk tampilan Employee 360, Monitoring Atasan, Profil Karyawan, dan Edit Karyawan.
 * Izin non-tahunan dihitung terpisah dan TIDAK mengurangi `remainingLeave`.
 */
export async function getEmployeeLeaveSummary(
    employeeId: string,
    opts?: {
        prefetchedEmployee?: { totalLeave: number; usedLeave: number } | null;
        periodYear?: number;
    },
): Promise<EmployeeLeaveSummary> {
    const targetYear = opts?.periodYear ?? currentLeavePeriodYear();
    const yearStart = toUTCDateKey(`${targetYear}-01-01`);
    const yearEnd = toUTCDateKey(`${targetYear}-12-31`);

    const [balance, nonAnnualRows] = await Promise.all([
        getEmployeeLeaveBalance(employeeId, undefined, opts?.prefetchedEmployee ?? null),
        prisma.leaveRequest.findMany({
            where: {
                employeeId,
                status: "approved",
                type: { not: "annual" },
                startDate: { lte: yearEnd },
                endDate: { gte: yearStart },
            },
            select: {
                type: true,
                startDate: true,
                endDate: true,
                workingDays: true,
            },
        }),
    ]);

    const breakdown: NonAnnualLeaveBreakdown = {
        sick: 0,
        personal: 0,
        maternity: 0,
        paternity: 0,
    };

    const unbackfilledByType: Record<keyof NonAnnualLeaveBreakdown, Array<{ startDate: string; endDate: string; workingDays?: number | null }>> = {
        sick: [],
        personal: [],
        maternity: [],
        paternity: [],
    };

    for (const row of nonAnnualRows ?? []) {
        const key = row.type as keyof NonAnnualLeaveBreakdown;
        if (!(key in breakdown)) continue;

        const snap = (row as { workingDays?: number | null }).workingDays;
        if (typeof snap === "number" && Number.isFinite(snap) && snap >= 0) {
            breakdown[key] += snap;
            continue;
        }

        const startStr = toCalendarKey(row.startDate);
        const endStr = toCalendarKey(row.endDate);
        if (key === "maternity" || key === "paternity") {
            const range = validateLeaveDateRange(startStr, endStr);
            breakdown[key] += range.success ? range.calendarDays : 0;
        } else {
            unbackfilledByType[key].push({ startDate: startStr, endDate: endStr, workingDays: null });
        }
    }

    const nonAnnualKeys = (["sick", "personal"] as const).filter(
        (key) => unbackfilledByType[key].length > 0,
    );
    if (nonAnnualKeys.length > 0) {
        const computedCounts = await Promise.all(
            nonAnnualKeys.map((key) => countWorkingDaysAcrossRanges(employeeId, unbackfilledByType[key])),
        );
        nonAnnualKeys.forEach((key, idx) => {
            breakdown[key] += computedCounts[idx];
        });
    }

    const nonAnnualApprovedDays =
        breakdown.sick + breakdown.personal + breakdown.maternity + breakdown.paternity;

    return {
        ...balance,
        nonAnnualApprovedDays,
        nonAnnualBreakdown: breakdown,
    };
}

/**
 * Batch loader saldo cuti otoritatif untuk daftar karyawan (bebas N+1 query pada tabel HR `/dashboard/leave`).
 * Mendukung `prefetchedQuotas` agar tidak query `employees` lagi bila sudah di-include dari `leaveRequest.findMany`.
 */
export async function getEmployeeLeaveBalancesMap(
    employeeIds: string[],
    prefetchedQuotas?: Map<string, { totalLeave: number; usedLeave: number }>,
): Promise<Map<string, EmployeeLeaveBalance>> {
    const uniqueIds = Array.from(new Set(employeeIds.filter(Boolean)));
    const result = new Map<string, EmployeeLeaveBalance>();
    if (uniqueIds.length === 0) return result;

    const quotas = new Map<string, { totalLeave: number; usedLeave: number }>(prefetchedQuotas ?? []);
    const missingQuotaIds = uniqueIds.filter((id) => !quotas.has(id));

    if (missingQuotaIds.length > 0 && typeof prisma.employee?.findMany === "function") {
        const empRows = await prisma.employee.findMany({
            where: { employeeId: { in: missingQuotaIds } },
            select: { employeeId: true, totalLeave: true, usedLeave: true },
        });
        for (const emp of empRows ?? []) {
            quotas.set(emp.employeeId, { totalLeave: emp.totalLeave, usedLeave: emp.usedLeave });
        }
    }

    const pendingByEmployee = new Map<string, Array<{ startDate: string; endDate: string; workingDays?: number | null }>>();
    if (typeof prisma.leaveRequest?.findMany === "function") {
        const pendingRows = await prisma.leaveRequest.findMany({
            where: {
                employeeId: { in: uniqueIds },
                type: "annual",
                status: "pending",
            },
            select: {
                employeeId: true,
                startDate: true,
                endDate: true,
                workingDays: true,
            },
        });
        for (const row of pendingRows ?? []) {
            if (!row || typeof row.employeeId !== "string") continue;
            const list = pendingByEmployee.get(row.employeeId) ?? [];
            list.push({
                startDate: toCalendarKey(row.startDate),
                endDate: toCalendarKey(row.endDate),
                workingDays: (row as { workingDays?: number | null }).workingDays ?? null,
            });
            pendingByEmployee.set(row.employeeId, list);
        }
    }

    await Promise.all(
        uniqueIds.map(async (empId) => {
            const quota = quotas.get(empId);
            if (!quota) return;
            const pendingRanges = pendingByEmployee.get(empId) ?? [];
            const pendingAnnualDays = await countWorkingDaysAcrossRanges(empId, pendingRanges);
            result.set(empId, buildEmployeeLeaveBalance(quota.totalLeave, quota.usedLeave, pendingAnnualDays));
        }),
    );

    return result;
}

/**
 * Tulis satu baris mutasi saldo ke `leave_balance_ledgers` di dalam transaksi yang sama.
 * Guarded untuk kompatibilitas unit test yang memakai mock Prisma parsial.
 */
export async function recordLeaveBalanceLedger(
    client: PrismaLikeClient,
    input: LeaveBalanceLedgerWriteInput,
): Promise<void> {
    const ledgerDelegate = (client as unknown as {
        leaveBalanceLedger?: { create?: (args: unknown) => Promise<unknown> };
    }).leaveBalanceLedger;

    if (!ledgerDelegate || typeof ledgerDelegate.create !== "function") {
        return;
    }

    await ledgerDelegate.create({
        data: {
            employeeId: input.employeeId,
            leaveRequestId: input.leaveRequestId ?? null,
            entryType: input.entryType,
            periodYear: input.periodYear ?? currentLeavePeriodYear(),
            entitlementBefore: input.entitlementBefore,
            entitlementAfter: input.entitlementAfter,
            usedBefore: input.usedBefore,
            usedAfter: input.usedAfter,
            deltaDays: input.deltaDays,
            note: input.note ?? null,
            actorUserId: input.actorUserId ?? null,
            actorIdentifier: input.actorIdentifier ?? null,
        },
    });
}

export async function getEmployeeLeaveLedger(
    employeeId: string,
    limit = 15,
): Promise<LeaveBalanceLedgerItem[]> {
    const ledgerDelegate = (prisma as unknown as {
        leaveBalanceLedger?: {
            findMany?: (args: unknown) => Promise<Array<{
                id: string;
                employeeId: string;
                leaveRequestId: string | null;
                entryType: string;
                periodYear: number;
                entitlementBefore: number;
                entitlementAfter: number;
                usedBefore: number;
                usedAfter: number;
                deltaDays: number;
                note: string | null;
                actorIdentifier: string | null;
                createdAt: Date | string;
            }>>;
        };
    }).leaveBalanceLedger;

    if (!ledgerDelegate || typeof ledgerDelegate.findMany !== "function") {
        return [];
    }

    const rows = await ledgerDelegate.findMany({
        where: { employeeId },
        orderBy: { createdAt: "desc" },
        take: Math.max(1, Math.min(limit, 100)),
    });

    return (rows ?? []).map((row) => ({
        id: row.id,
        employeeId: row.employeeId,
        leaveRequestId: row.leaveRequestId,
        entryType: row.entryType as LeaveLedgerEntryTypeCode,
        periodYear: row.periodYear,
        entitlementBefore: row.entitlementBefore,
        entitlementAfter: row.entitlementAfter,
        usedBefore: row.usedBefore,
        usedAfter: row.usedAfter,
        deltaDays: row.deltaDays,
        note: row.note,
        actorIdentifier: row.actorIdentifier,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    }));
}
