import { NextRequest, NextResponse } from "next/server";
import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse, parseFormData } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { actorFromSession, logAction } from "@/lib/services/auditService";
import { assertAllowedFile } from "@/lib/fileMagic";
import { getUploadLimit } from "@/lib/services/appSettingsService";

const BAST_STORAGE_ROOT = path.resolve(process.cwd(), "storage", "bast-documents");

function safeResolvedBastPath(relativePath: string): string {
    const normalized = relativePath.replace(/\\/g, "/");
    const resolved = path.resolve(BAST_STORAGE_ROOT, normalized);
    if (!resolved.startsWith(`${BAST_STORAGE_ROOT}${path.sep}`)) {
        throw new Error("Lokasi penyimpanan BAST tidak valid.");
    }
    return resolved;
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session)) return forbiddenResponse();

    try {
        const parsedForm = await parseFormData(request, "BASTUploadPOST");
        if ("error" in parsedForm) return parsedForm.error;
        const formData = parsedForm.data;
        const file = formData.get("file") as File | null;
        const historyId = formData.get("historyId") as string | null;

        if (!file || !historyId) {
            return NextResponse.json({ error: "Berkas BAST atau data riwayat mutasi belum lengkap." }, { status: 400 });
        }

        const history = await prisma.assetHistory.findUnique({ where: { id: historyId } });
        if (!history) {
            return NextResponse.json({ error: "Riwayat mutasi aset tidak ditemukan." }, { status: 404 });
        }

        const allowedTypes = [
            "image/jpeg", "image/png", "image/webp",
            "application/pdf",
        ];
        if (!allowedTypes.includes(file.type)) {
            return NextResponse.json(
                { error: "Format berkas tidak didukung. Gunakan PDF atau gambar JPG, PNG, atau WEBP." },
                { status: 400 }
            );
        }

        const bastMaxMb = await getUploadLimit("upload.bast.maxMb");
        const MAX_SIZE = Math.floor(bastMaxMb * 1024 * 1024);
        if (file.size > MAX_SIZE) {
            return NextResponse.json(
                { error: `Ukuran berkas melebihi batas maksimal ${bastMaxMb} MB. Perkecil berkas lalu unggah lagi.` },
                { status: 400 }
            );
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        if (buffer.length > MAX_SIZE) {
            return NextResponse.json(
                { error: `Ukuran berkas melebihi batas maksimal ${bastMaxMb} MB. Perkecil berkas lalu unggah lagi.` },
                { status: 400 }
            );
        }
        let extension: string;
        try {
            extension = assertAllowedFile(buffer, file.type);
        } catch (err) {
            return NextResponse.json({ error: err instanceof Error ? err.message : "Isi berkas tidak valid." }, { status: 400 });
        }

        const safeHistoryDir = historyId.replace(/[^A-Za-z0-9_-]/g, "_") || "unknown";
        const relativePath = path.join(safeHistoryDir, `${randomUUID()}${extension}`).replace(/\\/g, "/");
        const absolutePath = safeResolvedBastPath(relativePath);
        await mkdir(path.dirname(absolutePath), { recursive: true });
        await writeFile(absolutePath, buffer, { flag: "wx" });

        let bastDoc;
        try {
            bastDoc = await prisma.assetBastDocument.create({
                data: {
                    historyId,
                    fileData: Buffer.alloc(0),
                    mimeType: file.type,
                    fileName: file.name,
                    filePath: relativePath,
                    uploadedBy: session.username,
                    uploadedByUserId: session.userId,
                },
            });
        } catch (err) {
            await unlink(absolutePath).catch(() => undefined);
            throw err;
        }

        logger.info("BAST document uploaded", { bastId: bastDoc.id, historyId, uploadedBy: session.username });

        await logAction("UPLOAD_BAST", "ASSET_HISTORY", actorFromSession(session), historyId, {
            fileName: file.name,
            mimeType: file.type,
        });

        const { fileData, ...responseDoc } = bastDoc;
        void fileData;

        return NextResponse.json(responseDoc, { status: 201 });
    } catch (err) {
        return serverErrorResponse("BASTUpload", err);
    }
}
