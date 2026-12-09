import { prisma } from "../prisma";
import { LeaveRequest } from "@/types";
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";
import { LeaveDateRangeError, validateLeaveDateRange } from "@/lib/services/leaveDateRange";
import { findHolidaysInDates } from "@/lib/services/holidayService";
import { assertAllowedFile } from "@/lib/fileMagic";
import { getUploadLimit } from "@/lib/services/appSettingsService";
import { toDateString } from "@/lib/utils";
import { addCalendarDays, isValidCalendarDate, toUTCDateKey, toWIBDateString } from "@/lib/timezone";
import { allowsSameDayLeaveSubmission, isQuotaConsumingLeaveType } from "@/lib/constants/leaveLabels";
import {
    buildEmployeeLeaveBalance,
    countWorkingDaysAcrossRanges,
    currentLeavePeriodYear,
    getEmployeeLeaveBalance,
    getEmployeeLeaveBalancesMap,
    getEmployeeLeaveLedger,
    getEmployeeLeaveSummary,
    LeaveValidationError,
    recordLeaveBalanceLedger,
    type EmployeeLeaveBalance,
    type EmployeeLeaveSummary,
    type LeaveBalanceLedgerItem,
} from "@/lib/services/leaveBalanceService";
import type { AuditActor } from "@/lib/services/auditService";
import { resolveActiveAssignedManagerId } from "@/lib/services/leaveRoutingService";

export const DISCRETE_LEAVE_MAX_WINDOW_DAYS = 30;

export {
    getEmployeeLeaveBalance,
    getEmployeeLeaveBalancesMap,
    getEmployeeLeaveLedger,
    getEmployeeLeaveSummary,
    LeaveValidationError,
    type EmployeeLeaveBalance,
    type EmployeeLeaveSummary,
    type LeaveBalanceLedgerItem,
};

// ─── Lampiran cuti: transport JSON-base64 dipertahankan, server pindah ke disk ───

/** Root privat lampiran cuti (di luar public/ agar wajib lewat route ber-auth). */
export const LEAVE_ATTACHMENT_STORAGE_ROOT = path.resolve(process.cwd(), "storage", "leave-attachments");

/** Fallback bila setting upload.leaveAttachment.maxMb belum ada / DB gagal dibaca. */
export const DEFAULT_LEAVE_ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;

const LEAVE_ATTACHMENT_PREFIXES: Record<string, { mime: string; ext: string }> = {
    "data:image/jpeg;base64,": { mime: "image/jpeg", ext: ".jpg" },
    "data:image/png;base64,": { mime: "image/png", ext: ".png" },
    "data:image/webp;base64,": { mime: "image/webp", ext: ".webp" },
    "data:application/pdf;base64,": { mime: "application/pdf", ext: ".pdf" },
};

const LEAVE_ATTACHMENT_FILENAME_PATTERN = /^[A-Za-z0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i;

export const LEAVE_ATTACHMENT_MIME_BY_EXT: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
};

export class LeaveAttachmentError extends Error {
    readonly statusCode = 400;
    readonly code = "LEAVE_ATTACHMENT_ERROR";
    constructor(message: string) {
        super(message);
        this.name = "LeaveAttachmentError";
    }
}

export class LeaveQuotaError extends Error {
    readonly statusCode = 400;
    readonly code = "INSUFFICIENT_LEAVE_QUOTA";
    constructor(message: string) {
        super(message);
        this.name = "LeaveQuotaError";
    }
}

export class LeaveConflictError extends Error {
    readonly statusCode = 409;
    readonly code = "LEAVE_DATE_CONFLICT";
    constructor(message: string) {
        super(message);
        this.name = "LeaveConflictError";
    }
}

export class LeaveForbiddenError extends Error {
    readonly statusCode = 403;
    readonly code = "LEAVE_FORBIDDEN";
    constructor(message: string) {
        super(message);
        this.name = "LeaveForbiddenError";
    }
}

export interface LeaveDecisionAuthContext {
    mode: "manager" | "hr";
    employeeId?: string | null;
    userId?: string | null;
    displayName?: string | null;
}

/**
 * LeaveRequest untuk pembaca (page/modal): `attachment` adalah base64 lama
 * (baris lawas), `attachmentUrl` menunjuk serve privat bila ada path baru.
 * Dual: path → serve, kosong → base64 lama.
 */
export interface LeaveRequestWithAttachment extends LeaveRequest {
    attachmentUrl?: string | null;
    attachmentMime?: string | null;
    attachmentSize?: number | null;
}

export type LeaveRequestWithEmployee = LeaveRequestWithAttachment & {
    canDecide?: boolean;
    employee: {
        id?: string;
        name: string;
        employeeId: string;
        totalLeave: number;
        usedLeave: number;
        managerId?: string | null;
        departmentRel?: { name: string } | null;
        positionRel?: { name: string } | null;
    };
    leaveBalance?: EmployeeLeaveBalance;
};

export function leaveAttachmentUrl(filename: string): string {
    return `/api/leave/attachments/${encodeURIComponent(filename)}`;
}

/** Kembalikan absolute path bila nama file valid dan di dalam root, selain itu null. */
export function resolveLeaveAttachmentPath(filename: string): string | null {
    if (!LEAVE_ATTACHMENT_FILENAME_PATTERN.test(filename)) return null;
    const resolved = path.resolve(LEAVE_ATTACHMENT_STORAGE_ROOT, filename);
    if (!resolved.startsWith(`${LEAVE_ATTACHMENT_STORAGE_ROOT}${path.sep}`)) return null;
    return resolved;
}

/** Batas lampiran efektif: eksplisit > setting app > fallback bawaan 2MB. */
export async function resolveLeaveAttachmentLimitBytes(explicitMaxBytes?: number): Promise<number> {
    if (typeof explicitMaxBytes === "number" && Number.isFinite(explicitMaxBytes) && explicitMaxBytes > 0) {
        return Math.floor(explicitMaxBytes);
    }
    try {
        const limitMb = await getUploadLimit("upload.leaveAttachment.maxMb");
        if (Number.isFinite(limitMb) && limitMb > 0) {
            return Math.floor(limitMb * 1024 * 1024);
        }
    } catch {
        // Fallback ke konstanta bawaan di bawah.
    }
    return DEFAULT_LEAVE_ATTACHMENT_MAX_BYTES;
}

/**
 * Parse dataURL lampiran dari klien (kontrak lama dipertahankan) menjadi
 * buffer terverifikasi: prefix diizinkan, base64 kanonis, magic-byte cocok.
 */
export function parseLeaveAttachmentDataUrl(dataUrl: string, maxBytes: number): { buffer: Buffer; mime: string; ext: string } {
    const prefix = Object.keys(LEAVE_ATTACHMENT_PREFIXES).find((candidate) => dataUrl.startsWith(candidate));
    if (prefix === undefined) {
        throw new LeaveAttachmentError("Format lampiran tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.");
    }
    const { mime, ext } = LEAVE_ATTACHMENT_PREFIXES[prefix];
    const encoded = dataUrl.slice(prefix.length);
    if (encoded.length === 0 || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
        throw new LeaveAttachmentError("Data lampiran tidak valid.");
    }
    const buffer = Buffer.from(encoded, "base64");
    const canonicalInput = encoded.replace(/=+$/, "");
    const canonicalDecoded = buffer.toString("base64").replace(/=+$/, "");
    if (canonicalInput !== canonicalDecoded) {
        throw new LeaveAttachmentError("Data Base64 lampiran tidak valid.");
    }
    if (buffer.length === 0 || buffer.length > maxBytes) {
        const mb = maxBytes / (1024 * 1024);
        throw new LeaveAttachmentError(`Ukuran lampiran maksimal ${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB.`);
    }
    try {
        assertAllowedFile(buffer, mime);
    } catch {
        throw new LeaveAttachmentError("Isi lampiran tidak sesuai dengan format yang dinyatakan.");
    }
    return { buffer, mime, ext };
}

/** Simpan buffer terverifikasi ke disk privat; kembalikan nama file + meta. */
export async function saveLeaveAttachment(
    buffer: Buffer,
    mime: string,
    maxBytes: number,
): Promise<{ filename: string; mime: string; size: number }> {
    const ext = mime === "image/jpeg" ? ".jpg"
        : mime === "image/png" ? ".png"
            : mime === "image/webp" ? ".webp"
                : mime === "application/pdf" ? ".pdf"
                    : null;
    if (!ext) {
        throw new LeaveAttachmentError("Format lampiran tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.");
    }
    if (buffer.length === 0 || buffer.length > maxBytes) {
        const mb = maxBytes / (1024 * 1024);
        throw new LeaveAttachmentError(`Ukuran lampiran maksimal ${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB.`);
    }
    try {
        assertAllowedFile(buffer, mime);
    } catch {
        throw new LeaveAttachmentError("Isi lampiran tidak sesuai dengan format yang dinyatakan.");
    }
    const filename = `${randomUUID()}${ext}`;
    const target = resolveLeaveAttachmentPath(filename);
    if (!target) {
        throw new LeaveAttachmentError("Nama berkas lampiran tidak valid.");
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer, { flag: "wx" });
    return { filename, mime, size: buffer.length };
}

/** Mapper aman: mengkonversi Date fields Prisma menjadi string ISO untuk LeaveRequest */
function toLeaveRequest(row: Prisma.LeaveRequestGetPayload<Record<string, never>>): LeaveRequestWithAttachment {
    const ext = row as unknown as {
        attachmentPath?: string | null;
        attachmentMime?: string | null;
        attachmentSize?: number | null;
        workingDays?: number | null;
        assignedManagerId?: string | null;
        assignedManager?: { employeeId: string; name: string; isActive?: boolean } | null;
        decidedByEmployeeId?: string | null;
        decidedByUserId?: string | null;
        decidedByNameSnapshot?: string | null;
        decidedAt?: Date | string | null;
        decisionNote?: string | null;
        hrAcknowledgedAt?: Date | string | null;
        hrAcknowledgedByUserId?: string | null;
        hrAcknowledgedByName?: string | null;
    };
    const attachmentPath = ext.attachmentPath ?? null;
    const attachmentMime = ext.attachmentMime ?? null;
    const attachmentSize = ext.attachmentSize ?? null;
    const workingDays = ext.workingDays ?? null;
    return {
        id: row.id,
        employeeId: row.employeeId,
        assignedManagerId: ext.assignedManagerId ?? null,
        ...(ext.assignedManager !== undefined ? { assignedManager: ext.assignedManager } : {}),
        type: row.type as LeaveRequest["type"],
        startDate: row.startDate instanceof Date ? row.startDate.toISOString().split("T")[0] : String(row.startDate),
        endDate: row.endDate instanceof Date ? row.endDate.toISOString().split("T")[0] : String(row.endDate),
        ...(workingDays !== null ? { workingDays } : {}),
        reason: row.reason,
        status: row.status as LeaveRequest["status"],
        decidedByEmployeeId: ext.decidedByEmployeeId ?? null,
        decidedByUserId: ext.decidedByUserId ?? null,
        decidedByNameSnapshot: ext.decidedByNameSnapshot ?? null,
        decidedAt: ext.decidedAt instanceof Date ? ext.decidedAt.toISOString() : (ext.decidedAt ?? null),
        decisionNote: ext.decisionNote ?? null,
        hrAcknowledgedAt: ext.hrAcknowledgedAt instanceof Date ? ext.hrAcknowledgedAt.toISOString() : (ext.hrAcknowledgedAt ?? null),
        hrAcknowledgedByUserId: ext.hrAcknowledgedByUserId ?? null,
        hrAcknowledgedByName: ext.hrAcknowledgedByName ?? null,
        attachment: row.attachment ?? null,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
        // Dual reader: path baru -> URL serve privat; kosong -> base64 lama di `attachment`.
        attachmentUrl: attachmentPath ? leaveAttachmentUrl(path.basename(attachmentPath)) : null,
        attachmentMime,
        attachmentSize,
    };
}

const leaveListInclude = {
    employee: {
        select: {
            id: true,
            name: true,
            employeeId: true,
            totalLeave: true,
            usedLeave: true,
            managerId: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
        },
    },
    assignedManager: {
        select: {
            employeeId: true,
            name: true,
            isActive: true,
        },
    },
} as const;

async function enrichLeaveRowsWithBalances(
    rows: Array<
        Prisma.LeaveRequestGetPayload<Record<string, never>> & {
            employee: LeaveRequestWithEmployee["employee"];
        }
    >,
): Promise<LeaveRequestWithEmployee[]> {
    const mapped = rows.map((row) => ({
        ...toLeaveRequest(row),
        employee: row.employee,
    }));

    // Hitung saldo otoritatif per karyawan di memori (0 query ekstra jika workingDays sudah ter-snapshot)
    const pendingByEmployee = new Map<string, Array<{ startDate: string; endDate: string; workingDays?: number | null }>>();
    const quotaByEmployee = new Map<string, { totalLeave: number; usedLeave: number }>();

    for (const item of mapped) {
        if (item.employee && !quotaByEmployee.has(item.employeeId)) {
            quotaByEmployee.set(item.employeeId, {
                totalLeave: item.employee.totalLeave,
                usedLeave: item.employee.usedLeave,
            });
        }
        if (isQuotaConsumingLeaveType(item.type) && item.status === "pending") {
            const list = pendingByEmployee.get(item.employeeId) ?? [];
            list.push({
                startDate: item.startDate,
                endDate: item.endDate,
                workingDays: item.workingDays ?? null,
            });
            pendingByEmployee.set(item.employeeId, list);
        }
    }

    const balanceByEmployee = new Map<string, EmployeeLeaveBalance>();
    await Promise.all(
        Array.from(quotaByEmployee.entries()).map(async ([empId, quota]) => {
            const pendingRanges = pendingByEmployee.get(empId) ?? [];
            const pendingAnnualDays =
                pendingRanges.length > 0 ? await countWorkingDaysAcrossRanges(empId, pendingRanges) : 0;
            balanceByEmployee.set(
                empId,
                buildEmployeeLeaveBalance(quota.totalLeave, quota.usedLeave, pendingAnnualDays),
            );
        }),
    );

    return mapped.map((item) => ({
        ...item,
        ...(balanceByEmployee.has(item.employeeId) ? { leaveBalance: balanceByEmployee.get(item.employeeId) } : {}),
    }));
}

export async function getLeaveRequests(employeeId?: string): Promise<LeaveRequestWithEmployee[]> {
    const rows = await prisma.leaveRequest.findMany({
        where: employeeId ? { employeeId } : undefined,
        include: leaveListInclude,
        orderBy: { createdAt: "desc" },
    });

    return enrichLeaveRowsWithBalances(rows);
}

/**
 * Mengambil seluruh pengajuan cuti bawahan langsung yang ditugaskan ke atasan tertentu (`assignedManagerId`).
 * Pengajuan milik atasan itu sendiri selalu dikecualikan di level query (anti self-approval).
 * Bila `targetEmployeeId` diberikan (dipakai Profil 360) dan karyawan tersebut saat ini adalah bawahan langsung,
 * seluruh riwayat cuti karyawan (termasuk histori lama pra-fitur yang disetujui HR) turut ditampilkan read-only,
 * sementara flag `canDecide` hanya `true` untuk baris `pending` yang ditugaskan ke atasan ini.
 */
export async function getManagerLeaveRequests(
    managerEmployeeId: string,
    targetEmployeeId?: string,
): Promise<LeaveRequestWithEmployee[]> {
    if (!managerEmployeeId) return [];
    const normalizedTarget = targetEmployeeId?.trim();
    if (normalizedTarget && normalizedTarget === managerEmployeeId) {
        return [];
    }

    let isCurrentDirectSubordinate = false;
    if (normalizedTarget && typeof prisma.employee?.findUnique === "function") {
        const targetRow = await prisma.employee.findUnique({
            where: { employeeId: normalizedTarget },
            select: { managerId: true },
        });
        isCurrentDirectSubordinate = targetRow?.managerId === managerEmployeeId;
    }

    const whereClause = normalizedTarget
        ? isCurrentDirectSubordinate
            ? { employeeId: normalizedTarget }
            : { assignedManagerId: managerEmployeeId, employeeId: normalizedTarget }
        : {
              assignedManagerId: managerEmployeeId,
              employeeId: { not: managerEmployeeId },
          };

    const rows = await prisma.leaveRequest.findMany({
        where: whereClause,
        include: leaveListInclude,
        orderBy: { createdAt: "desc" },
    });

    const enriched = await enrichLeaveRowsWithBalances(rows);
    return enriched.map((item) => ({
        ...item,
        canDecide:
            item.status === "pending" &&
            item.assignedManagerId === managerEmployeeId &&
            item.employeeId !== managerEmployeeId,
    }));
}

/** Hitung cepat antrean cuti menunggu untuk badge navigasi atasan (memanfaatkan idx_leave_requests_manager_status). */
export async function getManagerPendingLeaveCount(managerEmployeeId: string): Promise<number> {
    if (!managerEmployeeId) return 0;
    return prisma.leaveRequest.count({
        where: {
            assignedManagerId: managerEmployeeId,
            status: "pending",
            employeeId: { not: managerEmployeeId },
        },
    });
}

/**
 * Hitung ringkas jumlah cuti pending per bawahan langsung dalam satu query teragregasi
 * (dipakai untuk badge per kartu pada halaman Monitoring Tim + badge total sidebar).
 */
export async function getManagerPendingLeaveBreakdown(
    managerEmployeeId: string,
): Promise<{ pendingCount: number; pendingByEmployeeId: Record<string, number> }> {
    if (!managerEmployeeId) {
        return { pendingCount: 0, pendingByEmployeeId: {} };
    }
    const groupByFn = (
        prisma.leaveRequest as unknown as {
            groupBy?: (args: Record<string, unknown>) => Promise<Array<{ employeeId: string; _count: { _all: number } }>>;
        }
    ).groupBy;

    if (typeof groupByFn === "function") {
        const grouped = await groupByFn({
            by: ["employeeId"],
            where: {
                assignedManagerId: managerEmployeeId,
                status: "pending",
                employeeId: { not: managerEmployeeId },
            },
            _count: { _all: true },
        });
        const pendingByEmployeeId: Record<string, number> = {};
        let pendingCount = 0;
        for (const row of grouped) {
            const count = row._count._all;
            pendingByEmployeeId[row.employeeId] = count;
            pendingCount += count;
        }
        return { pendingCount, pendingByEmployeeId };
    }

    const pendingCount = await getManagerPendingLeaveCount(managerEmployeeId);
    return { pendingCount, pendingByEmployeeId: {} };
}

function buildLeaveConflictError(conflict: {
    startDate: Date | string;
    endDate: Date | string;
    status: string;
}): LeaveConflictError {
    const cStart = conflict.startDate instanceof Date
        ? conflict.startDate.toISOString().split("T")[0]
        : toDateString(conflict.startDate);
    const cEnd = conflict.endDate instanceof Date
        ? conflict.endDate.toISOString().split("T")[0]
        : toDateString(conflict.endDate);
    const statusLabel = conflict.status === "approved" ? "sudah disetujui" : "masih menunggu persetujuan";
    const rangeLabel = cStart === cEnd ? cStart : `${cStart} s/d ${cEnd}`;
    return new LeaveConflictError(
        `Tanggal pengajuan bentrok dengan cuti pada ${rangeLabel} yang ${statusLabel}.`
    );
}

async function assertNoOverlappingLeave(
    employeeId: string,
    startDate: string,
    endDate: string,
    excludeId?: string,
    client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
    const conflict = await client.leaveRequest.findFirst({
        where: {
            employeeId,
            ...(excludeId ? { id: { not: excludeId } } : {}),
            status: { in: ["pending", "approved"] },
            startDate: { lte: toUTCDateKey(endDate) },
            endDate: { gte: toUTCDateKey(startDate) },
        },
        select: {
            id: true,
            startDate: true,
            endDate: true,
            status: true,
        },
    });

    if (conflict) {
        throw buildLeaveConflictError(conflict);
    }
}

/**
 * Validasi anti-overlap untuk sekumpulan tanggal lepas sekaligus hanya dengan 1 query DB.
 */
async function assertNoOverlappingLeaveForDates(
    employeeId: string,
    sortedDateKeys: string[],
): Promise<void> {
    if (sortedDateKeys.length === 0) return;
    if (sortedDateKeys.length === 1) {
        await assertNoOverlappingLeave(employeeId, sortedDateKeys[0], sortedDateKeys[0]);
        return;
    }

    const conflict = await prisma.leaveRequest.findFirst({
        where: {
            employeeId,
            status: { in: ["pending", "approved"] },
            OR: sortedDateKeys.map((dateKey) => ({
                startDate: { lte: toUTCDateKey(dateKey) },
                endDate: { gte: toUTCDateKey(dateKey) },
            })),
        },
        select: {
            id: true,
            startDate: true,
            endDate: true,
            status: true,
        },
    });

    if (conflict) {
        throw buildLeaveConflictError(conflict);
    }
}

function isRecordedAttendance(
    row: { clockIn?: Date | null; clockOut?: Date | null; status?: string | null } | null | undefined,
): boolean {
    if (!row) return false;
    return Boolean(row.clockIn || row.clockOut || row.status === "present" || row.status === "late");
}

/**
 * Cek apakah karyawan sudah tercatat hadir (Clock-In / presensi terekam) pada tanggal WIB tertentu.
 * Dipakai oleh UI `/employee/leave` dan validasi server agar Izin H+0 tidak bentrok dengan presensi hari ini.
 */
export async function hasEmployeeAttendanceOnDate(
    employeeId: string,
    dateKey: string = toWIBDateString(),
): Promise<boolean> {
    if (!isValidCalendarDate(dateKey)) return false;
    const attendanceDelegate = prisma.attendanceRecord;
    if (!attendanceDelegate) return false;

    const targetUtcDate = toUTCDateKey(dateKey);
    if (typeof attendanceDelegate.findUnique === "function") {
        const row = await attendanceDelegate.findUnique({
            where: { employeeId_date: { employeeId, date: targetUtcDate } },
            select: { clockIn: true, clockOut: true, status: true },
        });
        return isRecordedAttendance(row);
    }
    if (typeof attendanceDelegate.findFirst === "function") {
        const row = await attendanceDelegate.findFirst({
            where: { employeeId, date: targetUtcDate },
            select: { clockIn: true, clockOut: true, status: true },
        });
        return isRecordedAttendance(row);
    }
    return false;
}

/**
 * Menolak pengajuan izin/cuti pada tanggal hari ini (atau <= hari ini) apabila karyawan
 * sudah memiliki catatan presensi hadir (Clock-In) pada tanggal tersebut.
 * Untuk tanggal masa depan (> todayKey), tidak menjalankan query DB sama sekali.
 */
async function assertNoAttendanceConflictForDates(
    employeeId: string,
    sortedDateKeys: string[],
    todayKey: string,
): Promise<void> {
    const checkDates = sortedDateKeys.filter((dateKey) => dateKey <= todayKey);
    if (checkDates.length === 0) return;

    const attendanceDelegate = prisma.attendanceRecord;
    if (!attendanceDelegate) return;

    if (checkDates.length === 1 && typeof attendanceDelegate.findUnique === "function") {
        const row = await attendanceDelegate.findUnique({
            where: { employeeId_date: { employeeId, date: toUTCDateKey(checkDates[0]) } },
            select: { date: true, clockIn: true, clockOut: true, status: true },
        });
        if (isRecordedAttendance(row)) {
            throw new LeaveConflictError(
                `Anda sudah tercatat hadir (Clock-In) pada tanggal ${checkDates[0]}. Pengajuan izin untuk tanggal tersebut tidak dapat diproses.`
            );
        }
        return;
    }

    if (typeof attendanceDelegate.findFirst === "function") {
        const conflict = await attendanceDelegate.findFirst({
            where: {
                employeeId,
                date: { in: checkDates.map(toUTCDateKey) },
                OR: [
                    { clockIn: { not: null } },
                    { clockOut: { not: null } },
                    { status: { in: ["present", "late"] } },
                ],
            },
            select: { date: true },
        });
        if (conflict) {
            throw new LeaveConflictError(
                `Anda sudah tercatat hadir (Clock-In) pada tanggal ${toDateString(conflict.date)}. Pengajuan izin untuk tanggal tersebut tidak dapat diproses.`
            );
        }
    }
}

/**
 * Validasi setiap tanggal lepas bukan hari libur jadwal kerja:
 * - Untuk multi-tanggal dengan `resolveShiftsForRange`, cukup 1x resolusi rentang `[minDate, maxDate]` (bebas N+1 query).
 * - Fallback ke `countWorkingDaysForEmployee` bila hanya 1 tanggal atau pada mock unit test.
 */
async function assertAllDatesAreWorkingDays(
    employeeId: string,
    sortedDateKeys: string[],
): Promise<void> {
    if (sortedDateKeys.length === 0) return;

    const shiftModule = await import("@/lib/services/shiftAssignmentService");
    if (sortedDateKeys.length > 1 && typeof shiftModule.resolveShiftsForRange === "function") {
        const minDate = sortedDateKeys[0];
        const maxDate = sortedDateKeys[sortedDateKeys.length - 1];
        const resolvedDays = await shiftModule.resolveShiftsForRange(prisma, employeeId, minDate, maxDate);
        const offByDate = new Map<string, boolean>();
        for (const { date, shift } of resolvedDays) {
            const dayOfWeek = toUTCDateKey(date).getUTCDay();
            const scheduleDay = shift?.days.find((d) => d.dayOfWeek === dayOfWeek) ?? null;
            const isOff = scheduleDay ? scheduleDay.isOff : dayOfWeek === 0;
            offByDate.set(date, isOff);
        }
        for (const dateKey of sortedDateKeys) {
            const isOff = offByDate.get(dateKey) ?? (toUTCDateKey(dateKey).getUTCDay() === 0);
            if (isOff) {
                throw new LeaveValidationError(`Tanggal ${dateKey} adalah hari libur jadwal kerja.`);
            }
        }
        return;
    }

    for (const dateKey of sortedDateKeys) {
        const workingDays = await shiftModule.countWorkingDaysForEmployee(prisma, employeeId, dateKey, dateKey);
        if (workingDays <= 0) {
            throw new LeaveValidationError(`Tanggal ${dateKey} adalah hari libur jadwal kerja.`);
        }
    }
}

/** Expand rentang inklusif menjadi daftar YYYY-MM-DD (rentang sudah tervalidasi ≤366 hari). */
function expandDateRange(startDate: string, endDate: string): string[] {
    const out: string[] = [];
    let current = startDate;
    while (current <= endDate) {
        out.push(current);
        if (current === endDate) break;
        current = addCalendarDays(current, 1);
    }
    return out;
}

/**
 * Blocker libur nasional/cuti bersama (kalender global, logic kalenderbali.com):
 * tolak tanggal cuti yang jatuh pada hari libur resmi. Berlaku untuk
 * annual/sick/personal; maternity/paternity dikecualikan karena dihitung
 * hari kalender menurut regulasi (90 hari / 3 hari inklusif hari libur).
 */
async function assertNoNationalHoliday(dateKeys: string[]): Promise<void> {
    if (dateKeys.length === 0) return;
    const hits = await findHolidaysInDates(dateKeys);
    if (hits.length > 0) {
        const labels = hits.map((holiday) => `${holiday.date} (${holiday.name})`);
        throw new LeaveValidationError(
            `Tanggal ${labels.join(", ")} adalah libur nasional/cuti bersama dan tidak dapat diajukan cuti.`
        );
    }
}

async function cleanupSavedAttachment(filename: string | null | undefined): Promise<void> {
    if (!filename) return;
    const target = resolveLeaveAttachmentPath(filename);
    if (!target) return;
    await unlink(target).catch(() => undefined);
}

export async function createLeaveRequest(
    data: Omit<LeaveRequest, "id">,
    opts?: { attachmentMaxBytes?: number; todayWib?: string },
): Promise<LeaveRequestWithAttachment> {
    const startDate = toDateString(data.startDate);
    const endDate = toDateString(data.endDate);
    const calendarDays = assertSupportedLeaveRange(startDate, endDate);

    const todayKey = opts?.todayWib ?? toWIBDateString();
    const tomorrowKey = addCalendarDays(todayKey, 1);

    if (data.type === "annual" && startDate < tomorrowKey) {
        throw new LeaveValidationError(
            `Cuti Tahunan minimal diajukan mulai ${tomorrowKey} (H+1, tidak boleh hari ini atau masa lalu).`
        );
    }
    if (allowsSameDayLeaveSubmission(data.type) && startDate < todayKey) {
        throw new LeaveValidationError(
            `Tanggal ${startDate} sudah lewat (minimal pengajuan hari ini ${todayKey}).`
        );
    }

    await assertNoOverlappingLeave(data.employeeId, startDate, endDate);

    if (data.type === "annual" || allowsSameDayLeaveSubmission(data.type)) {
        const expandedDates = expandDateRange(startDate, endDate);
        await assertNoAttendanceConflictForDates(data.employeeId, expandedDates, todayKey);
        await assertNoNationalHoliday(expandedDates);
    }

    const { countWorkingDaysForEmployee } = await import("@/lib/services/shiftAssignmentService");
    const requestedDays = await countWorkingDaysForEmployee(
        prisma,
        data.employeeId,
        startDate,
        endDate,
    );

    if ((data.type === "annual" || data.type === "sick" || data.type === "personal") && requestedDays <= 0) {
        throw new LeaveValidationError("Rentang tanggal yang dipilih seluruhnya jatuh pada hari libur jadwal kerja.");
    }

    // Pre-check: validasi saldo cuti untuk tipe annual (termasuk pengajuan annual yang masih pending)
    if (data.type === "annual") {
        const balance = await getEmployeeLeaveBalance(data.employeeId);

        if (requestedDays > balance.availableAnnualLeave) {
            const pendingNote = balance.pendingAnnualDays > 0
                ? ` (sisa disetujui ${balance.remainingLeave} hari, menunggu persetujuan ${balance.pendingAnnualDays} hari)`
                : "";
            throw new LeaveQuotaError(
                `Sisa cuti tahunan tidak mencukupi. Tersedia: ${balance.availableAnnualLeave} hari${pendingNote}, dibutuhkan: ${requestedDays} hari kerja.`
            );
        }
    }

    const snapshotDays = data.type === "maternity" || data.type === "paternity" ? calendarDays : requestedDays;
    const assignedManagerId = await resolveActiveAssignedManagerId(prisma, data.employeeId);
    const attachmentColumns = await resolveLeaveAttachmentColumns(data.attachment, opts?.attachmentMaxBytes);
    try {
        const row = await prisma.leaveRequest.create({
            data: {
                employeeId: data.employeeId,
                assignedManagerId,
                type: data.type,
                startDate: toUTCDateKey(startDate),
                endDate: toUTCDateKey(endDate),
                workingDays: snapshotDays,
                reason: data.reason,
                status: data.status,
                ...attachmentColumns,
            },
        });
        return toLeaveRequest(row);
    } catch (err) {
        await cleanupSavedAttachment(attachmentColumns.attachmentPath);
        throw err;
    }
}

/**
 * Membuat pengajuan cuti/izin tanggal lepas (1 tanggal = 1 LeaveRequest single-day) secara atomik:
 * - Khusus tipe annual, sick, personal
 * - Cuti Tahunan (`annual`): minimal H+1 (besok), jendela patokan 30 hari (anchor s/d anchor+29)
 * - Izin Sakit (`sick`) & Izin Pribadi (`personal`): boleh mulai hari ini (H+0) bebas jam, tolak masa lalu & bentrok Clock-In hari ini
 * - Validasi bukan hari libur jadwal (1x range query), bukan libur nasional, dan tidak bentrok pengajuan lain (1x query)
 * - Validasi total tanggal terhadap availableAnnualLeave (totalLeave - usedLeave - pendingAnnualDays)
 * - Menyimpan file bukti lampiran ke disk HANYA 1 KALI untuk seluruh tanggal terpilih (dengan cleanup otomatis bila transaksi gagal)
 */
export async function createLeaveRequestsBatch(
    data: {
        employeeId: string;
        type: "annual" | "sick" | "personal";
        dates: string[];
        reason: string;
        status: LeaveRequest["status"];
        attachment?: string | null;
        anchorDate?: string | null;
    },
    opts?: { attachmentMaxBytes?: number; todayWib?: string }
): Promise<LeaveRequestWithAttachment[]> {
    if (!Array.isArray(data.dates) || data.dates.length === 0) {
        throw new LeaveValidationError("Pilih minimal 1 tanggal cuti.");
    }

    const normalizedDates = Array.from(new Set(data.dates.map((d) => toDateString(d)))).sort();
    if (normalizedDates.length !== data.dates.length) {
        throw new LeaveValidationError("Terdapat tanggal cuti yang duplikat.");
    }
    if (normalizedDates.length > DISCRETE_LEAVE_MAX_WINDOW_DAYS) {
        throw new LeaveValidationError(`Maksimal ${DISCRETE_LEAVE_MAX_WINDOW_DAYS} tanggal cuti dalam satu pengajuan.`);
    }

    const todayKey = opts?.todayWib ?? toWIBDateString();
    const tomorrowKey = addCalendarDays(todayKey, 1);

    if (data.type === "annual" && data.anchorDate) {
        // Revisi client: tanggal patokan pilihan user mengunci semua tanggal
        // sebelumnya; window 30 hari inklusif = anchor s/d anchor+29.
        // Berlaku lintas bulan/tahun karena murni offset kalender.
        const anchorKey = toDateString(data.anchorDate);
        if (!isValidCalendarDate(anchorKey)) {
            throw new LeaveValidationError("Tanggal patokan tidak valid (YYYY-MM-DD).");
        }
        if (anchorKey < tomorrowKey) {
            throw new LeaveValidationError(`Tanggal patokan minimal ${tomorrowKey} (H+1, tidak boleh hari ini atau masa lalu).`);
        }
        const minDateKey = anchorKey;
        const maxDateKey = addCalendarDays(anchorKey, DISCRETE_LEAVE_MAX_WINDOW_DAYS - 1);

        for (const dateKey of normalizedDates) {
            assertSupportedLeaveRange(dateKey, dateKey);
            if (dateKey < minDateKey || dateKey > maxDateKey) {
                throw new LeaveValidationError(
                    `Tanggal ${dateKey} berada di luar jendela patokan ${minDateKey} s/d ${maxDateKey} (30 hari dari tanggal pilihan).`
                );
            }
        }
    } else if (data.type === "annual") {
        // Fallback kompatibilitas: tanpa anchorDate, pakai jendela lama H+1 s/d H+30.
        const minDateKey = tomorrowKey;
        const maxDateKey = addCalendarDays(todayKey, DISCRETE_LEAVE_MAX_WINDOW_DAYS);

        for (const dateKey of normalizedDates) {
            assertSupportedLeaveRange(dateKey, dateKey);
            if (dateKey < minDateKey || dateKey > maxDateKey) {
                throw new LeaveValidationError(
                    `Tanggal ${dateKey} berada di luar batas pengajuan (${minDateKey} s/d ${maxDateKey}).`
                );
            }
        }
    } else if (allowsSameDayLeaveSubmission(data.type)) {
        // Izin (Sakit / Pribadi) boleh diajukan mulai hari ini (H+0), bebas jam; hanya tolak masa lalu.
        for (const dateKey of normalizedDates) {
            assertSupportedLeaveRange(dateKey, dateKey);
            if (dateKey < todayKey) {
                throw new LeaveValidationError(
                    `Tanggal ${dateKey} sudah lewat (minimal pengajuan hari ini ${todayKey}).`
                );
            }
        }
    }

    await assertNoOverlappingLeaveForDates(data.employeeId, normalizedDates);
    await assertNoAttendanceConflictForDates(data.employeeId, normalizedDates, todayKey);
    await assertAllDatesAreWorkingDays(data.employeeId, normalizedDates);
    await assertNoNationalHoliday(normalizedDates);

    if (data.type === "annual") {
        const balance = await getEmployeeLeaveBalance(data.employeeId);
        if (normalizedDates.length > balance.availableAnnualLeave) {
            const pendingNote = balance.pendingAnnualDays > 0
                ? ` (sisa disetujui ${balance.remainingLeave} hari, menunggu persetujuan ${balance.pendingAnnualDays} hari)`
                : "";
            throw new LeaveQuotaError(
                `Sisa cuti tahunan tidak mencukupi. Tersedia: ${balance.availableAnnualLeave} hari${pendingNote}, dipilih: ${normalizedDates.length} hari.`
            );
        }
    }

    // Simpan lampiran 1 kali ke disk privat untuk dipakai bersama oleh semua baris dalam batch
    const [assignedManagerId, attachmentColumns] = await Promise.all([
        resolveActiveAssignedManagerId(prisma, data.employeeId),
        resolveLeaveAttachmentColumns(data.attachment, opts?.attachmentMaxBytes),
    ]);

    try {
        const createOperations = normalizedDates.map((dateKey) =>
            prisma.leaveRequest.create({
                data: {
                    employeeId: data.employeeId,
                    assignedManagerId,
                    type: data.type,
                    startDate: toUTCDateKey(dateKey),
                    endDate: toUTCDateKey(dateKey),
                    workingDays: 1,
                    reason: data.reason,
                    status: data.status,
                    ...attachmentColumns,
                },
            })
        );

        const rows = typeof prisma.$transaction === "function"
            ? await prisma.$transaction(createOperations)
            : await Promise.all(createOperations);

        return rows.map(toLeaveRequest);
    } catch (err) {
        await cleanupSavedAttachment(attachmentColumns.attachmentPath);
        throw err;
    }
}

/**
 * Hitung hari kerja antara start dan end berdasarkan shift karyawan.
 * Menggunakan isOff dari WorkShiftDay untuk menentukan hari libur.
 * Jika offDays tidak diberikan, default: hanya Minggu (0) yang libur.
 */
export function calculateWorkingDays(
    start: Date | string,
    end: Date | string,
    offDays: Set<number> = new Set([0]) // default: Minggu libur
): number {
    const s = new Date(start);
    const e = new Date(end);
    let count = 0;
    const current = new Date(s);

    while (current <= e) {
        const dayOfWeek = current.getDay();
        if (!offDays.has(dayOfWeek)) {
            count++;
        }
        current.setDate(current.getDate() + 1);
    }

    return Math.max(count, 0);
}

export async function updateLeaveRequest(
    id: string,
    data: Partial<LeaveRequest>,
    actor?: AuditActor,
    authContext?: LeaveDecisionAuthContext,
): Promise<LeaveRequest | null> {
    const { countWorkingDaysForEmployee } = await import("@/lib/services/shiftAssignmentService");

    const runTransactionalUpdate = async (tx: Prisma.TransactionClient | typeof prisma): Promise<LeaveRequest | null> => {
        const existing = await tx.leaveRequest.findUnique({
            where: { id },
            include: { employee: true },
        });

        if (!existing) return null;

        // Penegakan wewenang persetujuan berbasis assignedManagerId:
        // - Ada atasan langsung (`assignedManagerId != null`) -> hanya atasan tsb (portal employee) yang berhak ACC/Tolak.
        //   HR (`WIG001`) hanya melihat & menandai diketahui.
        // - Tanpa atasan langsung (`assignedManagerId == null`) -> langsung menjadi wewenang HR (`WIG001`).
        const assignedMgrId = (existing as { assignedManagerId?: string | null }).assignedManagerId ?? null;
        if (authContext) {
            if (authContext.mode === "manager") {
                if (!authContext.employeeId) {
                    throw new LeaveForbiddenError("Akun Anda tidak terhubung dengan data karyawan.");
                }
                if (existing.employeeId === authContext.employeeId) {
                    throw new LeaveForbiddenError("Anda tidak dapat menyetujui atau menolak pengajuan cuti milik sendiri.");
                }
                if (!assignedMgrId || assignedMgrId !== authContext.employeeId) {
                    throw new LeaveForbiddenError("Pengajuan cuti ini bukan berada di bawah persetujuan Anda.");
                }
                if (existing.status !== "pending") {
                    throw new LeaveConflictError("Pengajuan cuti ini sudah diproses sebelumnya.");
                }
            } else if (authContext.mode === "hr") {
                if (assignedMgrId !== null) {
                    throw new LeaveForbiddenError(
                        "Pengajuan cuti ini menjadi wewenang atasan langsung karyawan. Admin HR hanya dapat melihat dan menandai diketahui.",
                    );
                }
            }
        }

        const existingStartDate = toDateString(existing.startDate);
        const existingEndDate = toDateString(existing.endDate);
        const startDate = toDateString(data.startDate || existing.startDate);
        const endDate = toDateString(data.endDate || existing.endDate);
        const calendarDays = assertSupportedLeaveRange(startDate, endDate);

        const effectiveStatus = data.status ?? existing.status;
        const isDateChanged = startDate !== existingStartDate || endDate !== existingEndDate;
        if (isDateChanged && effectiveStatus !== "rejected") {
            await assertNoOverlappingLeave(existing.employeeId, startDate, endDate, id, tx);
            if (existing.type === "annual" || existing.type === "sick" || existing.type === "personal") {
                await assertNoNationalHoliday(expandDateRange(startDate, endDate));
            } else if (existing.type === "maternity" && calendarDays < 90) {
                throw new LeaveValidationError("Durasi Cuti Melahirkan minimal 90 hari kalender.");
            } else if (existing.type === "paternity" && calendarDays > 3) {
                throw new LeaveValidationError("Durasi Cuti Ayah maksimal 3 hari kalender.");
            }
        }

        // Balance Recalculation Logic (di dalam transaksi agar bebas TOCTOU / double-deduction)
        // Pakai snapshot workingDays bila tersedia untuk hari lama agar perubahan shift di masa depan
        // tidak mengubah potongan/pengembalian histori secara retroaktif.
        const existingSnap = (existing as { workingDays?: number | null }).workingDays;
        const hasExistingSnap = typeof existingSnap === "number" && Number.isFinite(existingSnap) && existingSnap >= 0;

        let usedLeaveDelta = 0;
        let nextWorkingDays: number | undefined;

        if (isQuotaConsumingLeaveType(existing.type)) {
            if (data.status === "approved" || (existing.status === "approved" && isDateChanged)) {
                const oldDays = existing.status === "approved"
                    ? (hasExistingSnap
                        ? existingSnap
                        : await countWorkingDaysForEmployee(tx, existing.employeeId, existingStartDate, existingEndDate))
                    : 0;
                const newDays = isDateChanged || existing.status !== "approved"
                    ? (isDateChanged || !hasExistingSnap
                        ? await countWorkingDaysForEmployee(tx, existing.employeeId, startDate, endDate)
                        : existingSnap)
                    : oldDays;

                if (newDays <= 0) {
                    throw new LeaveValidationError("Rentang tanggal realisasi seluruhnya jatuh pada hari libur jadwal kerja.");
                }
                nextWorkingDays = newDays;

                if (existing.status !== "approved" && data.status === "approved") {
                    usedLeaveDelta = newDays;
                } else if (existing.status === "approved" && data.status !== "rejected") {
                    usedLeaveDelta = newDays - oldDays;
                }
            } else if (existing.status === "approved" && data.status === "rejected") {
                const days = hasExistingSnap
                    ? existingSnap
                    : await countWorkingDaysForEmployee(
                        tx,
                        existing.employeeId,
                        existingStartDate,
                        existingEndDate,
                    );
                usedLeaveDelta = -days;
            }
        } else if (isDateChanged && (existing.type === "sick" || existing.type === "personal") && effectiveStatus !== "rejected") {
            const newDays = await countWorkingDaysForEmployee(tx, existing.employeeId, startDate, endDate);
            if (newDays <= 0) {
                throw new LeaveValidationError("Rentang tanggal realisasi seluruhnya jatuh pada hari libur jadwal kerja.");
            }
            nextWorkingDays = newDays;
        } else if (isDateChanged && (existing.type === "maternity" || existing.type === "paternity")) {
            nextWorkingDays = calendarDays;
        }

        const isDecisionTransition = data.status === "approved" || data.status === "rejected";
        const decidedAtNow = isDecisionTransition ? new Date() : undefined;
        const decidedByName = authContext?.displayName ?? actor?.name ?? actor?.identifier ?? null;
        const autoHrAck = isDecisionTransition && authContext?.mode === "hr";

        const updateLeaveData = {
            ...(data.status !== undefined && { status: data.status }),
            ...(data.startDate !== undefined && { startDate: toUTCDateKey(startDate) }),
            ...(data.endDate !== undefined && { endDate: toUTCDateKey(endDate) }),
            ...(nextWorkingDays !== undefined && { workingDays: nextWorkingDays }),
            ...(data.reason !== undefined && { reason: data.reason }),
            ...(data.decisionNote !== undefined && { decisionNote: data.decisionNote || null }),
            ...(isDecisionTransition && {
                decidedByEmployeeId: authContext?.employeeId ?? null,
                decidedByUserId: actor?.userId ?? authContext?.userId ?? null,
                decidedByNameSnapshot: decidedByName,
                decidedAt: decidedAtNow,
            }),
            ...(autoHrAck && {
                hrAcknowledgedAt: decidedAtNow,
                hrAcknowledgedByUserId: actor?.userId ?? authContext?.userId ?? null,
                hrAcknowledgedByName: decidedByName,
            }),
        };

        const leaveDelegate = tx.leaveRequest as typeof tx.leaveRequest & {
            updateMany?: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
        };
        const empDelegate = tx.employee as typeof tx.employee & {
            updateMany?: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
        };

        // Validasi saldo dari snapshot karyawan di dalam transaksi yang sama;
        // konsistensi terhadap transaksi paralel dijamin oleh CAS `employee.updateMany` di bawah.
        const currentTotalLeave = existing.employee.totalLeave;
        const currentUsedLeave = existing.employee.usedLeave;

        if (usedLeaveDelta > 0 && (currentTotalLeave - currentUsedLeave) < usedLeaveDelta) {
            throw new LeaveQuotaError("Sisa cuti karyawan tidak mencukupi untuk persetujuan ini.");
        }

        // CAS (Compare-And-Swap) pada LeaveRequest: cegah dua request paralel memproses transisi status
        // yang sama dua kali, sekaligus cegah approval basi bila assignedManagerId baru saja dialihkan HR.
        let updatedRow: Prisma.LeaveRequestGetPayload<Record<string, never>>;
        if (typeof leaveDelegate.updateMany === "function") {
            const casResult = await leaveDelegate.updateMany({
                where: {
                    id,
                    status: existing.status,
                    startDate: existing.startDate,
                    endDate: existing.endDate,
                    ...(authContext ? { assignedManagerId: assignedMgrId } : {}),
                },
                data: updateLeaveData,
            });
            if (casResult.count === 0) {
                throw new LeaveConflictError("Status atau periode pengajuan cuti baru saja berubah. Muat ulang data dan coba lagi.");
            }
            updatedRow = {
                ...existing,
                ...updateLeaveData,
            };
        } else {
            updatedRow = await tx.leaveRequest.update({
                where: { id },
                data: updateLeaveData,
            });
        }

        if (usedLeaveDelta !== 0) {
            const clampedDelta = usedLeaveDelta < 0
                ? -Math.min(Math.abs(usedLeaveDelta), Math.max(0, currentUsedLeave))
                : usedLeaveDelta;
            const usedAfter = Math.max(0, currentUsedLeave + clampedDelta);

            if (clampedDelta !== 0) {
                // CAS pada Employee.usedLeave/totalLeave: cegah 2 persetujuan cuti berbeda melampaui kuota secara bersamaan.
                if (typeof empDelegate.updateMany === "function") {
                    const empCas = await empDelegate.updateMany({
                        where: {
                            employeeId: existing.employeeId,
                            totalLeave: currentTotalLeave,
                            usedLeave: currentUsedLeave,
                        },
                        data: clampedDelta > 0
                            ? { usedLeave: { increment: clampedDelta } }
                            : { usedLeave: usedAfter },
                    });
                    if (empCas.count === 0) {
                        throw new LeaveConflictError("Saldo cuti karyawan sedang diperbarui proses lain. Silakan coba lagi.");
                    }
                } else {
                    await tx.employee.update({
                        where: { employeeId: existing.employeeId },
                        data: clampedDelta > 0
                            ? { usedLeave: { increment: clampedDelta } }
                            : { usedLeave: { decrement: Math.abs(clampedDelta) } },
                    });
                }

                const ledgerEntryType = existing.status !== "approved" && data.status === "approved"
                    ? ("LEAVE_APPROVED" as const)
                    : existing.status === "approved" && data.status === "rejected"
                        ? ("LEAVE_REJECTED" as const)
                        : ("LEAVE_ADJUSTED" as const);

                const periodRangeLabel = startDate === endDate ? startDate : `${startDate} s/d ${endDate}`;
                const ledgerNote = ledgerEntryType === "LEAVE_APPROVED"
                    ? `Persetujuan Cuti Tahunan ${periodRangeLabel} (${Math.abs(clampedDelta)} hari kerja).`
                    : ledgerEntryType === "LEAVE_REJECTED"
                        ? `Pengembalian kuota karena Cuti Tahunan ${periodRangeLabel} ditolak (${Math.abs(clampedDelta)} hari kerja).`
                        : `Penyesuaian realisasi Cuti Tahunan ${periodRangeLabel} (${clampedDelta > 0 ? `+${clampedDelta} terpakai` : `${Math.abs(clampedDelta)} dikembalikan`}).`;

                await recordLeaveBalanceLedger(tx, {
                    employeeId: existing.employeeId,
                    leaveRequestId: updatedRow.id,
                    entryType: ledgerEntryType,
                    periodYear: currentLeavePeriodYear(),
                    entitlementBefore: currentTotalLeave,
                    entitlementAfter: currentTotalLeave,
                    usedBefore: currentUsedLeave,
                    usedAfter,
                    deltaDays: -clampedDelta,
                    note: ledgerNote,
                    actorUserId: actor?.userId ?? null,
                    actorIdentifier: actor?.identifier ?? null,
                });
            }
        }

        return toLeaveRequest(updatedRow);
    };

    return typeof prisma.$transaction === "function"
        ? prisma.$transaction((tx) => runTransactionalUpdate(tx))
        : runTransactionalUpdate(prisma);
}

export interface BulkLeaveUpdateOutcome {
    updated: LeaveRequestWithAttachment[];
    succeededIds: string[];
    failed: Array<{ id: string; error: string }>;
}

export interface DeletedLeaveResult {
    deleted: LeaveRequestWithAttachment;
    restoredAnnualDays: number;
    employeeQuota: {
        employeeId: string;
        totalLeave: number;
        usedLeave: number;
        remainingLeave: number;
    };
}

/**
 * Menghapus pengajuan cuti secara permanen (hard delete) oleh HR dalam satu transaksi atomik:
 * - Jika cuti berstatus `approved` dan bertipe `annual`, kuota hari kerja efektif dikembalikan ke `employees.usedLeave` (clamped >= 0).
 * - Menggunakan `deleteMany({ where: { id, status } })` agar request paralel tidak dapat mengembalikan kuota lebih dari sekali.
 * - File lampiran di disk hanya dihapus setelah transaksi commit dan bila tidak lagi direferensikan baris batch lain.
 */
export async function deleteLeaveRequest(id: string, actor?: AuditActor): Promise<DeletedLeaveResult | null> {
    const { countWorkingDaysForEmployee } = await import("@/lib/services/shiftAssignmentService");

    const txResult = await prisma.$transaction(async (tx) => {
        const existing = await tx.leaveRequest.findUnique({
            where: { id },
            include: {
                employee: {
                    select: {
                        employeeId: true,
                        totalLeave: true,
                        usedLeave: true,
                    },
                },
            },
        });

        if (!existing) return null;

        const existingStartDate = toDateString(existing.startDate);
        const existingEndDate = toDateString(existing.endDate);
        const existingSnap = (existing as { workingDays?: number | null }).workingDays;

        let workingDaysToRestore = 0;
        if (isQuotaConsumingLeaveType(existing.type) && existing.status === "approved") {
            if (typeof existingSnap === "number" && Number.isFinite(existingSnap) && existingSnap >= 0) {
                workingDaysToRestore = existingSnap;
            } else {
                const rangeCheck = validateLeaveDateRange(existingStartDate, existingEndDate);
                if (rangeCheck.success) {
                    workingDaysToRestore = await countWorkingDaysForEmployee(
                        tx,
                        existing.employeeId,
                        existingStartDate,
                        existingEndDate,
                    );
                }
            }
        }

        const deletedBatch = await tx.leaveRequest.deleteMany({
            where: { id: existing.id, status: existing.status },
        });

        if (deletedBatch.count === 0) {
            const stillExists = await tx.leaveRequest.findUnique({
                where: { id: existing.id },
                select: { id: true },
            });
            if (!stillExists) return null;
            throw new LeaveConflictError("Status pengajuan cuti baru saja berubah. Muat ulang data dan coba lagi.");
        }

        let restoredAnnualDays = 0;
        let totalLeave = existing.employee.totalLeave;
        let usedLeave = existing.employee.usedLeave;
        let usedBefore = existing.employee.usedLeave;

        if (workingDaysToRestore > 0) {
            const latestEmployee = await tx.employee.findUnique({
                where: { employeeId: existing.employeeId },
                select: { totalLeave: true, usedLeave: true },
            });
            const currentUsed = latestEmployee?.usedLeave ?? existing.employee.usedLeave;
            usedBefore = currentUsed;
            totalLeave = latestEmployee?.totalLeave ?? existing.employee.totalLeave;

            if (currentUsed < 0) {
                const clamped = await tx.employee.update({
                    where: { employeeId: existing.employeeId },
                    data: { usedLeave: 0 },
                    select: { totalLeave: true, usedLeave: true },
                });
                totalLeave = clamped.totalLeave;
                usedLeave = clamped.usedLeave;
            } else {
                const actualRestore = Math.min(workingDaysToRestore, currentUsed);
                if (actualRestore > 0) {
                    const updatedEmployee = await tx.employee.update({
                        where: { employeeId: existing.employeeId },
                        data: { usedLeave: { decrement: actualRestore } },
                        select: { totalLeave: true, usedLeave: true },
                    });
                    if (updatedEmployee.usedLeave < 0) {
                        const clamped = await tx.employee.update({
                            where: { employeeId: existing.employeeId },
                            data: { usedLeave: 0 },
                            select: { totalLeave: true, usedLeave: true },
                        });
                        totalLeave = clamped.totalLeave;
                        usedLeave = clamped.usedLeave;
                        restoredAnnualDays = Math.max(0, actualRestore + updatedEmployee.usedLeave);
                    } else {
                        totalLeave = updatedEmployee.totalLeave;
                        usedLeave = updatedEmployee.usedLeave;
                        restoredAnnualDays = actualRestore;
                    }
                } else {
                    usedLeave = currentUsed;
                }
            }

            if (restoredAnnualDays > 0 || usedBefore !== usedLeave) {
                const periodLabel = existingStartDate === existingEndDate
                    ? existingStartDate
                    : `${existingStartDate} s/d ${existingEndDate}`;
                await recordLeaveBalanceLedger(tx, {
                    employeeId: existing.employeeId,
                    leaveRequestId: null,
                    entryType: "LEAVE_DELETED",
                    periodYear: currentLeavePeriodYear(),
                    entitlementBefore: totalLeave,
                    entitlementAfter: totalLeave,
                    usedBefore,
                    usedAfter: usedLeave,
                    deltaDays: restoredAnnualDays,
                    note: `Pengembalian ${restoredAnnualDays} hari dari penghapusan Cuti Tahunan ${periodLabel} (Ref: ${existing.id}).`,
                    actorUserId: actor?.userId ?? null,
                    actorIdentifier: actor?.identifier ?? null,
                });
            }
        }

        return {
            deleted: toLeaveRequest(existing),
            attachmentPath: existing.attachmentPath ?? null,
            restoredAnnualDays,
            employeeQuota: {
                employeeId: existing.employeeId,
                totalLeave,
                usedLeave,
                remainingLeave: Math.max(0, totalLeave - usedLeave),
            },
        };
    });

    if (!txResult) return null;

    if (txResult.attachmentPath) {
        const remainingRefs = await prisma.leaveRequest.count({
            where: { attachmentPath: txResult.attachmentPath },
        });
        if (remainingRefs === 0) {
            await cleanupSavedAttachment(txResult.attachmentPath);
        }
    }

    return {
        deleted: txResult.deleted,
        restoredAnnualDays: txResult.restoredAnnualDays,
        employeeQuota: txResult.employeeQuota,
    };
}

/**
 * Memproses persetujuan / penolakan cuti massal dalam satu permintaan server
 * agar portal HR tidak perlu menembakkan N HTTP PUT request sekuensial.
 */
export async function updateLeaveRequestsBulk(
    ids: string[],
    status: "approved" | "rejected",
    actor?: AuditActor,
    authContext?: LeaveDecisionAuthContext,
    decisionNote?: string | null,
): Promise<BulkLeaveUpdateOutcome> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    const updated: LeaveRequestWithAttachment[] = [];
    const succeededIds: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const id of uniqueIds) {
        try {
            const row = await updateLeaveRequest(
                id,
                {
                    status,
                    ...(decisionNote !== undefined ? { decisionNote } : {}),
                },
                actor,
                authContext,
            );
            if (!row) {
                failed.push({ id, error: "Permohonan cuti tidak ditemukan." });
                continue;
            }
            updated.push(row);
            succeededIds.push(id);
        } catch (err) {
            failed.push({
                id,
                error: err instanceof Error ? err.message : "Gagal memperbarui status cuti.",
            });
        }
    }

    return { updated, succeededIds, failed };
}

export interface HrAcknowledgeOutcome {
    acknowledgedCount: number;
    ids: string[];
}

/**
 * Menandai pengajuan cuti yang sudah diputuskan atasan sebagai "Diketahui HR" (`WIG001`).
 * Idempoten: baris yang belum diputuskan (masih `pending`) atau sudah ditandai diketahui akan dilewati.
 */
export async function acknowledgeLeaveRequestsByHr(
    ids: string[],
    actor: AuditActor,
): Promise<HrAcknowledgeOutcome> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) {
        return { acknowledgedCount: 0, ids: [] };
    }

    const now = new Date();
    let eligibleIds = uniqueIds;
    if (typeof prisma.leaveRequest?.findMany === "function") {
        const eligibleRows = await prisma.leaveRequest.findMany({
            where: {
                id: { in: uniqueIds },
                status: { in: ["approved", "rejected"] },
                hrAcknowledgedAt: null,
            },
            select: { id: true },
        });
        if (Array.isArray(eligibleRows)) {
            eligibleIds = eligibleRows.map((row) => row.id);
        }
    }

    if (eligibleIds.length === 0) {
        return { acknowledgedCount: 0, ids: [] };
    }

    const res = await prisma.leaveRequest.updateMany({
        where: {
            id: { in: eligibleIds },
            status: { in: ["approved", "rejected"] },
            hrAcknowledgedAt: null,
        },
        data: {
            hrAcknowledgedAt: now,
            hrAcknowledgedByUserId: actor.userId ?? null,
            hrAcknowledgedByName: actor.name ?? actor.identifier,
        },
    });

    return {
        acknowledgedCount: res.count,
        ids: res.count > 0 ? eligibleIds : [],
    };
}

function assertSupportedLeaveRange(startDate: string, endDate: string): number {
    const range = validateLeaveDateRange(startDate, endDate);
    if (!range.success) {
        throw new LeaveDateRangeError(range.message);
    }
    return range.calendarDays;
}

/**
 * Ubah kolom attachment lama (dataURL/base64) menjadi kolom disk baru.
 * Kosong/null → semua kolom null (dual reader jatuh ke base64 lama bila ada).
 */
async function resolveLeaveAttachmentColumns(
    attachment: string | null | undefined,
    explicitMaxBytes?: number,
): Promise<{ attachment: string | null; attachmentPath: string | null; attachmentMime: string | null; attachmentSize: number | null }> {
    if (!attachment) {
        return { attachment: null, attachmentPath: null, attachmentMime: null, attachmentSize: null };
    }
    const maxBytes = await resolveLeaveAttachmentLimitBytes(explicitMaxBytes);
    const parsed = parseLeaveAttachmentDataUrl(attachment, maxBytes);
    const saved = await saveLeaveAttachment(parsed.buffer, parsed.mime, maxBytes);
    return {
        attachment: null,
        attachmentPath: saved.filename,
        attachmentMime: saved.mime,
        attachmentSize: saved.size,
    };
}
