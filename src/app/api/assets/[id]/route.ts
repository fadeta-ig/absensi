import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { AssetDomainError, getAssetById, updateAsset, deleteAsset } from "@/lib/services/assetService";
import { z } from "zod";
import { actorFromSession } from "@/lib/services/auditService";

const assetUpdateSchema = z.object({
    name: z.string().min(1, "Nama aset wajib diisi.").optional(),
    categoryId: z.string().min(1, "Kategori aset wajib dipilih.").optional(),
    kondisi: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]).optional(),
    status: z.enum(["AVAILABLE", "IN_USE", "MAINTENANCE", "RETIRED", "COMPANY_OWNED"]).optional(),
    holderType: z.enum(["EMPLOYEE", "FORMER_EMPLOYEE", "TEAM", "GA_POOL", "COMPANY_OWNED"]).optional(),
    assignedToId: z.string().nullable().optional(),
    assignedToName: z.string().nullable().optional(),
    keterangan: z.string().nullable().optional(),
    serialNumber: z.string().nullable().optional(),
    imei: z.string().nullable().optional(),
    manufacturer: z.string().nullable().optional(),
    modelName: z.string().nullable().optional(),
    purchaseDate: z.string().nullable().optional(),
    purchasePrice: z.number().min(0, "Harga beli tidak boleh negatif.").nullable().optional(),
    warrantyExpiry: z.string().nullable().optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session) && !canReadAssets(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const asset = await getAssetById(id);
        if (!asset) return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });

        if (!canManageGa(session) && asset.status === "COMPANY_OWNED") {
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
    if (!canManageGa(session)) return forbiddenResponse();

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
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const success = await deleteAsset(id, actorFromSession(session));
        if (!success) return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });

        return NextResponse.json({ success: true, message: "Aset berhasil dihapus." });
    } catch (err) {
        return serverErrorResponse("AssetDELETE", err);
    }
}
