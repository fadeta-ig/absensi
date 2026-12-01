import { NextRequest, NextResponse } from "next/server";
import { getPublicAssetById } from "@/lib/services/assetService";
import { serverErrorResponse } from "@/lib/middleware/apiGuard";

/**
 * GET /api/public/assets/[id]
 * Endpoint publik (tanpa login) — hanya mengembalikan field aman tanpa data finansial atau PII sensitif.
 */
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const asset = await getPublicAssetById(id);

        if (!asset) {
            return NextResponse.json(
                { error: "Aset tidak ditemukan atau tidak tersedia untuk publik." },
                { status: 404 }
            );
        }

        return NextResponse.json(asset, {
            headers: {
                "Cache-Control": "no-store",
            },
        });
    } catch (err: unknown) {
        return serverErrorResponse("PublicAssetGET", err);
    }
}
