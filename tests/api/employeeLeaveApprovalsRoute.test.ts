import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    validateBody: vi.fn(),
    getManagerLeaveRequests: vi.fn(),
    getManagerPendingLeaveBreakdown: vi.fn(),
    updateLeaveRequest: vi.fn(),
    updateLeaveRequestsBulk: vi.fn(),
    leaveCount: vi.fn(),
    employeeFindUnique: vi.fn(),
    employeeFindMany: vi.fn(),
    logAction: vi.fn(async () => undefined),
    notifyLeaveDecided: vi.fn(async () => undefined),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: vi.fn(() => NextResponse.json({ error: "unauthorized" }, { status: 401 })),
    forbiddenResponse: vi.fn(() => NextResponse.json({ error: "forbidden" }, { status: 403 })),
    validateBody: mocks.validateBody,
    serverErrorResponse: vi.fn(() => NextResponse.json({ error: "internal" }, { status: 500 })),
}));

vi.mock("@/lib/services/leaveService", async () => {
    const actual = await vi.importActual<typeof import("@/lib/services/leaveService")>("@/lib/services/leaveService");
    return {
        ...actual,
        getManagerLeaveRequests: mocks.getManagerLeaveRequests,
        getManagerPendingLeaveBreakdown: mocks.getManagerPendingLeaveBreakdown,
        updateLeaveRequest: mocks.updateLeaveRequest,
        updateLeaveRequestsBulk: mocks.updateLeaveRequestsBulk,
    };
});

vi.mock("@/lib/prisma", () => ({
    prisma: {
        leaveRequest: { count: mocks.leaveCount },
        employee: {
            findUnique: mocks.employeeFindUnique,
            findMany: mocks.employeeFindMany,
        },
    },
}));

vi.mock("@/lib/services/auditService", () => ({
    actorFromSession: vi.fn(() => ({ id: "user-mgr-46" })),
    logAction: mocks.logAction,
}));

vi.mock("@/lib/services/leaveNotify", () => ({
    notifyLeaveDecided: mocks.notifyLeaveDecided,
}));

vi.mock("@/lib/logger", () => ({
    default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { GET, PUT } from "@/app/api/employee/leave-approvals/route";
import { LeaveForbiddenError } from "@/lib/services/leaveService";

describe("/api/employee/leave-approvals", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.logAction.mockResolvedValue(undefined);
        mocks.notifyLeaveDecided.mockResolvedValue(undefined);
    });

    it("rejects unauthenticated and non-employee sessions", async () => {
        mocks.requireAuth.mockResolvedValueOnce(null);
        expect((await GET(new NextRequest("http://localhost/api/employee/leave-approvals"))).status).toBe(401);

        mocks.requireAuth.mockResolvedValueOnce({
            userId: "user-wig001",
            employeeId: null,
            permissions: ["hr.manage"],
            hasSubordinates: false,
        });
        expect((await GET(new NextRequest("http://localhost/api/employee/leave-approvals"))).status).toBe(403);
    });

    it("returns lightweight badge count and per-employee breakdown on GET ?countOnly=1", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-mgr-46",
            employeeId: "ID-25040046",
            name: "Atasan Langsung",
            permissions: ["employee.self"],
            hasSubordinates: true,
        });
        mocks.getManagerPendingLeaveBreakdown.mockResolvedValue({
            pendingCount: 2,
            pendingByEmployeeId: { "ID-25020044": 2 },
        });
        mocks.leaveCount.mockResolvedValue(5);

        const res = await GET(new NextRequest("http://localhost/api/employee/leave-approvals?countOnly=1"));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toEqual({
            hasAccess: true,
            hasSubordinates: true,
            pendingCount: 2,
            pendingByEmployeeId: { "ID-25020044": 2 },
            totalAssigned: 5,
        });
    });

    it("supports optional ?employeeId filter for Profil 360 leave approval tab", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-mgr-46",
            employeeId: "ID-25040046",
            name: "Atasan Langsung",
            permissions: ["employee.self"],
            hasSubordinates: true,
        });
        mocks.getManagerLeaveRequests.mockResolvedValue([
            { id: "lv-sub-1", employeeId: "ID-25020044", status: "pending" },
        ]);

        const res = await GET(
            new NextRequest("http://localhost/api/employee/leave-approvals?employeeId=ID-25020044"),
        );
        expect(res.status).toBe(200);
        expect(mocks.getManagerLeaveRequests).toHaveBeenCalledWith("ID-25040046", "ID-25020044");
        const body = await res.json();
        expect(body.pendingCount).toBe(1);
        expect(body.leaves).toHaveLength(1);
    });

    it("approves subordinate leave via PUT with manager authContext, logs audit, and sends notifications", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-mgr-46",
            employeeId: "ID-25040046",
            name: "Atasan Langsung",
            permissions: ["employee.self"],
            hasSubordinates: true,
        });
        mocks.validateBody.mockResolvedValue({
            data: {
                id: "lv-sub-1",
                status: "approved",
                decisionNote: "Disetujui ya",
                reason: "Alasan palsu tidak boleh diteruskan",
                attachment: "data:image/png;base64,fake",
            },
        });
        mocks.updateLeaveRequest.mockResolvedValue({
            id: "lv-sub-1",
            employeeId: "ID-25020044",
            type: "annual",
            startDate: "2026-12-10",
            endDate: "2026-12-11",
            status: "approved",
        });
        mocks.employeeFindUnique.mockResolvedValue({ name: "Karyawan Bawahan" });

        const res = await PUT(
            new NextRequest("http://localhost/api/employee/leave-approvals", {
                method: "PUT",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({}),
            }),
        );

        expect(res.status).toBe(200);
        expect(mocks.updateLeaveRequest).toHaveBeenCalledWith(
            "lv-sub-1",
            { status: "approved", decisionNote: "Disetujui ya" },
            expect.anything(),
            expect.objectContaining({
                mode: "manager",
                employeeId: "ID-25040046",
                displayName: "Atasan Langsung",
            }),
        );
        expect(mocks.logAction).toHaveBeenCalledWith(
            "MANAGER_LEAVE_APPROVED",
            "LEAVE_REQUEST",
            expect.anything(),
            "lv-sub-1",
            expect.objectContaining({ managerEmployeeId: "ID-25040046" }),
        );
        expect(mocks.notifyLeaveDecided).toHaveBeenCalledWith(
            expect.objectContaining({
                leaveId: "lv-sub-1",
                employeeId: "ID-25020044",
                hadAssignedManager: true,
            }),
        );
    });

    it("returns 403 when manager tries action=acknowledge or LeaveForbiddenError is thrown", async () => {
        mocks.requireAuth.mockResolvedValue({
            userId: "user-mgr-46",
            employeeId: "ID-25040046",
            name: "Atasan Langsung",
            permissions: ["employee.self"],
            hasSubordinates: true,
        });
        mocks.validateBody.mockResolvedValueOnce({
            data: { id: "lv-sub-1", action: "acknowledge" },
        });
        const ackRes = await PUT(new NextRequest("http://localhost/api/employee/leave-approvals", { method: "PUT" }));
        expect(ackRes.status).toBe(403);

        mocks.validateBody.mockResolvedValueOnce({
            data: { id: "lv-other-1", status: "approved" },
        });
        mocks.updateLeaveRequest.mockRejectedValueOnce(new LeaveForbiddenError("Bukan atasan langsung"));
        const forbiddenRes = await PUT(new NextRequest("http://localhost/api/employee/leave-approvals", { method: "PUT" }));
        expect(forbiddenRes.status).toBe(403);
    });
});
