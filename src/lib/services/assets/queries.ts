import { prisma } from "../../prisma";
import { AssetWithHistory, AssetHistoryRow } from "@/lib/types/asset";
import { toAsset, AssetRowRaw } from "./mappers";
import { ASSIGNED_TO_INCLUDE } from "./constants";
import { VALID_ASSET_CONDITIONS, VALID_ASSET_STATUSES } from "./labels";
import { addCalendarDays, toUTCDateKey, toWIBDateString } from "@/lib/timezone";
import { Prisma } from "@prisma/client";

// ─── Query Options ──────────────────────────────────────────────

export type GetAssetsOptions = {
    includeCompanyOwned?: boolean;
    category?: string;
    excludeCategory?: string;
    status?: string;
    kondisi?: string;
    search?: string;
    page?: number;
    limit?: number;
};

export type PaginatedAssets = {
    data: AssetWithHistory[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
};

// ─── Stats Type ─────────────────────────────────────────────────

export type AssetStats = {
    total: number;
    available: number;
    inUse: number;
    maintenance: number;
    retired: number;
    rusak: number;
    totalNilai: number;
    byCategory: { name: string; prefix: string; count: number }[];
    expiringNomor: number;
    expiringWarranty: number;
};

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(value)));
}

// ─── Queries ────────────────────────────────────────────────────

/**
 * Mengambil aset dengan filter server-side, search, dan pagination.
 */
export async function getAssets(options?: GetAssetsOptions): Promise<PaginatedAssets> {
    const page = clampInt(options?.page, 1, 1, 100000);
    const limit = clampInt(options?.limit, 50, 1, 5000);

    const normalizedStatus =
        options?.status && (VALID_ASSET_STATUSES as readonly string[]).includes(options.status)
            ? options.status
            : undefined;
    const normalizedKondisi =
        options?.kondisi && (VALID_ASSET_CONDITIONS as readonly string[]).includes(options.kondisi)
            ? options.kondisi
            : undefined;

    if (!options?.includeCompanyOwned && normalizedStatus === "COMPANY_OWNED") {
        return { data: [], total: 0, page, limit, totalPages: 0 };
    }

    if (
        options?.category &&
        options?.excludeCategory &&
        options.category.trim().toUpperCase() === options.excludeCategory.trim().toUpperCase()
    ) {
        return { data: [], total: 0, page, limit, totalPages: 0 };
    }

    const where: Prisma.AssetWhereInput = {};

    if (!options?.includeCompanyOwned) {
        where.status = { not: "COMPANY_OWNED" };
        where.holderType = { not: "COMPANY_OWNED" };
    }

    if (options?.category) {
        where.categoryRel = { prefix: options.category.trim() };
    } else if (options?.excludeCategory) {
        where.categoryRel = { prefix: { not: options.excludeCategory.trim() } };
    }

    if (normalizedStatus) {
        where.status = normalizedStatus as Prisma.EnumAssetStatusFilter;
    }

    if (normalizedKondisi) {
        where.kondisi = normalizedKondisi as Prisma.EnumAssetKondisiFilter;
    }

    if (options?.search) {
        const q = options.search.trim();
        if (q) {
            where.OR = [
                { name: { contains: q } },
                { assetCode: { contains: q } },
                { assignedToName: { contains: q } },
                { serialNumber: { contains: q } },
            ];
        }
    }

    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
        prisma.asset.findMany({
            where,
            include: ASSIGNED_TO_INCLUDE,
            orderBy: [{ categoryRel: { name: "asc" } }, { assetCode: "asc" }],
            skip,
            take: limit,
        }),
        prisma.asset.count({ where }),
    ]);

    return {
        data: (rows as AssetRowRaw[]).map(toAsset),
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
    };
}

/**
 * Mengambil satu detail aset berdasarkan ID.
 */
export async function getAssetById(id: string): Promise<AssetWithHistory | null> {
    const row = (await prisma.asset.findUnique({
        where: { id },
        include: ASSIGNED_TO_INCLUDE,
    })) as AssetRowRaw | null;

    if (!row) return null;
    return toAsset(row);
}

/**
 * Mengambil aset yang sedang dikuasai oleh karyawan tertentu.
 */
export async function getAssetsByEmployeeId(employeeId: string): Promise<AssetWithHistory[]> {
    const rows = (await prisma.asset.findMany({
        where: { assignedToId: employeeId },
        include: ASSIGNED_TO_INCLUDE,
        orderBy: [{ categoryRel: { name: "asc" } }, { assetCode: "asc" }],
    })) as AssetRowRaw[];

    return rows.map(toAsset);
}

/**
 * Mengambil riwayat mutasi aset (sudah diketik ketat).
 */
export async function getAssetHistory(assetId: string): Promise<AssetHistoryRow[]> {
    const rows = await prisma.assetHistory.findMany({
        where: { assetId },
        include: {
            bastDocuments: {
                select: { id: true, fileName: true, uploadedBy: true, createdAt: true, mimeType: true },
                orderBy: { createdAt: "desc" },
            },
        },
        orderBy: { createdAt: "desc" },
    });
    return rows.map(r => ({
        id: r.id,
        assetId: r.assetId,
        fromHolderType: r.fromHolderType as AssetHistoryRow["fromHolderType"],
        fromName: r.fromName,
        toHolderType: r.toHolderType as AssetHistoryRow["toHolderType"],
        toName: r.toName,
        action: r.action,
        kondisiSaat: r.kondisiSaat as AssetHistoryRow["kondisiSaat"],
        notes: r.notes,
        performedBy: r.performedBy,
        createdAt: new Date(r.createdAt).toISOString(),
        bastDocuments: r.bastDocuments.map(b => ({
            id: b.id,
            fileName: b.fileName,
            uploadedBy: b.uploadedBy,
            createdAt: new Date(b.createdAt).toISOString(),
        })),
    }));
}

/**
 * Mengambil statistik agregat aset (tanpa fetch seluruh row).
 * Batas 30 hari kedaluwarsa dihitung berdasarkan kalender WIB agar konsisten dengan UI.
 */
export async function getAssetStats(includeCompanyOwned = false, excludeCategoryPrefix?: string): Promise<AssetStats> {
    const baseWhere: Prisma.AssetWhereInput = includeCompanyOwned
        ? {}
        : { status: { not: "COMPANY_OWNED" }, holderType: { not: "COMPANY_OWNED" } };

    if (excludeCategoryPrefix) {
        baseWhere.categoryRel = { prefix: { not: excludeCategoryPrefix } };
    }

    const todayWib = toWIBDateString(new Date());
    const todayUtcBoundary = toUTCDateKey(todayWib);
    const in30DaysWib = addCalendarDays(todayWib, 30);
    const in30DaysUtcEnd = new Date(`${in30DaysWib}T23:59:59.999+07:00`);

    const [
        total, available, inUse, maintenance, retired, rusak,
        nilaiResult, categoryGroups, expiringNomor, expiringWarranty,
    ] = await Promise.all([
        prisma.asset.count({ where: baseWhere }),
        prisma.asset.count({ where: { ...baseWhere, status: "AVAILABLE" } }),
        prisma.asset.count({ where: { ...baseWhere, status: "IN_USE" } }),
        prisma.asset.count({ where: { ...baseWhere, status: "MAINTENANCE" } }),
        prisma.asset.count({ where: { ...baseWhere, status: "RETIRED" } }),
        prisma.asset.count({ where: { ...baseWhere, kondisi: "RUSAK" } }),
        prisma.asset.aggregate({ where: baseWhere, _sum: { purchasePrice: true } }),
        prisma.asset.groupBy({
            by: ["categoryId"],
            where: baseWhere,
            _count: { id: true },
        }),
        prisma.simCard.count({
            where: {
                expiredDate: { lte: in30DaysUtcEnd },
            },
        }),
        prisma.asset.count({
            where: {
                ...baseWhere,
                warrantyExpiry: { gte: todayUtcBoundary, lte: in30DaysUtcEnd },
            },
        }),
    ]);

    const categoryIds = categoryGroups.map(g => g.categoryId);
    const categories = categoryIds.length > 0
        ? await prisma.assetCategory.findMany({
            where: { id: { in: categoryIds } },
            select: { id: true, name: true, prefix: true },
        })
        : [];
    const catMap = new Map(categories.map(c => [c.id, c]));

    return {
        total,
        available,
        inUse,
        maintenance,
        retired,
        rusak,
        totalNilai: nilaiResult._sum.purchasePrice ?? 0,
        byCategory: categoryGroups
            .map(g => ({
                name: catMap.get(g.categoryId)?.name ?? "Tanpa Kategori",
                prefix: catMap.get(g.categoryId)?.prefix ?? "-",
                count: g._count.id,
            }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "id")),
        expiringNomor,
        expiringWarranty,
    };
}
