import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";
import { clearRateLimitStore } from "@/lib/middleware/rateLimit";

const mocks = vi.hoisted(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-sixteen";
    return {
        verifyAuthentication: vi.fn(),
        issuePrincipalForUserId: vi.fn(),
        createSession: vi.fn(),
        logAction: vi.fn(),
    };
});

vi.mock("@/lib/services/passkeyService", () => ({
    verifyAuthentication: mocks.verifyAuthentication,
    PasskeyError: class extends Error {
        constructor(message: string, public statusCode = 400) {
            super(message);
        }
    },
}));

vi.mock("@/lib/auth", () => ({
    issuePrincipalForUserId: mocks.issuePrincipalForUserId,
    createSession: mocks.createSession,
}));

vi.mock("@/lib/services/auditService", () => ({
    logAction: mocks.logAction,
}));

import { POST } from "@/app/api/auth/passkeys/auth-verify/route";

describe("POST /api/auth/passkeys/auth-verify uniform 24h session & employeeId (BUG-22, BUG-23)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearRateLimitStore();
        mocks.verifyAuthentication.mockResolvedValue({ userId: "u-1" });
        mocks.issuePrincipalForUserId.mockResolvedValue({
            userId: "u-1",
            username: "EMP001",
            name: "Karyawan",
            email: "emp@example.test",
            employeeId: "EMP001",
            roles: [SYSTEM_ROLES.EMPLOYEE_USER],
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
            primaryRole: SYSTEM_ROLES.EMPLOYEE_USER,
            role: "employee",
            hasSubordinates: false,
        });
        mocks.createSession.mockResolvedValue(undefined);
        mocks.logAction.mockResolvedValue(undefined);
    });

    it("issues a single-duration session via createSession(user), sets no-store header, and returns employeeId", async () => {
        const req = new NextRequest("http://localhost:3000/api/auth/passkeys/auth-verify", {
            method: "POST",
            headers: { "content-type": "application/json", "x-real-ip": "203.0.113.10" },
            body: JSON.stringify({
                username: null,
                response: {
                    id: "cred-1",
                    rawId: "cred-1",
                    type: "public-key",
                    response: { clientDataJSON: "abc" },
                },
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(mocks.createSession).toHaveBeenCalledTimes(1);
        expect(mocks.createSession).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-1" }));
        const json = await res.json();
        expect(json.employeeId).toBe("EMP001");
        expect(json.landingPath).toBe("/employee");
    });

    it("remains backward-compatible if an older cached client still sends rememberMe", async () => {
        const req = new NextRequest("http://localhost:3000/api/auth/passkeys/auth-verify", {
            method: "POST",
            headers: { "content-type": "application/json", "x-real-ip": "203.0.113.11" },
            body: JSON.stringify({
                username: "EMP001",
                rememberMe: true,
                response: {
                    id: "cred-1",
                    rawId: "cred-1",
                    type: "public-key",
                    response: { clientDataJSON: "abc" },
                },
            }),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);
        expect(mocks.createSession).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-1" }));
    });
});
