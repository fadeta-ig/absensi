import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa } from "@/lib/permissions";
import { AssetDomainError, retireAsset } from "@/lib/services/assetService";
import { actorFromSession } from "@/lib/services/auditService";

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const asset = await retireAsset(id, actorFromSession(session));

        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }

        return NextResponse.json(asset);
    } catch (err: unknown) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetRetirePOST", err);
    }
}
