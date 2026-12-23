import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS, SYSTEM_ROLES } from "@/lib/permissions";

const mocks = vi.hoisted(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-at-least-sixteen";
    return {
        requireAuth: vi.fn(),
        getEmployeeByEmployeeId: vi.fn(),
        listCredentials: vi.fn(),
    };
});

vi.mock("@/lib/middleware/apiGuard", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/middleware/apiGuard")>();
    return {
        ...actual,
        requireAuth: mocks.requireAuth,
    };
});

vi.mock("@/lib/services/employeeService", () => ({
    getEmployeeByEmployeeId: mocks.getEmployeeByEmployeeId,
}));

vi.mock("@/lib/services/passkeyService", () => ({
    listCredentials: mocks.listCredentials,
    PasskeyError: class extends Error {
        constructor(message: string, public statusCode = 400) {
            super(message);
        }
    },
}));

import { GET as getAuthMe } from "@/app/api/auth/me/route";
import { GET as getPasskeys } from "@/app/api/auth/passkeys/route";

describe("Auth & RBAC no-store caching safeguards (BUG-14)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.requireAuth.mockResolvedValue({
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
        mocks.getEmployeeByEmployeeId.mockResolvedValue(null);
        mocks.listCredentials.mockResolvedValue([]);
    });

    it("sets Cache-Control: private, no-store on GET /api/auth/me", async () => {
        const res = await getAuthMe();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
    });

    it("sets Cache-Control: private, no-store on GET /api/auth/passkeys", async () => {
        const res = await getPasskeys();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
    });

    it("configures Workbox NetworkOnly for /api/auth and RBAC/capability endpoints in next.config.ts", () => {
        const configSource = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
        expect(configSource).toContain('url.pathname.startsWith("/api/auth")');
        expect(configSource).toContain('url.pathname.startsWith("/api/users")');
        expect(configSource).toContain('url.pathname.startsWith("/api/ga/outsource-users")');
        expect(configSource).toContain('url.pathname.startsWith("/api/outsource/capabilities")');
        expect(configSource).toContain('url.pathname.endsWith("capabilities")');
        expect(configSource).toContain('handler: "NetworkOnly"');
    });
});
