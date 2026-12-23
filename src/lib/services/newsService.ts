import { prisma } from "../prisma";
import { NewsAudience, NewsItem, NewsTargetEmployee } from "@/types";
import { unlink } from "fs/promises";
import path from "path";
import logger from "@/lib/logger";
import { toDateString, toISOOrNull } from "@/lib/utils";
import { CALENDAR_MAX_YEAR, CALENDAR_MIN_YEAR } from "@/lib/calendar/types";
import { isCalendarYearInBounds } from "@/lib/calendar/monthGrid";
import { addCalendarDays, isValidCalendarDate, toUTCDateKey } from "@/lib/timezone";
import { MAX_PINNED_NEWS } from "@/lib/newsSort";
import { Prisma } from "@prisma/client";

const getUploadDir = () => path.join(process.cwd(), "public");

const getPublicUploadsDir = () => path.resolve(getUploadDir(), "uploads");

export class NewsValidationError extends Error {
    readonly statusCode = 400;
    constructor(message: string) {
        super(message);
        this.name = "NewsValidationError";
    }
}

/**
 * Guard path traversal untuk file media berita (keputusan D4).
 * Mengembalikan absolute path hanya bila `mediaUrl` tetap berada di dalam `public/uploads`.
 * Menolak `../` dan absolute path di luar uploads dengan Error berbahasa Indonesia.
 */
export function assertInsidePublicUploads(mediaUrl: string): string {
    const publicUploads = getPublicUploadsDir();
    const resolved = path.resolve(getUploadDir(), mediaUrl.replace(/^\/+/, ""));
    if (!resolved.startsWith(`${publicUploads}${path.sep}`)) {
        throw new Error("Lokasi media berita tidak valid.");
    }
    return resolved;
}

const NEWS_CATEGORIES: NewsItem["category"][] = ["announcement", "event", "policy", "general"];

function toNewsCategory(value: string): NewsItem["category"] {
    return NEWS_CATEGORIES.includes(value as NewsItem["category"])
        ? (value as NewsItem["category"])
        : "general";
}

function toNewsAudience(value: string | null | undefined): NewsAudience {
    return value === "SELECTED" ? "SELECTED" : "ALL";
}

export function parseTargetEmployeeIds(raw: unknown): string[] {
    if (!raw) return [];
    let parsed: unknown = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean))];
}

/**
 * Menentukan apakah sebuah berita boleh dilihat oleh karyawan tertentu:
 * - `audience === "ALL"` (atau kosong/legacy) → tampil untuk semua karyawan
 * - `audience === "SELECTED"` → hanya tampil bila `employeeId` ada di `targetEmployeeIds`
 */
export function isNewsVisibleToEmployee(
    row: { audience?: string | null; targetEmployeeIds?: unknown },
    employeeId?: string | null,
): boolean {
    const audience = toNewsAudience(row.audience);
    if (audience === "ALL") return true;
    if (!employeeId) return false;
    const targets = parseTargetEmployeeIds(row.targetEmployeeIds);
    return targets.includes(employeeId);
}

function toNullableCalendarDateString(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    const formatted = toDateString(value);
    return formatted && isValidCalendarDate(formatted) ? formatted : null;
}

function normalizeNewsEventDates(input: {
    eventStartDate?: string | null;
    eventEndDate?: string | null;
}): { eventStartDate: Date | null; eventEndDate: Date | null } {
    const startStr = typeof input.eventStartDate === "string" ? input.eventStartDate.trim() : "";
    const endStr = typeof input.eventEndDate === "string" ? input.eventEndDate.trim() : "";

    if (!startStr && !endStr) {
        return { eventStartDate: null, eventEndDate: null };
    }
    if (!startStr && endStr) {
        throw new NewsValidationError("Tanggal mulai agenda wajib diisi jika tanggal selesai diisi.");
    }
    if (!isCalendarYearInBounds(startStr)) {
        throw new NewsValidationError(
            `Tanggal mulai agenda harus valid antara tahun ${CALENDAR_MIN_YEAR} dan ${CALENDAR_MAX_YEAR}.`,
        );
    }
    if (endStr && !isCalendarYearInBounds(endStr)) {
        throw new NewsValidationError(
            `Tanggal selesai agenda harus valid antara tahun ${CALENDAR_MIN_YEAR} dan ${CALENDAR_MAX_YEAR}.`,
        );
    }
    if (endStr && endStr < startStr) {
        throw new NewsValidationError("Tanggal selesai agenda tidak boleh sebelum tanggal mulai.");
    }

    const effectiveEndStr = endStr || startStr;
    return {
        eventStartDate: toUTCDateKey(startStr),
        eventEndDate: toUTCDateKey(effectiveEndStr),
    };
}

function mapNewsItem(
    row: Prisma.NewsItemGetPayload<Record<string, never>>,
    opts?: { redactTargetList?: boolean; employeeById?: Map<string, NewsTargetEmployee> },
): NewsItem {
    const audience = toNewsAudience((row as { audience?: string | null }).audience);
    const targetIds = audience === "SELECTED"
        ? parseTargetEmployeeIds((row as { targetEmployeeIds?: unknown }).targetEmployeeIds)
        : null;
    const rawEventStart = (row as { eventStartDate?: Date | string | null }).eventStartDate;
    const rawEventEnd = (row as { eventEndDate?: Date | string | null }).eventEndDate;
    const eventStartDate = toNullableCalendarDateString(rawEventStart);
    const eventEndDate = eventStartDate
        ? (toNullableCalendarDateString(rawEventEnd) ?? eventStartDate)
        : null;

    if (opts?.redactTargetList) {
        return {
            id: row.id,
            title: row.title,
            content: row.content,
            category: toNewsCategory(row.category),
            author: row.author,
            createdAt: toISOOrNull(row.createdAt)!,
            isPinned: row.isPinned,
            mediaName: row.mediaName,
            mediaUrl: row.mediaUrl,
            audience,
            targetEmployeeIds: null,
            eventStartDate,
            eventEndDate,
        };
    }

    const targetEmployees = targetIds && opts?.employeeById
        ? targetIds.map((empId) => opts.employeeById!.get(empId) ?? { employeeId: empId, name: empId })
        : undefined;

    return {
        id: row.id,
        title: row.title,
        content: row.content,
        category: toNewsCategory(row.category),
        author: row.author,
        createdAt: toISOOrNull(row.createdAt)!,
        isPinned: row.isPinned,
        mediaName: row.mediaName,
        mediaUrl: row.mediaUrl,
        audience,
        targetEmployeeIds: targetIds,
        eventStartDate,
        eventEndDate,
        ...(targetEmployees ? { targetEmployees } : {}),
    };
}

async function resolveTargetEmployeeMap(ids: string[]): Promise<Map<string, NewsTargetEmployee>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const map = new Map<string, NewsTargetEmployee>();
    if (unique.length === 0 || !prisma.employee?.findMany) return map;

    const employees = await prisma.employee.findMany({
        where: { employeeId: { in: unique } },
        select: {
            employeeId: true,
            name: true,
            departmentRel: { select: { name: true } },
            positionRel: { select: { name: true } },
        },
    });
    for (const emp of employees) {
        map.set(emp.employeeId, {
            employeeId: emp.employeeId,
            name: emp.name,
            department: emp.departmentRel?.name || "-",
            position: emp.positionRel?.name || "-",
        });
    }
    return map;
}

async function validateAndNormalizeAudience(input: {
    audience?: NewsAudience;
    targetEmployeeIds?: string[] | null;
}): Promise<{ audience: NewsAudience; targetEmployeeIds: string[] | null }> {
    const audience = toNewsAudience(input.audience);
    if (audience === "ALL") {
        return { audience: "ALL", targetEmployeeIds: null };
    }

    const ids = [...new Set((input.targetEmployeeIds ?? []).map((v) => v.trim()).filter(Boolean))];
    if (ids.length === 0) {
        throw new NewsValidationError("Pilih minimal 1 karyawan penerima untuk berita khusus/private.");
    }

    if (prisma.employee?.findMany) {
        const rows = await prisma.employee.findMany({
            where: { employeeId: { in: ids }, isActive: true },
            select: { employeeId: true },
        });
        const activeSet = new Set(rows.map((r) => r.employeeId));
        const invalidIds = ids.filter((id) => !activeSet.has(id));
        if (invalidIds.length > 0) {
            throw new NewsValidationError(
                `Karyawan penerima tidak ditemukan atau sudah nonaktif: ${invalidIds.slice(0, 5).join(", ")}.`
            );
        }
    }

    return { audience: "SELECTED", targetEmployeeIds: ids };
}

async function assertPinCapacity(): Promise<void> {
    if (!prisma.newsItem?.count) return;
    const pinnedCount = await prisma.newsItem.count({
        where: { isPinned: true },
    });
    if (pinnedCount >= MAX_PINNED_NEWS) {
        throw new NewsValidationError(
            `Maksimal ${MAX_PINNED_NEWS} berita dapat disematkan sekaligus agar berita terbaru tetap terlihat di atas. Lepas sematan berita lama terlebih dahulu.`,
        );
    }
}

export async function getNews(options?: {
    viewerEmployeeId?: string | null;
    includeAllForHr?: boolean;
}): Promise<NewsItem[]> {
    const rows = await prisma.newsItem.findMany({
        orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    });

    const isHrView = options === undefined || options.includeAllForHr === true;
    if (!isHrView) {
        const visibleRows = rows.filter((row) => isNewsVisibleToEmployee(row, options?.viewerEmployeeId));
        return visibleRows.map((row) => mapNewsItem(row, { redactTargetList: true }));
    }

    const allTargetIds = rows.flatMap((row) =>
        toNewsAudience((row as { audience?: string | null }).audience) === "SELECTED"
            ? parseTargetEmployeeIds((row as { targetEmployeeIds?: unknown }).targetEmployeeIds)
            : []
    );
    const employeeById = await resolveTargetEmployeeMap(allTargetIds);

    return rows.map((row) => mapNewsItem(row, { employeeById }));
}

/**
 * Ambil 1 berita WITS News berdasarkan primary key (`O(1)` lookup).
 * - Untuk non-HR, menegakkan privasi `isNewsVisibleToEmployee` dan mengembalikan `null`
 *   bila berita private bukan milik viewer (tidak membocorkan eksistensi item).
 */
export async function getNewsById(
    id: string,
    options?: {
        viewerEmployeeId?: string | null;
        includeAllForHr?: boolean;
    },
): Promise<NewsItem | null> {
    const trimmedId = id.trim();
    if (!trimmedId) return null;

    const row = await prisma.newsItem.findUnique({
        where: { id: trimmedId },
    });
    if (!row) return null;

    const isHrView = options === undefined || options.includeAllForHr === true;
    if (!isHrView) {
        if (!isNewsVisibleToEmployee(row, options?.viewerEmployeeId)) {
            return null;
        }
        return mapNewsItem(row, { redactTargetList: true });
    }

    const targetIds = toNewsAudience(row.audience) === "SELECTED"
        ? parseTargetEmployeeIds(row.targetEmployeeIds)
        : [];
    const employeeById = targetIds.length > 0 ? await resolveTargetEmployeeMap(targetIds) : undefined;
    return mapNewsItem(row, { employeeById });
}

export async function createNews(data: Omit<NewsItem, "id">): Promise<NewsItem> {
    const normalized = await validateAndNormalizeAudience({
        audience: data.audience,
        targetEmployeeIds: data.targetEmployeeIds,
    });
    const eventDates = normalizeNewsEventDates({
        eventStartDate: data.eventStartDate,
        eventEndDate: data.eventEndDate,
    });
    if (data.isPinned === true) {
        await assertPinCapacity();
    }

    const row = await prisma.newsItem.create({
        data: {
            title: data.title,
            content: data.content,
            category: data.category,
            author: data.author,
            createdAt: data.createdAt,
            isPinned: data.isPinned,
            mediaUrl: data.mediaUrl ?? null,
            mediaName: data.mediaName ?? null,
            audience: normalized.audience,
            targetEmployeeIds: normalized.targetEmployeeIds ?? Prisma.DbNull,
            eventStartDate: eventDates.eventStartDate,
            eventEndDate: eventDates.eventEndDate,
        },
    });
    const employeeById = normalized.targetEmployeeIds
        ? await resolveTargetEmployeeMap(normalized.targetEmployeeIds)
        : undefined;
    return mapNewsItem(row, { employeeById });
}

export async function updateNews(id: string, data: Partial<NewsItem>): Promise<NewsItem | null> {
    const existing = await prisma.newsItem.findUnique({
        where: { id },
        select: {
            isPinned: true,
            mediaUrl: true,
            audience: true,
            targetEmployeeIds: true,
            eventStartDate: true,
            eventEndDate: true,
        },
    });
    if (!existing) return null;

    // Hanya periksa kuota saat mengubah dari tidak disematkan -> disematkan.
    // Edit konten berita yang memang sudah disematkan (termasuk data legacy) tetap diizinkan.
    if (data.isPinned === true && !existing.isPinned) {
        await assertPinCapacity();
    }

    if (data.mediaUrl !== undefined) {
        if (existing.mediaUrl && existing.mediaUrl !== data.mediaUrl) {
            const oldFilePath = assertInsidePublicUploads(existing.mediaUrl);
            try {
                await unlink(oldFilePath);
            } catch (error) {
                logger.warn("Old news media not found for deletion", { path: oldFilePath, error });
            }
        }
    }

    let audiencePatch: { audience: NewsAudience; targetEmployeeIds: string[] | typeof Prisma.DbNull } | undefined;
    if (data.audience !== undefined || data.targetEmployeeIds !== undefined) {
        const nextAudience = data.audience ?? toNewsAudience(existing.audience);
        const nextTargets = data.targetEmployeeIds !== undefined
            ? data.targetEmployeeIds
            : parseTargetEmployeeIds(existing.targetEmployeeIds);
        const normalized = await validateAndNormalizeAudience({
            audience: nextAudience,
            targetEmployeeIds: nextTargets,
        });
        audiencePatch = {
            audience: normalized.audience,
            targetEmployeeIds: normalized.targetEmployeeIds ?? Prisma.DbNull,
        };
    }

    let eventDatePatch: { eventStartDate: Date | null; eventEndDate: Date | null } | undefined;
    if (data.eventStartDate !== undefined || data.eventEndDate !== undefined) {
        const existingStart = toNullableCalendarDateString(existing.eventStartDate);
        const existingEnd = toNullableCalendarDateString(existing.eventEndDate);
        const wasSingleDay = Boolean(existingStart && (!existingEnd || existingEnd === existingStart));

        const nextStart = data.eventStartDate !== undefined ? data.eventStartDate : existingStart;
        const nextEnd = nextStart === null
            ? null
            : data.eventEndDate !== undefined
                ? data.eventEndDate
                : wasSingleDay
                    ? nextStart
                    : existingEnd;
        eventDatePatch = normalizeNewsEventDates({
            eventStartDate: nextStart,
            eventEndDate: nextEnd,
        });
    }

    const row = await prisma.newsItem.update({
        where: { id },
        data: {
            ...(data.title !== undefined && { title: data.title }),
            ...(data.content !== undefined && { content: data.content }),
            ...(data.category !== undefined && { category: data.category }),
            ...(data.isPinned !== undefined && { isPinned: data.isPinned }),
            ...(data.mediaUrl !== undefined && { mediaUrl: data.mediaUrl }),
            ...(data.mediaName !== undefined && { mediaName: data.mediaName }),
            ...(audiencePatch ? audiencePatch : {}),
            ...(eventDatePatch ? eventDatePatch : {}),
        },
    });

    const targetIds = toNewsAudience(row.audience) === "SELECTED"
        ? parseTargetEmployeeIds(row.targetEmployeeIds)
        : [];
    const employeeById = targetIds.length > 0 ? await resolveTargetEmployeeMap(targetIds) : undefined;
    return mapNewsItem(row, { employeeById });
}

export interface CalendarNewsItem {
    id: string;
    title: string;
    category: NewsItem["category"];
    audience: NewsAudience;
    isPinned: boolean;
    eventStartDate: string; // YYYY-MM-DD (WIB)
    eventEndDate: string; // YYYY-MM-DD (WIB)
}

/**
 * Ambil daftar berita WITS News yang memiliki tanggal agenda pada rentang bulan tertentu.
 * - Hanya mengambil field ringkas (tanpa kolom `content` panjang).
 * - Menegakkan privasi `audience: "SELECTED"` melalui `isNewsVisibleToEmployee`
 *   ketika `includeAllForHr === false`, tanpa pernah membocorkan `targetEmployeeIds`.
 */
export async function getCalendarNewsItems(
    monthStartKey: string,
    monthEndKey: string,
    options: { viewerEmployeeId?: string | null; includeAllForHr: boolean },
): Promise<CalendarNewsItem[]> {
    const queryRangeStart = toUTCDateKey(addCalendarDays(monthStartKey, -1));
    const queryRangeEnd = new Date(toUTCDateKey(addCalendarDays(monthEndKey, 1)).getTime() - 1);

    const rows = await prisma.newsItem.findMany({
        where: {
            eventStartDate: { not: null, lte: queryRangeEnd },
            OR: [
                { eventEndDate: { gte: queryRangeStart } },
                { eventEndDate: null, eventStartDate: { gte: queryRangeStart } },
            ],
        },
        select: {
            id: true,
            title: true,
            category: true,
            audience: true,
            targetEmployeeIds: true,
            isPinned: true,
            eventStartDate: true,
            eventEndDate: true,
        },
        orderBy: [
            { eventStartDate: "asc" },
            { isPinned: "desc" },
            { createdAt: "desc" },
            { id: "desc" },
        ],
    });

    const items: CalendarNewsItem[] = [];

    for (const row of rows) {
        if (!options.includeAllForHr && !isNewsVisibleToEmployee(row, options.viewerEmployeeId)) {
            continue;
        }
        const startDate = toNullableCalendarDateString(row.eventStartDate);
        if (!startDate) continue;
        const endDate = toNullableCalendarDateString(row.eventEndDate) ?? startDate;
        if (startDate > monthEndKey || endDate < monthStartKey) continue;

        items.push({
            id: row.id,
            title: row.title,
            category: toNewsCategory(row.category),
            audience: toNewsAudience(row.audience),
            isPinned: row.isPinned,
            eventStartDate: startDate,
            eventEndDate: endDate < startDate ? startDate : endDate,
        });
    }

    return items;
}

export async function deleteNews(id: string): Promise<boolean> {
    const existing = await prisma.newsItem.findUnique({ where: { id }, select: { mediaUrl: true } });
    if (!existing) return false;

    if (existing.mediaUrl) {
        const oldFilePath = assertInsidePublicUploads(existing.mediaUrl);
        try {
            await unlink(oldFilePath);
        } catch (error) {
            logger.warn("Old news media not found for deletion", { path: oldFilePath, error });
        }
    }

    await prisma.newsItem.delete({ where: { id } });
    return true;
}
