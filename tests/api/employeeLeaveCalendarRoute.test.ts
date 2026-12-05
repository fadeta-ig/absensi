import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mockFindMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
    prisma: {
        leaveRequest: {
            findMany: (...args: unknown[]) => mockFindMany(...args),
        },
    },
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: vi.fn(),
    unauthorizedResponse: vi.fn(() => NextResponse.json({ error: "unauthorized" }, { status: 401 })),
    forbiddenResponse: vi.fn(() => NextResponse.json({ error: "forbidden" }, { status: 403 })),
    serverErrorResponse: vi.fn((scope: string) =>
        NextResponse.json({ error: `internal:${scope}` }, { status: 500 }),
    ),
}));

import { requireAuth } from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { GET as employeeLeaveCalendarGET } from "@/app/api/employee/leave-calendar/route";

describe("GET /api/employee/leave-calendar", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns 401 when unauthenticated", async () => {
        vi.mocked(requireAuth).mockResolvedValue(null);

        const res = await employeeLeaveCalendarGET(
            new NextRequest("http://localhost/api/employee/leave-calendar?year=2026&month=12"),
        );

        expect(res.status).toBe(401);
        expect(mockFindMany).not.toHaveBeenCalled();
    });

    it("returns 403 without employee.self permission or employeeId", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-hr",
            employeeId: null,
            permissions: [PERMISSIONS.HR_MANAGE],
        } as never);

        const res = await employeeLeaveCalendarGET(
            new NextRequest("http://localhost/api/employee/leave-calendar?year=2026&month=12"),
        );

        expect(res.status).toBe(403);
        expect(mockFindMany).not.toHaveBeenCalled();
    });

    it("returns 400 for invalid year or month query params", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-1",
            employeeId: "EMP001",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const badYear = await employeeLeaveCalendarGET(
            new NextRequest("http://localhost/api/employee/leave-calendar?year=1800&month=12"),
        );
        expect(badYear.status).toBe(400);

        const badMonth = await employeeLeaveCalendarGET(
            new NextRequest("http://localhost/api/employee/leave-calendar?year=2026&month=13"),
        );
        expect(badMonth.status).toBe(400);
        expect(mockFindMany).not.toHaveBeenCalled();
    });

    it("returns only approved leaves with stripped academic titles and zero reason/PII fields", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-1",
            employeeId: "EMP001",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mockFindMany.mockResolvedValue([
            {
                id: "lv-1",
                type: "annual",
                startDate: new Date("2026-12-24T00:00:00.000Z"),
                endDate: new Date("2026-12-24T00:00:00.000Z"),
                employee: {
                    name: "Ir. Anang Siswanto, ST.,MT.,IPM., ASEAN ENG., MBA",
                },
            },
            {
                id: "lv-2",
                type: "sick",
                startDate: new Date("2026-12-05T00:00:00.000Z"),
                endDate: new Date("2026-12-06T00:00:00.000Z"),
                employee: {
                    name: "Daffa Fakhuddin Arrozy, S.T.",
                },
            },
            {
                // Out-of-month edge row caught by 1-day DB buffer should be filtered out
                id: "lv-outside",
                type: "personal",
                startDate: new Date("2026-11-30T00:00:00.000Z"),
                endDate: new Date("2026-11-30T00:00:00.000Z"),
                employee: {
                    name: "Vina Hanifa, S.T.",
                },
            },
        ]);

        const res = await employeeLeaveCalendarGET(
            new NextRequest("http://localhost/api/employee/leave-calendar?year=2026&month=12"),
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");

        // Verify query only asks for approved leaves and minimal non-sensitive fields
        expect(mockFindMany).toHaveBeenCalledTimes(1);
        const queryArg = mockFindMany.mock.calls[0][0];
        expect(queryArg.where.status).toBe("approved");
        expect(queryArg.select).toEqual({
            id: true,
            type: true,
            startDate: true,
            endDate: true,
            employee: {
                select: {
                    name: true,
                },
            },
        });
        expect(queryArg.select).not.toHaveProperty("reason");
        expect(queryArg.select).not.toHaveProperty("attachment");
        expect(queryArg.select).not.toHaveProperty("employeeId");

        const json = await res.json();
        expect(json.year).toBe(2026);
        expect(json.month).toBe(12);
        expect(json.serverWibDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(json.items).toEqual([
            {
                id: "lv-2",
                name: "Daffa Fakhuddin Arrozy",
                type: "sick",
                startDate: "2026-12-05",
                endDate: "2026-12-06",
            },
            {
                id: "lv-1",
                name: "Anang Siswanto",
                type: "annual",
                startDate: "2026-12-24",
                endDate: "2026-12-24",
            },
        ]);

        for (const item of json.items) {
            expect(Object.keys(item).sort()).toEqual(["endDate", "id", "name", "startDate", "type"]);
        }
    });
});
