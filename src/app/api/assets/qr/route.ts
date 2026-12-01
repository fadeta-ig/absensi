import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import QRCode from "qrcode";
import { getAssetById } from "@/lib/services/assetService";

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

        const asset = await getAssetById(assetId);
        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }

        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || `https://${request.headers.get("host")}`;
        const targetUrl = `${baseUrl}/scan/${asset.id}`;

        const buffer = await QRCode.toBuffer(targetUrl, {
            errorCorrectionLevel: "M",
            margin: 2,
            width: 400,
            color: {
                dark: "#000000",
                light: "#ffffff",
            },
        });

        return new NextResponse(buffer as unknown as BodyInit, {
            headers: {
                "Content-Type": "image/png",
                "Cache-Control": "public, max-age=3600",
            },
        });
    } catch (err: unknown) {
        return serverErrorResponse("AssetQRGET", err);
    }
}
