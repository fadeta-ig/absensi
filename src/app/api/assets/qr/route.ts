import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import QRCode from "qrcode";
import { canAccessAssetRecord, canReadGaAssets, getAssetById } from "@/lib/services/assetService";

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

        const asset = await getAssetById(assetId);
        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }
        if (!canAccessAssetRecord(session, asset)) {
            return forbiddenResponse();
        }

        const baseUrl = (
            process.env.NEXT_PUBLIC_APP_URL ||
            process.env.NEXTAUTH_URL ||
            request.nextUrl.origin
        ).replace(/\/+$/, "");
        const targetUrl = `${baseUrl}/scan/${encodeURIComponent(asset.id)}`;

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
                "Cache-Control": "private, max-age=3600",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (err: unknown) {
        return serverErrorResponse("AssetQRGET", err);
    }
}
