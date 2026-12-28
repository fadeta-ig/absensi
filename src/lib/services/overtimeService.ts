import { prisma } from "../prisma";
import { OvertimeRequest, OvertimeSource } from "@/types";
import { Prisma } from "@prisma/client";
import { toDateString, toTimeString } from "@/lib/utils";
import { addCalendarDays, isValidCalendarDate, toUTCDateKey, wibDateTimeToDate } from "@/lib/timezone";
import {
    calculateOvertimePay,
    deriveShiftWorkDayContext,
    resolveOvertimeBaseMonthlyWage,
    type OvertimeShiftDayLike,
    type WorkDaySystem,
} from "./overtimeCalcService";
import {
    calculateOvertimeDurationHours,
    OVERTIME_MAX_APPROVE_HOURS,
    OVERTIME_MAX_CREATE_HOURS,
} from "@/lib/constants/overtimeLabels";
import { resolveActiveAssignedManagerId } from "@/lib/services/overtimeRoutingService";
import type { AuditActor } from "@/lib/services/auditService";

// ─── Domain Errors ────────────────────────────────────────────

export class OvertimeValidationError extends Error {
    readonly statusCode = 400;
    readonly code = "OVERTIME_VALIDATION_ERROR";
    constructor(message: string) {
        super(message);
        this.name = "OvertimeValidationError";
    }
}

export class OvertimeForbiddenError extends Error {
    readonly statusCode = 403;
    readonly code = "OVERTIME_FORBIDDEN";
    constructor(message: string) {
        super(message);
        this.name = "OvertimeForbiddenError";
    }
}

export class OvertimeConflictError extends Error {
    readonly statusCode = 409;
    readonly code = "OVERTIME_CONFLICT";
    constructor(message: string) {
        super(message);
        this.name = "OvertimeConflictError";
    }
}

// ─── Types ────────────────────────────────────────────────────

export interface OvertimeDecisionAuthContext {
    mode: "manager" | "hr" | "employee";
    employeeId?: string | null;
    userId?: string | null;
    displayName?: string | null;
}

export type OvertimeRequestWithEmployee = OvertimeRequest & {
    canDecide?: boolean;
    employee?: {
        id?: string;
        name: string;
        employeeId: string;
        department?: string;
        position?: string;
        departmentRel?: { name: string } | null;
        positionRel?: { name: string } | null;
    };
};

export interface CreateEmployeeOvertimeInput {
    employeeId: string;
    date: string;
    startTime: string;
    endTime: string;
    reason: string;
    isHoliday?: boolean;
}

export interface CreateManagerOvertimeInput {
    managerEmployeeId: string;
    employeeIds: string[];
    date: string;
    startTime: string;
    endTime: string;
    reason: string;
    isHoliday?: boolean;
}

export interface UpdateOvertimeInput {
    status?: "pending" | "approved" | "rejected";
    date?: string;
    startTime?: string;
    endTime?: string;
    reason?: string;
    approvedHours?: number;
    isHoliday?: boolean;
    decisionNote?: string | null;
}

export interface BulkOvertimeUpdateOutcome {
    updated: OvertimeRequestWithEmployee[];
    succeededIds: string[];
    failed: Array<{ id: string; error: string }>;
}

export interface OvertimeHrAcknowledgeOutcome {
    acknowledgedCount: number;
    ids: string[];
}

export interface DeletedOvertimeResult {
    deleted: OvertimeRequest;
}

// ─── Internal Helpers ─────────────────────────────────────────

const SHIFT_DAYS_SELECT = {
    dayOfWeek: true,
    startTime: true,
    endTime: true,
    isOff: true,
} as const;

const OVERTIME_STANDARD_INCLUDE = {
    employee: {
        select: {
            id: true,
            name: true,
            employeeId: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
            shift: {
                select: {
                    id: true,
                    name: true,
                    days: { select: SHIFT_DAYS_SELECT },
                },
            },
        },
    },
    assignedManager: {
        select: {
            employeeId: true,
            name: true,
            isActive: true,
        },
    },
} as const;

const OVERTIME_HR_INCLUDE = {
    employee: {
        select: {
            id: true,
            name: true,
            employeeId: true,
            basicSalary: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
            shift: {
                select: {
                    id: true,
                    name: true,
                    days: { select: SHIFT_DAYS_SELECT },
                },
            },
            payrollComponents: {
                select: {
                    amount: true,
                    component: {
                        select: {
                            type: true,
                            isActive: true,
                        },
                    },
                },
            },
        },
    },
    assignedManager: {
        select: {
            employeeId: true,
            name: true,
            isActive: true,
        },
    },
} as const;

type OvertimeRowWithRelations = Prisma.OvertimeRequestGetPayload<{
    include: typeof OVERTIME_STANDARD_INCLUDE;
}>;

type OvertimeRowWithHrRelations = Prisma.OvertimeRequestGetPayload<{
    include: typeof OVERTIME_HR_INCLUDE;
}>;

interface EmployeeWageLike {
    basicSalary?: number | null;
    payrollComponents?: ReadonlyArray<{
        amount: number;
        component?: { type?: string | null; isActive?: boolean | null } | null;
    }> | null;
}

function computeEmployeeMonthlyWageBasis(employee?: EmployeeWageLike | null): number {
    if (!employee) return 0;
    const basicSalary = typeof employee.basicSalary === "number" && Number.isFinite(employee.basicSalary)
        ? employee.basicSalary
        : 0;
    let fixedAllowances = 0;
    if (Array.isArray(employee.payrollComponents)) {
        for (const pc of employee.payrollComponents) {
            if (
                pc &&
                typeof pc.amount === "number" &&
                pc.amount > 0 &&
                pc.component?.type === "earning" &&
                pc.component?.isActive !== false
            ) {
                fixedAllowances += pc.amount;
            }
        }
    }
    return resolveOvertimeBaseMonthlyWage({
        mode: "monthly",
        basicSalary,
        fixedAllowances,
    }).baseMonthlyWage;
}

interface ShiftAssignmentRowLike {
    employeeId: string;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    shift?: { days?: OvertimeShiftDayLike[] | null } | null;
}

async function resolveShiftDaysForOvertimeDate(
    tx: Prisma.TransactionClient | typeof prisma,
    employeeId: string,
    dateStr: string,
    fallbackShiftDays?: readonly OvertimeShiftDayLike[] | null,
    defaultShiftCache?: { loaded: boolean; days: readonly OvertimeShiftDayLike[] | null },
): Promise<readonly OvertimeShiftDayLike[] | null> {
    const shiftAssignmentDelegate = (tx as unknown as {
        shiftAssignment?: {
            findMany?: (args: Record<string, unknown>) => Promise<ShiftAssignmentRowLike[]>;
        };
    }).shiftAssignment;

    if (typeof shiftAssignmentDelegate?.findMany === "function") {
        const keyDate = toUTCDateKey(dateStr);
        const rows = await shiftAssignmentDelegate.findMany({
            where: {
                employeeId,
                effectiveFrom: { lte: keyDate },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: keyDate } }],
            },
            orderBy: { effectiveFrom: "desc" },
            include: { shift: { select: { days: { select: SHIFT_DAYS_SELECT } } } },
        });
        const assignedDays = Array.isArray(rows) ? rows[0]?.shift?.days : null;
        if (assignedDays && assignedDays.length > 0) {
            return assignedDays;
        }
    }

    if (fallbackShiftDays && fallbackShiftDays.length > 0) {
        return fallbackShiftDays;
    }

    const workShiftDelegate = (tx as unknown as {
        workShift?: {
            findFirst?: (args: Record<string, unknown>) => Promise<{ days?: OvertimeShiftDayLike[] | null } | null>;
        };
    }).workShift;

    if (typeof workShiftDelegate?.findFirst === "function") {
        if (defaultShiftCache) {
            if (!defaultShiftCache.loaded) {
                const def = await workShiftDelegate.findFirst({
                    where: { isDefault: true },
                    select: { days: { select: SHIFT_DAYS_SELECT } },
                });
                defaultShiftCache.days = def?.days ?? null;
                defaultShiftCache.loaded = true;
            }
            return defaultShiftCache.days;
        }
        const def = await workShiftDelegate.findFirst({
            where: { isDefault: true },
            select: { days: { select: SHIFT_DAYS_SELECT } },
        });
        return def?.days ?? null;
    }

    return null;
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    return String(value);
}

function toOvertimeRequest(
    row: Prisma.OvertimeRequestGetPayload<Record<string, never>> & {
        assignedManager?: { employeeId: string; name: string; isActive?: boolean } | null;
    },
): OvertimeRequest {
    return {
        id: row.id,
        employeeId: row.employeeId,
        source: (row.source === "manager_assigned" ? "manager_assigned" : "employee_request") as OvertimeSource,
        assignedManagerId: row.assignedManagerId ?? null,
        assignedManager: row.assignedManager
            ? {
                employeeId: row.assignedManager.employeeId,
                name: row.assignedManager.name,
                isActive: row.assignedManager.isActive,
            }
            : null,
        date: toDateString(row.date),
        startTime: toTimeString(row.startTime),
        endTime: toTimeString(row.endTime),
        hours: row.hours,
        approvedHours: row.approvedHours ?? null,
        isHoliday: row.isHoliday,
        overtimePay: row.overtimePay,
        reason: row.reason,
        status: row.status as OvertimeRequest["status"],
        createdByEmployeeId: row.createdByEmployeeId ?? null,
        createdByUserId: row.createdByUserId ?? null,
        createdByNameSnapshot: row.createdByNameSnapshot ?? null,
        decidedByEmployeeId: row.decidedByEmployeeId ?? null,
        decidedByUserId: row.decidedByUserId ?? null,
        decidedByNameSnapshot: row.decidedByNameSnapshot ?? null,
        decidedAt: toIsoOrNull(row.decidedAt),
        decisionNote: row.decisionNote ?? null,
        hrAcknowledgedAt: toIsoOrNull(row.hrAcknowledgedAt),
        hrAcknowledgedByUserId: row.hrAcknowledgedByUserId ?? null,
        hrAcknowledgedByName: row.hrAcknowledgedByName ?? null,
        createdAt: toDateString(row.createdAt),
        updatedAt: toIsoOrNull(row.updatedAt),
    };
}

function toOvertimeWithEmployee(
    row: OvertimeRowWithRelations | OvertimeRowWithHrRelations,
    meta?: {
        workDaySystem?: WorkDaySystem;
        isShortestWorkday?: boolean;
        monthlySalaryBasis?: number;
    },
): OvertimeRequestWithEmployee {
    const base = toOvertimeRequest(row);
    const shiftCtx = meta?.workDaySystem !== undefined
        ? {
            workDaySystem: meta.workDaySystem,
            isShortestWorkday: Boolean(meta.isShortestWorkday),
        }
        : deriveShiftWorkDayContext(
            (row.employee as { shift?: { days?: OvertimeShiftDayLike[] } | null } | null)?.shift?.days,
            base.date,
        );

    return {
        ...base,
        workDaySystem: shiftCtx.workDaySystem,
        isShortestWorkday: shiftCtx.isShortestWorkday,
        ...(meta?.monthlySalaryBasis !== undefined ? { monthlySalaryBasis: meta.monthlySalaryBasis } : {}),
        employee: row.employee
            ? {
                id: row.employee.id,
                name: row.employee.name,
                employeeId: row.employee.employeeId,
                department: row.employee.departmentRel?.name ?? undefined,
                position: row.employee.positionRel?.name ?? undefined,
                departmentRel: row.employee.departmentRel,
                positionRel: row.employee.positionRel,
            }
            : undefined,
    };
}

function buildWibTimestamps(
    dateStr: string,
    startTime: string,
    endTime: string,
): { date: Date; startDateTime: Date; endDateTime: Date; hours: number } {
    if (!isValidCalendarDate(dateStr)) {
        throw new OvertimeValidationError("Format tanggal lembur tidak valid (YYYY-MM-DD).");
    }

    const hours = calculateOvertimeDurationHours(startTime, endTime);
    if (hours <= 0) {
        throw new OvertimeValidationError("Jam selesai harus berbeda dan setelah jam mulai.");
    }
    if (hours > OVERTIME_MAX_CREATE_HOURS) {
        throw new OvertimeValidationError(`Maksimal durasi lembur adalah ${OVERTIME_MAX_CREATE_HOURS} jam per hari.`);
    }

    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    const isOvernight = eh * 60 + em < sh * 60 + sm;
    const endDateStr = isOvernight ? addCalendarDays(dateStr, 1) : dateStr;

    return {
        date: toUTCDateKey(dateStr),
        startDateTime: wibDateTimeToDate(dateStr, startTime),
        endDateTime: wibDateTimeToDate(endDateStr, endTime),
        hours,
    };
}

function computePayFromWageBasis(
    monthlySalary: number,
    hours: number,
    isHoliday: boolean,
    workDaySystem: WorkDaySystem = 5,
    isShortestWorkday = false,
): number {
    if (monthlySalary <= 0 || hours <= 0) return 0;
    return calculateOvertimePay({
        monthlySalary,
        hours,
        isHoliday,
        workDaySystem,
        isShortestWorkday,
    }).totalPay;
}

// ─── Query Functions ──────────────────────────────────────────

async function enrichOvertimeRowsWithShiftAndWage(
    rows: Array<OvertimeRowWithRelations | OvertimeRowWithHrRelations>,
    includeWageBasis: boolean,
): Promise<OvertimeRequestWithEmployee[]> {
    if (rows.length === 0) return [];

    // Batch-resolve ShiftAssignment untuk seluruh karyawan/rentang tanggal (zero N+1)
    const assignmentsByEmployee = new Map<string, ShiftAssignmentRowLike[]>();
    const shiftAssignmentDelegate = (prisma as unknown as {
        shiftAssignment?: {
            findMany?: (args: Record<string, unknown>) => Promise<ShiftAssignmentRowLike[]>;
        };
    }).shiftAssignment;

    if (typeof shiftAssignmentDelegate?.findMany === "function") {
        const employeeIds = Array.from(new Set(rows.map((r) => r.employeeId)));
        let minDate = rows[0].date;
        let maxDate = rows[0].date;
        for (const r of rows) {
            if (r.date < minDate) minDate = r.date;
            if (r.date > maxDate) maxDate = r.date;
        }
        const assignmentRows = await shiftAssignmentDelegate.findMany({
            where: {
                employeeId: { in: employeeIds },
                effectiveFrom: { lte: maxDate },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: minDate } }],
            },
            orderBy: { effectiveFrom: "desc" },
            include: { shift: { select: { days: { select: SHIFT_DAYS_SELECT } } } },
        });
        if (Array.isArray(assignmentRows)) {
            for (const a of assignmentRows) {
                const list = assignmentsByEmployee.get(a.employeeId) ?? [];
                list.push(a);
                assignmentsByEmployee.set(a.employeeId, list);
            }
        }
    }

    let defaultShiftDays: readonly OvertimeShiftDayLike[] | null | undefined;
    const workShiftDelegate = (prisma as unknown as {
        workShift?: {
            findFirst?: (args: Record<string, unknown>) => Promise<{ days?: OvertimeShiftDayLike[] | null } | null>;
        };
    }).workShift;

    const results: OvertimeRequestWithEmployee[] = [];
    for (const row of rows) {
        const dateStr = toDateString(row.date);
        const keyDate = toUTCDateKey(dateStr);
        const empAssignments = assignmentsByEmployee.get(row.employeeId) ?? [];
        const covering = empAssignments.find(
            (a) => a.effectiveFrom <= keyDate && (!a.effectiveTo || keyDate < a.effectiveTo),
        );

        let effectiveDays: readonly OvertimeShiftDayLike[] | null | undefined =
            covering?.shift?.days && covering.shift.days.length > 0
                ? covering.shift.days
                : (row.employee as { shift?: { days?: OvertimeShiftDayLike[] } | null } | null)?.shift?.days;

        if ((!effectiveDays || effectiveDays.length === 0) && typeof workShiftDelegate?.findFirst === "function") {
            if (defaultShiftDays === undefined) {
                const def = await workShiftDelegate.findFirst({
                    where: { isDefault: true },
                    select: { days: { select: SHIFT_DAYS_SELECT } },
                });
                defaultShiftDays = def?.days ?? null;
            }
            effectiveDays = defaultShiftDays;
        }

        const shiftCtx = deriveShiftWorkDayContext(effectiveDays, dateStr);
        const monthlySalaryBasis = includeWageBasis
            ? computeEmployeeMonthlyWageBasis(row.employee as EmployeeWageLike | null)
            : undefined;

        results.push(
            toOvertimeWithEmployee(row, {
                workDaySystem: shiftCtx.workDaySystem,
                isShortestWorkday: shiftCtx.isShortestWorkday,
                monthlySalaryBasis,
            }),
        );
    }

    return results;
}

export async function getOvertimeRequests(
    employeeId?: string,
    options?: { includeWageBasis?: boolean },
): Promise<OvertimeRequestWithEmployee[]> {
    const includeWageBasis = Boolean(options?.includeWageBasis);
    const rows = await prisma.overtimeRequest.findMany({
        where: employeeId ? { employeeId } : undefined,
        include: includeWageBasis ? OVERTIME_HR_INCLUDE : OVERTIME_STANDARD_INCLUDE,
        orderBy: { createdAt: "desc" },
    });
    return enrichOvertimeRowsWithShiftAndWage(rows, includeWageBasis);
}

export async function getOvertimeRequestById(id: string): Promise<OvertimeRequest | undefined> {
    const row = await prisma.overtimeRequest.findUnique({
        where: { id },
        include: {
            assignedManager: {
                select: { employeeId: true, name: true, isActive: true },
            },
        },
    });
    if (!row) return undefined;
    return toOvertimeRequest(row);
}

/**
 * Mengambil seluruh data lembur tim yang berada di bawah atasan langsung ini
 * (baik Perintah Lembur yang dibuat atasan maupun Pengajuan Mandiri bawahan).
 */
export async function getManagerOvertimeRequests(
    managerEmployeeId: string,
    targetEmployeeId?: string,
): Promise<OvertimeRequestWithEmployee[]> {
    if (!managerEmployeeId) return [];
    if (targetEmployeeId && targetEmployeeId === managerEmployeeId) return [];

    const rows = await prisma.overtimeRequest.findMany({
        where: {
            assignedManagerId: managerEmployeeId,
            employeeId: targetEmployeeId ? targetEmployeeId : { not: managerEmployeeId },
        },
        include: OVERTIME_STANDARD_INCLUDE,
        orderBy: { createdAt: "desc" },
    });

    const enriched = await enrichOvertimeRowsWithShiftAndWage(rows, false);
    return enriched.map((row) => ({
        ...row,
        canDecide:
            row.status === "pending" &&
            row.assignedManagerId === managerEmployeeId &&
            row.employeeId !== managerEmployeeId,
    }));
}

export async function getManagerPendingOvertimeBreakdown(
    managerEmployeeId: string,
): Promise<{ pendingCount: number; pendingByEmployeeId: Record<string, number> }> {
    if (!managerEmployeeId) {
        return { pendingCount: 0, pendingByEmployeeId: {} };
    }

    const rows = await prisma.overtimeRequest.findMany({
        where: {
            assignedManagerId: managerEmployeeId,
            employeeId: { not: managerEmployeeId },
            status: "pending",
        },
        select: { employeeId: true },
    });

    const pendingByEmployeeId: Record<string, number> = {};
    for (const row of rows) {
        pendingByEmployeeId[row.employeeId] = (pendingByEmployeeId[row.employeeId] ?? 0) + 1;
    }

    return {
        pendingCount: rows.length,
        pendingByEmployeeId,
    };
}

// ─── Mutation Functions ───────────────────────────────────────

/**
 * Flow 2 & Flow 3 — Pengajuan Lembur Mandiri oleh Karyawan:
 * - Bila karyawan punya atasan langsung aktif (`employees.manager_id`), `assignedManagerId` terisi
 *   dan menunggu ACC/Tolak atasan -> HR Mengetahui.
 * - Bila karyawan tidak punya atasan aktif (`assignedManagerId = null`), langsung fallback ke HR Approval.
 */
export async function createOvertimeRequest(
    input: CreateEmployeeOvertimeInput,
    actor?: AuditActor,
): Promise<OvertimeRequestWithEmployee> {
    const { date, startDateTime, endDateTime, hours } = buildWibTimestamps(
        input.date,
        input.startTime,
        input.endTime,
    );
    const isHoliday = Boolean(input.isHoliday);

    const runCreate = async (tx: Prisma.TransactionClient | typeof prisma): Promise<OvertimeRequestWithEmployee> => {
        const employee = await tx.employee.findUnique({
            where: { employeeId: input.employeeId },
            select: {
                basicSalary: true,
                name: true,
                isActive: true,
                shift: { select: { days: { select: SHIFT_DAYS_SELECT } } },
                payrollComponents: {
                    select: {
                        amount: true,
                        component: { select: { type: true, isActive: true } },
                    },
                },
            },
        });
        if (!employee || !employee.isActive) {
            throw new OvertimeForbiddenError("Data karyawan tidak aktif atau tidak ditemukan.");
        }

        const assignedManagerId = await resolveActiveAssignedManagerId(tx, input.employeeId);
        const shiftDays = await resolveShiftDaysForOvertimeDate(
            tx,
            input.employeeId,
            input.date,
            employee.shift?.days,
        );
        const { workDaySystem, isShortestWorkday } = deriveShiftWorkDayContext(shiftDays, input.date);
        const wageBasis = computeEmployeeMonthlyWageBasis(employee);
        const overtimePay = computePayFromWageBasis(
            wageBasis,
            hours,
            isHoliday,
            workDaySystem,
            isShortestWorkday,
        );

        const row = await tx.overtimeRequest.create({
            data: {
                employeeId: input.employeeId,
                source: "employee_request",
                assignedManagerId,
                date,
                startTime: startDateTime,
                endTime: endDateTime,
                hours,
                isHoliday,
                overtimePay,
                reason: input.reason.trim(),
                status: "pending",
                createdByEmployeeId: input.employeeId,
                createdByUserId: actor?.userId ?? null,
                createdByNameSnapshot: actor?.name ?? employee.name,
            },
            include: OVERTIME_STANDARD_INCLUDE,
        });

        return toOvertimeWithEmployee(row);
    };

    return typeof prisma.$transaction === "function"
        ? prisma.$transaction((tx) => runCreate(tx))
        : runCreate(prisma);
}

/**
 * Flow 1 (Default) — Perintah Lembur oleh Atasan untuk 1 atau banyak bawahan langsung sekaligus:
 * - Hanya berlaku untuk bawahan langsung yang aktif (`managerId === managerEmployeeId`, non-self).
 * - Langsung berstatus `approved` dengan `approvedHours = hours`, `overtimePay` dihitung PP 35/2021,
 *   `source = "manager_assigned"`, dan `hrAcknowledgedAt = null` (masuk antrean HR Mengetahui).
 */
export async function createManagerAssignedOvertimes(
    input: CreateManagerOvertimeInput,
    actor: AuditActor,
): Promise<{ created: OvertimeRequestWithEmployee[]; count: number }> {
    const uniqueEmployeeIds = Array.from(
        new Set(input.employeeIds.map((id) => id.trim()).filter(Boolean)),
    );
    if (uniqueEmployeeIds.length === 0) {
        throw new OvertimeValidationError("Pilih minimal 1 bawahan langsung.");
    }
    if (uniqueEmployeeIds.length > 50) {
        throw new OvertimeValidationError("Maksimal 50 bawahan dalam satu perintah lembur.");
    }
    if (uniqueEmployeeIds.includes(input.managerEmployeeId)) {
        throw new OvertimeForbiddenError("Anda tidak dapat membuat perintah lembur untuk diri sendiri.");
    }

    const { date, startDateTime, endDateTime, hours } = buildWibTimestamps(
        input.date,
        input.startTime,
        input.endTime,
    );
    const isHoliday = Boolean(input.isHoliday);
    const cleanReason = input.reason.trim();
    const managerName = actor.name || actor.identifier;

    const runBatch = async (tx: Prisma.TransactionClient | typeof prisma) => {
        const targets = await tx.employee.findMany({
            where: { employeeId: { in: uniqueEmployeeIds } },
            select: {
                employeeId: true,
                name: true,
                isActive: true,
                managerId: true,
                basicSalary: true,
                shift: { select: { days: { select: SHIFT_DAYS_SELECT } } },
                payrollComponents: {
                    select: {
                        amount: true,
                        component: { select: { type: true, isActive: true } },
                    },
                },
            },
        });

        if (targets.length !== uniqueEmployeeIds.length) {
            throw new OvertimeValidationError("Salah satu bawahan yang dipilih tidak ditemukan.");
        }

        const targetMap = new Map(targets.map((emp) => [emp.employeeId, emp]));
        for (const targetId of uniqueEmployeeIds) {
            const emp = targetMap.get(targetId);
            if (!emp || !emp.isActive || emp.managerId !== input.managerEmployeeId) {
                throw new OvertimeForbiddenError(
                    "Anda hanya dapat membuat perintah lembur untuk bawahan langsung yang aktif.",
                );
            }
        }

        const now = new Date();
        const defaultShiftCache = { loaded: false, days: null as readonly OvertimeShiftDayLike[] | null };
        const created: OvertimeRequestWithEmployee[] = [];

        for (const targetId of uniqueEmployeeIds) {
            const emp = targetMap.get(targetId)!;
            const shiftDays = await resolveShiftDaysForOvertimeDate(
                tx,
                emp.employeeId,
                input.date,
                emp.shift?.days,
                defaultShiftCache,
            );
            const { workDaySystem, isShortestWorkday } = deriveShiftWorkDayContext(shiftDays, input.date);
            const wageBasis = computeEmployeeMonthlyWageBasis(emp);
            const overtimePay = computePayFromWageBasis(
                wageBasis,
                hours,
                isHoliday,
                workDaySystem,
                isShortestWorkday,
            );
            const row = await tx.overtimeRequest.create({
                data: {
                    employeeId: emp.employeeId,
                    source: "manager_assigned",
                    assignedManagerId: input.managerEmployeeId,
                    date,
                    startTime: startDateTime,
                    endTime: endDateTime,
                    hours,
                    approvedHours: hours,
                    isHoliday,
                    overtimePay,
                    reason: cleanReason,
                    status: "approved",
                    createdByEmployeeId: input.managerEmployeeId,
                    createdByUserId: actor.userId ?? null,
                    createdByNameSnapshot: managerName,
                    decidedByEmployeeId: input.managerEmployeeId,
                    decidedByUserId: actor.userId ?? null,
                    decidedByNameSnapshot: managerName,
                    decidedAt: now,
                    hrAcknowledgedAt: null,
                },
                include: OVERTIME_STANDARD_INCLUDE,
            });
            created.push(toOvertimeWithEmployee(row));
        }

        return { created, count: created.length };
    };

    return typeof prisma.$transaction === "function"
        ? prisma.$transaction((tx) => runBatch(tx))
        : runBatch(prisma);
}

/**
 * Memperbarui atau memutuskan pengajuan lembur secara transaksional dengan CAS (`updateMany`):
 * - `mode: "manager"`: hanya atasan langsung terkait pada pengajuan `pending` milik bawahan (non-self).
 * - `mode: "hr"`: hanya untuk pengajuan tanpa atasan (`assignedManagerId === null`, Flow 3 fallback);
 *   pengajuan yang memiliki atasan ditolak 403 agar HR memakai `acknowledgeOvertimeRequestsByHr`.
 * - `mode: "employee"`: hanya pengeditan field pengajuan mandiri milik sendiri yang masih `pending`.
 */
export async function updateOvertimeRequest(
    id: string,
    data: UpdateOvertimeInput,
    actor?: AuditActor,
    authContext?: OvertimeDecisionAuthContext,
): Promise<OvertimeRequestWithEmployee | null> {
    const runUpdate = async (
        tx: Prisma.TransactionClient | typeof prisma,
    ): Promise<OvertimeRequestWithEmployee | null> => {
        const existing = await tx.overtimeRequest.findUnique({
            where: { id },
            include: {
                employee: {
                    select: {
                        id: true,
                        name: true,
                        employeeId: true,
                        basicSalary: true,
                        departmentRel: { select: { name: true } },
                        positionRel: { select: { name: true } },
                        shift: { select: { days: { select: SHIFT_DAYS_SELECT } } },
                        payrollComponents: {
                            select: {
                                amount: true,
                                component: { select: { type: true, isActive: true } },
                            },
                        },
                    },
                },
                assignedManager: {
                    select: { employeeId: true, name: true, isActive: true },
                },
            },
        });

        if (!existing) return null;

        const assignedMgrId = existing.assignedManagerId ?? null;

        if (authContext) {
            if (authContext.mode === "manager") {
                if (!authContext.employeeId) {
                    throw new OvertimeForbiddenError("Akun Anda tidak terhubung dengan data karyawan.");
                }
                if (existing.employeeId === authContext.employeeId) {
                    throw new OvertimeForbiddenError("Anda tidak dapat menyetujui atau menolak pengajuan lembur milik sendiri.");
                }
                if (!assignedMgrId || assignedMgrId !== authContext.employeeId) {
                    throw new OvertimeForbiddenError("Pengajuan lembur ini bukan berada di bawah persetujuan Anda.");
                }
                if (existing.status !== "pending") {
                    throw new OvertimeConflictError("Pengajuan lembur ini sudah diproses sebelumnya.");
                }
                if (data.status !== "approved" && data.status !== "rejected") {
                    throw new OvertimeValidationError("Pilih keputusan Setujui atau Tolak untuk pengajuan lembur ini.");
                }
            } else if (authContext.mode === "hr") {
                if (assignedMgrId !== null) {
                    throw new OvertimeForbiddenError(
                        "Pengajuan lembur ini menjadi wewenang atasan langsung karyawan. Admin HR hanya dapat melihat dan menandai diketahui.",
                    );
                }
            } else if (authContext.mode === "employee") {
                if (!authContext.employeeId || existing.employeeId !== authContext.employeeId) {
                    throw new OvertimeForbiddenError("Anda tidak dapat mengubah pengajuan lembur milik karyawan lain.");
                }
                if (existing.source === "manager_assigned" || existing.status !== "pending") {
                    throw new OvertimeValidationError(
                        "Tidak dapat mengubah lembur yang sudah diproses atau berasal dari perintah atasan.",
                    );
                }
            }
        }

        if (
            data.approvedHours !== undefined &&
            (!Number.isFinite(data.approvedHours) ||
                data.approvedHours < 0.1 ||
                data.approvedHours > OVERTIME_MAX_APPROVE_HOURS)
        ) {
            throw new OvertimeValidationError(
                `Jam disetujui harus antara 0,1 sampai ${OVERTIME_MAX_APPROVE_HOURS} jam.`,
            );
        }

        const isEmployeeSelfEdit = authContext?.mode === "employee";
        const effectiveDateStr = data.date ?? toDateString(existing.date);
        const effectiveStartStr = data.startTime ?? toTimeString(existing.startTime);
        const effectiveEndStr = data.endTime ?? toTimeString(existing.endTime);
        const isScheduleChanged =
            data.date !== undefined || data.startTime !== undefined || data.endTime !== undefined;

        let nextSchedule: { date: Date; startDateTime: Date; endDateTime: Date; hours: number } | null = null;
        if (isScheduleChanged) {
            nextSchedule = buildWibTimestamps(effectiveDateStr, effectiveStartStr, effectiveEndStr);
        }

        const nextStatus = isEmployeeSelfEdit ? undefined : data.status;
        const isDecisionTransition = nextStatus === "approved" || nextStatus === "rejected";
        const nextIsHoliday = data.isHoliday ?? existing.isHoliday;
        const baseHours = nextSchedule?.hours ?? existing.hours;

        let nextApprovedHours: number | null | undefined;
        let nextOvertimePay: number | undefined;

        const needsPayRecalc =
            nextStatus === "approved" ||
            (nextStatus !== "rejected" && (isScheduleChanged || data.isHoliday !== undefined));

        let resolvedWorkDaySystem: WorkDaySystem = 5;
        let resolvedIsShortestWorkday = false;
        if (needsPayRecalc) {
            const shiftDays = await resolveShiftDaysForOvertimeDate(
                tx,
                existing.employeeId,
                effectiveDateStr,
                existing.employee.shift?.days,
            );
            const ctx = deriveShiftWorkDayContext(shiftDays, effectiveDateStr);
            resolvedWorkDaySystem = ctx.workDaySystem;
            resolvedIsShortestWorkday = ctx.isShortestWorkday;
        }
        const existingWageBasis = computeEmployeeMonthlyWageBasis(existing.employee);

        if (nextStatus === "approved") {
            const approvedHrs = data.approvedHours ?? existing.approvedHours ?? baseHours;
            nextApprovedHours = approvedHrs;
            nextOvertimePay = computePayFromWageBasis(
                existingWageBasis,
                approvedHrs,
                nextIsHoliday,
                resolvedWorkDaySystem,
                resolvedIsShortestWorkday,
            );
        } else if (nextStatus === "rejected") {
            nextApprovedHours = null;
            nextOvertimePay = 0;
        } else if (isScheduleChanged || data.isHoliday !== undefined) {
            const estimateHours = existing.status === "approved"
                ? (existing.approvedHours ?? baseHours)
                : baseHours;
            nextOvertimePay = computePayFromWageBasis(
                existingWageBasis,
                estimateHours,
                nextIsHoliday,
                resolvedWorkDaySystem,
                resolvedIsShortestWorkday,
            );
        }

        const decidedAtNow = isDecisionTransition ? new Date() : undefined;
        const decidedByName = authContext?.displayName ?? actor?.name ?? actor?.identifier ?? null;
        const autoHrAck = isDecisionTransition && authContext?.mode === "hr";
        const isRevertingToPending = nextStatus === "pending" && existing.status !== "pending";

        const updatePayload: Prisma.OvertimeRequestUncheckedUpdateManyInput = {
            ...(nextSchedule && {
                date: nextSchedule.date,
                startTime: nextSchedule.startDateTime,
                endTime: nextSchedule.endDateTime,
                hours: nextSchedule.hours,
            }),
            ...(data.reason !== undefined && { reason: data.reason.trim() }),
            ...(data.isHoliday !== undefined && { isHoliday: data.isHoliday }),
            ...(nextStatus !== undefined && { status: nextStatus }),
            ...(nextApprovedHours !== undefined && { approvedHours: nextApprovedHours }),
            ...(nextOvertimePay !== undefined && { overtimePay: nextOvertimePay }),
            ...(!isEmployeeSelfEdit && data.decisionNote !== undefined && {
                decisionNote: data.decisionNote?.trim() || null,
            }),
            ...(isDecisionTransition && {
                decidedByEmployeeId: authContext?.employeeId ?? null,
                decidedByUserId: actor?.userId ?? authContext?.userId ?? null,
                decidedByNameSnapshot: decidedByName,
                decidedAt: decidedAtNow,
            }),
            ...(autoHrAck && {
                hrAcknowledgedAt: decidedAtNow,
                hrAcknowledgedByUserId: actor?.userId ?? authContext?.userId ?? null,
                hrAcknowledgedByName: decidedByName,
            }),
            ...(isRevertingToPending && {
                approvedHours: null,
                decidedByEmployeeId: null,
                decidedByUserId: null,
                decidedByNameSnapshot: null,
                decidedAt: null,
                hrAcknowledgedAt: null,
                hrAcknowledgedByUserId: null,
                hrAcknowledgedByName: null,
            }),
        };

        const overtimeDelegate = tx.overtimeRequest as typeof tx.overtimeRequest & {
            updateMany?: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
        };

        if (typeof overtimeDelegate.updateMany === "function") {
            const casRes = await overtimeDelegate.updateMany({
                where: {
                    id,
                    status: existing.status,
                    ...(authContext && authContext.mode !== "employee"
                        ? { assignedManagerId: assignedMgrId }
                        : {}),
                },
                data: updatePayload as Record<string, unknown>,
            });
            if (casRes.count === 0) {
                throw new OvertimeConflictError(
                    "Status atau peninjau pengajuan lembur baru saja berubah. Muat ulang data dan coba lagi.",
                );
            }
            const refreshed = await tx.overtimeRequest.findUnique({
                where: { id },
                include: OVERTIME_STANDARD_INCLUDE,
            });
            return refreshed ? toOvertimeWithEmployee(refreshed) : null;
        }

        const updatedRow = await tx.overtimeRequest.update({
            where: { id },
            data: updatePayload,
            include: OVERTIME_STANDARD_INCLUDE,
        });
        return toOvertimeWithEmployee(updatedRow);
    };

    return typeof prisma.$transaction === "function"
        ? prisma.$transaction((tx) => runUpdate(tx))
        : runUpdate(prisma);
}

/**
 * Memproses persetujuan / penolakan lembur massal dalam satu permintaan server
 * (dipakai bersama oleh portal Atasan dan portal HR).
 */
export async function updateOvertimeRequestsBulk(
    ids: string[],
    status: "approved" | "rejected",
    actor?: AuditActor,
    authContext?: OvertimeDecisionAuthContext,
    decisionNote?: string | null,
): Promise<BulkOvertimeUpdateOutcome> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    const updated: OvertimeRequestWithEmployee[] = [];
    const succeededIds: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const id of uniqueIds) {
        try {
            const row = await updateOvertimeRequest(
                id,
                {
                    status,
                    ...(decisionNote !== undefined ? { decisionNote } : {}),
                },
                actor,
                authContext,
            );
            if (!row) {
                failed.push({ id, error: "Pengajuan lembur tidak ditemukan." });
                continue;
            }
            updated.push(row);
            succeededIds.push(id);
        } catch (err) {
            failed.push({
                id,
                error: err instanceof Error ? err.message : "Gagal memperbarui status lembur.",
            });
        }
    }

    return { updated, succeededIds, failed };
}

/**
 * Menandai lembur yang sudah dibuat/diputuskan atasan sebagai "Diketahui HR".
 * Idempoten: baris yang masih `pending` atau sudah ditandai diketahui otomatis dilewati.
 */
export async function acknowledgeOvertimeRequestsByHr(
    ids: string[],
    actor: AuditActor,
): Promise<OvertimeHrAcknowledgeOutcome> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) {
        return { acknowledgedCount: 0, ids: [] };
    }

    const now = new Date();
    let eligibleIds = uniqueIds;
    if (typeof prisma.overtimeRequest?.findMany === "function") {
        const eligibleRows = await prisma.overtimeRequest.findMany({
            where: {
                id: { in: uniqueIds },
                status: { in: ["approved", "rejected"] },
                hrAcknowledgedAt: null,
            },
            select: { id: true },
        });
        if (Array.isArray(eligibleRows)) {
            eligibleIds = eligibleRows.map((row) => row.id);
        }
    }

    if (eligibleIds.length === 0) {
        return { acknowledgedCount: 0, ids: [] };
    }

    const res = await prisma.overtimeRequest.updateMany({
        where: {
            id: { in: eligibleIds },
            status: { in: ["approved", "rejected"] },
            hrAcknowledgedAt: null,
        },
        data: {
            hrAcknowledgedAt: now,
            hrAcknowledgedByUserId: actor.userId ?? null,
            hrAcknowledgedByName: actor.name ?? actor.identifier,
        },
    });

    return {
        acknowledgedCount: res.count,
        ids: res.count > 0 ? eligibleIds : [],
    };
}

/**
 * Menghapus pengajuan lembur secara atomik:
 * - HR (`mode: "hr"` atau tanpa authContext): dapat menghapus baris pada status apa pun.
 * - Karyawan (`mode: "employee"`): hanya boleh membatalkan pengajuan mandiri milik sendiri yang masih `pending`.
 */
export async function deleteOvertimeRequest(
    id: string,
    authContext?: OvertimeDecisionAuthContext,
): Promise<DeletedOvertimeResult | null> {
    const existing = await prisma.overtimeRequest.findUnique({
        where: { id },
        include: {
            assignedManager: {
                select: { employeeId: true, name: true, isActive: true },
            },
        },
    });
    if (!existing) return null;

    if (authContext?.mode === "employee") {
        if (!authContext.employeeId || existing.employeeId !== authContext.employeeId) {
            throw new OvertimeForbiddenError("Anda tidak dapat menghapus pengajuan lembur milik karyawan lain.");
        }
        if (existing.source === "manager_assigned" || existing.status !== "pending") {
            throw new OvertimeValidationError(
                "Hanya pengajuan lembur mandiri yang masih menunggu yang dapat dibatalkan.",
            );
        }
    }

    const deletedBatch = await prisma.overtimeRequest.deleteMany({
        where: { id: existing.id, status: existing.status },
    });
    if (deletedBatch.count === 0) {
        const stillExists = await prisma.overtimeRequest.findUnique({
            where: { id: existing.id },
            select: { id: true },
        });
        if (!stillExists) return null;
        throw new OvertimeConflictError("Status pengajuan lembur baru saja berubah. Muat ulang data dan coba lagi.");
    }

    return { deleted: toOvertimeRequest(existing) };
}
