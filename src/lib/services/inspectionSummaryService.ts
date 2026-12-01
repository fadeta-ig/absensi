import type { EquipmentCompany } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { SessionPayload } from "@/lib/auth";
import { OUTSOURCE_MODULE_DEFINITIONS } from "@/lib/permissions";
import { toWIBDateString } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import { getCleaningWeeklyOffDays } from "@/lib/services/appSettingsService";
import { isWibDateInWeeklyOffDays } from "@/lib/services/cleaningParafService";
import {
    getUnavailableCandidates,
    isWig002,
    monthWibDateRange,
    requireWig002OrTopViewer as requireCleaningReadAccess,
} from "@/lib/services/cleaningService";
import { isEquipmentMasterAdmin } from "@/lib/services/equipmentAuth";
import {
    getUnitCompanies,
    requireWig002OrTopViewer as requireEquipmentReadAccess,
} from "@/lib/services/equipmentService";
import {
    buildOutsourceAccountWhere,
    extractModulesFromRoles,
    isWig002Session,
} from "@/lib/services/outsourceUserService";

export class InspectionSummaryError extends Error {
    constructor(
        message: string,
        public statusCode: number = 400
    ) {
        super(message);
        this.name = "InspectionSummaryError";
    }
}

export interface CleaningPendingRoomSample {
    roomId: string;
    roomName: string;
    hasChecklist: boolean;
    completedItems: number;
    decidableItems: number;
    percent: number;
}

export interface CleaningSummarySection {
    isFreeDay: boolean;
    freeDayReason: string | null;
    totalActiveRooms: number;
    totalTemplates: number;
    activeAssignmentsCount: number;
    todayCompletedRooms: number;
    todayPendingRooms: number;
    todayCompletionPercent: number;
    todayParafCompleted: number;
    todayParafExpected: number;
    todayPendingRoomSamples: CleaningPendingRoomSample[];
    monthlyApprovals: {
        monthWib: string;
        totalRooms: number;
        opened: number;
        unopened: number;
        complete: number;
        partial: number;
        waiting: number;
    };
    unavailableCandidatesCount: number;
}

export interface EquipmentPendingInspectionSample {
    id: string;
    unitId: string;
    unitName: string;
    company: EquipmentCompany | null;
    isSharedBoth: boolean;
    companies: EquipmentCompany[];
    status: "OPEN" | "SUBMITTED" | "DONE";
    starterName: string;
    createdAt: string;
    submittedAt: string | null;
    checkedAt: string | null;
}

export interface EquipmentSummarySection {
    totalActiveUnits: number;
    totalTemplates: number;
    totalProducts: number;
    activeAssignmentsCount: number;
    activeStatusCounts: {
        open: number;
        submitted: number;
        done: number;
        approvedToday: number;
        pendingActionTotal: number;
    };
    monthApprovedCount: number;
    pendingInspections: EquipmentPendingInspectionSample[];
}

export interface OutsourceSummarySection {
    totalAccounts: number;
    activeAccounts: number;
    inactiveAccounts: number;
    cleaningOnlyCount: number;
    equipmentOnlyCount: number;
    bothModulesCount: number;
    noModuleCount: number;
}

export interface GaInspectionSummaryData {
    todayWib: string;
    monthWib: string;
    capabilities: {
        canViewCleaning: boolean;
        canManageCleaning: boolean;
        canViewEquipment: boolean;
        canManageEquipment: boolean;
        canManageOutsource: boolean;
    };
    cleaning: CleaningSummarySection | null;
    equipment: EquipmentSummarySection | null;
    outsource: OutsourceSummarySection | null;
}

const CLEANING_MODULE_KEYS = new Set(
    OUTSOURCE_MODULE_DEFINITIONS.filter((m) => m.group === "cleaning").map((m) => m.key)
);
const EQUIPMENT_MODULE_KEYS = new Set(
    OUTSOURCE_MODULE_DEFINITIONS.filter((m) => m.group === "equipment").map((m) => m.key)
);

/** Evaluates a room's daily checklist completion state using canonical cleaning rules. */
export function evaluateCleaningChecklistProgress(
    items: ReadonlyArray<{ isActive: boolean; isComplete: boolean; isUnavailable?: boolean | null }>
): { isComplete: boolean; completedItems: number; decidableItems: number; percent: number } {
    const activeItems = items.filter((item) => item.isActive);
    if (activeItems.length === 0) {
        return { isComplete: false, completedItems: 0, decidableItems: 0, percent: 0 };
    }

    const unavailableCount = activeItems.filter((item) => item.isUnavailable === true).length;
    const decidableItems = activeItems.length - unavailableCount;
    const completedItems = activeItems.filter((item) => item.isComplete && item.isUnavailable !== true).length;
    const isComplete = activeItems.every((item) => item.isComplete || item.isUnavailable === true);
    const percent =
        decidableItems === 0 ? 100 : Math.round((completedItems / decidableItems) * 100);

    return { isComplete, completedItems, decidableItems, percent };
}

/** Summarizes outsource account coverage across Cleaning vs Equipment modules. */
export function summarizeOutsourceCoverage(
    accounts: ReadonlyArray<{
        isActive: boolean;
        roleCodes: readonly string[];
    }>
): OutsourceSummarySection {
    let activeAccounts = 0;
    let inactiveAccounts = 0;
    let cleaningOnlyCount = 0;
    let equipmentOnlyCount = 0;
    let bothModulesCount = 0;
    let noModuleCount = 0;

    for (const acc of accounts) {
        if (!acc.isActive) {
            inactiveAccounts += 1;
            continue;
        }
        activeAccounts += 1;
        const modules = extractModulesFromRoles(acc.roleCodes);
        const hasCleaning = modules.some((m) => CLEANING_MODULE_KEYS.has(m));
        const hasEquipment = modules.some((m) => EQUIPMENT_MODULE_KEYS.has(m));
        if (hasCleaning && hasEquipment) {
            bothModulesCount += 1;
        } else if (hasCleaning) {
            cleaningOnlyCount += 1;
        } else if (hasEquipment) {
            equipmentOnlyCount += 1;
        } else {
            noModuleCount += 1;
        }
    }

    return {
        totalAccounts: accounts.length,
        activeAccounts,
        inactiveAccounts,
        cleaningOnlyCount,
        equipmentOnlyCount,
        bothModulesCount,
        noModuleCount,
    };
}

async function fetchCleaningSummary(
    session: SessionPayload,
    todayWib: string,
    monthWib: string
): Promise<CleaningSummarySection> {
    const [
        activeRooms,
        totalTemplates,
        activeAssignmentsCount,
        todayChecklists,
        todayParafCompleted,
        monthlyApprovals,
        holidayToday,
        weeklyOffDays,
        unavailableCandidates,
    ] = await Promise.all([
        prisma.cleaningRoom.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: { id: true, name: true },
        }),
        prisma.cleaningTemplate.count({ where: { isActive: true } }),
        prisma.cleaningWorkerAssignment.count({
            where: {
                startsOnWibDate: { lte: todayWib },
                OR: [{ endsOnWibDate: null }, { endsOnWibDate: { gt: todayWib } }],
            },
        }),
        prisma.cleaningDailyChecklist.findMany({
            where: { wibDate: todayWib, room: { isActive: true } },
            select: {
                roomId: true,
                items: { select: { isActive: true, isComplete: true, isUnavailable: true } },
            },
        }),
        prisma.cleaningDailyParaf.count({
            where: { wibDate: todayWib, room: { isActive: true } },
        }),
        prisma.cleaningMonthlyApproval.findMany({
            where: { monthWib, room: { isActive: true } },
            select: {
                roomId: true,
                signatures: { where: { status: "SIGNED" }, select: { role: true } },
            },
        }),
        prisma.cleaningHoliday.findFirst({
            where: { wibDate: todayWib },
            select: { description: true },
        }),
        getCleaningWeeklyOffDays().catch(() => [0, 6]),
        getUnavailableCandidates(session, monthWib).catch(() => ({
            month: monthWib,
            minDays: 5,
            candidates: [],
        })),
    ]);

    const isWeeklyOff = isWibDateInWeeklyOffDays(todayWib, weeklyOffDays);
    const isFreeDay = Boolean(holidayToday) || isWeeklyOff;
    const freeDayReason = holidayToday?.description
        ? holidayToday.description
        : isWeeklyOff
            ? "Hari libur mingguan"
            : null;

    const checklistByRoom = new Map(todayChecklists.map((cl) => [cl.roomId, cl.items]));
    let todayCompletedRooms = 0;
    const pendingRooms: CleaningPendingRoomSample[] = [];

    for (const room of activeRooms) {
        const items = checklistByRoom.get(room.id);
        if (!items) {
            pendingRooms.push({
                roomId: room.id,
                roomName: room.name,
                hasChecklist: false,
                completedItems: 0,
                decidableItems: 0,
                percent: 0,
            });
            continue;
        }
        const progress = evaluateCleaningChecklistProgress(items);
        if (progress.isComplete) {
            todayCompletedRooms += 1;
        } else {
            pendingRooms.push({
                roomId: room.id,
                roomName: room.name,
                hasChecklist: true,
                completedItems: progress.completedItems,
                decidableItems: progress.decidableItems,
                percent: progress.percent,
            });
        }
    }

    // Prioritize partially-done rooms first, then alphabetical
    pendingRooms.sort((a, b) => {
        if (a.hasChecklist !== b.hasChecklist) return a.hasChecklist ? -1 : 1;
        if (a.percent !== b.percent) return b.percent - a.percent;
        return a.roomName.localeCompare(b.roomName, "id");
    });

    const totalActiveRooms = activeRooms.length;
    const todayPendingRooms = Math.max(0, totalActiveRooms - todayCompletedRooms);
    const todayCompletionPercent =
        totalActiveRooms === 0 ? 0 : Math.round((todayCompletedRooms / totalActiveRooms) * 100);
    const todayParafExpected = isFreeDay ? 0 : todayCompletedRooms * 2;

    let complete = 0;
    let partial = 0;
    let waiting = 0;
    const openedRoomIds = new Set<string>();
    for (const approval of monthlyApprovals) {
        openedRoomIds.add(approval.roomId);
        const hasInspected = approval.signatures.some((s) => s.role === "INSPECTED_BY");
        const hasKnown = approval.signatures.some((s) => s.role === "KNOWN_BY");
        if (hasInspected && hasKnown) complete += 1;
        else if (approval.signatures.length > 0) partial += 1;
        else waiting += 1;
    }

    return {
        isFreeDay,
        freeDayReason,
        totalActiveRooms,
        totalTemplates,
        activeAssignmentsCount,
        todayCompletedRooms,
        todayPendingRooms,
        todayCompletionPercent,
        todayParafCompleted,
        todayParafExpected,
        todayPendingRoomSamples: pendingRooms.slice(0, 6),
        monthlyApprovals: {
            monthWib,
            totalRooms: totalActiveRooms,
            opened: openedRoomIds.size,
            unopened: Math.max(0, totalActiveRooms - openedRoomIds.size),
            complete,
            partial,
            waiting,
        },
        unavailableCandidatesCount: unavailableCandidates.candidates.length,
    };
}

async function fetchEquipmentSummary(
    todayWib: string,
    monthWib: string
): Promise<EquipmentSummarySection> {
    const dayStartUtc = new Date(`${todayWib}T00:00:00+07:00`);
    const monthRange = monthWibDateRange(monthWib);
    const monthStartUtc = new Date(`${monthRange.gte}T00:00:00+07:00`);
    const nextMonthStartUtc = new Date(`${monthRange.lt}T00:00:00+07:00`);

    const [
        totalActiveUnits,
        totalTemplates,
        totalProducts,
        activeAssignmentsCount,
        openCount,
        submittedCount,
        doneCount,
        approvedTodayCount,
        monthApprovedCount,
        pendingRows,
    ] = await Promise.all([
        prisma.equipmentUnit.count({ where: { isActive: true } }),
        prisma.equipmentTemplate.count({ where: { isActive: true } }),
        prisma.equipmentProduct.count({ where: { isActive: true } }),
        prisma.equipmentAssignment.count({
            where: {
                startsOnWibDate: { lte: todayWib },
                OR: [{ endsOnWibDate: null }, { endsOnWibDate: { gt: todayWib } }],
            },
        }),
        prisma.equipmentInspection.count({ where: { status: "OPEN" } }),
        prisma.equipmentInspection.count({ where: { status: "SUBMITTED" } }),
        prisma.equipmentInspection.count({ where: { status: "DONE" } }),
        prisma.equipmentInspection.count({
            where: { status: "APPROVED", approvedAt: { gte: dayStartUtc } },
        }),
        prisma.equipmentInspection.count({
            where: {
                status: "APPROVED",
                approvedAt: { gte: monthStartUtc, lt: nextMonthStartUtc },
            },
        }),
        prisma.equipmentInspection.findMany({
            where: { status: { in: ["OPEN", "SUBMITTED", "DONE"] } },
            orderBy: { createdAt: "desc" },
            take: 6,
            select: {
                id: true,
                unitId: true,
                unitNameSnapshot: true,
                status: true,
                startedByNameSnapshot: true,
                createdAt: true,
                submittedAt: true,
                checkedAt: true,
                unit: {
                    select: {
                        id: true,
                        name: true,
                        company: true,
                        isSharedBoth: true,
                    },
                },
                startedBy: { select: { name: true } },
                startedByUser: { select: { displayName: true } },
            },
        }),
    ]);

    const pendingInspections: EquipmentPendingInspectionSample[] = pendingRows.map((row) => {
        const rawStarter =
            row.startedBy?.name ??
            row.startedByUser?.displayName ??
            row.startedByNameSnapshot ??
            "-";
        return {
            id: row.id,
            unitId: row.unitId,
            unitName: row.unit?.name ?? row.unitNameSnapshot,
            company: row.unit?.company ?? null,
            isSharedBoth: row.unit?.isSharedBoth ?? false,
            companies: getUnitCompanies(row.unit ?? { company: null, isSharedBoth: false }),
            status: row.status as "OPEN" | "SUBMITTED" | "DONE",
            starterName: stripGelar(rawStarter),
            createdAt: row.createdAt.toISOString(),
            submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
            checkedAt: row.checkedAt ? row.checkedAt.toISOString() : null,
        };
    });

    return {
        totalActiveUnits,
        totalTemplates,
        totalProducts,
        activeAssignmentsCount,
        activeStatusCounts: {
            open: openCount,
            submitted: submittedCount,
            done: doneCount,
            approvedToday: approvedTodayCount,
            pendingActionTotal: openCount + submittedCount + doneCount,
        },
        monthApprovedCount,
        pendingInspections,
    };
}

async function fetchOutsourceSummary(): Promise<OutsourceSummarySection> {
    const rows = await prisma.userAccount.findMany({
        where: buildOutsourceAccountWhere(),
        select: {
            isActive: true,
            roles: { select: { role: { select: { code: true } } } },
        },
    });
    return summarizeOutsourceCoverage(
        rows.map((r) => ({
            isActive: r.isActive,
            roleCodes: r.roles.map((ur) => ur.role.code),
        }))
    );
}

/**
 * Read-only consolidated summary for the GA Inspection Hub (/ga/inspections).
 * Strictly enforces per-domain RBAC (Cleaning, Equipment, Outsource) so non-WIG002
 * users only receive sections they are authorized to read.
 */
export async function getGaInspectionSummary(
    session: SessionPayload,
    now: Date = new Date()
): Promise<GaInspectionSummaryData> {
    const canManageCleaning = isWig002(session);
    const canManageEquipment = isEquipmentMasterAdmin(session);
    const canManageOutsource = isWig002Session(session);

    const [canViewCleaning, canViewEquipment] = await Promise.all([
        canManageCleaning
            ? Promise.resolve(true)
            : requireCleaningReadAccess(session)
                  .then(() => true)
                  .catch(() => false),
        canManageEquipment
            ? Promise.resolve(true)
            : requireEquipmentReadAccess(session)
                  .then(() => true)
                  .catch(() => false),
    ]);

    if (!canViewCleaning && !canViewEquipment && !canManageOutsource) {
        throw new InspectionSummaryError(
            "Anda tidak memiliki akses untuk melihat ringkasan inspeksi.",
            403
        );
    }

    const todayWib = toWIBDateString(now);
    const monthWib = todayWib.slice(0, 7);

    const [cleaning, equipment, outsource] = await Promise.all([
        canViewCleaning ? fetchCleaningSummary(session, todayWib, monthWib) : Promise.resolve(null),
        canViewEquipment ? fetchEquipmentSummary(todayWib, monthWib) : Promise.resolve(null),
        canManageOutsource ? fetchOutsourceSummary() : Promise.resolve(null),
    ]);

    return {
        todayWib,
        monthWib,
        capabilities: {
            canViewCleaning,
            canManageCleaning,
            canViewEquipment,
            canManageEquipment,
            canManageOutsource,
        },
        cleaning,
        equipment,
        outsource,
    };
}
