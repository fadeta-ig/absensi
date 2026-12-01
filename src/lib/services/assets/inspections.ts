import { prisma } from "../../prisma";
import logger from "@/lib/logger";
import { Prisma } from "@prisma/client";
import { AssetCondition, AssetStatus, HolderType } from "@/lib/types/asset";
import { PublicAssetInfo, InspectionResult, InspectionChecklist, AssetDomainError } from "./types";
import { logAction, type AuditActor } from "@/lib/services/auditService";
import { isCompanyOwnedAsset } from "./access";

/** Tipe Prisma untuk baris checklist inspeksi */
type ChecklistItemRow = { itemName: string; isPass: boolean };

/** Reducer aman untuk mengkonversi array checklist ke object InspectionChecklist */
function buildChecklist(items: ChecklistItemRow[]): InspectionChecklist {
    return items.reduce<InspectionChecklist>((acc, curr) => {
        acc[curr.itemName] = curr.isPass;
        return acc;
    }, {});
}

/**
 * Mengambil informasi publik aset (hanya field aman; menyembunyikan aset COMPANY_OWNED).
 */
export async function getPublicAssetById(id: string): Promise<PublicAssetInfo | null> {
    const row = await prisma.asset.findUnique({
        where: { id },
        select: {
            id: true,
            assetCode: true,
            name: true,
            status: true,
            kondisi: true,
            holderType: true,
            assignedToName: true,
            manufacturer: true,
            modelName: true,
            categoryRel: { select: { name: true } },
            inspections: {
                orderBy: { inspectedAt: "desc" },
                take: 1,
                select: { inspectedAt: true, kondisiSaat: true },
            },
        },
    });

    if (!row || isCompanyOwnedAsset(row)) return null;

    const last = row.inspections[0] ?? null;
    return {
        id: row.id,
        assetCode: row.assetCode,
        name: row.name,
        categoryName: row.categoryRel?.name ?? null,
        status: row.status as AssetStatus,
        kondisi: row.kondisi as AssetCondition,
        holderType: row.holderType as HolderType,
        assignedToName: row.assignedToName,
        manufacturer: row.manufacturer,
        modelName: row.modelName,
        lastInspection: last ? {
            inspectedAt: new Date(last.inspectedAt).toISOString(),
            kondisiSaat: last.kondisiSaat as AssetCondition,
        } : null,
    };
}

/**
 * Mencatat hasil inspeksi fisik oleh GA secara atomik bersama pembaruan kondisi aset.
 */
export async function createAssetInspection(data: {
    assetId: string;
    kondisiSaat: string;
    checklist: InspectionChecklist;
    notes?: string | null;
    performedBy: AuditActor;
}): Promise<InspectionResult> {
    const itemsPayload = Object.entries(data.checklist).map(([key, val]) => ({
        itemName: key.trim(),
        isPass: val,
    }));

    const { asset, inspection } = await prisma.$transaction(async (tx) => {
        const found = await tx.asset.findUnique({ where: { id: data.assetId } });
        if (!found) throw new AssetDomainError("Aset tidak ditemukan.", 404);

        const created = await tx.assetInspection.create({
            data: {
                assetId: data.assetId,
                kondisiSaat: data.kondisiSaat as never,
                notes: data.notes?.trim() || null,
                performedBy: data.performedBy.identifier,
                performedByUserId: data.performedBy.userId ?? null,
                checklistItems: {
                    create: itemsPayload,
                },
            },
            include: { checklistItems: true },
        });

        if (found.kondisi !== data.kondisiSaat) {
            await tx.asset.update({
                where: { id: data.assetId },
                data: { kondisi: data.kondisiSaat as never },
            });
        }

        return { asset: found, inspection: created };
    });

    if (asset.kondisi !== data.kondisiSaat) {
        logger.info("Kondisi aset diperbarui via inspeksi", {
            assetCode: asset.assetCode,
            from: asset.kondisi,
            to: data.kondisiSaat,
            performedBy: data.performedBy.identifier,
        });
    }

    await logAction(
        "INSPECT_ASSET",
        "ASSET",
        data.performedBy,
        asset.assetCode,
        { assetId: data.assetId, kondisiSaat: data.kondisiSaat, itemCount: itemsPayload.length }
    ).catch(e => logger.error("Gagal mencatat audit log", { error: e }));

    return {
        id: inspection.id,
        assetId: inspection.assetId,
        kondisiSaat: inspection.kondisiSaat as AssetCondition,
        checklist: buildChecklist(inspection.checklistItems),
        notes: inspection.notes,
        performedBy: inspection.performedBy,
        inspectedAt: new Date(inspection.inspectedAt).toISOString(),
    };
}

/**
 * Mengambil riwayat inspeksi untuk detail aset.
 */
export async function getAssetInspections(assetId: string): Promise<InspectionResult[]> {
    const rows = await prisma.assetInspection.findMany({
        where: { assetId },
        orderBy: { inspectedAt: "desc" },
        include: { checklistItems: true },
    });
    type InspectionRow = Prisma.AssetInspectionGetPayload<{ include: { checklistItems: true } }>;
    return rows.map((r: InspectionRow) => ({
        id: r.id,
        assetId: r.assetId,
        kondisiSaat: r.kondisiSaat as AssetCondition,
        checklist: buildChecklist(r.checklistItems),
        notes: r.notes,
        performedBy: r.performedBy,
        inspectedAt: new Date(r.inspectedAt).toISOString(),
    }));
}
