import { beforeEach, describe, expect, it, vi } from "vitest";
import { SYSTEM_ROLES } from "@/lib/permissions";

const mocks = vi.hoisted(() => {
    const tx = {
        employeeImportJob: { create: vi.fn(), update: vi.fn() },
        role: { findUnique: vi.fn() },
        department: { findMany: vi.fn() },
        division: { findMany: vi.fn() },
        position: { findMany: vi.fn() },
        employee: { findUnique: vi.fn(), update: vi.fn() },
        userAccount: { findUnique: vi.fn(), updateMany: vi.fn() },
        pushSubscription: { deleteMany: vi.fn() },
        employeeStatusHistory: { create: vi.fn() },
    };
    return {
        tx,
        findPreviousJob: vi.fn(),
        transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
        prepareImport: vi.fn(),
    };
});

vi.mock("@/lib/env", () => ({
    env: {
        DATABASE_URL: "mysql://user:pass@localhost:3306/test",
        JWT_SECRET: "test-jwt-secret-at-least-sixteen",
        PII_ENCRYPTION_KEY: "test-pii-key-that-is-stable-and-long-enough",
    },
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        employeeImportJob: { findUnique: mocks.findPreviousJob },
        $transaction: mocks.transaction,
    },
}));

vi.mock("@/lib/services/bulk-import/validator", () => ({
    prepareImport: mocks.prepareImport,
}));

vi.mock("@/lib/services/employeePrivateService", () => ({
    applyEmployeePrivateData: vi.fn(),
}));

vi.mock("@/lib/services/leaveBalanceService", () => ({
    currentLeavePeriodYear: vi.fn(() => 2026),
    recordLeaveBalanceLedger: vi.fn(),
}));

vi.mock("@/lib/services/leaveRoutingService", () => ({
    reassignPendingLeavesFromManager: vi.fn(),
    syncPendingLeaveAssignedManager: vi.fn(),
}));

import { BulkImportPermissionError, executeImport } from "@/lib/services/bulk-import/executor";

describe("bulk-import executor admin status protection (BUG-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.findPreviousJob.mockResolvedValue(null);
        mocks.tx.employeeImportJob.create.mockResolvedValue({ id: "job-1" });
        mocks.tx.role.findUnique.mockResolvedValue({ id: "role-emp" });
        mocks.tx.department.findMany.mockResolvedValue([]);
        mocks.tx.division.findMany.mockResolvedValue([]);
        mocks.tx.position.findMany.mockResolvedValue([]);
        mocks.tx.employee.findUnique.mockResolvedValue({
            isActive: true,
            managerId: null,
            totalLeave: 12,
            usedLeave: 0,
        });
        mocks.prepareImport.mockResolvedValue({
            totalRows: 1,
            failedRows: 0,
            issueCount: 0,
            errors: [],
            missingReferences: [],
            counts: { CREATE: 0, UPDATE: 1, UNCHANGED: 0, ERROR: 0 },
            preparedRows: [
                {
                    rowNumber: 2,
                    action: "UPDATE",
                    employeeId: "WIG002",
                    isActive: false,
                },
            ],
        });
    });

    it.each([SYSTEM_ROLES.SUPER_ADMIN, SYSTEM_ROLES.HR_ADMIN, SYSTEM_ROLES.GA_ADMIN])(
        "rejects status change on %s via BulkImportPermissionError before mutating employee or userAccount",
        async (adminRole) => {
            mocks.tx.userAccount.findUnique.mockResolvedValue({
                id: "u-admin",
                roles: [{ role: { code: adminRole } }],
            });

            await expect(
                executeImport(
                    new TextEncoder().encode("dummy-xlsx").buffer,
                    { userId: "hr-1", identifier: "HR001", name: "HR Admin", role: "HR_ADMIN", type: "USER" },
                    { mode: "update", allowCreateMaster: false }
                )
            ).rejects.toBeInstanceOf(BulkImportPermissionError);

            expect(mocks.tx.employee.update).not.toHaveBeenCalled();
            expect(mocks.tx.userAccount.updateMany).not.toHaveBeenCalled();
        }
    );
});
