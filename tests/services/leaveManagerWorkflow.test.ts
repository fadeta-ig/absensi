import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    employeeFindUnique: vi.fn(),
    employeeUpdate: vi.fn(),
    leaveFindMany: vi.fn(),
    leaveFindFirst: vi.fn(),
    leaveFindUnique: vi.fn(),
    leaveCreate: vi.fn(),
    leaveUpdate: vi.fn(),
    leaveUpdateMany: vi.fn(),
    leaveCount: vi.fn(),
    ledgerCreate: vi.fn(),
    countWorkingDaysForEmployee: vi.fn(),
    resolveShiftsForRange: vi.fn(),
}));

const prismaMock = vi.hoisted(() => {
    const client = {
        employee: {
            findUnique: mocks.employeeFindUnique,
            update: mocks.employeeUpdate,
        },
        leaveRequest: {
            findMany: mocks.leaveFindMany,
            findFirst: mocks.leaveFindFirst,
            findUnique: mocks.leaveFindUnique,
            create: mocks.leaveCreate,
            update: mocks.leaveUpdate,
            updateMany: mocks.leaveUpdateMany,
            count: mocks.leaveCount,
        },
        leaveBalanceLedger: {
            create: mocks.ledgerCreate,
        },
        $transaction: vi.fn(),
    };
    client.$transaction.mockImplementation(async (arg: unknown) => {
        if (typeof arg === "function") {
            return (arg as (tx: typeof client) => Promise<unknown>)(client);
        }
        return Promise.all(arg as Promise<unknown>[]);
    });
    return client;
});

vi.mock("@/lib/prisma", () => ({
    prisma: prismaMock,
}));

vi.mock("@/lib/services/shiftAssignmentService", () => ({
    countWorkingDaysForEmployee: mocks.countWorkingDaysForEmployee,
    resolveShiftsForRange: mocks.resolveShiftsForRange,
}));

import {
    LeaveForbiddenError,
    acknowledgeLeaveRequestsByHr,
    createLeaveRequest,
    createLeaveRequestsBatch,
    getManagerLeaveRequests,
    updateLeaveRequest,
} from "@/lib/services/leaveService";
import {
    reassignPendingLeavesFromManager,
    resolveActiveAssignedManager,
    syncPendingLeaveAssignedManager,
} from "@/lib/services/leaveRoutingService";
import {
    buildLeaveStepperSteps,
    getLeaveApprovalStatusLabel,
    getLeaveHrAcknowledgeLabel,
} from "@/lib/constants/leaveLabels";

const hrActor = {
    type: "USER" as const,
    userId: "user-wig001",
    identifier: "WIG001",
    name: "Admin HR",
    role: "SUPER_ADMIN",
};

const managerActor = {
    type: "USER" as const,
    userId: "user-mgr-46",
    identifier: "ID-25040046",
    name: "Atasan Langsung",
    role: "EMPLOYEE",
};

describe("Leave Manager-First Workflow (ID-25020044 -> ID-25040046 -> WIG001 Mengetahui)", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        prismaMock.$transaction.mockImplementation(async (arg: unknown) => {
            if (typeof arg === "function") {
                return (arg as (tx: typeof prismaMock) => Promise<unknown>)(prismaMock);
            }
            return Promise.all(arg as Promise<unknown>[]);
        });
        mocks.countWorkingDaysForEmployee.mockResolvedValue(2);
        mocks.resolveShiftsForRange.mockResolvedValue([
            { date: "2026-12-10", isOff: false, shiftId: "shift-1", shiftName: "Reguler" },
            { date: "2026-12-11", isOff: false, shiftId: "shift-1", shiftName: "Reguler" },
        ]);
        mocks.leaveFindMany.mockResolvedValue([]);
        mocks.leaveFindFirst.mockResolvedValue(null);
        mocks.ledgerCreate.mockResolvedValue({ id: "ledger-1" });
    });

    it("snapshots active direct manager ID-25040046 on createLeaveRequest for ID-25020044", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            employeeId: "ID-25020044",
            gender: "Laki-Laki",
            totalLeave: 12,
            usedLeave: 2,
            managerId: "ID-25040046",
            manager: { employeeId: "ID-25040046", name: "Atasan Langsung", isActive: true },
        });
        mocks.leaveCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "lv-sub-1",
            ...data,
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
        }));

        const created = await createLeaveRequest({
            employeeId: "ID-25020044",
            type: "annual",
            startDate: "2026-12-10",
            endDate: "2026-12-11",
            reason: "Keperluan keluarga",
            status: "pending",
            createdAt: "2026-12-04T08:00:00.000Z",
        });

        expect(mocks.leaveCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    employeeId: "ID-25020044",
                    assignedManagerId: "ID-25040046",
                    workingDays: 2,
                }),
            }),
        );
        expect(created.assignedManagerId).toBe("ID-25040046");
    });

    it("snapshots assignedManagerId on createLeaveRequestsBatch (discrete dates)", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            employeeId: "ID-25020044",
            gender: "Laki-Laki",
            totalLeave: 12,
            usedLeave: 0,
            managerId: "ID-25040046",
            manager: { employeeId: "ID-25040046", name: "Atasan Langsung", isActive: true },
        });
        mocks.leaveCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
            id: `lv-batch-${String(data.startDate)}`,
            ...data,
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
        }));

        const created = await createLeaveRequestsBatch({
            employeeId: "ID-25020044",
            type: "annual",
            dates: ["2026-12-10", "2026-12-11"],
            reason: "Liburan keluarga",
            status: "pending",
        });

        expect(created).toHaveLength(2);
        expect(created[0].assignedManagerId).toBe("ID-25040046");
        expect(created[1].assignedManagerId).toBe("ID-25040046");
    });

    it("blocks HR (WIG001) from approving/rejecting leave assigned to direct manager ID-25040046", async () => {
        mocks.leaveFindUnique.mockResolvedValue({
            id: "lv-sub-1",
            employeeId: "ID-25020044",
            assignedManagerId: "ID-25040046",
            type: "annual",
            startDate: new Date("2026-12-10T00:00:00.000Z"),
            endDate: new Date("2026-12-11T00:00:00.000Z"),
            workingDays: 2,
            reason: "Keperluan keluarga",
            status: "pending",
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
        });

        await expect(
            updateLeaveRequest(
                "lv-sub-1",
                { status: "approved" },
                hrActor,
                { mode: "hr", userId: "user-wig001", displayName: "Admin HR" },
            ),
        ).rejects.toBeInstanceOf(LeaveForbiddenError);

        expect(mocks.leaveUpdateMany).not.toHaveBeenCalled();
        expect(mocks.employeeUpdate).not.toHaveBeenCalled();
    });

    it("allows direct manager ID-25040046 to approve ID-25020044 leave, deducts quota, writes ledger, and leaves HR ack pending", async () => {
        const pendingRow = {
            id: "lv-sub-1",
            employeeId: "ID-25020044",
            assignedManagerId: "ID-25040046",
            type: "annual",
            startDate: new Date("2026-12-10T00:00:00.000Z"),
            endDate: new Date("2026-12-11T00:00:00.000Z"),
            workingDays: 2,
            reason: "Keperluan keluarga",
            status: "pending",
            hrAcknowledgedAt: null,
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
            employee: {
                employeeId: "ID-25020044",
                totalLeave: 12,
                usedLeave: 2,
            },
        };

        mocks.leaveFindUnique.mockResolvedValueOnce(pendingRow);
        mocks.leaveUpdateMany.mockResolvedValue({ count: 1 });
        mocks.employeeUpdate.mockResolvedValue({ totalLeave: 12, usedLeave: 4 });

        const updated = await updateLeaveRequest(
            "lv-sub-1",
            { status: "approved", decisionNote: "Silakan, pastikan handover selesai" },
            managerActor,
            {
                mode: "manager",
                employeeId: "ID-25040046",
                userId: "user-mgr-46",
                displayName: "Atasan Langsung",
            },
        );

        expect(updated?.status).toBe("approved");
        expect(updated?.decidedByEmployeeId).toBe("ID-25040046");
        expect(updated?.hrAcknowledgedAt).toBeNull();
        expect(mocks.leaveUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    id: "lv-sub-1",
                    status: "pending",
                    assignedManagerId: "ID-25040046",
                }),
                data: expect.objectContaining({
                    status: "approved",
                    decidedByEmployeeId: "ID-25040046",
                    decidedByNameSnapshot: "Atasan Langsung",
                    decisionNote: "Silakan, pastikan handover selesai",
                }),
            }),
        );
        expect(mocks.employeeUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { employeeId: "ID-25020044" },
                data: { usedLeave: { increment: 2 } },
            }),
        );
        expect(mocks.ledgerCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    employeeId: "ID-25020044",
                    entryType: "LEAVE_APPROVED",
                    deltaDays: -2,
                }),
            }),
        );
    });

    it("blocks unrelated manager and blocks self-approval", async () => {
        mocks.leaveFindUnique.mockResolvedValue({
            id: "lv-sub-1",
            employeeId: "ID-25020044",
            assignedManagerId: "ID-25040046",
            type: "annual",
            startDate: new Date("2026-12-10T00:00:00.000Z"),
            endDate: new Date("2026-12-11T00:00:00.000Z"),
            workingDays: 2,
            reason: "Keperluan keluarga",
            status: "pending",
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
        });

        await expect(
            updateLeaveRequest(
                "lv-sub-1",
                { status: "approved" },
                managerActor,
                {
                    mode: "manager",
                    employeeId: "ID-24070021",
                    userId: "user-other-mgr",
                    displayName: "Atasan Lain",
                },
            ),
        ).rejects.toBeInstanceOf(LeaveForbiddenError);

        // Self-approval guard even if assignedManagerId somehow matched employeeId
        mocks.leaveFindUnique.mockResolvedValueOnce({
            id: "lv-self-1",
            employeeId: "ID-25040046",
            assignedManagerId: "ID-25040046",
            type: "annual",
            startDate: new Date("2026-12-10T00:00:00.000Z"),
            endDate: new Date("2026-12-11T00:00:00.000Z"),
            workingDays: 2,
            reason: "Self",
            status: "pending",
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
        });

        await expect(
            updateLeaveRequest(
                "lv-self-1",
                { status: "approved" },
                managerActor,
                {
                    mode: "manager",
                    employeeId: "ID-25040046",
                    userId: "user-mgr-46",
                    displayName: "Atasan Langsung",
                },
            ),
        ).rejects.toBeInstanceOf(LeaveForbiddenError);
    });

    it("allows HR (WIG001) to approve employee without manager and auto-sets hrAcknowledgedAt", async () => {
        const directHrRow = {
            id: "lv-hr-1",
            employeeId: "ID-24010001",
            assignedManagerId: null,
            type: "sick",
            startDate: new Date("2026-12-10T00:00:00.000Z"),
            endDate: new Date("2026-12-10T00:00:00.000Z"),
            workingDays: 1,
            reason: "Demam",
            status: "pending",
            hrAcknowledgedAt: null,
            createdAt: new Date("2026-12-04T08:00:00.000Z"),
            employee: {
                employeeId: "ID-24010001",
                totalLeave: 12,
                usedLeave: 0,
            },
        };

        mocks.leaveFindUnique.mockResolvedValueOnce(directHrRow);
        mocks.leaveUpdateMany.mockResolvedValue({ count: 1 });

        const updated = await updateLeaveRequest(
            "lv-hr-1",
            { status: "approved" },
            hrActor,
            { mode: "hr", userId: "user-wig001", displayName: "Admin HR" },
        );

        expect(updated?.status).toBe("approved");
        expect(updated?.hrAcknowledgedAt).toBeTruthy();
        expect(mocks.leaveUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    id: "lv-hr-1",
                    status: "pending",
                    assignedManagerId: null,
                }),
                data: expect.objectContaining({
                    status: "approved",
                    hrAcknowledgedByUserId: "user-wig001",
                    hrAcknowledgedByName: "Admin HR",
                }),
            }),
        );
    });

    it("marks manager-decided leaves as acknowledged by HR and returns only truly eligible ids", async () => {
        mocks.leaveFindMany.mockResolvedValueOnce([{ id: "lv-decided-1" }]);
        mocks.leaveUpdateMany.mockResolvedValue({ count: 1 });

        const result = await acknowledgeLeaveRequestsByHr(
            ["lv-decided-1", "lv-pending-2", "lv-decided-1"],
            hrActor,
        );

        expect(result.acknowledgedCount).toBe(1);
        expect(result.ids).toEqual(["lv-decided-1"]);
        expect(mocks.leaveUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    id: { in: ["lv-decided-1"] },
                    status: { in: ["approved", "rejected"] },
                    hrAcknowledgedAt: null,
                },
                data: expect.objectContaining({
                    hrAcknowledgedByUserId: "user-wig001",
                    hrAcknowledgedByName: "Admin HR",
                }),
            }),
        );
    });

    it("returns both historical HR-approved leaves (canDecide=false) and pending assigned leaves (canDecide=true) for direct subordinate 360 View", async () => {
        mocks.employeeFindUnique.mockResolvedValueOnce({ managerId: "ID-25040046" });
        mocks.leaveFindMany.mockResolvedValueOnce([
            {
                id: "lv-new-pending",
                employeeId: "ID-25020044",
                assignedManagerId: "ID-25040046",
                type: "annual",
                startDate: new Date("2026-12-10T00:00:00.000Z"),
                endDate: new Date("2026-12-10T00:00:00.000Z"),
                workingDays: 1,
                reason: "Cuti baru",
                status: "pending",
                createdAt: new Date("2026-12-05T08:00:00.000Z"),
                employee: { id: "uuid-daffa", employeeId: "ID-25020044", name: "Daffa", totalLeave: 4, usedLeave: 2 },
            },
            {
                id: "lv-legacy-approved",
                employeeId: "ID-25020044",
                assignedManagerId: null,
                type: "sick",
                startDate: new Date("2026-10-01T00:00:00.000Z"),
                endDate: new Date("2026-10-01T00:00:00.000Z"),
                workingDays: 1,
                reason: "Sakit lama",
                status: "approved",
                createdAt: new Date("2026-10-01T08:00:00.000Z"),
                employee: { id: "uuid-daffa", employeeId: "ID-25020044", name: "Daffa", totalLeave: 4, usedLeave: 2 },
            },
        ]);

        const rows = await getManagerLeaveRequests("ID-25040046", "ID-25020044");
        expect(rows).toHaveLength(2);
        expect(rows[0].canDecide).toBe(true);
        expect(rows[1].canDecide).toBe(false);
    });
});

describe("Leave Real-Time Manager Routing & Stepper Labels", () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it("resolves active manager or null when inactive or self-linked", async () => {
        mocks.employeeFindUnique.mockResolvedValueOnce({
            employeeId: "ID-25020044",
            managerId: "ID-25040046",
            manager: { employeeId: "ID-25040046", name: "Atasan Aktif", isActive: true },
        });
        expect(await resolveActiveAssignedManager(prismaMock as never, "ID-25020044")).toEqual({
            employeeId: "ID-25040046",
            name: "Atasan Aktif",
        });

        mocks.employeeFindUnique.mockResolvedValueOnce({
            employeeId: "ID-25020044",
            managerId: "ID-OLD-MGR",
            manager: { employeeId: "ID-OLD-MGR", name: "Atasan Nonaktif", isActive: false },
        });
        expect(await resolveActiveAssignedManager(prismaMock as never, "ID-25020044")).toBeNull();
    });

    it("syncPendingLeaveAssignedManager and reassignPendingLeavesFromManager only touch pending rows", async () => {
        mocks.employeeFindUnique.mockResolvedValueOnce({
            employeeId: "ID-25040046",
            isActive: true,
        });
        mocks.leaveUpdateMany.mockResolvedValueOnce({ count: 2 });

        const synced = await syncPendingLeaveAssignedManager(prismaMock as never, "ID-25020044", "ID-25040046");
        expect(synced).toBe(2);
        expect(mocks.leaveUpdateMany).toHaveBeenCalledWith({
            where: { employeeId: "ID-25020044", status: "pending" },
            data: { assignedManagerId: "ID-25040046" },
        });

        mocks.leaveUpdateMany.mockResolvedValueOnce({ count: 3 });
        const reassigned = await reassignPendingLeavesFromManager(prismaMock as never, "ID-25040046", null);
        expect(reassigned).toBe(3);
        expect(mocks.leaveUpdateMany).toHaveBeenCalledWith({
            where: { assignedManagerId: "ID-25040046", status: "pending" },
            data: { assignedManagerId: null },
        });
    });

    it("builds accurate 3-step stepper and status labels for manager vs HR direct workflows", () => {
        expect(getLeaveApprovalStatusLabel({ status: "pending", assignedManagerId: "ID-25040046" })).toBe("Menunggu Atasan");
        expect(getLeaveApprovalStatusLabel({ status: "pending", assignedManagerId: null })).toBe("Menunggu HR");
        expect(getLeaveHrAcknowledgeLabel({ status: "approved", assignedManagerId: "ID-25040046", hrAcknowledgedAt: null })).toBe("Belum Diketahui HR");
        expect(getLeaveHrAcknowledgeLabel({ status: "approved", assignedManagerId: "ID-25040046", hrAcknowledgedAt: "2026-12-04T09:00:00Z" })).toBe("Diketahui HR");

        expect(buildLeaveStepperSteps({ status: "pending", assignedManagerId: "ID-25040046" })).toEqual([
            { label: "Diajukan", state: "done" },
            { label: "Persetujuan Atasan", state: "active" },
            { label: "Diketahui HR", state: "todo" },
        ]);

        expect(buildLeaveStepperSteps({ status: "approved", assignedManagerId: "ID-25040046", hrAcknowledgedAt: null })).toEqual([
            { label: "Diajukan", state: "done" },
            { label: "Persetujuan Atasan", state: "done" },
            { label: "Diketahui HR", state: "active" },
        ]);

        expect(buildLeaveStepperSteps({ status: "approved", assignedManagerId: "ID-25040046", hrAcknowledgedAt: "2026-12-04T09:00:00Z" })).toEqual([
            { label: "Diajukan", state: "done" },
            { label: "Persetujuan Atasan", state: "done" },
            { label: "Diketahui HR", state: "done" },
        ]);

        expect(buildLeaveStepperSteps({ status: "rejected", assignedManagerId: null })).toEqual([
            { label: "Diajukan", state: "done" },
            { label: "Persetujuan HR", state: "failed" },
            { label: "Selesai", state: "failed" },
        ]);
    });
});
