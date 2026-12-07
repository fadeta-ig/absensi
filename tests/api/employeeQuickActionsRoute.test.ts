import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mockFindUnique = vi.fn();
const mockUpdate = vi.fn();

vi.mock("@/lib/prisma", () => ({
    prisma: {
        userAccount: {
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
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
import { DEFAULT_QUICK_ACTION_IDS } from "@/lib/constants/employeeQuickActions";
import { PERMISSIONS } from "@/lib/permissions";
import { GET, PUT } from "@/app/api/employee/quick-actions/route";

describe("/api/employee/quick-actions", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns 401 when unauthenticated and 403 without employee.self", async () => {
        vi.mocked(requireAuth).mockResolvedValueOnce(null);
        expect((await GET()).status).toBe(401);

        vi.mocked(requireAuth).mockResolvedValueOnce({
            userId: "u-hr",
            employeeId: null,
            permissions: [PERMISSIONS.HR_MANAGE],
        } as never);
        expect((await GET()).status).toBe(403);
    });

    it("returns system defaults when homeQuickActions is null, and custom items when saved", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-1",
            employeeId: "ID-25020044",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        mockFindUnique.mockResolvedValueOnce({ homeQuickActions: null });
        const defaultRes = await GET();
        expect(defaultRes.status).toBe(200);
        expect(defaultRes.headers.get("cache-control")).toBe("private, no-store");
        expect(await defaultRes.json()).toEqual({
            items: [...DEFAULT_QUICK_ACTION_IDS],
            isCustom: false,
        });

        mockFindUnique.mockResolvedValueOnce({
            homeQuickActions: JSON.stringify(["schedule", "leave", "todos"]),
        });
        const customRes = await GET();
        expect(customRes.status).toBe(200);
        expect(await customRes.json()).toEqual({
            items: ["schedule", "leave", "todos"],
            isCustom: true,
        });
    });

    it("rejects invalid IDs, empty lists, or >7 items on PUT with 400", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-1",
            employeeId: "ID-25020044",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);

        const unknownRes = await PUT(
            new NextRequest("http://localhost/api/employee/quick-actions", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items: ["leave", "javascript:alert(1)"] }),
            }),
        );
        expect(unknownRes.status).toBe(400);

        const emptyRes = await PUT(
            new NextRequest("http://localhost/api/employee/quick-actions", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items: [] }),
            }),
        );
        expect(emptyRes.status).toBe(400);

        const tooManyRes = await PUT(
            new NextRequest("http://localhost/api/employee/quick-actions", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    items: [
                        "leave",
                        "payslip",
                        "overtime",
                        "visits",
                        "documents",
                        "appointments",
                        "my-tasks",
                        "todos",
                    ],
                }),
            }),
        );
        expect(tooManyRes.status).toBe(400);
        expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("saves deduplicated custom selection and clears column on reset or exact default match", async () => {
        vi.mocked(requireAuth).mockResolvedValue({
            userId: "u-1",
            employeeId: "ID-25020044",
            permissions: [PERMISSIONS.EMPLOYEE_SELF],
        } as never);
        mockUpdate.mockResolvedValue({ id: "u-1" });

        const saveRes = await PUT(
            new NextRequest("http://localhost/api/employee/quick-actions", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ items: ["todos", "leave", "todos", "schedule"] }),
            }),
        );
        expect(saveRes.status).toBe(200);
        expect(await saveRes.json()).toEqual({
            items: ["todos", "leave", "schedule"],
            isCustom: true,
        });
        expect(mockUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "u-1" },
                data: { homeQuickActions: JSON.stringify(["todos", "leave", "schedule"]) },
            }),
        );

        const resetRes = await PUT(
            new NextRequest("http://localhost/api/employee/quick-actions", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reset: true }),
            }),
        );
        expect(resetRes.status).toBe(200);
        expect(await resetRes.json()).toEqual({
            items: [...DEFAULT_QUICK_ACTION_IDS],
            isCustom: false,
        });
        expect(mockUpdate).toHaveBeenLastCalledWith(
            expect.objectContaining({
                where: { id: "u-1" },
                data: { homeQuickActions: null },
            }),
        );
    });
});
