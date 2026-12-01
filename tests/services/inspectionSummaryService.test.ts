import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionPayload } from "@/lib/auth";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";

const {
    mockPrisma,
    mockRequireCleaningRead,
    mockRequireEquipmentRead,
    mockGetUnavailableCandidates,
    mockGetCleaningWeeklyOffDays,
} = vi.hoisted(() => ({
    mockPrisma: {
        cleaningRoom: { findMany: vi.fn() },
        cleaningTemplate: { count: vi.fn() },
        cleaningWorkerAssignment: { count: vi.fn() },
        cleaningDailyChecklist: { findMany: vi.fn() },
        cleaningDailyParaf: { count: vi.fn() },
        cleaningMonthlyApproval: { findMany: vi.fn() },
        cleaningHoliday: { findFirst: vi.fn() },
        equipmentUnit: { count: vi.fn() },
        equipmentTemplate: { count: vi.fn() },
        equipmentProduct: { count: vi.fn() },
        equipmentAssignment: { count: vi.fn() },
        equipmentInspection: { count: vi.fn(), findMany: vi.fn() },
        userAccount: { findMany: vi.fn() },
    },
    mockRequireCleaningRead: vi.fn(),
    mockRequireEquipmentRead: vi.fn(),
    mockGetUnavailableCandidates: vi.fn(),
    mockGetCleaningWeeklyOffDays: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/services/appSettingsService", () => ({
    getCleaningWeeklyOffDays: (...args: unknown[]) => mockGetCleaningWeeklyOffDays(...args),
}));
vi.mock("@/lib/services/cleaningService", async () => {
    const actual = await vi.importActual<typeof import("@/lib/services/cleaningService")>(
        "@/lib/services/cleaningService"
    );
    return {
        ...actual,
        requireWig002OrTopViewer: (...args: unknown[]) => mockRequireCleaningRead(...args),
        getUnavailableCandidates: (...args: unknown[]) => mockGetUnavailableCandidates(...args),
    };
});
vi.mock("@/lib/services/equipmentService", async () => {
    const actual = await vi.importActual<typeof import("@/lib/services/equipmentService")>(
        "@/lib/services/equipmentService"
    );
    return {
        ...actual,
        requireWig002OrTopViewer: (...args: unknown[]) => mockRequireEquipmentRead(...args),
    };
});

import {
    evaluateCleaningChecklistProgress,
    getGaInspectionSummary,
    InspectionSummaryError,
    summarizeOutsourceCoverage,
} from "@/lib/services/inspectionSummaryService";

function makeSession(overrides: Partial<SessionPayload> = {}): SessionPayload {
    return {
        userId: "user-ga-1",
        username: "WIG002",
        name: "Admin GA",
        email: "ga@wig.test",
        employeeId: null,
        employeeRecordId: null,
        departmentId: null,
        divisionId: null,
        roles: [SYSTEM_ROLES.GA_ADMIN],
        permissions: [PERMISSIONS.GA_MANAGE],
        primaryRole: SYSTEM_ROLES.GA_ADMIN,
        role: "ga",
        sessionVersion: 1,
        hasSubordinates: false,
        ...overrides,
    };
}

function seedHappyMocks() {
    mockGetCleaningWeeklyOffDays.mockResolvedValue([0, 6]);
    mockGetUnavailableCandidates.mockResolvedValue({
        month: "2026-12",
        minDays: 5,
        candidates: [{ roomId: "r-1", itemName: "AC" }],
    });

    mockPrisma.cleaningRoom.findMany.mockResolvedValue([
        { id: "r-1", name: "Ruang Rapat" },
        { id: "r-2", name: "Ruang Produksi" },
        { id: "r-3", name: "Lobi" },
    ]);
    mockPrisma.cleaningTemplate.count.mockResolvedValue(4);
    mockPrisma.cleaningWorkerAssignment.count.mockResolvedValue(8);
    mockPrisma.cleaningDailyChecklist.findMany.mockResolvedValue([
        {
            roomId: "r-1",
            items: [
                { isActive: true, isComplete: true, isUnavailable: false },
                { isActive: true, isComplete: false, isUnavailable: true },
            ],
        },
        {
            roomId: "r-2",
            items: [
                { isActive: true, isComplete: true, isUnavailable: false },
                { isActive: true, isComplete: false, isUnavailable: false },
            ],
        },
    ]);
    mockPrisma.cleaningDailyParaf.count.mockResolvedValue(1);
    mockPrisma.cleaningMonthlyApproval.findMany.mockResolvedValue([
        {
            roomId: "r-1",
            signatures: [{ role: "INSPECTED_BY" }, { role: "KNOWN_BY" }],
        },
        {
            roomId: "r-2",
            signatures: [{ role: "INSPECTED_BY" }],
        },
    ]);
    mockPrisma.cleaningHoliday.findFirst.mockResolvedValue(null);

    mockPrisma.equipmentUnit.count.mockResolvedValue(12);
    mockPrisma.equipmentTemplate.count.mockResolvedValue(2);
    mockPrisma.equipmentProduct.count.mockResolvedValue(5);
    mockPrisma.equipmentAssignment.count.mockResolvedValue(18);
    mockPrisma.equipmentInspection.count
        .mockResolvedValueOnce(1) // OPEN
        .mockResolvedValueOnce(2) // SUBMITTED
        .mockResolvedValueOnce(1) // DONE
        .mockResolvedValueOnce(3) // APPROVED today
        .mockResolvedValueOnce(14); // APPROVED month
    mockPrisma.equipmentInspection.findMany.mockResolvedValue([
        {
            id: "eq-insp-1",
            unitId: "u-1",
            unitNameSnapshot: "Mixer 01",
            status: "SUBMITTED",
            startedByNameSnapshot: "Budi",
            createdAt: new Date("2026-12-01T02:00:00Z"),
            submittedAt: new Date("2026-12-01T03:00:00Z"),
            checkedAt: null,
            unit: { id: "u-1", name: "Mixer 01", company: "WIG", isSharedBoth: false },
            startedBy: { name: "Budi Santoso, S.T." },
            startedByUser: null,
        },
    ]);

    mockPrisma.userAccount.findMany.mockResolvedValue([
        { isActive: true, roles: [{ role: { code: SYSTEM_ROLES.CLEANING_WORKER } }] },
        { isActive: true, roles: [{ role: { code: SYSTEM_ROLES.EQUIPMENT_OPERATOR } }] },
        {
            isActive: true,
            roles: [
                { role: { code: SYSTEM_ROLES.CLEANING_WORKER } },
                { role: { code: SYSTEM_ROLES.EQUIPMENT_QC } },
            ],
        },
        { isActive: false, roles: [{ role: { code: SYSTEM_ROLES.CLEANING_WORKER } }] },
    ]);
}

describe("inspectionSummaryService", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        seedHappyMocks();
    });

    describe("evaluateCleaningChecklistProgress", () => {
        it("returns incomplete 0% when there are no active items", () => {
            expect(
                evaluateCleaningChecklistProgress([
                    { isActive: false, isComplete: true, isUnavailable: false },
                ])
            ).toEqual({
                isComplete: false,
                completedItems: 0,
                decidableItems: 0,
                percent: 0,
            });
        });

        it("marks checklist complete when all active items are complete or unavailable", () => {
            expect(
                evaluateCleaningChecklistProgress([
                    { isActive: true, isComplete: true, isUnavailable: false },
                    { isActive: true, isComplete: false, isUnavailable: true },
                ])
            ).toEqual({
                isComplete: true,
                completedItems: 1,
                decidableItems: 1,
                percent: 100,
            });
        });

        it("marks checklist 100% complete if all active items are unavailable", () => {
            expect(
                evaluateCleaningChecklistProgress([
                    { isActive: true, isComplete: false, isUnavailable: true },
                ])
            ).toEqual({
                isComplete: true,
                completedItems: 0,
                decidableItems: 0,
                percent: 100,
            });
        });

        it("calculates partial progress accurately", () => {
            expect(
                evaluateCleaningChecklistProgress([
                    { isActive: true, isComplete: true, isUnavailable: false },
                    { isActive: true, isComplete: false, isUnavailable: false },
                    { isActive: true, isComplete: false, isUnavailable: false },
                ])
            ).toEqual({
                isComplete: false,
                completedItems: 1,
                decidableItems: 3,
                percent: 33,
            });
        });
    });

    describe("summarizeOutsourceCoverage", () => {
        it("splits active outsource accounts into cleaning-only, equipment-only, both, and none", () => {
            const result = summarizeOutsourceCoverage([
                { isActive: true, roleCodes: [SYSTEM_ROLES.CLEANING_WORKER] },
                { isActive: true, roleCodes: [SYSTEM_ROLES.EQUIPMENT_OPERATOR] },
                {
                    isActive: true,
                    roleCodes: [SYSTEM_ROLES.CLEANING_VIEWER, SYSTEM_ROLES.EQUIPMENT_APPROVER],
                },
                { isActive: true, roleCodes: [SYSTEM_ROLES.OUTSOURCE_USER] },
                { isActive: false, roleCodes: [SYSTEM_ROLES.CLEANING_WORKER] },
            ]);

            expect(result).toEqual({
                totalAccounts: 5,
                activeAccounts: 4,
                inactiveAccounts: 1,
                cleaningOnlyCount: 1,
                equipmentOnlyCount: 1,
                bothModulesCount: 1,
                noModuleCount: 1,
            });
        });
    });

    describe("getGaInspectionSummary", () => {
        it("returns full cleaning, equipment, and outsource sections for WIG002 on a workday", async () => {
            // 2026-12-01 is Tuesday (workday)
            const summary = await getGaInspectionSummary(
                makeSession(),
                new Date("2026-12-01T08:00:00+07:00")
            );

            expect(summary.todayWib).toBe("2026-12-01");
            expect(summary.monthWib).toBe("2026-12");
            expect(summary.capabilities).toEqual({
                canViewCleaning: true,
                canManageCleaning: true,
                canViewEquipment: true,
                canManageEquipment: true,
                canManageOutsource: true,
            });

            expect(summary.cleaning).not.toBeNull();
            expect(summary.cleaning?.isFreeDay).toBe(false);
            expect(summary.cleaning?.todayCompletedRooms).toBe(1);
            expect(summary.cleaning?.todayPendingRooms).toBe(2);
            expect(summary.cleaning?.todayParafCompleted).toBe(1);
            expect(summary.cleaning?.todayParafExpected).toBe(2);
            expect(summary.cleaning?.monthlyApprovals).toEqual({
                monthWib: "2026-12",
                totalRooms: 3,
                opened: 2,
                unopened: 1,
                complete: 1,
                partial: 1,
                waiting: 0,
            });
            expect(summary.cleaning?.unavailableCandidatesCount).toBe(1);
            // Partially started room comes before unstarted room
            expect(summary.cleaning?.todayPendingRoomSamples.map((r) => r.roomName)).toEqual([
                "Ruang Produksi",
                "Lobi",
            ]);

            expect(summary.equipment?.activeStatusCounts).toEqual({
                open: 1,
                submitted: 2,
                done: 1,
                approvedToday: 3,
                pendingActionTotal: 4,
            });
            expect(summary.equipment?.monthApprovedCount).toBe(14);
            expect(summary.equipment?.pendingInspections[0]?.starterName).toBe("Budi Santoso");

            expect(summary.outsource).toEqual({
                totalAccounts: 4,
                activeAccounts: 3,
                inactiveAccounts: 1,
                cleaningOnlyCount: 1,
                equipmentOnlyCount: 1,
                bothModulesCount: 1,
                noModuleCount: 0,
            });
        });

        it("marks free day and sets expected paraf to 0 when today is a holiday", async () => {
            mockPrisma.cleaningHoliday.findFirst.mockResolvedValueOnce({
                description: "Cuti Bersama",
            });

            const summary = await getGaInspectionSummary(
                makeSession(),
                new Date("2026-12-01T08:00:00+07:00")
            );

            expect(summary.cleaning?.isFreeDay).toBe(true);
            expect(summary.cleaning?.freeDayReason).toBe("Cuti Bersama");
            expect(summary.cleaning?.todayParafExpected).toBe(0);
        });

        it("restricts non-WIG002 cleaning-only viewer to cleaning section only", async () => {
            mockRequireCleaningRead.mockResolvedValueOnce(undefined);
            mockRequireEquipmentRead.mockRejectedValueOnce(new Error("Forbidden"));

            const summary = await getGaInspectionSummary(
                makeSession({ username: "ID-20010001", employeeId: "ID-20010001" }),
                new Date("2026-12-01T08:00:00+07:00")
            );

            expect(summary.cleaning).not.toBeNull();
            expect(summary.equipment).toBeNull();
            expect(summary.outsource).toBeNull();
            expect(summary.capabilities.canManageOutsource).toBe(false);
        });

        it("throws 403 when non-WIG002 user has neither cleaning nor equipment read access", async () => {
            mockRequireCleaningRead.mockRejectedValueOnce(new Error("Forbidden"));
            mockRequireEquipmentRead.mockRejectedValueOnce(new Error("Forbidden"));

            await expect(
                getGaInspectionSummary(
                    makeSession({ username: "ID-20010002", employeeId: "ID-20010002" })
                )
            ).rejects.toThrow(InspectionSummaryError);
        });
    });
});
