import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    unauthorizedResponse: vi.fn(() => new Response(null, { status: 401 })),
    forbiddenResponse: vi.fn(() => new Response(null, { status: 403 })),
    serverErrorResponse: vi.fn(() => new Response(null, { status: 500 })),
    employeeFindMany: vi.fn(),
    attendanceFindMany: vi.fn(),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: mocks.unauthorizedResponse,
    forbiddenResponse: mocks.forbiddenResponse,
    serverErrorResponse: mocks.serverErrorResponse,
}));
vi.mock("@/lib/prisma", () => ({
    prisma: {
        employee: { findMany: mocks.employeeFindMany },
        attendanceRecord: { findMany: mocks.attendanceFindMany },
    },
}));

import { GET } from "@/app/api/export/route";

describe("attendance matrix export", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.requireAuth.mockResolvedValue({ role: "hr", permissions: ["hr.manage"] });
        mocks.employeeFindMany.mockResolvedValue([{
            employeeId: "EMP001",
            name: "Budi",
            departmentRel: { name: "IT" },
            positionRel: { name: "Staff" },
        }]);
        mocks.attendanceFindMany.mockResolvedValue([{
            id: "attendance-1",
            employeeId: "EMP001",
            date: new Date("2026-09-28T00:00:00.000Z"),
            clockIn: new Date("2026-09-28T16:00:00.000Z"),
            clockOut: new Date("2026-09-29T00:00:00.000Z"),
            status: "present",
            notes: "Tugas inventaris",
            isOffDay: true,
            offDayReason: "Piket akhir pekan",
        }]);
    });

    it("retains clock times and includes notes plus off-day reason in each matrix date cell", async () => {
        const response = await GET(new NextRequest(
            "http://localhost/api/export?type=attendance&startDate=2026-09-28&endDate=2026-09-28&mode=matrix&format=preview"
        ));

        expect(response.status).toBe(200);
        const payload = await response.json();
        expect(payload.headers).toContain("09-28");
        expect(payload.data[0]["09-28"]).toBe(
            "23:00\n07:00\nCatatan: Tugas inventaris\nAlasan libur: Piket akhir pekan"
        );
        // Default status filter adalah karyawan aktif
        expect(mocks.employeeFindMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isActive: true }),
            })
        );
    });

    it("supports status=inactive and status=all as well as master division fallback via department", async () => {
        const inactiveRes = await GET(new NextRequest(
            "http://localhost/api/export?type=attendance&startDate=2026-09-28&endDate=2026-09-28&mode=matrix&format=preview&status=inactive&divisionId=div-1"
        ));
        expect(inactiveRes.status).toBe(200);
        expect(mocks.employeeFindMany).toHaveBeenLastCalledWith(
            expect.objectContaining({
                where: {
                    isActive: false,
                    OR: [
                        { divisionId: "div-1" },
                        { divisionId: null, departmentRel: { divisionId: "div-1" } },
                    ],
                },
            })
        );

        const allRes = await GET(new NextRequest(
            "http://localhost/api/export?type=attendance&startDate=2026-09-28&endDate=2026-09-28&mode=matrix&format=preview&status=all"
        ));
        expect(allRes.status).toBe(200);
        const allWhere = mocks.employeeFindMany.mock.calls.at(-1)?.[0]?.where as Record<string, unknown>;
        expect(allWhere).not.toHaveProperty("isActive");
    });

    it("rejects invalid status with 400 and returns 404 early when no employees match filter", async () => {
        const invalidRes = await GET(new NextRequest(
            "http://localhost/api/export?type=attendance&startDate=2026-09-28&endDate=2026-09-28&status=invalid&format=preview"
        ));
        expect(invalidRes.status).toBe(400);
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();

        mocks.employeeFindMany.mockResolvedValueOnce([]);
        const emptyRes = await GET(new NextRequest(
            "http://localhost/api/export?type=attendance&startDate=2026-09-28&endDate=2026-09-28&status=inactive&format=preview"
        ));
        expect(emptyRes.status).toBe(404);
        expect(mocks.attendanceFindMany).not.toHaveBeenCalled();

        mocks.employeeFindMany.mockClear();
        const badDateRes = await GET(new NextRequest(
            "http://localhost/api/export?type=attendance&startDate=2026-09-30&endDate=2026-09-28&format=preview"
        ));
        expect(badDateRes.status).toBe(400);
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
    });
});
