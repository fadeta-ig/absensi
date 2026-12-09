import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    requireAuth: vi.fn(),
    leaveFindMany: vi.fn(),
    visitFindMany: vi.fn(),
    overtimeFindMany: vi.fn(),
    attendanceFindMany: vi.fn(),
    employeeFindMany: vi.fn(),
    letterFindMany: vi.fn(),
    getReadKeys: vi.fn(),
    getWIBHoursMinutes: vi.fn(),
    toWIBDateString: vi.fn(),
}));

vi.mock("@/lib/middleware/apiGuard", () => ({
    requireAuth: mocks.requireAuth,
    unauthorizedResponse: vi.fn(() => NextResponse.json({ error: "unauthorized" }, { status: 401 })),
    forbiddenResponse: vi.fn(() => NextResponse.json({ error: "forbidden" }, { status: 403 })),
    validateBody: vi.fn(),
    serverErrorResponse: vi.fn((_scope: string, err: unknown) =>
        NextResponse.json({ error: String(err) }, { status: 500 })
    ),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        leaveRequest: { findMany: mocks.leaveFindMany },
        visitReport: { findMany: mocks.visitFindMany },
        overtimeRequest: { findMany: mocks.overtimeFindMany },
        attendanceRecord: { findMany: mocks.attendanceFindMany },
        employee: { findMany: mocks.employeeFindMany },
        letterRequest: { findMany: mocks.letterFindMany },
    },
}));

vi.mock("@/lib/services/notificationReadService", () => ({
    getReadKeys: mocks.getReadKeys,
    markNotificationsRead: vi.fn(),
}));

vi.mock("@/lib/timezone", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/timezone")>();
    return {
        ...actual,
        getWIBHoursMinutes: mocks.getWIBHoursMinutes,
        toWIBDateString: mocks.toWIBDateString,
    };
});

import { GET } from "@/app/api/notifications/route";

describe("HR notifications GET — absent notification excludes pending/approved same-day leave", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.requireAuth.mockResolvedValue({
            userId: "u-hr",
            username: "hr-admin",
            permissions: ["hr.manage"],
        });
        mocks.toWIBDateString.mockReturnValue("2026-12-09");
        mocks.visitFindMany.mockResolvedValue([]);
        mocks.overtimeFindMany.mockResolvedValue([]);
        mocks.letterFindMany.mockResolvedValue([]);
        mocks.getReadKeys.mockResolvedValue(new Set());
    });

    it("mengecualikan karyawan yang sudah Clock-In maupun yang punya izin/cuti pending/approved hari ini setelah 09:00 WIB", async () => {
        mocks.getWIBHoursMinutes.mockReturnValue({ hours: 10, minutes: 15 });
        // 1) directHrPendingLeaves, 2) managerDecidedInfoLeaves, 3) activeTodayLeaves
        mocks.leaveFindMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                { employeeId: "EMP-SICK-PENDING" },
                { employeeId: "EMP-PERSONAL-APPROVED" },
            ]);
        mocks.attendanceFindMany.mockResolvedValueOnce([{ employeeId: "EMP-PRESENT" }]);
        mocks.employeeFindMany.mockResolvedValueOnce([
            { employeeId: "EMP-ALPA", name: "Tanpa Kabar" },
        ]);

        const res = await GET(new Request("http://localhost/api/notifications"));
        expect(res.status).toBe(200);
        const body = await res.json();

        expect(mocks.employeeFindMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    isActive: true,
                    employeeId: {
                        notIn: expect.arrayContaining([
                            "EMP-PRESENT",
                            "EMP-SICK-PENDING",
                            "EMP-PERSONAL-APPROVED",
                        ]),
                    },
                },
            })
        );

        const absentNotifs = body.notifications.filter((n: { type: string }) => n.type === "absent");
        expect(absentNotifs).toHaveLength(1);
        expect(absentNotifs[0].id).toBe("absent-EMP-ALPA");
    });

    it("tidak menjalankan query absensi/cuti hari ini sebelum jam 09:00 WIB", async () => {
        mocks.getWIBHoursMinutes.mockReturnValue({ hours: 8, minutes: 30 });
        mocks.leaveFindMany.mockResolvedValue([]);

        const res = await GET(new Request("http://localhost/api/notifications"));
        expect(res.status).toBe(200);
        expect(mocks.attendanceFindMany).not.toHaveBeenCalled();
        expect(mocks.employeeFindMany).not.toHaveBeenCalled();
    });
});
