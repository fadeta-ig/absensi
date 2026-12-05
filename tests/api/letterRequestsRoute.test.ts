import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mockFindMany = vi.fn();
const mockFindUnique = vi.fn();
const mockCreate = vi.fn();
const mockUpdate = vi.fn();

vi.mock("@/lib/prisma", () => ({
    prisma: {
        letterRequest: {
            findMany: (...args: unknown[]) => mockFindMany(...args),
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
            create: (...args: unknown[]) => mockCreate(...args),
            update: (...args: unknown[]) => mockUpdate(...args),
        },
    },
}));

vi.mock("@/lib/auth", () => ({
    getActiveSession: vi.fn(),
}));

vi.mock("@/lib/middleware/apiGuard", async () => {
    const actual = await vi.importActual<typeof import("@/lib/middleware/apiGuard")>(
        "@/lib/middleware/apiGuard",
    );
    return {
        ...actual,
        requireAuth: vi.fn(),
        unauthorizedResponse: vi.fn(() => NextResponse.json({ error: "unauthorized" }, { status: 401 })),
        forbiddenResponse: vi.fn(() => NextResponse.json({ error: "forbidden" }, { status: 403 })),
        serverErrorResponse: vi.fn((scope: string) =>
            NextResponse.json({ error: `internal:${scope}` }, { status: 500 }),
        ),
    };
});

import { requireAuth } from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { GET, PATCH, POST } from "@/app/api/letter-requests/route";

describe("/api/letter-requests", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns 401 on GET/POST/PATCH when unauthenticated", async () => {
        vi.mocked(requireAuth).mockResolvedValue(null);

        expect((await GET()).status).toBe(401);
        expect(
            (
                await POST(
                    new NextRequest("http://localhost/api/letter-requests", {
                        method: "POST",
                        body: JSON.stringify({ type: "SK_KERJA", purpose: "Pengajuan KPR" }),
                    }),
                )
            ).status,
        ).toBe(401);
        expect(
            (
                await PATCH(
                    new NextRequest("http://localhost/api/letter-requests", {
                        method: "PATCH",
                        body: JSON.stringify({ id: "l-1", status: "READY" }),
                    }),
                )
            ).status,
        ).toBe(401);
    });

    it("scopes GET to own employee requests and sets private no-store", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "ID-25020044",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mockFindMany.mockResolvedValue([
            {
                id: "lr-1",
                employeeId: "ID-25020044",
                type: "SK_KERJA",
                purpose: "Pengajuan KPR",
                status: "PENDING",
                notes: null,
                createdAt: new Date("2026-12-05T00:00:00.000Z"),
                updatedAt: new Date("2026-12-05T00:00:00.000Z"),
            },
        ]);

        const res = await GET();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(mockFindMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { employeeId: "ID-25020044" },
            }),
        );
        const body = await res.json();
        expect(body).toHaveLength(1);
        expect(body[0].id).toBe("lr-1");
    });

    it("rejects whitespace-only or <5 char purpose on POST with 400", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "ID-25020044",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const res = await POST(
            new NextRequest("http://localhost/api/letter-requests", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: "SK_KERJA", purpose: "     " }),
            }),
        );

        expect(res.status).toBe(400);
        expect(mockCreate).not.toHaveBeenCalled();
    });

    it("creates trimmed PENDING request on POST and returns 201", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-emp",
            employeeId: "ID-25020044",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mockCreate.mockResolvedValue({
            id: "lr-2",
            employeeId: "ID-25020044",
            type: "BPJS",
            purpose: "Klaim kesehatan keluarga",
            status: "PENDING",
            notes: null,
            createdAt: new Date("2026-12-05T00:00:00.000Z"),
            updatedAt: new Date("2026-12-05T00:00:00.000Z"),
        });

        const res = await POST(
            new NextRequest("http://localhost/api/letter-requests", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: "BPJS", purpose: "  Klaim kesehatan keluarga  " }),
            }),
        );

        expect(res.status).toBe(201);
        expect(mockCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                data: {
                    employeeId: "ID-25020044",
                    type: "BPJS",
                    purpose: "Klaim kesehatan keluarga",
                    status: "PENDING",
                },
            }),
        );
    });

    it("forbids non-HR PATCH and maps missing letter ID to 404 for HR", async () => {
        vi.mocked(requireAuth).mockResolvedValueOnce({
            userId: "u-emp",
            employeeId: "ID-25020044",
            role: "employee",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const forbiddenRes = await PATCH(
            new NextRequest("http://localhost/api/letter-requests", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: "lr-1", status: "READY" }),
            }),
        );
        expect(forbiddenRes.status).toBe(403);

        vi.mocked(requireAuth).mockResolvedValueOnce({
            userId: "u-hr",
            username: "WIG001",
            role: "hr",
            permissions: [PERMISSIONS.HR_MANAGE],
        } as never);
        mockFindUnique.mockResolvedValueOnce(null);

        const notFoundRes = await PATCH(
            new NextRequest("http://localhost/api/letter-requests", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: "missing", status: "READY" }),
            }),
        );
        expect(notFoundRes.status).toBe(404);
    });
});
