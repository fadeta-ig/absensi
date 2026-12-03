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
import { isQuotaConsumingLeaveType } from "@/lib/constants/leaveLabels";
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
    employee: {
        name: string;
        employeeId: string;
        totalLeave: number;
        usedLeave: number;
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
    const attachmentPath = (row as { attachmentPath?: string | null }).attachmentPath ?? null;
    const attachmentMime = (row as { attachmentMime?: string | null }).attachmentMime ?? null;
    const attachmentSize = (row as { attachmentSize?: number | null }).attachmentSize ?? null;
    const workingDays = (row as { workingDays?: number | null }).workingDays ?? null;
    return {
        id: row.id,
        employeeId: row.employeeId,
        type: row.type as LeaveRequest["type"],
        startDate: row.startDate instanceof Date ? row.startDate.toISOString().split("T")[0] : String(row.startDate),
        endDate: row.endDate instanceof Date ? row.endDate.toISOString().split("T")[0] : String(row.endDate),
        ...(workingDays !== null ? { workingDays } : {}),
        reason: row.reason,
        status: row.status as LeaveRequest["status"],
        attachment: row.attachment ?? null,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
        // Dual reader: path baru → URL serve privat; kosong → base64 lama di `attachment`.
        attachmentUrl: attachmentPath ? leaveAttachmentUrl(path.basename(attachmentPath)) : null,
        attachmentMime,
        attachmentSize,
    };
}

export async function getLeaveRequests(employeeId?: string): Promise<LeaveRequestWithEmployee[]> {
    const rows = await prisma.leaveRequest.findMany({
        where: employeeId ? { employeeId } : undefined,
        include: {
            employee: {
                select: {
                    name: true,
                    employeeId: true,
                    totalLeave: true,
                    usedLeave: true,
                },
            },
        },
        orderBy: { createdAt: "desc" },
    });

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

export async function createLeaveRequest(data: Omit<LeaveRequest, "id">, opts?: { attachmentMaxBytes?: number }): Promise<LeaveRequestWithAttachment> {
    const startDate = toDateString(data.startDate);
    const endDate = toDateString(data.endDate);
    const calendarDays = assertSupportedLeaveRange(startDate, endDate);

    await assertNoOverlappingLeave(data.employeeId, startDate, endDate);

    if (data.type === "annual" || data.type === "sick" || data.type === "personal") {
        await assertNoNationalHoliday(expandDateRange(startDate, endDate));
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
    const attachmentColumns = await resolveLeaveAttachmentColumns(data.attachment, opts?.attachmentMaxBytes);
    try {
        const row = await prisma.leaveRequest.create({
            data: {
                employeeId: data.employeeId,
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
 * Membuat pengajuan cuti tanggal lepas (1 tanggal = 1 LeaveRequest single-day) secara atomik:
 * - Khusus tipe annual, sick, personal
 * - Validasi window H+1 s/d H+30 (WIB), bukan hari libur jadwal (1x range query), dan tidak bentrok (1x query)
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
    } else {
        // Sakit/pribadi bebas dari jendela patokan: hanya tolak hari ini/masa lalu.
        for (const dateKey of normalizedDates) {
            assertSupportedLeaveRange(dateKey, dateKey);
            if (dateKey < tomorrowKey) {
                throw new LeaveValidationError(
                    `Tanggal ${dateKey} sudah lewat (minimal pengajuan ${tomorrowKey}).`
                );
            }
        }
    }

    await assertNoOverlappingLeaveForDates(data.employeeId, normalizedDates);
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
    const attachmentColumns = await resolveLeaveAttachmentColumns(data.attachment, opts?.attachmentMaxBytes);

    try {
        const createOperations = normalizedDates.map((dateKey) =>
            prisma.leaveRequest.create({
                data: {
                    employeeId: data.employeeId,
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
): Promise<LeaveRequest | null> {
    const { countWorkingDaysForEmployee } = await import("@/lib/services/shiftAssignmentService");

    const runTransactionalUpdate = async (tx: Prisma.TransactionClient | typeof prisma): Promise<LeaveRequest | null> => {
        const existing = await tx.leaveRequest.findUnique({
            where: { id },
            include: { employee: true },
        });

        if (!existing) return null;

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

        const updateLeaveData = {
            ...(data.status !== undefined && { status: data.status }),
            ...(data.startDate !== undefined && { startDate: toUTCDateKey(startDate) }),
            ...(data.endDate !== undefined && { endDate: toUTCDateKey(endDate) }),
            ...(nextWorkingDays !== undefined && { workingDays: nextWorkingDays }),
            ...(data.reason !== undefined && { reason: data.reason }),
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

        // CAS (Compare-And-Swap) pada LeaveRequest: cegah dua request paralel memproses transisi status yang sama dua kali.
        let updatedRow: Prisma.LeaveRequestGetPayload<Record<string, never>>;
        if (typeof leaveDelegate.updateMany === "function") {
            const casResult = await leaveDelegate.updateMany({
                where: {
                    id,
                    status: existing.status,
                    startDate: existing.startDate,
                    endDate: existing.endDate,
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
): Promise<BulkLeaveUpdateOutcome> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    const updated: LeaveRequestWithAttachment[] = [];
    const succeededIds: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const id of uniqueIds) {
        try {
            const row = await updateLeaveRequest(id, { status }, actor);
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
