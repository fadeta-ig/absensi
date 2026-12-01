import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { getAssetHistory } from "@/lib/services/assetService";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session) && !canReadAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const assetId = searchParams.get("assetId");

        if (!assetId) {
            return NextResponse.json({ error: "ID aset harus disertakan." }, { status: 400 });
        }

        const history = await getAssetHistory(assetId);
        return NextResponse.json(history);
    } catch (err) {
        return serverErrorResponse("AssetHistory", err);
    }
}
