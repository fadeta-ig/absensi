import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import { canAccessAssetRecord, canReadGaAssets, getAssetHistory } from "@/lib/services/assetService";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const assetId = searchParams.get("assetId")?.trim();

        if (!assetId) {
            return NextResponse.json({ error: "ID aset harus disertakan." }, { status: 400 });
        }

        const asset = await prisma.asset.findUnique({
            where: { id: assetId },
            select: { id: true, status: true, holderType: true },
        });
        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }
        if (!canAccessAssetRecord(session, asset)) {
            return forbiddenResponse();
        }

        const history = await getAssetHistory(assetId);
        return NextResponse.json(history);
    } catch (err) {
        return serverErrorResponse("AssetHistory", err);
    }
}
