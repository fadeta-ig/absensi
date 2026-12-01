import path from "path";
import { unlink } from "fs/promises";
import { prisma } from "../../prisma";
import { Prisma } from "@prisma/client";
import logger from "@/lib/logger";
import { AssetWithHistory } from "@/lib/types/asset";
import { toAsset, AssetRowRaw } from "./mappers";
import { ASSIGNED_TO_INCLUDE } from "./constants";
import { AssetDomainError } from "./types";
import { logAction, type AuditActor } from "../auditService";
import { getAssetStatusLabel } from "./labels";
import { parseOptionalDateToUTC } from "./access";

const BAST_STORAGE_ROOT = path.resolve(process.cwd(), "storage", "bast-documents");

function safeResolveBastFilePath(relativePath: string): string | null {
    const normalized = relativePath.replace(/\\/g, "/");
    const resolved = path.resolve(BAST_STORAGE_ROOT, normalized);
    if (!resolved.startsWith(`${BAST_STORAGE_ROOT}${path.sep}`)) return null;
    return resolved;
}

function getPrismaErrorCode(err: unknown): string | null {
    if (err !== null && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") {
        return (err as { code: string }).code;
    }
    return null;
}

export function extractMaxAssetNumber(codes: { assetCode: string }[], prefix: string): number {
    const normalizedPrefix = `${prefix.toUpperCase()}-`;
    let maxNum = 0;
    for (const row of codes) {
        if (!row.assetCode.toUpperCase().startsWith(normalizedPrefix)) continue;
        const suffix = row.assetCode.slice(normalizedPrefix.length);
        if (!/^\d+$/.test(suffix)) continue;
        const parsed = Number(suffix);
        if (Number.isSafeInteger(parsed) && parsed > maxNum) {
            maxNum = parsed;
        }
    }
    return maxNum;
}

/**
 * Menciptakan entitas aset baru secara atomik dengan penomoran otomatis yang aman dari bentrokan.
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
    const purchaseDate = parseOptionalDateToUTC(data.purchaseDate, "Tanggal pembelian");
    const warrantyExpiry = parseOptionalDateToUTC(data.warrantyExpiry, "Batas garansi");

    const rawHolderType = data.holderType ?? "GA_POOL";
    const isPoolOrCompany = rawHolderType === "GA_POOL" || rawHolderType === "COMPANY_OWNED";
    let resolvedAssignedToId: string | null = null;
    let resolvedAssignedToName: string | null = isPoolOrCompany ? null : (data.assignedToName?.trim() || null);

    if (rawHolderType === "EMPLOYEE" && data.assignedToId) {
        const emp = await prisma.employee.findUnique({
            where: { employeeId: data.assignedToId },
            select: { employeeId: true, name: true },
        });
        if (!emp) {
            throw new AssetDomainError("Data karyawan pemegang aset tidak ditemukan.", 400);
        }
        resolvedAssignedToId = emp.employeeId;
        resolvedAssignedToName = resolvedAssignedToName || emp.name;
    }

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            const row = (await prisma.$transaction(async (tx) => {
                const categoryObj = await tx.assetCategory.findUnique({ where: { id: data.categoryId } });
                if (!categoryObj) {
                    throw new AssetDomainError("Kategori aset tidak ditemukan. Pilih kategori yang tersedia.", 400);
                }
                const prefix = categoryObj.prefix.toUpperCase();

                const existingCodes = await tx.asset.findMany({
                    where: { assetCode: { startsWith: `${prefix}-` } },
                    select: { assetCode: true },
                });
                const lastNum = extractMaxAssetNumber(existingCodes, prefix);
                const assetCode = `${prefix}-${String(lastNum + 1).padStart(3, "0")}`;

                const holderType = rawHolderType as never;
                const status: string =
                    rawHolderType === "GA_POOL" ? "AVAILABLE" :
                    rawHolderType === "COMPANY_OWNED" ? "COMPANY_OWNED" :
                    "IN_USE";

                const created = await tx.asset.create({
                    data: {
                        assetCode,
                        name: data.name.trim(),
                        categoryId: data.categoryId,
                        kondisi: (data.kondisi ?? "BAIK") as never,
                        status: status as never,
                        holderType,
                        assignedToName: resolvedAssignedToName,
                        assignedToId: resolvedAssignedToId,
                        assignedAt: resolvedAssignedToName ? new Date() : null,
                        keterangan: data.keterangan?.trim() || null,
                        serialNumber: data.serialNumber?.trim() || null,
                        imei: data.imei?.trim() || null,
                        manufacturer: data.manufacturer?.trim() || null,
                        modelName: data.modelName?.trim() || null,
                        purchaseDate,
                        purchasePrice: data.purchasePrice ?? null,
                        warrantyExpiry,
                    },
                    include: ASSIGNED_TO_INCLUDE,
                });

                if (resolvedAssignedToName) {
                    await tx.assetHistory.create({
                        data: {
                            assetId: created.id,
                            fromHolderType: "GA_POOL",
                            fromName: null,
                            toHolderType: holderType,
                            toName: resolvedAssignedToName,
                            action: "assigned",
                            kondisiSaat: (data.kondisi ?? "BAIK") as never,
                            notes: "Penyerahan awal saat pencatatan aset",
                            performedBy: performedBy.identifier,
                            performedByUserId: performedBy.userId ?? null,
                        },
                    });
                }

                return created;
            })) as AssetRowRaw;

            await logAction(
                "CREATE_ASSET",
                "ASSET",
                performedBy,
                row.assetCode,
                { name: row.name, categoryId: data.categoryId }
            ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

            logger.info("Aset dibuat", { assetCode: row.assetCode, name: row.name, performedBy: performedBy.identifier });
            return toAsset(row);
        } catch (err: unknown) {
            const code = getPrismaErrorCode(err);
            if ((code === "P2002" || code === "P2034") && attempt < MAX_RETRIES - 1) {
                logger.warn("Asset code collision, retrying", { attempt: attempt + 1, code });
                continue;
            }
            if (code === "P2002" || code === "P2034") {
                throw new AssetDomainError("Kode aset bentrok berulang kali. Coba simpan ulang beberapa saat lagi.", 409);
            }
            throw err;
        }
    }

    throw new AssetDomainError("Kode aset bentrok berulang kali. Coba simpan ulang beberapa saat lagi.", 409);
}

/**
 * Memperbarui properti aset tanpa merusak timestamp `assignedAt` historis bila pemegang tidak berubah.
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
    const existing = await prisma.asset.findUnique({
        where: { id },
        select: {
            id: true,
            assetCode: true,
            holderType: true,
            assignedToId: true,
            assignedToName: true,
            assignedAt: true,
        },
    });
    if (!existing) return null;

    if (data.categoryId) {
        const category = await prisma.assetCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } });
        if (!category) {
            throw new AssetDomainError("Kategori aset tidak ditemukan. Pilih kategori yang tersedia.", 400);
        }
    }

    const purchaseDate = data.purchaseDate !== undefined
        ? parseOptionalDateToUTC(data.purchaseDate, "Tanggal pembelian")
        : undefined;
    const warrantyExpiry = data.warrantyExpiry !== undefined
        ? parseOptionalDateToUTC(data.warrantyExpiry, "Batas garansi")
        : undefined;

    const nextHolderType = data.holderType ?? existing.holderType;
    const isNextPoolOrCompany = nextHolderType === "GA_POOL" || nextHolderType === "COMPANY_OWNED";

    let nextAssignedToId = data.assignedToId !== undefined ? (data.assignedToId || null) : existing.assignedToId;
    let nextAssignedToName = data.assignedToName !== undefined ? (data.assignedToName?.trim() || null) : existing.assignedToName;

    if (isNextPoolOrCompany) {
        nextAssignedToId = null;
        nextAssignedToName = null;
    } else if (nextHolderType === "EMPLOYEE" && nextAssignedToId) {
        const emp = await prisma.employee.findUnique({
            where: { employeeId: nextAssignedToId },
            select: { employeeId: true, name: true },
        });
        if (!emp) {
            throw new AssetDomainError("Data karyawan pemegang aset tidak ditemukan.", 400);
        }
        nextAssignedToName = nextAssignedToName || emp.name;
    }

    const holderChanged =
        nextHolderType !== existing.holderType ||
        nextAssignedToId !== existing.assignedToId ||
        nextAssignedToName !== existing.assignedToName;

    let nextAssignedAt = existing.assignedAt;
    if (isNextPoolOrCompany || !nextAssignedToName) {
        nextAssignedAt = null;
    } else if (holderChanged || !existing.assignedAt) {
        nextAssignedAt = new Date();
    }

    const row = (await prisma.asset.update({
        where: { id },
        data: {
            ...(data.name !== undefined && { name: data.name.trim() }),
            ...(data.categoryId !== undefined && { categoryId: data.categoryId }),
            ...(data.kondisi !== undefined && { kondisi: data.kondisi as never }),
            ...(data.keterangan !== undefined && { keterangan: data.keterangan?.trim() || null }),
            ...(data.serialNumber !== undefined && { serialNumber: data.serialNumber?.trim() || null }),
            ...(data.imei !== undefined && { imei: data.imei?.trim() || null }),
            ...(data.manufacturer !== undefined && { manufacturer: data.manufacturer?.trim() || null }),
            ...(data.modelName !== undefined && { modelName: data.modelName?.trim() || null }),
            ...(purchaseDate !== undefined && { purchaseDate }),
            ...(data.purchasePrice !== undefined && { purchasePrice: data.purchasePrice }),
            ...(warrantyExpiry !== undefined && { warrantyExpiry }),
            ...(data.status !== undefined && { status: data.status as never }),
            ...(data.holderType !== undefined && { holderType: nextHolderType as never }),
            ...((data.holderType !== undefined || data.assignedToId !== undefined || data.assignedToName !== undefined) && {
                assignedToId: nextAssignedToId,
                assignedToName: nextAssignedToName,
                assignedAt: nextAssignedAt,
            }),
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
 * Menonaktifkan aset secara atomik (validasi & update dalam satu transaksi + optimistic lock).
 */
export async function retireAsset(id: string, performedBy: AuditActor): Promise<AssetWithHistory | null> {
    const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.asset.findUnique({ where: { id } });
        if (!existing) return null;

        if (existing.status === "RETIRED") {
            throw new AssetDomainError("Aset ini sudah berstatus Nonaktif.", 400);
        }

        const updatedCount = await tx.asset.updateMany({
            where: { id, status: existing.status, updatedAt: existing.updatedAt },
            data: {
                status: "RETIRED",
                holderType: "GA_POOL",
                assignedToName: null,
                assignedToId: null,
                assignedAt: null,
            },
        });
        if (updatedCount.count === 0) {
            throw new AssetDomainError("Status aset baru saja berubah oleh proses lain. Muat ulang halaman lalu coba lagi.", 409);
        }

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

        const updated = (await tx.asset.findUnique({
            where: { id },
            include: ASSIGNED_TO_INCLUDE,
        })) as AssetRowRaw | null;

        return { existing, updated };
    });

    if (!result || !result.updated) return null;

    await logAction(
        "RETIRE_ASSET",
        "ASSET",
        performedBy,
        result.existing.assetCode,
        { assetId: id }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    logger.info("Aset dinonaktifkan", { assetCode: result.existing.assetCode, performedBy: performedBy.identifier });
    return toAsset(result.updated);
}

/**
 * Melakukan mutasi atau serah terima aset secara atomik dengan validasi status, FK, dan optimistic lock.
 */
export async function assignAsset(id: string, payload: {
    toHolderType: string;
    toName: string | null;
    toEmployeeId?: string | null;
    notes?: string;
    kondisi?: string;
}, performedBy: AuditActor): Promise<AssetWithHistory | null> {
    const isReturning = payload.toHolderType === "GA_POOL";
    const newStatus = isReturning ? "AVAILABLE" : "IN_USE";

    const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.asset.findUnique({ where: { id } });
        if (!existing) return null;

        if (existing.status === "RETIRED" || existing.status === "MAINTENANCE") {
            throw new AssetDomainError(
                `Aset tidak dapat diserahkan karena sedang berstatus ${getAssetStatusLabel(existing.status)}.`,
                400
            );
        }

        if (existing.status === "COMPANY_OWNED" || existing.holderType === "COMPANY_OWNED") {
            throw new AssetDomainError(
                "Aset Milik Perusahaan tidak dapat dimutasi lewat serah terima standar. Ubah status melalui halaman edit aset bila diperlukan.",
                400
            );
        }

        if (isReturning && existing.status === "AVAILABLE" && existing.holderType === "GA_POOL") {
            throw new AssetDomainError("Aset sudah berada di Stok GA.", 400);
        }

        if (existing.status === "IN_USE" && !isReturning) {
            throw new AssetDomainError(
                "Aset masih digunakan pihak lain. Kembalikan ke Stok GA terlebih dahulu sebelum diserahkan lagi.",
                400
            );
        }

        let resolvedToName: string | null = isReturning ? null : (payload.toName?.trim() || null);
        let resolvedToEmployeeId: string | null = null;

        if (!isReturning && payload.toHolderType === "EMPLOYEE") {
            if (!payload.toEmployeeId) {
                throw new AssetDomainError("Pilih karyawan penerima aset terlebih dahulu.", 400);
            }
            const emp = await tx.employee.findUnique({
                where: { employeeId: payload.toEmployeeId },
                select: { employeeId: true, name: true },
            });
            if (!emp) {
                throw new AssetDomainError("Data karyawan penerima tidak ditemukan.", 400);
            }
            resolvedToEmployeeId = emp.employeeId;
            resolvedToName = emp.name;
        } else if (!isReturning && !resolvedToName) {
            throw new AssetDomainError("Nama penerima aset wajib diisi.", 400);
        }

        const updatedCount = await tx.asset.updateMany({
            where: { id, status: existing.status, updatedAt: existing.updatedAt },
            data: {
                holderType: payload.toHolderType as never,
                assignedToName: resolvedToName,
                assignedToId: resolvedToEmployeeId,
                assignedAt: isReturning ? null : new Date(),
                status: newStatus as never,
                ...(payload.kondisi && { kondisi: payload.kondisi as never }),
            },
        });
        if (updatedCount.count === 0) {
            throw new AssetDomainError("Data aset baru saja diubah oleh proses lain. Muat ulang halaman lalu coba lagi.", 409);
        }

        await tx.assetHistory.create({
            data: {
                assetId: id,
                fromHolderType: existing.holderType,
                fromName: existing.assignedToName,
                toHolderType: payload.toHolderType as never,
                toName: resolvedToName,
                action: isReturning ? "returned" : "assigned",
                kondisiSaat: (payload.kondisi ?? existing.kondisi) as never,
                notes: payload.notes?.trim() || null,
                performedBy: performedBy.identifier,
                performedByUserId: performedBy.userId ?? null,
            },
        });

        const updated = (await tx.asset.findUnique({
            where: { id },
            include: ASSIGNED_TO_INCLUDE,
        })) as AssetRowRaw | null;

        return { existing, updated, resolvedToName };
    });

    if (!result || !result.updated) return null;

    await logAction(
        isReturning ? "RETURN_ASSET" : "ASSIGN_ASSET",
        "ASSET",
        performedBy,
        result.existing.assetCode,
        { assetId: id, toHolderType: payload.toHolderType, toName: result.resolvedToName }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    logger.info("Mutasi aset disimpan", {
        assetCode: result.existing.assetCode,
        to: result.resolvedToName,
        performedBy: performedBy.identifier,
    });
    return toAsset(result.updated);
}

/**
 * Menghapus aset secara permanen beserta seluruh relasi dan berkas BAST fisik di disk.
 */
export async function deleteAsset(id: string, performedBy: AuditActor): Promise<boolean> {
    const existing = await prisma.asset.findUnique({
        where: { id },
        select: {
            assetCode: true,
            histories: {
                select: {
                    bastDocuments: {
                        select: { filePath: true },
                    },
                },
            },
        },
    });
    if (!existing) return false;

    const bastFilePaths = existing.histories
        .flatMap(h => h.bastDocuments)
        .map(b => b.filePath)
        .filter((p): p is string => Boolean(p));

    try {
        await prisma.$transaction([
            prisma.assetHistory.deleteMany({ where: { assetId: id } }),
            prisma.assetInspection.deleteMany({ where: { assetId: id } }),
            prisma.asset.delete({ where: { id } }),
        ]);
    } catch (err) {
        if (getPrismaErrorCode(err) === "P2025") return false;
        throw err;
    }

    for (const relPath of bastFilePaths) {
        const resolved = safeResolveBastFilePath(relPath);
        if (!resolved) continue;
        try {
            await unlink(resolved);
        } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
                logger.warn("Gagal menghapus berkas BAST yatim", { assetId: id, filePath: relPath, error: err });
            }
        }
    }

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
 * Impor massal registrasi aset langsung ke Stok GA secara atomik.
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

    const grouped = payloads.reduce((acc, curr) => {
        const pfx = curr.categoryPrefix.trim().toUpperCase();
        if (!acc[pfx]) acc[pfx] = [];
        acc[pfx].push(curr);
        return acc;
    }, {} as Record<string, typeof payloads>);

    const prefixes = Object.keys(grouped);
    const MAX_RETRIES = 3;
    let totalInserted = 0;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            totalInserted = await prisma.$transaction(async (tx) => {
                const categories = await tx.assetCategory.findMany({
                    where: { prefix: { in: prefixes } },
                });
                const prefixMap = new Map<string, string>();
                for (const c of categories) {
                    prefixMap.set(c.prefix.toUpperCase(), c.id);
                }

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

                if (assetsToCreate.length === 0) return 0;

                await tx.asset.createMany({ data: assetsToCreate });

                const assetCodes = assetsToCreate.map(a => a.assetCode);
                const createdAssets = await tx.asset.findMany({
                    where: { assetCode: { in: assetCodes } },
                    select: { id: true, assetCode: true, kondisi: true },
                });

                for (const asset of createdAssets) {
                    historyToCreate.push({
                        assetId: asset.id,
                        fromHolderType: "GA_POOL",
                        toHolderType: "GA_POOL",
                        action: "registered",
                        kondisiSaat: asset.kondisi as never,
                        notes: "Pendaftaran awal melalui impor massal",
                        performedBy: performedBy.identifier,
                        performedByUserId: performedBy.userId ?? null,
                    });
                }

                if (historyToCreate.length > 0) {
                    await tx.assetHistory.createMany({ data: historyToCreate });
                }

                return createdAssets.length;
            }, {
                isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            });
            break;
        } catch (err) {
            const code = getPrismaErrorCode(err);
            if ((code === "P2034" || code === "P2002") && attempt < MAX_RETRIES - 1) {
                logger.warn("Bulk import transaction conflict, retrying", { attempt: attempt + 1, code });
                continue;
            }
            if (code === "P2034" || code === "P2002") {
                throw new AssetDomainError(
                    "Terjadi bentrokan penomoran aset saat impor bersamaan. Coba impor ulang beberapa saat lagi.",
                    409
                );
            }
            throw err;
        }
    }

    await logAction(
        "BULK_CREATE_ASSETS",
        "ASSET",
        performedBy,
        `BULK_${totalInserted}`,
        { totalInserted, prefixes }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    logger.info(`Impor massal selesai: ${totalInserted} aset didaftarkan ke Stok GA`, { performedBy: performedBy.identifier });
    return totalInserted;
}
