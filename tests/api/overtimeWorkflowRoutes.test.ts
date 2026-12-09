import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    validateBody: vi.fn(),
    getOvertimeRequests: vi.fn(),
    getOvertimeRequestById: vi.fn(),
    createOvertimeRequest: vi.fn(),
    createManagerAssignedOvertimes: vi.fn(),
    getManagerOvertimeRequests: vi.fn(),
    getManagerPendingOvertimeBreakdown: vi.fn(),
    updateOvertimeRequest: vi.fn(),
    updateOvertimeRequestsBulk: vi.fn(),
    acknowledgeOvertimeRequestsByHr: vi.fn(),
    deleteOvertimeRequest: vi.fn(),
    resolveActiveAssignedManager: vi.fn(),
    getActiveDirectSubordinates: vi.fn(),
    overtimeCount: vi.fn(),
    logAction: vi.fn(async () => undefined),
    notifyOvertimeSubmitted: vi.fn(async () => undefined),
    notifyOvertimeAssignedByManager: vi.fn(async () => undefined),
    notifyOvertimeDecided: vi.fn(async () => undefined),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: vi.fn(() => NextResponse.json({ error: "unauthorized" }, { status: 401 })),
    forbiddenResponse: vi.fn(() => NextResponse.json({ error: "forbidden" }, { status: 403 })),
    validateBody: mocks.validateBody,
    serverErrorResponse: vi.fn(() => NextResponse.json({ error: "internal" }, { status: 500 })),
}));

vi.mock("@/lib/services/overtimeService", async () => {
    const actual = await vi.importActual<typeof import("@/lib/services/overtimeService")>("@/lib/services/overtimeService");
    return {
        ...actual,
        getOvertimeRequests: mocks.getOvertimeRequests,
        getOvertimeRequestById: mocks.getOvertimeRequestById,
        createOvertimeRequest: mocks.createOvertimeRequest,
        createManagerAssignedOvertimes: mocks.createManagerAssignedOvertimes,
        getManagerOvertimeRequests: mocks.getManagerOvertimeRequests,
        getManagerPendingOvertimeBreakdown: mocks.getManagerPendingOvertimeBreakdown,
        updateOvertimeRequest: mocks.updateOvertimeRequest,
        updateOvertimeRequestsBulk: mocks.updateOvertimeRequestsBulk,
        acknowledgeOvertimeRequestsByHr: mocks.acknowledgeOvertimeRequestsByHr,
        deleteOvertimeRequest: mocks.deleteOvertimeRequest,
    };
});

vi.mock("@/lib/services/overtimeRoutingService", () => ({
    resolveActiveAssignedManager: mocks.resolveActiveAssignedManager,
    getActiveDirectSubordinates: mocks.getActiveDirectSubordinates,
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        overtimeRequest: { count: mocks.overtimeCount },
    },
}));

vi.mock("@/lib/services/auditService", () => ({
    actorFromSession: vi.fn((s: { userId?: string; username?: string; name?: string }) => ({
        type: "USER",
        userId: s.userId ?? "u-1",
        identifier: s.username ?? "USER",
        name: s.name ?? "User",
        role: "USER",
    })),
    logAction: mocks.logAction,
}));

vi.mock("@/lib/services/overtimeNotify", () => ({
    notifyOvertimeSubmitted: mocks.notifyOvertimeSubmitted,
    notifyOvertimeAssignedByManager: mocks.notifyOvertimeAssignedByManager,
    notifyOvertimeDecided: mocks.notifyOvertimeDecided,
}));

vi.mock("@/lib/logger", () => ({
    default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
    GET as overtimeGET,
    POST as overtimePOST,
    PUT as overtimePUT,
} from "@/app/api/overtime/route";
import {
    GET as mgrGET,
    POST as mgrPOST,
    PUT as mgrPUT,
} from "@/app/api/employee/overtime-approvals/route";
import { OvertimeForbiddenError } from "@/lib/services/overtimeService";

describe("Overtime API Routes RBAC & 3-Flow Contracts", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.logAction.mockResolvedValue(undefined);
        mocks.notifyOvertimeSubmitted.mockResolvedValue(undefined);
        mocks.notifyOvertimeAssignedByManager.mockResolvedValue(undefined);
        mocks.notifyOvertimeDecided.mockResolvedValue(undefined);
    });

    it("scopes GET /api/overtime?withContext=1 strictly to self even for linked HR_ADMIN", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-hr-linked",
            username: "EMP-HR",
            name: "HR Terhubung",
            employeeId: "EMP-HR",
            role: "hr",
            permissions: ["hr.manage", "employee.self"],
            hasSubordinates: false,
        });
        mocks.getOvertimeRequests.mockResolvedValue([{ id: "ot-own", employeeId: "EMP-HR" }]);
        mocks.resolveActiveAssignedManager.mockResolvedValue({ employeeId: "EMP-DIR", name: "Direktur" });

        const res = await overtimeGET(new NextRequest("http://localhost/api/overtime?withContext=1"));
        expect(res.status).toBe(200);
        expect(mocks.getOvertimeRequests).toHaveBeenCalledWith("EMP-HR");
        const body = await res.json();
        expect(body.directManager).toEqual({ employeeId: "EMP-DIR", name: "Direktur" });
        expect(body.overtimes).toHaveLength(1);
    });

    it("rejects POST /api/overtime for unlinked admin or account without employee.self", async () => {
        mocks.requireAuth.mockResolvedValueOnce({
            userId: "user-wig001",
            employeeId: null,
            role: "hr",
            permissions: ["hr.manage", "user.manage"],
        });
        expect((await overtimePOST(new NextRequest("http://localhost/api/overtime", { method: "POST" }))).status).toBe(403);

        mocks.requireAuth.mockResolvedValueOnce({
            userId: "user-clean",
            employeeId: "EMP-CLEAN",
            role: "cleaning",
            permissions: ["cleaning.execute"],
        });
        expect((await overtimePOST(new NextRequest("http://localhost/api/overtime", { method: "POST" }))).status).toBe(403);
    });

    it("allows HR acknowledge on PUT /api/overtime and rejects non-HR", async () => {
        mocks.requireAuth.mockResolvedValueOnce({
            userId: "user-emp",
            employeeId: "EMP-1",
            role: "employee",
            permissions: ["employee.self"],
        });
        mocks.validateBody.mockResolvedValueOnce({ data: { id: "ot-1", action: "acknowledge" } });
        expect((await overtimePUT(new NextRequest("http://localhost/api/overtime", { method: "PUT" }))).status).toBe(403);

        mocks.requireAuth.mockResolvedValueOnce({
            userId: "user-wig001",
            username: "WIG001",
            name: "Admin HR",
            employeeId: null,
            role: "hr",
            permissions: ["hr.manage"],
        });
        mocks.validateBody.mockResolvedValueOnce({ data: { ids: ["ot-1", "ot-2"], action: "acknowledge" } });
        mocks.acknowledgeOvertimeRequestsByHr.mockResolvedValueOnce({ acknowledgedCount: 2, ids: ["ot-1", "ot-2"] });

        const res = await overtimePUT(new NextRequest("http://localhost/api/overtime", { method: "PUT" }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ acknowledgedCount: 2, ids: ["ot-1", "ot-2"] });
    });

    it("returns 403 when HR attempts PUT decision on manager-owned overtime", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-wig001",
            username: "WIG001",
            name: "Admin HR",
            employeeId: null,
            role: "hr",
            permissions: ["hr.manage"],
        });
        mocks.validateBody.mockResolvedValue({ data: { id: "ot-mgr", status: "approved" } });
        mocks.getOvertimeRequestById.mockResolvedValue({
            id: "ot-mgr",
            employeeId: "EMP-1",
            assignedManagerId: "MGR-1",
            status: "pending",
        });
        mocks.updateOvertimeRequest.mockRejectedValue(
            new OvertimeForbiddenError("Pengajuan lembur ini menjadi wewenang atasan langsung karyawan."),
        );

        const res = await overtimePUT(new NextRequest("http://localhost/api/overtime", { method: "PUT" }));
        expect(res.status).toBe(403);
    });

    it("handles Flow 1 POST /api/employee/overtime-approvals batch assign and triggers Web Push notifications", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-mgr-46",
            username: "ID-25040046",
            name: "Budi Atasan",
            employeeId: "ID-25040046",
            role: "employee",
            permissions: ["employee.self"],
            hasSubordinates: true,
        });
        mocks.validateBody.mockResolvedValue({
            data: {
                employeeIds: ["ID-25020044", "ID-25020045"],
                date: "2026-12-10",
                startTime: "17:00",
                endTime: "19:00",
                reason: "Inventarisasi akhir bulan",
                isHoliday: false,
            },
        });
        mocks.createManagerAssignedOvertimes.mockResolvedValue({
            count: 2,
            created: [
                { id: "ot-a", employeeId: "ID-25020044", date: "2026-12-10", startTime: "17:00", endTime: "19:00", hours: 2, isHoliday: false, employee: { name: "Andi" } },
                { id: "ot-b", employeeId: "ID-25020045", date: "2026-12-10", startTime: "17:00", endTime: "19:00", hours: 2, isHoliday: false, employee: { name: "Citra" } },
            ],
        });

        const res = await mgrPOST(new NextRequest("http://localhost/api/employee/overtime-approvals", { method: "POST" }));
        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.count).toBe(2);
        expect(mocks.notifyOvertimeAssignedByManager).toHaveBeenCalledTimes(1);
    });

    it("returns countOnly metadata on GET /api/employee/overtime-approvals?countOnly=1 and blocks acknowledge on PUT", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-mgr-46",
            username: "ID-25040046",
            name: "Budi Atasan",
            employeeId: "ID-25040046",
            role: "employee",
            permissions: ["employee.self"],
            hasSubordinates: true,
        });
        mocks.getManagerPendingOvertimeBreakdown.mockResolvedValue({
            pendingCount: 3,
            pendingByEmployeeId: { "ID-25020044": 3 },
        });
        mocks.overtimeCount.mockResolvedValue(4);

        const getRes = await mgrGET(new NextRequest("http://localhost/api/employee/overtime-approvals?countOnly=1"));
        expect(getRes.status).toBe(200);
        expect(await getRes.json()).toEqual({
            hasAccess: true,
            hasSubordinates: true,
            pendingCount: 3,
            pendingByEmployeeId: { "ID-25020044": 3 },
            totalAssigned: 4,
        });

        mocks.validateBody.mockResolvedValue({ data: { id: "ot-1", action: "acknowledge" } });
        const putRes = await mgrPUT(new NextRequest("http://localhost/api/employee/overtime-approvals", { method: "PUT" }));
        expect(putRes.status).toBe(403);
    });
});
