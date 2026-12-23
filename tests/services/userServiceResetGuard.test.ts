import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";

const mocks = vi.hoisted(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-sixteen";
    const tx = {
        userAccount: { findUnique: vi.fn(), update: vi.fn() },
        passkeyCredential: { deleteMany: vi.fn() },
        passkeyChallenge: { deleteMany: vi.fn() },
        pushSubscription: { deleteMany: vi.fn() },
        role: { findUnique: vi.fn() },
        userRoleAssignment: { deleteMany: vi.fn(), create: vi.fn() },
    };
    return {
        tx,
        requireAuth: vi.fn(),
        userFindUnique: vi.fn(),
        transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
        revokeCleaningAssignments: vi.fn(),
        sendPasswordEmail: vi.fn(),
        logAction: vi.fn(),
    };
});

vi.mock("@/lib/middleware/apiGuard", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/middleware/apiGuard")>();
    return {
        ...actual,
        requireAuth: mocks.requireAuth,
    };
});

vi.mock("@/lib/prisma", () => ({
    prisma: {
        userAccount: { findUnique: mocks.userFindUnique },
        $transaction: mocks.transaction,
    },
}));

vi.mock("@/lib/services/cleaningService", () => ({
    revokeCleaningAssignments: mocks.revokeCleaningAssignments,
}));

vi.mock("@/lib/services/emailService", () => ({
    sendPasswordEmail: mocks.sendPasswordEmail,
}));

vi.mock("@/lib/services/auditService", () => ({
    actorFromSession: vi.fn(() => ({ userId: "u-super", identifier: "WIG001", type: "USER" })),
    logAction: mocks.logAction,
}));

import {
    assertResettableAdminUser,
    resetAdminUserPassword,
    updateAdminUser,
} from "@/lib/services/userService";
import { PATCH as patchUsers } from "@/app/api/users/route";

describe("userService & /api/users admin reset/deactivation safeguards (BUG-10, BUG-16)", () => {
    const targetId = "11111111-1111-4111-8111-111111111111";
    const actorId = "22222222-2222-4222-8222-222222222222";

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.revokeCleaningAssignments.mockResolvedValue(0);
        mocks.tx.userAccount.update.mockResolvedValue({ id: targetId, isActive: false, roles: [] });
        mocks.tx.passkeyCredential.deleteMany.mockResolvedValue({ count: 1 });
        mocks.tx.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 });
        mocks.tx.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
        mocks.sendPasswordEmail.mockResolvedValue(true);
        mocks.logAction.mockResolvedValue(undefined);
        mocks.requireAuth.mockResolvedValue({
            userId: actorId,
            username: "WIG001",
            name: "Super Admin",
            email: "wig001@example.test",
            employeeId: null,
            roles: [SYSTEM_ROLES.SUPER_ADMIN],
            permissions: [PERMISSIONS.USER_MANAGE, PERMISSIONS.HR_MANAGE],
            primaryRole: SYSTEM_ROLES.SUPER_ADMIN,
            role: "hr",
            hasSubordinates: false,
        });
    });

    it("rejects resetting SUPER_ADMIN password with 409 (BUG-16)", async () => {
        const superTarget = {
            id: targetId,
            username: "SUPER2",
            displayName: "Super Two",
            email: "super2@example.test",
            employeeId: null,
            isActive: true,
            roles: [{ role: { code: SYSTEM_ROLES.SUPER_ADMIN } }],
        };
        mocks.userFindUnique.mockResolvedValue(superTarget);
        mocks.tx.userAccount.findUnique.mockResolvedValue(superTarget);

        await expect(assertResettableAdminUser(targetId, actorId)).rejects.toMatchObject({ status: 409 });
        await expect(resetAdminUserPassword(targetId, actorId, "hashed")).rejects.toMatchObject({ status: 409 });
        expect(mocks.tx.userAccount.update).not.toHaveBeenCalled();
    });

    it("rejects self-resetting own admin account with 409 (BUG-16)", async () => {
        const selfTarget = {
            id: actorId,
            username: "HR002",
            displayName: "HR Two",
            email: "hr2@example.test",
            employeeId: null,
            isActive: true,
            roles: [{ role: { code: SYSTEM_ROLES.HR_ADMIN } }],
        };
        mocks.userFindUnique.mockResolvedValue(selfTarget);
        mocks.tx.userAccount.findUnique.mockResolvedValue(selfTarget);

        await expect(assertResettableAdminUser(actorId, actorId)).rejects.toMatchObject({ status: 409 });
        await expect(resetAdminUserPassword(actorId, actorId, "hashed")).rejects.toMatchObject({ status: 409 });
    });

    it("atomically updates password and deletes passkeys, challenges, and push on resetAdminUserPassword (BUG-10)", async () => {
        mocks.tx.userAccount.findUnique.mockResolvedValue({
            id: targetId,
            username: "GA002",
            displayName: "GA Two",
            email: "ga2@example.test",
            employeeId: null,
            isActive: true,
            roles: [{ role: { code: SYSTEM_ROLES.GA_ADMIN } }],
        });

        await resetAdminUserPassword(targetId, actorId, "new-hash");
        expect(mocks.transaction).toHaveBeenCalledOnce();
        expect(mocks.tx.userAccount.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: targetId },
                data: expect.objectContaining({ passwordHash: "new-hash", sessionVersion: { increment: 1 } }),
            })
        );
        expect(mocks.tx.passkeyCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
        expect(mocks.tx.passkeyChallenge.deleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
        expect(mocks.tx.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
    });

    it("aborts PATCH /api/users reset_password with 502 without mutating DB when SMTP fails (BUG-16)", async () => {
        mocks.userFindUnique.mockResolvedValue({
            id: targetId,
            username: "GA002",
            displayName: "GA Two",
            email: "ga2@example.test",
            employeeId: null,
            isActive: true,
            roles: [{ role: { code: SYSTEM_ROLES.GA_ADMIN } }],
        });
        mocks.sendPasswordEmail.mockResolvedValue(false);

        const req = new NextRequest("http://localhost:3000/api/users", {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: targetId, action: "reset_password" }),
        });

        const res = await patchUsers(req);
        expect(res.status).toBe(502);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(mocks.tx.userAccount.update).not.toHaveBeenCalled();
    });

    it("revokes push subscriptions, passkeys, and challenges when updateAdminUser deactivates an admin (BUG-10)", async () => {
        mocks.tx.userAccount.findUnique.mockResolvedValue({
            id: targetId,
            username: "GA002",
            displayName: "GA Two",
            email: "ga2@example.test",
            isActive: true,
            roles: [{ role: { code: SYSTEM_ROLES.GA_ADMIN } }],
        });

        await updateAdminUser({ id: targetId, actorUserId: actorId, isActive: false });
        expect(mocks.tx.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
        expect(mocks.tx.passkeyCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
        expect(mocks.tx.passkeyChallenge.deleteMany).toHaveBeenCalledWith({ where: { userId: targetId } });
    });
});
