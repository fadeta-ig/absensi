import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { clearRateLimitStore } from "@/lib/middleware/rateLimit";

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
        getActiveSession: vi.fn(),
        destroySession: vi.fn(),
        userFindUnique: vi.fn(),
        userUpdate: vi.fn(),
        challengeDeleteMany: vi.fn(),
        transaction: vi.fn(async (arg: unknown) => {
            if (typeof arg === "function") return (arg as (client: typeof tx) => Promise<unknown>)(tx);
            if (Array.isArray(arg)) return Promise.all(arg);
            return arg;
        }),
        sendPasswordChangedEmail: vi.fn(),
    };
});

vi.mock("@/lib/middleware/apiGuard", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/middleware/apiGuard")>();
    return {
        ...actual,
        requireAuth: mocks.requireAuth,
    };
});

vi.mock("@/lib/auth", () => ({
    getActiveSession: mocks.getActiveSession,
    destroySession: mocks.destroySession,
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        userAccount: {
            findUnique: mocks.userFindUnique,
            update: mocks.userUpdate,
        },
        passkeyChallenge: {
            deleteMany: mocks.challengeDeleteMany,
        },
        $transaction: mocks.transaction,
    },
}));

vi.mock("@/lib/services/emailService", () => ({
    sendPasswordChangedEmail: mocks.sendPasswordChangedEmail,
}));

import { POST as postChangePassword } from "@/app/api/auth/change-password/route";
import { POST as postLogout } from "@/app/api/auth/logout/route";

describe("POST /api/auth/change-password (BUG-09, BUG-10, BUG-15)", () => {
    let validHash = "";

    beforeEach(async () => {
        vi.clearAllMocks();
        clearRateLimitStore();
        validHash = await bcrypt.hash(" <OldPass1!> ", 4);
        mocks.requireAuth.mockResolvedValue({
            userId: "u-1",
            username: "EMP001",
            name: "Pegawai",
            email: "emp@example.test",
            employeeId: "EMP001",
            roles: ["EMPLOYEE_USER"],
            permissions: ["employee.self"],
            primaryRole: "EMPLOYEE_USER",
            role: "employee",
            hasSubordinates: false,
        });
        mocks.userFindUnique.mockResolvedValue({
            id: "u-1",
            passwordHash: validHash,
            email: "emp@example.test",
            displayName: "Pegawai",
        });
        mocks.tx.userAccount.update.mockResolvedValue({});
        mocks.tx.passkeyCredential.deleteMany.mockResolvedValue({ count: 2 });
        mocks.tx.passkeyChallenge.deleteMany.mockResolvedValue({ count: 1 });
        mocks.tx.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
        mocks.sendPasswordChangedEmail.mockResolvedValue(true);
    });

    it("preserves angle brackets/spaces in passwords and atomically revokes passkeys, challenges, and push", async () => {
        const req = new NextRequest("http://localhost:3000/api/auth/change-password", {
            method: "POST",
            headers: { "content-type": "application/json", "x-real-ip": "203.0.113.10" },
            body: JSON.stringify({
                currentPassword: " <OldPass1!> ",
                newPassword: " <NewPass2@> ",
            }),
        });

        const res = await postChangePassword(req);
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(mocks.transaction).toHaveBeenCalledOnce();
        expect(mocks.tx.userAccount.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "u-1" },
                data: expect.objectContaining({ sessionVersion: { increment: 1 } }),
            })
        );
        expect(mocks.tx.passkeyCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-1" } });
        expect(mocks.tx.passkeyChallenge.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-1" } });
        expect(mocks.tx.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-1" } });
    });

    it("rate limits brute-force attempts on currentPassword after 5 tries per (ip, userId) (BUG-15)", async () => {
        for (let i = 0; i < 5; i++) {
            const req = new NextRequest("http://localhost:3000/api/auth/change-password", {
                method: "POST",
                headers: { "content-type": "application/json", "x-real-ip": "203.0.113.20" },
                body: JSON.stringify({
                    currentPassword: "WrongPassword1!",
                    newPassword: "NewPassword2@",
                }),
            });
            const res = await postChangePassword(req);
            expect(res.status).toBe(401);
        }

        const blockedReq = new NextRequest("http://localhost:3000/api/auth/change-password", {
            method: "POST",
            headers: { "content-type": "application/json", "x-real-ip": "203.0.113.20" },
            body: JSON.stringify({
                currentPassword: " <OldPass1!> ",
                newPassword: "NewPassword2@",
            }),
        });
        const blockedRes = await postChangePassword(blockedReq);
        expect(blockedRes.status).toBe(429);
    });
});

describe("POST /api/auth/logout server-side revocation (BUG-17)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.destroySession.mockResolvedValue(undefined);
        mocks.userUpdate.mockResolvedValue({});
        mocks.challengeDeleteMany.mockResolvedValue({ count: 0 });
    });

    it("increments sessionVersion and clears active passkey challenges before destroying cookie", async () => {
        mocks.getActiveSession.mockResolvedValue({ userId: "u-1", username: "EMP001" });

        const res = await postLogout();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(mocks.transaction).toHaveBeenCalledOnce();
        expect(mocks.userUpdate).toHaveBeenCalledWith({
            where: { id: "u-1" },
            data: { sessionVersion: { increment: 1 } },
        });
        expect(mocks.challengeDeleteMany).toHaveBeenCalledWith({ where: { userId: "u-1" } });
        expect(mocks.destroySession).toHaveBeenCalledOnce();
    });

    it("still clears cookie and returns 200 when no active session exists", async () => {
        mocks.getActiveSession.mockResolvedValue(null);

        const res = await postLogout();
        expect(res.status).toBe(200);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(mocks.destroySession).toHaveBeenCalledOnce();
    });
});
