import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    leaveFindMany: vi.fn(),
    newsFindMany: vi.fn(),
    employeeFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        leaveRequest: {
            findMany: (...args: unknown[]) => mocks.leaveFindMany(...args),
        },
        newsItem: {
            findMany: (...args: unknown[]) => mocks.newsFindMany(...args),
        },
        employee: {
            findMany: (...args: unknown[]) => mocks.employeeFindMany(...args),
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

vi.mock("@/lib/logger", () => ({
    default: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    },
}));

import { requireAuth } from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { GET as calendarEventsGET } from "@/app/api/calendar/events/route";

describe("GET /api/calendar/events (Global Calendar Hub)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.leaveFindMany.mockResolvedValue([]);
        mocks.newsFindMany.mockResolvedValue([]);
        mocks.employeeFindMany.mockResolvedValue([]);
    });

    it("returns 401 when unauthenticated", async () => {
        vi.mocked(requireAuth).mockResolvedValue(null);

        const res = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=12&scope=employee"),
        );

        expect(res.status).toBe(401);
        expect(mocks.newsFindMany).not.toHaveBeenCalled();
        expect(mocks.leaveFindMany).not.toHaveBeenCalled();
    });

    it("blocks employee from escalating to scope=hr (403 Forbidden)", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const res = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=12&scope=hr"),
        );

        expect(res.status).toBe(403);
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
    });

    it("validates invalid scope, year, month, and unknown sources", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const badScope = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=12&scope=root"),
        );
        expect(badScope.status).toBe(400);

        const badMonth = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=13&scope=employee"),
        );
        expect(badMonth.status).toBe(400);

        const badSource = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=12&scope=employee&sources=secret"),
        );
        expect(badSource.status).toBe(400);
    });

    it("enforces employee privacy: approved-only leaves, audience-filtered WITS News, and never queries birthdays", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mocks.newsFindMany.mockResolvedValue([
            {
                id: "news-pub",
                title: "Townhall Akhir Tahun",
                category: "event",
                audience: "ALL",
                targetEmployeeIds: null,
                isPinned: true,
                eventStartDate: new Date("2026-12-18T00:00:00.000Z"),
                eventEndDate: new Date("2026-12-19T00:00:00.000Z"),
            },
            {
                id: "news-mine",
                title: "Briefing Tim IT",
                category: "announcement",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP001", "EMP009"],
                isPinned: false,
                eventStartDate: new Date("2026-12-20T00:00:00.000Z"),
                eventEndDate: new Date("2026-12-20T00:00:00.000Z"),
            },
            {
                id: "news-other",
                title: "Agenda Rahasia Divisi Lain",
                category: "announcement",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP002"],
                isPinned: false,
                eventStartDate: new Date("2026-12-20T00:00:00.000Z"),
                eventEndDate: new Date("2026-12-20T00:00:00.000Z"),
            },
        ]);

        mocks.leaveFindMany.mockResolvedValue([
            {
                id: "lv-1",
                startDate: new Date("2026-12-24T00:00:00.000Z"),
                endDate: new Date("2026-12-24T00:00:00.000Z"),
                employee: { name: "Daffa Fakhuddin Arrozy, S.T." },
            },
        ]);

        const res = await calendarEventsGET(
            new NextRequest(
                "http://localhost/api/calendar/events?year=2026&month=12&scope=employee&sources=news,leave,birthday",
            ),
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        // Birthday provider must NEVER be executed on employee scope even if passed in query
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();

        const json = await res.json();
        expect(json.scope).toBe("employee");
        expect(json.sources).toEqual(["news", "leave"]);
        expect(json.failedSources).toEqual([]);
        expect(json.events).toHaveLength(3);

        const newsEvents = json.events.filter((e: { source: string }) => e.source === "news");
        expect(newsEvents.map((e: { title: string }) => e.title)).toEqual([
            "Townhall Akhir Tahun",
            "Briefing Tim IT",
        ]);
        expect(newsEvents[0]).toMatchObject({
            id: "news:news-pub",
            startDate: "2026-12-18",
            endDate: "2026-12-19",
            badge: "Acara",
            href: "/employee/news?id=news-pub",
        });
        expect(newsEvents[1]).toMatchObject({
            id: "news:news-mine",
            badge: "Khusus Anda",
            href: "/employee/news?id=news-mine",
        });
        expect(JSON.stringify(json)).not.toContain("Agenda Rahasia Divisi Lain");
        expect(JSON.stringify(json)).not.toContain("EMP009");

        const leaveEvent = json.events.find((e: { source: string }) => e.source === "leave");
        expect(leaveEvent).toEqual({
            id: "leave:lv-1",
            source: "leave",
            title: "Daffa Fakhuddin Arrozy",
            startDate: "2026-12-24",
            endDate: "2026-12-24",
            tone: "info",
            badge: "(CUTI)",
        });
    });

    it("returns full HR view (all news, approved/pending leaves with types, and clamped birthdays)", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-hr",
            employeeId: null,
            role: "hr",
            permissions: [PERMISSIONS.HR_MANAGE],
        } as never);

        mocks.newsFindMany.mockResolvedValue([
            {
                id: "news-hr",
                title: "Audit ISO Internal",
                category: "policy",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP002"],
                isPinned: false,
                eventStartDate: new Date("2026-02-10T00:00:00.000Z"),
                eventEndDate: new Date("2026-02-10T00:00:00.000Z"),
            },
        ]);

        mocks.leaveFindMany.mockResolvedValue([
            {
                id: "lv-pend",
                employeeId: "EMP002",
                type: "sick",
                status: "pending",
                startDate: new Date("2026-02-14T00:00:00.000Z"),
                endDate: new Date("2026-02-15T00:00:00.000Z"),
                employee: { name: "Siti Rahma, S.E." },
            },
        ]);

        mocks.employeeFindMany.mockResolvedValue([
            {
                employeeId: "EMP010",
                name: "Budi Santoso, S.T.",
                // Leap day birthday in non-leap year 2026 -> should clamp safely to 2026-02-28
                privateProfile: { birthDate: new Date("1996-02-29T00:00:00.000Z") },
            },
        ]);

        const res = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=2&scope=hr"),
        );

        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.scope).toBe("hr");
        expect(json.sources).toEqual(["news", "birthday", "leave"]);
        expect(json.events).toHaveLength(3);

        expect(json.events.find((e: { source: string }) => e.source === "news")).toMatchObject({
            title: "Audit ISO Internal",
            badge: "Khusus",
            href: "/dashboard/news",
        });
        expect(json.events.find((e: { source: string }) => e.source === "leave")).toMatchObject({
            title: "Siti Rahma",
            badge: "Pending",
            tone: "warning",
            meta: { leaveType: "sick", status: "pending", employeeId: "EMP002" },
        });
        expect(json.events.find((e: { source: string }) => e.source === "birthday")).toMatchObject({
            title: "Budi Santoso",
            startDate: "2026-02-28",
            endDate: "2026-02-28",
            badge: "Ulang Tahun",
        });
    });

    it("isolates failing providers so healthy modules still render cleanly", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mocks.newsFindMany.mockRejectedValue(new Error("DB news timeout"));
        mocks.leaveFindMany.mockResolvedValue([
            {
                id: "lv-ok",
                startDate: new Date("2026-12-10T00:00:00.000Z"),
                endDate: new Date("2026-12-10T00:00:00.000Z"),
                employee: { name: "Arif Setiawan" },
            },
        ]);

        const res = await calendarEventsGET(
            new NextRequest("http://localhost/api/calendar/events?year=2026&month=12&scope=employee"),
        );

        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.failedSources).toEqual(["news"]);
        expect(json.events).toHaveLength(1);
        expect(json.events[0].title).toBe("Arif Setiawan");
    });
});
