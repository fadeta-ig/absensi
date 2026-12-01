import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import {
    AssetDomainError,
    canReadGaAssets,
    createAsset,
    getAssets,
    isGaOperator,
    VALID_ASSET_CONDITIONS,
    VALID_ASSET_STATUSES,
} from "@/lib/services/assetService";
import { z } from "zod";
import { actorFromSession } from "@/lib/services/auditService";

const assetCreateSchema = z.object({
    name: z.string().trim().min(1, "Nama aset wajib diisi.").max(191, "Nama aset maksimal 191 karakter."),
    categoryId: z.string().trim().min(1, "Kategori aset wajib dipilih.").max(191),
    kondisi: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]).optional().default("BAIK"),
    holderType: z.enum(["EMPLOYEE", "FORMER_EMPLOYEE", "TEAM", "GA_POOL", "COMPANY_OWNED"]).optional().default("GA_POOL"),
    assignedToName: z.string().max(191).nullable().optional(),
    assignedToId: z.string().max(191).nullable().optional(),
    keterangan: z.string().max(2000).nullable().optional(),
    serialNumber: z.string().max(191).nullable().optional(),
    imei: z.string().max(50).nullable().optional(),
    manufacturer: z.string().max(191).nullable().optional(),
    modelName: z.string().max(191).nullable().optional(),
    purchaseDate: z.string().max(50).nullable().optional(),
    purchasePrice: z.number().min(0, "Harga beli tidak boleh negatif.").nullable().optional(),
    warrantyExpiry: z.string().max(50).nullable().optional(),
});

function parseQueryInt(raw: string | null): number | undefined {
    if (raw === null || raw.trim() === "") return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
}

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const category = searchParams.get("category") ?? undefined;
        const excludeCategory = searchParams.get("excludeCategory") ?? undefined;
        const rawStatus = searchParams.get("status");
        const rawKondisi = searchParams.get("kondisi");
        const search = searchParams.get("search") ?? undefined;
        const page = parseQueryInt(searchParams.get("page"));
        const limit = parseQueryInt(searchParams.get("limit"));

        if (rawStatus && rawStatus !== "ALL" && !(VALID_ASSET_STATUSES as readonly string[]).includes(rawStatus)) {
            return NextResponse.json({ error: "Filter status aset tidak valid." }, { status: 400 });
        }
        if (rawKondisi && rawKondisi !== "ALL" && !(VALID_ASSET_CONDITIONS as readonly string[]).includes(rawKondisi)) {
            return NextResponse.json({ error: "Filter kondisi aset tidak valid." }, { status: 400 });
        }

        const status = rawStatus && rawStatus !== "ALL" ? rawStatus : undefined;
        const kondisi = rawKondisi && rawKondisi !== "ALL" ? rawKondisi : undefined;

        const includeCompanyOwned = isGaOperator(session);
        const result = await getAssets({ includeCompanyOwned, category, excludeCategory, status, kondisi, search, page, limit });

        return NextResponse.json(result);
    } catch (err) {
        return serverErrorResponse("AssetsGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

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
