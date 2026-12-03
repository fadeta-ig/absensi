import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    employeeFindUnique: vi.fn(),
    employeeFindMany: vi.fn(),
    employeeUpdate: vi.fn(),
    employeeUpdateMany: vi.fn(),
    leaveFindMany: vi.fn(),
    leaveFindFirst: vi.fn(),
    leaveFindUnique: vi.fn(),
    leaveCreate: vi.fn(),
    leaveUpdate: vi.fn(),
    leaveUpdateMany: vi.fn(),
    leaveDeleteMany: vi.fn(),
    leaveCount: vi.fn(),
    ledgerCreate: vi.fn(),
    ledgerFindMany: vi.fn(),
    departmentFindUnique: vi.fn(),
    userAccountUpdateMany: vi.fn(),
    countWorkingDaysForEmployee: vi.fn(),
    resolveShiftsForRange: vi.fn(),
    applyEmployeePrivateData: vi.fn(),
}));

const prismaMock = vi.hoisted(() => {
    const client = {
        employee: {
            findUnique: mocks.employeeFindUnique,
            findMany: mocks.employeeFindMany,
            update: mocks.employeeUpdate,
            updateMany: mocks.employeeUpdateMany,
        },
        leaveRequest: {
            findMany: mocks.leaveFindMany,
            findFirst: mocks.leaveFindFirst,
            findUnique: mocks.leaveFindUnique,
            create: mocks.leaveCreate,
            update: mocks.leaveUpdate,
            updateMany: mocks.leaveUpdateMany,
            deleteMany: mocks.leaveDeleteMany,
            count: mocks.leaveCount,
        },
        leaveBalanceLedger: {
            create: mocks.ledgerCreate,
            findMany: mocks.ledgerFindMany,
        },
        department: {
            findUnique: mocks.departmentFindUnique,
        },
        userAccount: {
            updateMany: mocks.userAccountUpdateMany,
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

vi.mock("@/lib/env", () => ({
    env: {
        DATABASE_URL: "mysql://mock",
        JWT_SECRET: "mock-secret-32-chars-minimum-value",
        PII_ENCRYPTION_KEY: "0".repeat(64),
        PII_BLIND_INDEX_KEY: "1".repeat(64),
    },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/services/shiftAssignmentService", () => ({
    countWorkingDaysForEmployee: mocks.countWorkingDaysForEmployee,
    resolveShiftsForRange: mocks.resolveShiftsForRange,
}));
vi.mock("@/lib/services/employeePrivateService", () => ({
    applyEmployeePrivateData: mocks.applyEmployeePrivateData,
    employeePrivateRelations: {},
}));
vi.mock("@/lib/logger", () => ({
    default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
    getLeaveLedgerEntryLabel,
    getLeaveStatusLabel,
    getLeaveTypeLabel,
    isQuotaConsumingLeaveType,
} from "@/lib/constants/leaveLabels";
import {
    buildEmployeeLeaveBalance,
    getEmployeeLeaveBalancesMap,
    getEmployeeLeaveSummary,
} from "@/lib/services/leaveBalanceService";
import {
    deleteLeaveRequest,
    LeaveConflictError,
    LeaveValidationError,
    updateLeaveRequest,
} from "@/lib/services/leaveService";
import { updateEmployee } from "@/lib/services/employeeService";

describe("Leave Balance SSoT, Labels, Ledger & Guardrails", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.ledgerCreate.mockResolvedValue({ id: "ledger-1" });
    });

    it("centralizes Indonesian leave type, status, and ledger labels consistently", () => {
        expect(isQuotaConsumingLeaveType("annual")).toBe(true);
        expect(isQuotaConsumingLeaveType("sick")).toBe(false);
        expect(isQuotaConsumingLeaveType("personal")).toBe(false);
        expect(isQuotaConsumingLeaveType("maternity")).toBe(false);
        expect(isQuotaConsumingLeaveType("paternity")).toBe(false);

        expect(getLeaveTypeLabel("paternity", "full")).toBe("Cuti Ayah");
        expect(getLeaveTypeLabel("paternity", "short")).toBe("Cuti Ayah");
        expect(getLeaveTypeLabel("paternity", "lower")).toBe("cuti ayah");
        expect(getLeaveStatusLabel("approved")).toBe("Disetujui");
        expect(getLeaveLedgerEntryLabel("ENTITLEMENT_UPDATE")).toBe("Perubahan Kuota Tahunan");
    });

    it("computes getEmployeeLeaveSummary separating non-annual approved days from annual quota", async () => {
        mocks.leaveFindMany.mockImplementation(async (args: { where?: { status?: string; type?: unknown } }) => {
            if (args.where?.status === "pending" && args.where?.type === "annual") {
                return [{ startDate: new Date("2026-12-10T00:00:00.000Z"), endDate: new Date("2026-12-10T00:00:00.000Z"), workingDays: 1 }];
            }
            if (args.where?.status === "approved") {
                return [
                    { type: "sick", startDate: new Date("2026-09-23T00:00:00.000Z"), endDate: new Date("2026-09-23T00:00:00.000Z"), workingDays: 1 },
                    { type: "sick", startDate: new Date("2026-10-13T00:00:00.000Z"), endDate: new Date("2026-10-13T00:00:00.000Z"), workingDays: 1 },
                    { type: "personal", startDate: new Date("2026-11-05T00:00:00.000Z"), endDate: new Date("2026-11-05T00:00:00.000Z"), workingDays: 1 },
                ];
            }
            return [];
        });

        const summary = await getEmployeeLeaveSummary("ID-25020044", {
            prefetchedEmployee: { totalLeave: 4, usedLeave: 2 },
        });

        expect(summary).toEqual({
            totalLeave: 4,
            usedLeave: 2,
            pendingAnnualDays: 1,
            remainingLeave: 2,
            availableAnnualLeave: 1,
            nonAnnualApprovedDays: 3,
            nonAnnualBreakdown: { sick: 2, personal: 1, maternity: 0, paternity: 0 },
        });
        expect(mocks.countWorkingDaysForEmployee).not.toHaveBeenCalled();
    });

    it("batch-loads leave balances via getEmployeeLeaveBalancesMap using snapshots without N+1", async () => {
        mocks.leaveFindMany.mockResolvedValue([
            { employeeId: "EMP1", startDate: new Date("2026-12-10T00:00:00.000Z"), endDate: new Date("2026-12-10T00:00:00.000Z"), workingDays: 1 },
            { employeeId: "EMP1", startDate: new Date("2026-12-11T00:00:00.000Z"), endDate: new Date("2026-12-11T00:00:00.000Z"), workingDays: 1 },
        ]);
        const quotas = new Map([
            ["EMP1", { totalLeave: 12, usedLeave: 4 }],
            ["EMP2", { totalLeave: 4, usedLeave: 2 }],
        ]);

        const map = await getEmployeeLeaveBalancesMap(["EMP1", "EMP2"], quotas);
        expect(map.get("EMP1")).toEqual({
            totalLeave: 12,
            usedLeave: 4,
            pendingAnnualDays: 2,
            remainingLeave: 8,
            availableAnnualLeave: 6,
        });
        expect(map.get("EMP2")).toEqual({
            totalLeave: 4,
            usedLeave: 2,
            pendingAnnualDays: 0,
            remainingLeave: 2,
            availableAnnualLeave: 2,
        });
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
        expect(mocks.countWorkingDaysForEmployee).not.toHaveBeenCalled();
    });

    it("writes LEAVE_APPROVED ledger entry and guards status & quota via CAS on annual leave approval", async () => {
        mocks.leaveFindUnique.mockResolvedValue({
            id: "lr-ann-approve",
            employeeId: "ID-25020044",
            type: "annual",
            startDate: new Date("2026-12-07T00:00:00.000Z"),
            endDate: new Date("2026-12-08T00:00:00.000Z"),
            workingDays: 2,
            reason: "Urusan keluarga",
            status: "pending",
            createdAt: new Date("2026-12-03T07:00:00.000Z"),
            employee: { employeeId: "ID-25020044", totalLeave: 4, usedLeave: 0 },
        });
        mocks.employeeFindUnique.mockResolvedValue({ totalLeave: 4, usedLeave: 0 });
        mocks.leaveUpdateMany.mockResolvedValue({ count: 1 });
        mocks.employeeUpdateMany.mockResolvedValue({ count: 1 });

        const updated = await updateLeaveRequest(
            "lr-ann-approve",
            { status: "approved" },
            { type: "USER", userId: "u-hr", identifier: "WIG001", name: "HR Admin", role: "SUPER_ADMIN" },
        );

        expect(updated?.status).toBe("approved");
        expect(mocks.leaveUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ id: "lr-ann-approve", status: "pending" }),
            data: expect.objectContaining({ status: "approved", workingDays: 2 }),
        }));
        expect(mocks.employeeUpdateMany).toHaveBeenCalledWith({
            where: { employeeId: "ID-25020044", totalLeave: 4, usedLeave: 0 },
            data: { usedLeave: { increment: 2 } },
        });
        expect(mocks.ledgerCreate).toHaveBeenCalledWith({
            data: expect.objectContaining({
                employeeId: "ID-25020044",
                leaveRequestId: "lr-ann-approve",
                entryType: "LEAVE_APPROVED",
                entitlementBefore: 4,
                entitlementAfter: 4,
                usedBefore: 0,
                usedAfter: 2,
                deltaDays: -2,
                actorIdentifier: "WIG001",
            }),
        });
    });

    it("prevents double-deduction via CAS conflict when two requests approve the same leave concurrently", async () => {
        mocks.leaveFindUnique.mockResolvedValue({
            id: "lr-race-1",
            employeeId: "ID-25020044",
            type: "annual",
            startDate: new Date("2026-12-07T00:00:00.000Z"),
            endDate: new Date("2026-12-07T00:00:00.000Z"),
            workingDays: 1,
            reason: "Urusan keluarga",
            status: "pending",
            createdAt: new Date("2026-12-03T07:00:00.000Z"),
            employee: { employeeId: "ID-25020044", totalLeave: 4, usedLeave: 2 },
        });
        mocks.employeeFindUnique.mockResolvedValue({ totalLeave: 4, usedLeave: 2 });
        mocks.leaveUpdateMany.mockResolvedValue({ count: 0 });

        await expect(
            updateLeaveRequest("lr-race-1", { status: "approved" }),
        ).rejects.toBeInstanceOf(LeaveConflictError);

        expect(mocks.employeeUpdateMany).not.toHaveBeenCalled();
        expect(mocks.ledgerCreate).not.toHaveBeenCalled();
    });

    it("rejects with LeaveConflictError when employee balance changes concurrently during approval (prevents overdraw)", async () => {
        mocks.leaveFindUnique.mockResolvedValue({
            id: "lr-race-2",
            employeeId: "ID-25020044",
            type: "annual",
            startDate: new Date("2026-12-08T00:00:00.000Z"),
            endDate: new Date("2026-12-08T00:00:00.000Z"),
            workingDays: 1,
            reason: "Urusan keluarga",
            status: "pending",
            createdAt: new Date("2026-12-03T07:00:00.000Z"),
            employee: { employeeId: "ID-25020044", totalLeave: 4, usedLeave: 3 },
        });
        mocks.employeeFindUnique.mockResolvedValue({ totalLeave: 4, usedLeave: 3 });
        mocks.leaveUpdateMany.mockResolvedValue({ count: 1 });
        mocks.employeeUpdateMany.mockResolvedValue({ count: 0 });

        await expect(
            updateLeaveRequest("lr-race-2", { status: "approved" }),
        ).rejects.toBeInstanceOf(LeaveConflictError);

        expect(mocks.ledgerCreate).not.toHaveBeenCalled();
    });

    it("normalizes and clamps bounds in buildEmployeeLeaveBalance pure helper", () => {
        expect(buildEmployeeLeaveBalance(4, 2, 1)).toEqual({
            totalLeave: 4,
            usedLeave: 2,
            pendingAnnualDays: 1,
            remainingLeave: 2,
            availableAnnualLeave: 1,
        });
        expect(buildEmployeeLeaveBalance(4, 6, 2)).toEqual({
            totalLeave: 4,
            usedLeave: 6,
            pendingAnnualDays: 2,
            remainingLeave: 0,
            availableAnnualLeave: 0,
        });
    });

    it("enforces maternity >= 90 and paternity <= 3 calendar days when HR edits dates on updateLeaveRequest", async () => {
        mocks.leaveFindFirst.mockResolvedValue(null);
        mocks.leaveFindUnique.mockResolvedValueOnce({
            id: "lr-pat",
            employeeId: "EMP001",
            type: "paternity",
            startDate: new Date("2026-12-07T00:00:00.000Z"),
            endDate: new Date("2026-12-09T00:00:00.000Z"),
            workingDays: 3,
            reason: "Istri melahirkan",
            status: "pending",
            createdAt: new Date("2026-12-03T07:00:00.000Z"),
            employee: { employeeId: "EMP001", totalLeave: 12, usedLeave: 0 },
        });

        await expect(
            updateLeaveRequest("lr-pat", { startDate: "2026-12-07", endDate: "2026-12-12", status: "approved" }),
        ).rejects.toBeInstanceOf(LeaveValidationError);
    });

    it("uses snapshotted workingDays and records LEAVE_DELETED ledger entry when hard-deleting approved annual leave", async () => {
        mocks.leaveFindUnique.mockResolvedValue({
            id: "lr-del-snap",
            employeeId: "ID-25020044",
            type: "annual",
            startDate: new Date("2026-12-07T00:00:00.000Z"),
            endDate: new Date("2026-12-08T00:00:00.000Z"),
            workingDays: 2,
            reason: "Batal berangkat",
            status: "approved",
            attachmentPath: null,
            createdAt: new Date("2026-12-03T07:00:00.000Z"),
            employee: { employeeId: "ID-25020044", totalLeave: 4, usedLeave: 2 },
        });
        mocks.leaveDeleteMany.mockResolvedValue({ count: 1 });
        mocks.employeeFindUnique.mockResolvedValue({ totalLeave: 4, usedLeave: 2 });
        mocks.employeeUpdate.mockResolvedValue({ totalLeave: 4, usedLeave: 0 });

        const result = await deleteLeaveRequest("lr-del-snap", {
            type: "USER",
            userId: "u-hr",
            identifier: "WIG001",
        });

        expect(result?.restoredAnnualDays).toBe(2);
        expect(mocks.countWorkingDaysForEmployee).not.toHaveBeenCalled();
        expect(mocks.ledgerCreate).toHaveBeenCalledWith({
            data: expect.objectContaining({
                employeeId: "ID-25020044",
                leaveRequestId: null,
                entryType: "LEAVE_DELETED",
                usedBefore: 2,
                usedAfter: 0,
                deltaDays: 2,
                actorIdentifier: "WIG001",
            }),
        });
    });

    it("protects usedLeave from stale overwrite in updateEmployee and logs ENTITLEMENT_UPDATE when totalLeave changes", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            employeeId: "ID-25020044",
            employmentStartDate: null,
            employmentEndDate: null,
            departmentId: "dept-1",
            divisionId: "div-1",
            totalLeave: 4,
            usedLeave: 2,
        });
        mocks.employeeUpdate.mockResolvedValue({
            id: "emp-uuid",
            employeeId: "ID-25020044",
            totalLeave: 12,
            usedLeave: 2,
        });

        await updateEmployee(
            "emp-uuid",
            { totalLeave: 12, usedLeave: 0 },
            { type: "USER", userId: "u-hr", identifier: "WIG001" },
        );

        const updateCall = mocks.employeeUpdate.mock.calls[0]?.[0];
        expect(updateCall.data).toHaveProperty("totalLeave", 12);
        expect(updateCall.data).not.toHaveProperty("usedLeave");
        expect(mocks.ledgerCreate).toHaveBeenCalledWith({
            data: expect.objectContaining({
                employeeId: "ID-25020044",
                entryType: "ENTITLEMENT_UPDATE",
                entitlementBefore: 4,
                entitlementAfter: 12,
                usedBefore: 2,
                usedAfter: 2,
                deltaDays: 8,
                actorIdentifier: "WIG001",
            }),
        });
    });
});
