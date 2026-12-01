import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import {
    AssetDomainError,
    canAccessAssetRecord,
    canReadGaAssets,
    deleteAsset,
    getAssetById,
    isGaOperator,
    updateAsset,
} from "@/lib/services/assetService";
import { z } from "zod";
import { actorFromSession } from "@/lib/services/auditService";

const assetUpdateSchema = z.object({
    name: z.string().trim().min(1, "Nama aset wajib diisi.").max(191, "Nama aset maksimal 191 karakter.").optional(),
    categoryId: z.string().trim().min(1, "Kategori aset wajib dipilih.").max(191).optional(),
    kondisi: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]).optional(),
    status: z.enum(["AVAILABLE", "IN_USE", "MAINTENANCE", "RETIRED", "COMPANY_OWNED"]).optional(),
    holderType: z.enum(["EMPLOYEE", "FORMER_EMPLOYEE", "TEAM", "GA_POOL", "COMPANY_OWNED"]).optional(),
    assignedToId: z.string().max(191).nullable().optional(),
    assignedToName: z.string().max(191).nullable().optional(),
    keterangan: z.string().max(2000).nullable().optional(),
    serialNumber: z.string().max(191).nullable().optional(),
    imei: z.string().max(50).nullable().optional(),
    manufacturer: z.string().max(191).nullable().optional(),
    modelName: z.string().max(191).nullable().optional(),
    purchaseDate: z.string().max(50).nullable().optional(),
    purchasePrice: z.number().min(0, "Harga beli tidak boleh negatif.").nullable().optional(),
    warrantyExpiry: z.string().max(50).nullable().optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const asset = await getAssetById(id);
        if (!asset) return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });

        if (!canAccessAssetRecord(session, asset)) {
            return forbiddenResponse();
        }

        return NextResponse.json(asset);
    } catch (err) {
        return serverErrorResponse("AssetGET", err);
    }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const result = await validateBody(request, assetUpdateSchema);
        if ("error" in result) return result.error;

        const asset = await updateAsset(id, result.data, actorFromSession(session));
        if (!asset) return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });

        return NextResponse.json(asset);
    } catch (err) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetPUT", err);
    }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const success = await deleteAsset(id, actorFromSession(session));
        if (!success) return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });

        return NextResponse.json({ success: true, message: "Aset berhasil dihapus." });
    } catch (err) {
        return serverErrorResponse("AssetDELETE", err);
    }
}
