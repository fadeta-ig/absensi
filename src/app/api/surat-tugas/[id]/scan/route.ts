import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    parseFormData,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { isSptManager, SptError } from "@/lib/services/spt/types";
import { MAX_SPT_SCAN_BYTES, MAX_SPT_SCAN_MULTIPART_BYTES } from "@/lib/services/spt/scanStorage";
import {
    getSptSignedScanBinary,
    removeSptSignedScan,
    uploadSptSignedScan,
} from "@/lib/services/spt/service";

function buildSafeContentDisposition(disposition: "inline" | "attachment", fileName: string): string {
    const asciiFallback = fileName.replace(/["\\\r\n;]/g, "_").replace(/[^\x20-\x7E]/g, "_") || "scan-spt";
    const utf8Encoded = encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const file = await getSptSignedScanBinary(id);
        const { searchParams } = new URL(request.url);
        const disposition = searchParams.get("download") === "1" ? "attachment" : "inline";
        return new NextResponse(new Uint8Array(file.bytes), {
            status: 200,
            headers: {
                "Content-Type": file.mimeType,
                "Content-Disposition": buildSafeContentDisposition(disposition, file.fileName),
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptScanGET", err);
    }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const contentLengthHeader = request.headers.get("content-length");
        if (contentLengthHeader) {
            const declaredBytes = Number(contentLengthHeader);
            if (Number.isFinite(declaredBytes) && declaredBytes > MAX_SPT_SCAN_MULTIPART_BYTES) {
                return NextResponse.json(
                    { error: "Ukuran berkas scan melebihi batas maksimal 10 MB." },
                    { status: 413 }
                );
            }
        }

        const { id } = await params;
        const parsedForm = await parseFormData(request, "SptScanPOST");
        if ("error" in parsedForm) return parsedForm.error;
        const file = parsedForm.data.get("file");
        if (!(file instanceof File) || file.size === 0) {
            return NextResponse.json({ error: "Pilih berkas scan (PDF/JPG/PNG/WEBP) terlebih dahulu." }, { status: 400 });
        }
        if (file.size > MAX_SPT_SCAN_BYTES) {
            return NextResponse.json(
                { error: "Ukuran berkas scan melebihi batas maksimal 10 MB." },
                { status: 413 }
            );
        }
        const bytes = Buffer.from(await file.arrayBuffer());
        const data = await uploadSptSignedScan(id, bytes, file.name, file.type, {
            userId: session.userId,
            username: session.username,
        });
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptScanPOST", err);
    }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const data = await removeSptSignedScan(id, {
            userId: session.userId,
            username: session.username,
        });
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptScanDELETE", err);
    }
}
