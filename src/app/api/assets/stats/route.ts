import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { getAssetStats } from "@/lib/services/assetService";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session) && !canReadAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const excludeCategory = searchParams.get("excludeCategory") ?? undefined;
        const includeCompanyOwned = canManageGa(session);
        const stats = await getAssetStats(includeCompanyOwned, excludeCategory);
        return NextResponse.json(stats);
    } catch (err) {
        return serverErrorResponse("AssetStatsGET", err);
    }
}
