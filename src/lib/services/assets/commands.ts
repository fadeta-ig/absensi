import { prisma } from "../../prisma";
import { Prisma } from "@prisma/client";
import logger from "@/lib/logger";
import { AssetWithHistory } from "@/lib/types/asset";
import { toAsset, AssetRowRaw } from "./mappers";
import { ASSIGNED_TO_INCLUDE } from "./constants";
import { AssetDomainError } from "./types";
import { logAction, type AuditActor } from "../auditService";
import { getAssetStatusLabel } from "@/features/ga/lib/assetLabels";

function extractMaxAssetNumber(codes: { assetCode: string }[], prefix: string): number {
    const normalizedPrefix = `${prefix.toUpperCase()}-`;
    let maxNum = 0;
    for (const row of codes) {
        if (!row.assetCode.toUpperCase().startsWith(normalizedPrefix)) continue;
        const suffix = row.assetCode.slice(normalizedPrefix.length);
        const parsed = parseInt(suffix, 10);
        if (!Number.isNaN(parsed) && parsed > maxNum) {
            maxNum = parsed;
        }
    }
    return maxNum;
}

/**
 * Menciptakan entitas aset baru dengan penomoran otomatis yang aman dari bentrokan.
 */
export async function createAsset(data: {
    name: string;
    categoryId: string;
    kondisi?: string;
    holderType?: string;
    assignedToName?: string | null;
    assignedToId?: string | null;
    keterangan?: string | null;
    serialNumber?: string | null;
    imei?: string | null;
    manufacturer?: string | null;
    modelName?: string | null;
    purchaseDate?: string | null;
    purchasePrice?: number | null;
    warrantyExpiry?: string | null;
}, performedBy: AuditActor): Promise<AssetWithHistory> {
    const MAX_RETRIES = 3;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            const categoryObj = await prisma.assetCategory.findUnique({ where: { id: data.categoryId } });
            if (!categoryObj) {
                throw new AssetDomainError("Kategori aset tidak ditemukan. Pilih kategori yang tersedia.", 400);
            }
            const prefix = categoryObj.prefix.toUpperCase();

            const existingCodes = await prisma.asset.findMany({
                where: { assetCode: { startsWith: `${prefix}-` } },
                select: { assetCode: true },
            });
            const lastNum = extractMaxAssetNumber(existingCodes, prefix);
            const assetCode = `${prefix}-${String(lastNum + 1 + attempt).padStart(3, "0")}`;

            const holderType = (data.holderType ?? "GA_POOL") as never;
            const status: string =
                holderType === "GA_POOL" ? "AVAILABLE" :
                holderType === "COMPANY_OWNED" ? "COMPANY_OWNED" :
                "IN_USE";

            const row = (await prisma.asset.create({
                data: {
                    assetCode,
                    name: data.name.trim(),
                    categoryId: data.categoryId,
                    kondisi: (data.kondisi ?? "BAIK") as never,
                    status: status as never,
                    holderType,
                    assignedToName: data.assignedToName ?? null,
                    assignedToId: (holderType === "EMPLOYEE" && data.assignedToId) ? data.assignedToId : null,
                    assignedAt: data.assignedToName ? new Date() : null,
                    keterangan: data.keterangan ?? null,
                    serialNumber: data.serialNumber ?? null,
                    imei: data.imei ?? null,
                    manufacturer: data.manufacturer ?? null,
                    modelName: data.modelName ?? null,
                    purchaseDate: data.purchaseDate ? new Date(data.purchaseDate) : null,
                    purchasePrice: data.purchasePrice ?? null,
                    warrantyExpiry: data.warrantyExpiry ? new Date(data.warrantyExpiry) : null,
                },
                include: ASSIGNED_TO_INCLUDE,
            })) as AssetRowRaw;

            if (data.assignedToName) {
                await prisma.assetHistory.create({
                    data: {
                        assetId: row.id,
                        fromHolderType: "GA_POOL",
                        fromName: null,
                        toHolderType: holderType,
                        toName: data.assignedToName,
                        action: "assigned",
                        kondisiSaat: (data.kondisi ?? "BAIK") as never,
                        notes: "Penyerahan awal saat pencatatan aset",
                        performedBy: performedBy.identifier,
                        performedByUserId: performedBy.userId ?? null,
                    },
                });
            }

            await logAction(
                "CREATE_ASSET",
                "ASSET",
                performedBy,
                assetCode,
                { name: data.name, categoryId: data.categoryId }
            ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

            logger.info("Aset dibuat", { assetCode, name: data.name, performedBy: performedBy.identifier });
            return toAsset(row);
        } catch (err: unknown) {
            const isPrismaUniqueError =
                err !== null &&
                typeof err === "object" &&
                "code" in err &&
                (err as { code: string }).code === "P2002";

            if (isPrismaUniqueError && attempt < MAX_RETRIES - 1) {
                logger.warn("Asset code collision, retrying", { attempt: attempt + 1 });
                continue;
            }
            throw err;
        }
    }

    throw new AssetDomainError("Kode aset bentrok berulang kali. Coba simpan ulang beberapa saat lagi.", 409);
}

/**
 * Memperbarui properti aset.
 */
export async function updateAsset(id: string, data: {
    name?: string;
    kondisi?: string;
    keterangan?: string | null;
    categoryId?: string;
    serialNumber?: string | null;
    imei?: string | null;
    manufacturer?: string | null;
    modelName?: string | null;
    purchaseDate?: string | null;
    purchasePrice?: number | null;
    warrantyExpiry?: string | null;
    status?: string;
    holderType?: string;
    assignedToId?: string | null;
    assignedToName?: string | null;
}, performedBy?: AuditActor): Promise<AssetWithHistory | null> {
    const existing = await prisma.asset.findUnique({ where: { id }, select: { id: true, assetCode: true } });
    if (!existing) return null;

    if (data.categoryId) {
        const category = await prisma.assetCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } });
        if (!category) {
            throw new AssetDomainError("Kategori aset tidak ditemukan. Pilih kategori yang tersedia.", 400);
        }
    }

    const row = (await prisma.asset.update({
        where: { id },
        data: {
            ...(data.name !== undefined && { name: data.name.trim() }),
            ...(data.categoryId !== undefined && { categoryId: data.categoryId }),
            ...(data.kondisi !== undefined && { kondisi: data.kondisi as never }),
            ...(data.keterangan !== undefined && { keterangan: data.keterangan }),
            ...(data.serialNumber !== undefined && { serialNumber: data.serialNumber }),
            ...(data.imei !== undefined && { imei: data.imei }),
            ...(data.manufacturer !== undefined && { manufacturer: data.manufacturer }),
            ...(data.modelName !== undefined && { modelName: data.modelName }),
            ...(data.purchaseDate !== undefined && {
                purchaseDate: data.purchaseDate ? new Date(data.purchaseDate) : null,
            }),
            ...(data.purchasePrice !== undefined && { purchasePrice: data.purchasePrice }),
            ...(data.warrantyExpiry !== undefined && {
                warrantyExpiry: data.warrantyExpiry ? new Date(data.warrantyExpiry) : null,
            }),
            ...(data.status !== undefined && { status: data.status as never }),
            ...(data.holderType !== undefined && { holderType: data.holderType as never }),
            ...(data.assignedToId !== undefined && { assignedToId: data.assignedToId }),
            ...(data.assignedToName !== undefined && { assignedToName: data.assignedToName }),
            ...(data.assignedToName !== undefined && { assignedAt: data.assignedToName ? new Date() : null }),
        },
        include: ASSIGNED_TO_INCLUDE,
    })) as AssetRowRaw;

    if (performedBy) {
        await logAction(
            "UPDATE_ASSET",
            "ASSET",
            performedBy,
            existing.assetCode,
            { assetId: id, name: row.name, status: row.status, kondisi: row.kondisi }
        ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));
    }

    return toAsset(row);
}

/**
 * Menonaktifkan aset secara atomik (riwayat + pembaruan status).
 */
export async function retireAsset(id: string, performedBy: AuditActor): Promise<AssetWithHistory | null> {
    const existing = await prisma.asset.findUnique({ where: { id } });
    if (!existing) return null;

    if (existing.status === "RETIRED") {
        throw new AssetDomainError("Aset ini sudah berstatus Nonaktif.", 400);
    }

    const row = (await prisma.$transaction(async (tx) => {
        await tx.assetHistory.create({
            data: {
                assetId: id,
                fromHolderType: existing.holderType,
                fromName: existing.assignedToName,
                toHolderType: "GA_POOL",
                toName: null,
                action: "retired",
                kondisiSaat: existing.kondisi,
                notes: "Aset dinonaktifkan oleh GA",
                performedBy: performedBy.identifier,
                performedByUserId: performedBy.userId ?? null,
            },
        });

        return tx.asset.update({
            where: { id },
            data: { status: "RETIRED", holderType: "GA_POOL", assignedToName: null, assignedToId: null, assignedAt: null },
            include: ASSIGNED_TO_INCLUDE,
        });
    })) as AssetRowRaw;

    await logAction(
        "RETIRE_ASSET",
        "ASSET",
        performedBy,
        existing.assetCode,
        { assetId: id }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    logger.info("Aset dinonaktifkan", { assetCode: existing.assetCode, performedBy: performedBy.identifier });
    return toAsset(row);
}

/**
 * Melakukan mutasi atau serah terima aset secara atomik.
 */
export async function assignAsset(id: string, payload: {
    toHolderType: string;
    toName: string | null;
    toEmployeeId?: string | null;
    notes?: string;
    kondisi?: string;
}, performedBy: AuditActor): Promise<AssetWithHistory | null> {
    const existing = await prisma.asset.findUnique({ where: { id } });
    if (!existing) return null;

    if (existing.status === "RETIRED" || existing.status === "MAINTENANCE") {
        throw new AssetDomainError(
            `Aset tidak dapat diserahkan karena sedang berstatus ${getAssetStatusLabel(existing.status)}.`,
            400
        );
    }

    if (existing.status === "IN_USE" && payload.toHolderType !== "GA_POOL") {
        throw new AssetDomainError(
            "Aset masih digunakan pihak lain. Kembalikan ke Stok GA terlebih dahulu sebelum diserahkan lagi.",
            400
        );
    }

    const isReturning = payload.toHolderType === "GA_POOL";
    const newStatus = isReturning ? "AVAILABLE" : "IN_USE";

    const row = (await prisma.$transaction(async (tx) => {
        await tx.assetHistory.create({
            data: {
                assetId: id,
                fromHolderType: existing.holderType,
                fromName: existing.assignedToName,
                toHolderType: payload.toHolderType as never,
                toName: isReturning ? null : payload.toName,
                action: isReturning ? "returned" : "assigned",
                kondisiSaat: (payload.kondisi ?? existing.kondisi) as never,
                notes: payload.notes?.trim() || null,
                performedBy: performedBy.identifier,
                performedByUserId: performedBy.userId ?? null,
            },
        });

        return tx.asset.update({
            where: { id },
            data: {
                holderType: payload.toHolderType as never,
                assignedToName: isReturning ? null : payload.toName,
                assignedToId: (!isReturning && payload.toHolderType === "EMPLOYEE" && payload.toEmployeeId)
                    ? payload.toEmployeeId : null,
                assignedAt: isReturning ? null : new Date(),
                status: newStatus as never,
                ...(payload.kondisi && { kondisi: payload.kondisi as never }),
            },
            include: ASSIGNED_TO_INCLUDE,
        });
    })) as AssetRowRaw;

    await logAction(
        isReturning ? "RETURN_ASSET" : "ASSIGN_ASSET",
        "ASSET",
        performedBy,
        existing.assetCode,
        { assetId: id, toHolderType: payload.toHolderType, toName: isReturning ? null : payload.toName }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    logger.info("Mutasi aset disimpan", { assetCode: existing.assetCode, to: payload.toName, performedBy: performedBy.identifier });
    return toAsset(row);
}

/**
 * Menghapus aset secara permanen beserta seluruh relasi (riwayat, inspeksi).
 */
export async function deleteAsset(id: string, performedBy: AuditActor): Promise<boolean> {
    const existing = await prisma.asset.findUnique({ where: { id }, select: { assetCode: true } });
    if (!existing) return false;

    await prisma.$transaction([
        prisma.assetHistory.deleteMany({ where: { assetId: id } }),
        prisma.assetInspection.deleteMany({ where: { assetId: id } }),
        prisma.asset.delete({ where: { id } }),
    ]);

    await logAction(
        "DELETE_ASSET",
        "ASSET",
        performedBy,
        existing.assetCode,
        { assetId: id }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    logger.warn("Aset dihapus permanen", { assetCode: existing.assetCode, performedBy: performedBy.identifier });
    return true;
}

/**
 * Impor massal registrasi aset langsung ke Stok GA.
 */
export async function createBulkAssets(payloads: Array<{
    categoryPrefix: string;
    name: string;
    kondisi: string;
    manufacturer?: string | null;
    modelName?: string | null;
    serialNumber?: string | null;
    keterangan?: string | null;
}>, performedBy: AuditActor): Promise<number> {
    if (payloads.length === 0) return 0;

    const prefixes = Array.from(new Set(payloads.map(p => p.categoryPrefix.trim().toUpperCase())));
    const categories = await prisma.assetCategory.findMany({
        where: { prefix: { in: prefixes } }
    });
    const prefixMap = new Map<string, string>();
    for (const c of categories) {
        prefixMap.set(c.prefix.toUpperCase(), c.id);
    }

    const grouped = payloads.reduce((acc, curr) => {
        const pfx = curr.categoryPrefix.trim().toUpperCase();
        if (!acc[pfx]) acc[pfx] = [];
        acc[pfx].push(curr);
        return acc;
    }, {} as Record<string, typeof payloads>);

    let totalInserted = 0;

    await prisma.$transaction(async (tx) => {
        const assetsToCreate: Prisma.AssetUncheckedCreateInput[] = [];
        const historyToCreate: Prisma.AssetHistoryUncheckedCreateInput[] = [];

        for (const [prefix, items] of Object.entries(grouped)) {
            const categoryId = prefixMap.get(prefix);
            if (!categoryId) {
                throw new AssetDomainError(
                    `Kategori dengan kode awalan "${prefix}" tidak ditemukan. Periksa daftar kategori sebelum mengimpor.`,
                    400
                );
            }

            const existingCodes = await tx.asset.findMany({
                where: { assetCode: { startsWith: `${prefix}-` } },
                select: { assetCode: true },
            });
            let lastNum = extractMaxAssetNumber(existingCodes, prefix);

            for (const item of items) {
                lastNum++;
                const assetCode = `${prefix}-${String(lastNum).padStart(3, "0")}`;

                assetsToCreate.push({
                    assetCode,
                    name: item.name.trim(),
                    categoryId,
                    kondisi: item.kondisi as never,
                    status: "AVAILABLE",
                    holderType: "GA_POOL",
                    manufacturer: item.manufacturer?.trim() || null,
                    modelName: item.modelName?.trim() || null,
                    serialNumber: item.serialNumber?.trim() || null,
                    keterangan: item.keterangan?.trim() || null,
                    assignedToName: null,
                    assignedToId: null,
                    assignedAt: null,
                });
            }
        }

        if (assetsToCreate.length > 0) {
            await tx.asset.createMany({ data: assetsToCreate });

            const assetCodes = assetsToCreate.map(a => a.assetCode);
            const createdAssets = await tx.asset.findMany({
                where: { assetCode: { in: assetCodes } },
                select: { id: true, assetCode: true, kondisi: true }
            });

            for (const asset of createdAssets) {
                historyToCreate.push({
                    assetId: asset.id,
                    fromHolderType: "GA_POOL",
                    toHolderType: "GA_POOL",
                    action: "assigned",
                    kondisiSaat: asset.kondisi as never,
                    notes: "Pendaftaran awal melalui impor massal",
                    performedBy: performedBy.identifier,
                    performedByUserId: performedBy.userId ?? null,
                });
            }

            if (historyToCreate.length > 0) {
                await tx.assetHistory.createMany({ data: historyToCreate });
            }

            totalInserted = createdAssets.length;
        }
    }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });

    logger.info(`Impor massal selesai: ${totalInserted} aset didaftarkan ke Stok GA`, { performedBy: performedBy.identifier });
    return totalInserted;
}
