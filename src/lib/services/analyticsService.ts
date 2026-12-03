import { prisma } from "../prisma";
import { Employee, AttendanceRecord, VisitReport, LeaveRequest, PayslipRecord } from "@/types";
import { AssetWithHistory } from "../types/asset";
import { toDateString, toISOOrNull } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import { resolveShiftForDate } from "@/lib/services/shiftAssignmentService";
import { getEmployeeLeaveSummary, type NonAnnualLeaveBreakdown } from "@/lib/services/leaveBalanceService";
import logger from "@/lib/logger";
import type {
    AttendanceRecord as DbAttendanceRecord,
    VisitReport as DbVisitReport,
    Prisma,
} from "@prisma/client";

// --- Internal Mappers ---
type Employee360Row = Prisma.EmployeeGetPayload<{
    include: {
        locations: true;
        payrollComponents: { include: { component: true } };
        manager: true;
        departmentRel: true;
        divisionRel: true;
        positionRel: true;
    };
}>;

type PayslipWithItems = Prisma.PayslipRecordGetPayload<{ include: { items: true } }>;
type AssetWithCategory = Prisma.AssetGetPayload<{ include: { categoryRel: true } }>;

function parseJson<T>(value: string | null, context: Record<string, unknown>): T | null {
    if (!value) return null;
    try {
        return JSON.parse(value) as T;
    } catch (error) {
        logger.warn("Stored JSON parse failed", {
            ...context,
            error,
        });
        return null;
    }
}

function mapEmployee(row: Employee360Row): Employee {
    return {
        ...row,
        gender: row.gender as Employee["gender"],
        employmentType: row.employmentType as Employee["employmentType"],
        joinDate: toDateString(row.joinDate),
        employmentStartDate: row.employmentStartDate ? toDateString(row.employmentStartDate) : null,
        employmentEndDate: row.employmentEndDate ? toDateString(row.employmentEndDate) : null,
        probationEndDate: row.probationEndDate ? toDateString(row.probationEndDate) : null,
        statusChangedAt: toISOOrNull(row.statusChangedAt),
        faceDescriptor: parseJson<number[]>(row.faceDescriptor, { source: "Employee", field: "faceDescriptor", employeeId: row.employeeId, id: row.id }) ?? undefined,
        manager: row.manager ? {
            id: row.manager.id,
            employeeId: row.manager.employeeId,
            name: row.manager.name,
        } : undefined,
        locations: row.locations.map((location) => ({ id: location.id, name: location.name })),
        payrollComponents: row.payrollComponents.map((payroll) => ({
            ...payroll,
            component: {
                ...payroll.component,
                type: payroll.component.type as "earning" | "deduction",
            },
        })),
    };
}
function mapAttendance(row: DbAttendanceRecord): AttendanceRecord {
    return {
        ...row,
        date: toDateString(row.date),
        clockIn: toISOOrNull(row.clockIn),
        clockOut: toISOOrNull(row.clockOut),
        clockInLocation: parseJson<{ lat: number; lng: number }>(row.clockInLocation, { source: "AttendanceRecord", field: "clockInLocation", id: row.id, employeeId: row.employeeId }),
        clockOutLocation: parseJson<{ lat: number; lng: number }>(row.clockOutLocation, { source: "AttendanceRecord", field: "clockOutLocation", id: row.id, employeeId: row.employeeId }),
        status: row.status as AttendanceRecord["status"],
    };
}
function mapVisit(row: DbVisitReport): VisitReport {
    return {
        ...row,
        date: toDateString(row.date),
        clockInTime: toISOOrNull(row.clockInTime),
        clockOutTime: toISOOrNull(row.clockOutTime),
        visitLocation: parseJson<{ lat: number; lng: number }>(row.visitLocation, { source: "VisitReport", field: "visitLocation", id: row.id, employeeId: row.employeeId }),
        clockInLocation: parseJson<{ lat: number; lng: number }>(row.clockInLocation, { source: "VisitReport", field: "clockInLocation", id: row.id, employeeId: row.employeeId }),
        clockOutLocation: parseJson<{ lat: number; lng: number }>(row.clockOutLocation, { source: "VisitReport", field: "clockOutLocation", id: row.id, employeeId: row.employeeId }),
        clockInPhotos: parseJson<string[]>(row.clockInPhotos, { source: "VisitReport", field: "clockInPhotos", id: row.id, employeeId: row.employeeId }),
        clockOutPhotos: parseJson<string[]>(row.clockOutPhotos, { source: "VisitReport", field: "clockOutPhotos", id: row.id, employeeId: row.employeeId }),
        status: row.status as VisitReport["status"],
        createdAt: toISOOrNull(row.createdAt)!,
    };
}
type LeaveSummaryRow = {
    id: string;
    employeeId: string;
    type: string;
    startDate: Date;
    endDate: Date;
    workingDays: number | null;
    reason: string;
    status: string;
    createdAt: Date;
};

function mapLeave(row: LeaveSummaryRow): LeaveRequest {
    return {
        id: row.id,
        employeeId: row.employeeId,
        type: row.type as LeaveRequest["type"],
        status: row.status as LeaveRequest["status"],
        startDate: toDateString(row.startDate),
        endDate: toDateString(row.endDate),
        ...(row.workingDays !== null ? { workingDays: row.workingDays } : {}),
        reason: row.reason,
        attachment: null,
        createdAt: toISOOrNull(row.createdAt)!,
    };
}
function mapPayslip(row: PayslipWithItems): PayslipRecord {
    return {
        ...row,
        issuedDate: toISOOrNull(row.issuedDate)!,
    };
}
function mapAsset(row: AssetWithCategory): AssetWithHistory {
    return {
        ...row,
        category: row.categoryRel ? { ...row.categoryRel, createdAt: toISOOrNull(row.categoryRel.createdAt)! } : undefined,
        purchaseDate: toDateString(row.purchaseDate),
        warrantyExpiry: toDateString(row.warrantyExpiry),
        assignedAt: toISOOrNull(row.assignedAt),
        createdAt: toISOOrNull(row.createdAt)!,
        updatedAt: toISOOrNull(row.updatedAt)!,
        assignedEmployee: null,
    };
}

export type Employee360Data = {
    employee: Employee;
    stats: {
        attendanceRate: number;
        lateCount: number;
        visitCount: number;
        leaveTotal?: number;
        leaveUsed: number;
        leavePending?: number;
        leaveRemaining: number;
        leaveAvailable?: number;
        nonAnnualLeaveDays?: number;
        nonAnnualLeaveBreakdown?: NonAnnualLeaveBreakdown;
    };
    effectiveShift: { name: string | null; source: "assignment" | "fallback" | "default" | "none" };
    recentAttendance: AttendanceRecord[];
    recentVisits: VisitReport[];
    recentLeaves: LeaveRequest[];
    recentPayslips: PayslipRecord[];
    assignedAssets: AssetWithHistory[];
};

/**
 * Ambil semua data analitik 360 untuk satu karyawan.
 *
 * PENTING: Fungsi ini adalah READ-ONLY. Tidak ada operasi write/update di sini.
 * Saldo cuti tahunan dibaca dari Single Source of Truth (`leaveBalanceService.getEmployeeLeaveSummary`),
 * sehingga izin sakit, izin pribadi, dan cuti khusus tidak pernah memotong kuota cuti tahunan.
 */
export async function getEmployee360Data(id: string): Promise<Employee360Data | null> {
    if (!id) return null;

    const employee = await prisma.employee.findUnique({
        where: { id },
        include: {
            locations: true,
            payrollComponents: { include: { component: true } },
            manager: true,
            departmentRel: true,
            divisionRel: true,
            positionRel: true,
        },
    });

    if (!employee) return null;

    // Seluruh query analitik dijalankan paralel dalam 1 round-trip (tanpa DB waterfall).
    // groupBy dideklarasikan sebagai promise terpisah agar inferensi tipe TypeScript tetap rapi.
    type GroupByRow = { status: string; _count: { status: number } };
    const attendanceCountsPromise = prisma.attendanceRecord.groupBy({
        by: ["status"],
        where: { employeeId: employee.employeeId },
        _count: { status: true },
    }) as unknown as Promise<GroupByRow[]>;

    const [
        attendance,
        visits,
        leaves,
        payslips,
        assignedAssetsData,
        attendanceCounts,
        totalVisits,
        effectiveShift,
        leaveSummary,
    ] = await Promise.all([
        prisma.attendanceRecord.findMany({
            where: { employeeId: employee.employeeId },
            orderBy: { date: "desc" },
            take: 10,
        }),
        prisma.visitReport.findMany({
            where: { employeeId: employee.employeeId },
            orderBy: { date: "desc" },
            take: 5,
        }),
        prisma.leaveRequest.findMany({
            where: { employeeId: employee.employeeId },
            orderBy: { startDate: "desc" },
            take: 5,
            select: {
                id: true,
                employeeId: true,
                type: true,
                startDate: true,
                endDate: true,
                workingDays: true,
                reason: true,
                status: true,
                createdAt: true,
            },
        }),
        prisma.payslipRecord.findMany({
            where: { employeeId: employee.employeeId },
            include: { items: true },
            orderBy: { period: "desc" },
            take: 3,
        }),
        // Ambil aset yang saat ini dipegang oleh karyawan
        prisma.asset.findMany({
            where: { assignedToId: employee.employeeId },
            include: { categoryRel: true },
            orderBy: { createdAt: "desc" },
        }),
        attendanceCountsPromise,
        prisma.visitReport.count({
            where: { employeeId: employee.employeeId },
        }),
        resolveShiftForDate(prisma, employee.employeeId, toWIBDateString(new Date())),
        // Single Source of Truth: saldo cuti tahunan wajib dibaca dari leaveBalanceService.
        // Izin sakit/pribadi/melahirkan/ayah dihitung terpisah dan tidak memotong kuota tahunan.
        getEmployeeLeaveSummary(employee.employeeId, {
            prefetchedEmployee: {
                totalLeave: employee.totalLeave,
                usedLeave: employee.usedLeave ?? 0,
            },
        }),
    ]);

    const statsMap = Object.fromEntries(
        attendanceCounts.map((r) => [r.status, r._count.status] as [string, number])
    );
    const totalDays = Object.values(statsMap).reduce((a, b) => a + b, 0);
    const presentDays = statsMap["present"] ?? 0;
    const lateDays = statsMap["late"] ?? 0;

    const attendanceRate = totalDays > 0 ? ((presentDays + lateDays) / totalDays) * 100 : 0;

    return {
        employee: {
            ...mapEmployee(employee),
            leaveBalance: leaveSummary,
        },
        stats: {
            attendanceRate,
            lateCount: lateDays,
            visitCount: totalVisits,
            leaveTotal: leaveSummary.totalLeave,
            leaveUsed: leaveSummary.usedLeave,
            leavePending: leaveSummary.pendingAnnualDays,
            leaveRemaining: leaveSummary.remainingLeave,
            leaveAvailable: leaveSummary.availableAnnualLeave,
            nonAnnualLeaveDays: leaveSummary.nonAnnualApprovedDays,
            nonAnnualLeaveBreakdown: leaveSummary.nonAnnualBreakdown,
        },
        effectiveShift: { name: effectiveShift?.shiftName ?? null, source: effectiveShift?.source ?? "none" },
        recentAttendance: attendance.map(mapAttendance),
        recentVisits: visits.map(mapVisit),
        recentLeaves: leaves.map(mapLeave),
        recentPayslips: payslips.map(mapPayslip),
        assignedAssets: assignedAssetsData.map(mapAsset),
    };
}
