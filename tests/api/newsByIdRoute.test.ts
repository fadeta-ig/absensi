import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    newsFindUnique: vi.fn(),
    employeeFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        newsItem: {
            findUnique: (...args: unknown[]) => mocks.newsFindUnique(...args),
        },
        employee: {
            findMany: (...args: unknown[]) => mocks.employeeFindMany(...args),
        },
    },
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: vi.fn(),
    unauthorizedResponse: vi.fn(() => NextResponse.json({ error: "unauthorized" }, { status: 401 })),
    serverErrorResponse: vi.fn((scope: string) =>
        NextResponse.json({ error: `internal:${scope}` }, { status: 500 }),
    ),
}));

import { requireAuth } from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { GET as newsByIdGET } from "@/app/api/news/[id]/route";

function newsRow(over: Record<string, unknown> = {}) {
    return {
        id: "news-1",
        title: "Townhall Akhir Tahun",
        content: "Detail agenda lengkap untuk seluruh karyawan.",
        category: "event",
        author: "Tim HR",
        createdAt: new Date("2026-12-09T02:00:00.000Z"),
        isPinned: true,
        mediaName: null,
        mediaUrl: null,
        audience: "ALL",
        targetEmployeeIds: null,
        eventStartDate: new Date("2026-12-18T00:00:00.000Z"),
        eventEndDate: new Date("2026-12-19T00:00:00.000Z"),
        ...over,
    };
}

describe("GET /api/news/[id]", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.employeeFindMany.mockResolvedValue([]);
    });

    it("returns 401 when unauthenticated", async () => {
        vi.mocked(requireAuth).mockResolvedValue(null);

        const res = await newsByIdGET(new NextRequest("http://localhost/api/news/news-1"), {
            params: Promise.resolve({ id: "news-1" }),
        });

        expect(res.status).toBe(401);
        expect(mocks.newsFindUnique).not.toHaveBeenCalled();
    });

    it("returns 400 for empty or oversized id", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-1",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const res = await newsByIdGET(new NextRequest("http://localhost/api/news/x"), {
            params: Promise.resolve({ id: "a".repeat(120) }),
        });

        expect(res.status).toBe(400);
        expect(mocks.newsFindUnique).not.toHaveBeenCalled();
    });

    it("returns 404 when a private SELECTED news item does not target the viewer", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mocks.newsFindUnique.mockResolvedValue(
            newsRow({
                id: "news-secret",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP002"],
            }),
        );

        const res = await newsByIdGET(new NextRequest("http://localhost/api/news/news-secret"), {
            params: Promise.resolve({ id: "news-secret" }),
        });

        expect(res.status).toBe(404);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
    });

    it("returns targeted news to an authorized employee with targetEmployeeIds redacted", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "EMP001",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mocks.newsFindUnique.mockResolvedValue(
            newsRow({
                id: "news-mine",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP001", "EMP009"],
            }),
        );

        const res = await newsByIdGET(new NextRequest("http://localhost/api/news/news-mine"), {
            params: Promise.resolve({ id: "news-mine" }),
        });

        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        const json = await res.json();
        expect(json.id).toBe("news-mine");
        expect(json.audience).toBe("SELECTED");
        expect(json.targetEmployeeIds).toBeNull();
        expect(json.eventStartDate).toBe("2026-12-18");
        expect(json.eventEndDate).toBe("2026-12-19");
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
    });

    it("returns full news including resolved targetEmployees to HR", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-hr",
            employeeId: null,
            role: "hr",
            permissions: [PERMISSIONS.HR_MANAGE],
        } as never);

        mocks.newsFindUnique.mockResolvedValue(
            newsRow({
                id: "news-hr",
                audience: "SELECTED",
                targetEmployeeIds: ["EMP002"],
            }),
        );
        mocks.employeeFindMany.mockResolvedValue([
            {
                employeeId: "EMP002",
                name: "Siti Rahma",
                departmentRel: { name: "Produksi" },
                positionRel: { name: "Staff" },
            },
        ]);

        const res = await newsByIdGET(new NextRequest("http://localhost/api/news/news-hr"), {
            params: Promise.resolve({ id: "news-hr" }),
        });

        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.targetEmployees).toEqual([
            { employeeId: "EMP002", name: "Siti Rahma", department: "Produksi", position: "Staff" },
        ]);
    });
});
