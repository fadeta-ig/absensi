import { beforeEach, describe, expect, it, vi } from "vitest";
import { jwtVerify } from "jose";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";
import { loginSchema, passkeyAuthVerifySchema } from "@/lib/validations/validationSchemas";

const mocks = vi.hoisted(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-sixteen";
    return {
        cookieSet: vi.fn(),
        cookieGet: vi.fn(),
        cookieDelete: vi.fn(),
    };
});

vi.mock("next/headers", () => ({
    cookies: vi.fn(async () => ({
        set: mocks.cookieSet,
        get: mocks.cookieGet,
        delete: mocks.cookieDelete,
    })),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {},
}));

import {
    createSession,
    SESSION_EXPIRES_IN,
    SESSION_MAX_AGE_SECONDS,
    type UserPrincipal,
} from "@/lib/auth";

const sampleUser: UserPrincipal = {
    userId: "user-1",
    username: "EMP001",
    name: "Karyawan Test",
    email: "emp@example.test",
    employeeId: "EMP001",
    employeeRecordId: "emp-rec-1",
    departmentId: null,
    divisionId: null,
    roles: [SYSTEM_ROLES.EMPLOYEE_USER],
    permissions: [PERMISSIONS.EMPLOYEE_SELF],
    primaryRole: SYSTEM_ROLES.EMPLOYEE_USER,
    role: "employee",
    sessionVersion: 1,
    hasSubordinates: false,
};

describe("Uniform 24-hour login session policy", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("creates an httpOnly strict session cookie with exact 24h maxAge and JWT exp", async () => {
        expect(SESSION_EXPIRES_IN).toBe("24h");
        expect(SESSION_MAX_AGE_SECONDS).toBe(86_400);

        await createSession(sampleUser);

        expect(mocks.cookieSet).toHaveBeenCalledTimes(1);
        const [name, token, options] = mocks.cookieSet.mock.calls[0];
        expect(name).toBe("session");
        expect(typeof token).toBe("string");
        expect(options).toEqual({
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            maxAge: 86_400,
            path: "/",
        });

        const secret = new TextEncoder().encode(process.env.JWT_SECRET);
        const { payload } = await jwtVerify(token, secret);
        expect(payload.userId).toBe("user-1");
        expect(typeof payload.iat).toBe("number");
        expect(typeof payload.exp).toBe("number");
        expect((payload.exp as number) - (payload.iat as number)).toBe(86_400);
    });

    it("strips legacy rememberMe field gracefully on login & passkey auth schemas", () => {
        const loginParsed = loginSchema.safeParse({
            employeeId: "EMP001",
            password: "secret",
            rememberMe: true,
        });
        expect(loginParsed.success).toBe(true);
        if (loginParsed.success) {
            expect("rememberMe" in loginParsed.data).toBe(false);
        }

        const passkeyParsed = passkeyAuthVerifySchema.safeParse({
            username: "EMP001",
            rememberMe: true,
            response: {
                id: "cred-1",
                rawId: "cred-1",
                type: "public-key",
                response: { clientDataJSON: "abc" },
            },
        });
        expect(passkeyParsed.success).toBe(true);
        if (passkeyParsed.success) {
            expect("rememberMe" in passkeyParsed.data).toBe(false);
        }
    });
});
