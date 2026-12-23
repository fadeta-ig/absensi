// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { consumeAuthRedirectMessage, storeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { PERMISSIONS, SYSTEM_ROLES, resolveSafeRedirectPath } from "@/lib/permissions";

describe("authRedirectMessage sessionStorage resilience (BUG-21)", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        window.sessionStorage.clear();
    });

    it("stores and consumes redirect message normally", () => {
        storeAuthRedirectMessage("Sesi berakhir.");
        expect(consumeAuthRedirectMessage()).toBe("Sesi berakhir.");
        expect(consumeAuthRedirectMessage()).toBeNull();
    });

    it("does not throw when sessionStorage is blocked by browser privacy rules", () => {
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new DOMException("Blocked", "SecurityError");
        });
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new DOMException("Blocked", "SecurityError");
        });

        expect(() => storeAuthRedirectMessage("Halo")).not.toThrow();
        expect(consumeAuthRedirectMessage()).toBeNull();
    });
});

describe("resolveSafeRedirectPath open-redirect & RBAC guard (BUG-22)", () => {
    const employee = {
        roles: [SYSTEM_ROLES.EMPLOYEE_USER],
        permissions: [PERMISSIONS.EMPLOYEE_SELF],
        employeeId: "EMP001",
    };
    const hrOnly = {
        roles: [SYSTEM_ROLES.HR_ADMIN],
        permissions: [PERMISSIONS.HR_MANAGE, PERMISSIONS.EMPLOYEE_SELF],
        employeeId: "HR001",
    };
    const superAdmin = {
        roles: [SYSTEM_ROLES.SUPER_ADMIN],
        permissions: [PERMISSIONS.HR_MANAGE, PERMISSIONS.USER_MANAGE, PERMISSIONS.GA_MANAGE],
        employeeId: null,
    };
    const outsource = {
        roles: [SYSTEM_ROLES.OUTSOURCE_USER],
        permissions: [PERMISSIONS.OUTSOURCE_PORTAL],
        employeeId: null,
    };

    it("rejects external URLs, protocol-relative URLs, backslashes, /api, root /, and control chars", () => {
        for (const bad of [
            "https://evil.com/steal",
            "//evil.com/steal",
            "/\\evil.com",
            "/api/users",
            "/",
            "/employee\r\nSet-Cookie: x=1",
            "",
            null,
        ]) {
            expect(resolveSafeRedirectPath(bad, superAdmin)).toBeNull();
        }
    });

    it("enforces portal permissions on relative redirect paths", () => {
        expect(resolveSafeRedirectPath("/dashboard/payroll", employee)).toBeNull();
        expect(resolveSafeRedirectPath("/dashboard/users", hrOnly)).toBeNull();
        expect(resolveSafeRedirectPath("/dashboard/users", superAdmin)).toBe("/dashboard/users");
        expect(resolveSafeRedirectPath("/employee/leave", outsource)).toBeNull();
        expect(resolveSafeRedirectPath("/outsource/equipment?tab=open", outsource)).toBe("/outsource/equipment?tab=open");
        expect(resolveSafeRedirectPath("/employee/my-tasks?view=capa#top", employee)).toBe("/employee/my-tasks?view=capa#top");
        expect(resolveSafeRedirectPath("/scan/asset-123", employee)).toBe("/scan/asset-123");
    });
});
