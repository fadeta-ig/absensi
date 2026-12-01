import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { AssetDomainError, getAssets, createAsset } from "@/lib/services/assetService";
import { z } from "zod";
import { actorFromSession } from "@/lib/services/auditService";

const assetCreateSchema = z.object({
    name: z.string().min(1, "Nama aset wajib diisi."),
    categoryId: z.string().min(1, "Kategori aset wajib dipilih."),
    kondisi: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]).optional().default("BAIK"),
    holderType: z.enum(["EMPLOYEE", "FORMER_EMPLOYEE", "TEAM", "GA_POOL", "COMPANY_OWNED"]).optional().default("GA_POOL"),
    assignedToName: z.string().nullable().optional(),
    assignedToId: z.string().nullable().optional(),
    keterangan: z.string().nullable().optional(),
    serialNumber: z.string().nullable().optional(),
    imei: z.string().nullable().optional(),
    manufacturer: z.string().nullable().optional(),
    modelName: z.string().nullable().optional(),
    purchaseDate: z.string().nullable().optional(),
    purchasePrice: z.number().min(0, "Harga beli tidak boleh negatif.").nullable().optional(),
    warrantyExpiry: z.string().nullable().optional(),
});

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session) && !canReadAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const category = searchParams.get("category") ?? undefined;
        const excludeCategory = searchParams.get("excludeCategory") ?? undefined;
        const status = searchParams.get("status") ?? undefined;
        const kondisi = searchParams.get("kondisi") ?? undefined;
        const search = searchParams.get("search") ?? undefined;
        const page = searchParams.get("page") ? Number(searchParams.get("page")) : undefined;
        const limit = searchParams.get("limit") ? Number(searchParams.get("limit")) : undefined;

        const includeCompanyOwned = canManageGa(session);
        const result = await getAssets({ includeCompanyOwned, category, excludeCategory, status, kondisi, search, page, limit });

        return NextResponse.json(result);
    } catch (err) {
        return serverErrorResponse("AssetsGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, assetCreateSchema);
        if ("error" in result) return result.error;

        const asset = await createAsset(result.data, actorFromSession(session));
        return NextResponse.json(asset, { status: 201 });
    } catch (err) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetsPOST", err);
    }
}
