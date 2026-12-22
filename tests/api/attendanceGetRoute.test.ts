import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    unauthorizedResponse: vi.fn(() => new Response(JSON.stringify({ error: "unauth" }), { status: 401 })),
    forbiddenResponse: vi.fn(() => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })),
    serverErrorResponse: vi.fn(() => new Response(JSON.stringify({ error: "server" }), { status: 500 })),
    getAttendanceRecords: vi.fn(),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: mocks.unauthorizedResponse,
    forbiddenResponse: mocks.forbiddenResponse,
    serverErrorResponse: mocks.serverErrorResponse,
    parseFormData: vi.fn(),
}));

vi.mock("@/lib/services/attendanceService", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/services/attendanceService")>();
    return {
        ...actual,
        getAttendanceRecords: mocks.getAttendanceRecords,
    };
});

import { GET } from "@/app/api/attendance/route";

describe("GET /api/attendance", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getAttendanceRecords.mockResolvedValue([]);
    });

    it("rejects unauthenticated requests with 401", async () => {
        mocks.requireAuth.mockResolvedValue(null);
        const res = await GET(new NextRequest("http://localhost/api/attendance"));
        expect(res.status).toBe(401);
        expect(mocks.getAttendanceRecords).not.toHaveBeenCalled();
    });

    it("passes validated startDate and endDate to getAttendanceRecords for HR", async () => {
        mocks.requireAuth.mockResolvedValue({ employeeId: "HR001", permissions: ["hr.manage"] });
        const res = await GET(
            new NextRequest("http://localhost/api/attendance?employeeId=EMP001&startDate=2026-09-01&endDate=2026-09-30")
        );

        expect(res.status).toBe(200);
        expect(mocks.getAttendanceRecords).toHaveBeenCalledWith("EMP001", {
            startDate: "2026-09-01",
            endDate: "2026-09-30",
        });
    });

    it("forces self employeeId scope for non-HR users even when querying dateRange", async () => {
        mocks.requireAuth.mockResolvedValue({ employeeId: "EMP002", permissions: ["employee.self"] });
        const res = await GET(
            new NextRequest("http://localhost/api/attendance?employeeId=EMP999&startDate=2026-09-01")
        );

        expect(res.status).toBe(200);
        expect(mocks.getAttendanceRecords).toHaveBeenCalledWith("EMP002", {
            startDate: "2026-09-01",
            endDate: undefined,
        });
    });

    it("rejects invalid calendar dates and reversed date ranges with 400", async () => {
        mocks.requireAuth.mockResolvedValue({ employeeId: "HR001", permissions: ["hr.manage"] });

        const badDateRes = await GET(
            new NextRequest("http://localhost/api/attendance?startDate=2026-02-30&endDate=2026-03-01")
        );
        expect(badDateRes.status).toBe(400);

        const reversedRes = await GET(
            new NextRequest("http://localhost/api/attendance?startDate=2026-09-30&endDate=2026-09-01")
        );
        expect(reversedRes.status).toBe(400);

        expect(mocks.getAttendanceRecords).not.toHaveBeenCalled();
    });
});
