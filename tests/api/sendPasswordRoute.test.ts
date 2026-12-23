import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";

const mocks = vi.hoisted(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-sixteen";
    const tx = {
        userAccount: { update: vi.fn() },
        passkeyCredential: { deleteMany: vi.fn() },
        passkeyChallenge: { deleteMany: vi.fn() },
        pushSubscription: { deleteMany: vi.fn() },
    };
    return {
        tx,
        requireAuth: vi.fn(),
        employeeFindUnique: vi.fn(),
        transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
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
        employee: { findUnique: mocks.employeeFindUnique },
        $transaction: mocks.transaction,
    },
}));

vi.mock("@/lib/services/emailService", () => ({
    sendPasswordEmail: mocks.sendPasswordEmail,
}));

vi.mock("@/lib/services/auditService", () => ({
    actorFromSession: vi.fn(() => ({ userId: "hr-1", identifier: "HR001", type: "USER" })),
    logAction: mocks.logAction,
}));

import { POST } from "@/app/api/auth/send-password/route";

function makeRequest(employeeId: string) {
    return new NextRequest("http://localhost:3000/api/auth/send-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ employeeId }),
    });
}

describe("POST /api/auth/send-password RBAC, atomic revocation & SMTP safety (BUG-04, BUG-10, BUG-16)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.requireAuth.mockResolvedValue({
            userId: "hr-1",
            username: "HR001",
            name: "HR Admin",
            email: "hr@example.test",
            employeeId: null,
            roles: [SYSTEM_ROLES.HR_ADMIN],
            permissions: [PERMISSIONS.HR_MANAGE],
            primaryRole: SYSTEM_ROLES.HR_ADMIN,
            role: "hr",
            hasSubordinates: false,
        });
        mocks.tx.userAccount.update.mockResolvedValue({});
        mocks.tx.passkeyCredential.deleteMany.mockResolvedValue({ count: 1 });
        mocks.tx.passkeyChallenge.deleteMany.mockResolvedValue({ count: 0 });
        mocks.tx.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
        mocks.sendPasswordEmail.mockResolvedValue(true);
        mocks.logAction.mockResolvedValue(undefined);
    });

    it.each([SYSTEM_ROLES.SUPER_ADMIN, SYSTEM_ROLES.HR_ADMIN, SYSTEM_ROLES.GA_ADMIN])(
        "rejects reset password for employee linked to %s with 403",
        async (adminRole) => {
            mocks.employeeFindUnique.mockResolvedValue({
                id: "emp-uuid",
                employeeId: "WIG-ADMIN",
                name: "Admin Linked",
                email: "admin@example.test",
                isActive: true,
                userAccount: {
                    id: "u-admin",
                    isActive: true,
                    roles: [{ role: { code: SYSTEM_ROLES.EMPLOYEE_USER } }, { role: { code: adminRole } }],
                },
            });

            const res = await POST(makeRequest("WIG-ADMIN"));
            expect(res.status).toBe(403);
            expect(mocks.transaction).not.toHaveBeenCalled();
            expect(mocks.sendPasswordEmail).not.toHaveBeenCalled();
        }
    );

    it("aborts with 502 without overwriting password when SMTP delivery fails", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            id: "emp-uuid",
            employeeId: "EMP001",
            name: "Regular Employee",
            email: "emp@example.test",
            isActive: true,
            userAccount: {
                id: "u-emp",
                isActive: true,
                roles: [{ role: { code: SYSTEM_ROLES.EMPLOYEE_USER } }],
            },
        });
        mocks.sendPasswordEmail.mockResolvedValue(false);

        const res = await POST(makeRequest("EMP001"));
        expect(res.status).toBe(502);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(mocks.tx.userAccount.update).not.toHaveBeenCalled();
    });

    it("allows HR_ADMIN to reset a regular EMPLOYEE_USER and revokes passkeys, challenges, and push atomically", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            id: "emp-uuid",
            employeeId: "EMP001",
            name: "Regular Employee",
            email: "emp@example.test",
            isActive: true,
            userAccount: {
                id: "u-emp",
                isActive: true,
                roles: [{ role: { code: SYSTEM_ROLES.EMPLOYEE_USER } }],
            },
        });

        const res = await POST(makeRequest("EMP001"));
        expect(res.status).toBe(200);
        expect(mocks.sendPasswordEmail).toHaveBeenCalledOnce();
        expect(mocks.transaction).toHaveBeenCalledOnce();
        expect(mocks.tx.userAccount.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "u-emp" },
                data: expect.objectContaining({ sessionVersion: { increment: 1 } }),
            })
        );
        expect(mocks.tx.passkeyCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-emp" } });
        expect(mocks.tx.passkeyChallenge.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-emp" } });
        expect(mocks.tx.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-emp" } });
    });
});
