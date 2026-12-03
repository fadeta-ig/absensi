import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    employeeFindUnique: vi.fn(),
    attendanceFindMany: vi.fn(),
    attendanceGroupBy: vi.fn(),
    visitFindMany: vi.fn(),
    visitCount: vi.fn(),
    leaveFindMany: vi.fn(),
    payslipFindMany: vi.fn(),
    assetFindMany: vi.fn(),
    resolveShiftForDate: vi.fn(),
    resolveShiftsForRange: vi.fn(),
    countWorkingDaysForEmployee: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        employee: { findUnique: mocks.employeeFindUnique },
        attendanceRecord: {
            findMany: mocks.attendanceFindMany,
            groupBy: mocks.attendanceGroupBy,
        },
        visitReport: {
            findMany: mocks.visitFindMany,
            count: mocks.visitCount,
        },
        leaveRequest: { findMany: mocks.leaveFindMany },
        payslipRecord: { findMany: mocks.payslipFindMany },
        asset: { findMany: mocks.assetFindMany },
    },
}));

vi.mock("@/lib/services/shiftAssignmentService", () => ({
    resolveShiftForDate: mocks.resolveShiftForDate,
    resolveShiftsForRange: mocks.resolveShiftsForRange,
    countWorkingDaysForEmployee: mocks.countWorkingDaysForEmployee,
}));

vi.mock("@/lib/logger", () => ({
    default: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import { prisma } from "@/lib/prisma";
import { getEmployee360Data } from "@/lib/services/analyticsService";

describe("analyticsService employee 360 leave totals (SSoT)", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.attendanceFindMany.mockResolvedValue([]);
        mocks.attendanceGroupBy.mockResolvedValue([]);
        mocks.visitFindMany.mockResolvedValue([]);
        mocks.visitCount.mockResolvedValue(0);
        mocks.payslipFindMany.mockResolvedValue([]);
        mocks.assetFindMany.mockResolvedValue([]);
        mocks.resolveShiftForDate.mockResolvedValue({
            shiftId: "shift-current",
            shiftName: "Shift Hari Ini",
            days: [],
            tolerance: { earlyCheckIn: 0, lateCheckIn: 0, earlyCheckOut: 0, lateCheckOut: 0 },
            source: "assignment",
        });
    });

    it("ID-25020044 regression: sick leaves never deduct annual quota and stats match SSoT (total=4, used=2 -> remaining=2)", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            id: "6526dc0b-7994-427f-98a9-e4e27d273ecd",
            employeeId: "ID-25020044",
            name: "Daffa Fakhuddin Arrozy, S.T.",
            gender: "Laki-Laki",
            employmentType: "PERMANENT",
            joinDate: new Date("2025-02-20T00:00:00.000Z"),
            employmentStartDate: null,
            employmentEndDate: null,
            probationEndDate: null,
            statusChangedAt: null,
            faceDescriptor: null,
            manager: null,
            locations: [],
            payrollComponents: [],
            departmentRel: null,
            divisionRel: null,
            positionRel: null,
            shiftId: "shift-non-op",
            totalLeave: 4,
            usedLeave: 2,
        });

        mocks.leaveFindMany.mockImplementation(async (args: { where?: { status?: string; type?: unknown } }) => {
            if (args.where?.status === "pending" && args.where?.type === "annual") {
                return [];
            }
            if (args.where?.status === "approved" && typeof args.where?.type === "object") {
                return [
                    { type: "sick", startDate: new Date("2026-09-23T00:00:00.000Z"), endDate: new Date("2026-09-23T00:00:00.000Z"), workingDays: 1 },
                    { type: "sick", startDate: new Date("2026-10-13T00:00:00.000Z"), endDate: new Date("2026-10-13T00:00:00.000Z"), workingDays: 1 },
                    { type: "sick", startDate: new Date("2026-11-10T00:00:00.000Z"), endDate: new Date("2026-11-10T00:00:00.000Z"), workingDays: 1 },
                    { type: "sick", startDate: new Date("2026-11-23T00:00:00.000Z"), endDate: new Date("2026-11-23T00:00:00.000Z"), workingDays: 1 },
                ];
            }
            return [];
        });

        const result = await getEmployee360Data("6526dc0b-7994-427f-98a9-e4e27d273ecd");

        expect(result?.stats.leaveTotal).toBe(4);
        expect(result?.stats.leaveUsed).toBe(2);
        expect(result?.stats.leaveRemaining).toBe(2);
        expect(result?.stats.leaveAvailable).toBe(2);
        expect(result?.stats.leavePending).toBe(0);
        expect(result?.stats.nonAnnualLeaveDays).toBe(4);
        expect(result?.stats.nonAnnualLeaveBreakdown?.sick).toBe(4);
        expect(result?.employee.leaveBalance?.remainingLeave).toBe(2);
        expect(result?.effectiveShift.name).toBe("Shift Hari Ini");
    });

    it("evaluates pending annual leaves without snapshot via dated roster to compute leaveAvailable", async () => {
        mocks.employeeFindUnique.mockResolvedValue({
            id: "employee-row-1",
            employeeId: "EMP001",
            name: "Budi",
            gender: "Laki-Laki",
            employmentType: "PERMANENT",
            joinDate: new Date("2020-01-01T00:00:00.000Z"),
            employmentStartDate: null,
            employmentEndDate: null,
            probationEndDate: null,
            statusChangedAt: null,
            faceDescriptor: null,
            manager: null,
            locations: [],
            payrollComponents: [],
            departmentRel: null,
            divisionRel: null,
            positionRel: null,
            shiftId: "shift-current",
            totalLeave: 12,
            usedLeave: 2,
        });

        mocks.leaveFindMany.mockImplementation(async (args: { where?: { status?: string; type?: unknown } }) => {
            if (args.where?.status === "pending" && args.where?.type === "annual") {
                return [
                    { startDate: new Date("2026-10-05T00:00:00.000Z"), endDate: new Date("2026-10-06T00:00:00.000Z"), workingDays: null },
                ];
            }
            return [];
        });
        mocks.countWorkingDaysForEmployee.mockResolvedValueOnce(2);

        const result = await getEmployee360Data("employee-row-1");

        expect(mocks.countWorkingDaysForEmployee).toHaveBeenCalledWith(
            prisma,
            "EMP001",
            "2026-10-05",
            "2026-10-06",
        );
        expect(result?.stats.leaveUsed).toBe(2);
        expect(result?.stats.leaveRemaining).toBe(10);
        expect(result?.stats.leavePending).toBe(2);
        expect(result?.stats.leaveAvailable).toBe(8);
    });
});
