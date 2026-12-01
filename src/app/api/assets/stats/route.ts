import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canReadGaAssets, getAssetStats, isGaOperator } from "@/lib/services/assetService";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const excludeCategory = searchParams.get("excludeCategory") ?? undefined;
        const includeCompanyOwned = isGaOperator(session);
        const stats = await getAssetStats(includeCompanyOwned, excludeCategory);
        return NextResponse.json(stats);
    } catch (err) {
        return serverErrorResponse("AssetStatsGET", err);
    }
}
