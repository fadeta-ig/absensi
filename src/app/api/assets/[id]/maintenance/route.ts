import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import {
    AssetDomainError,
    canAccessAssetRecord,
    canReadGaAssets,
    isGaOperator,
    parseOptionalDateToUTC,
    sanitizeSafeHttpUrl,
} from "@/lib/services/assetService";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { actorFromSession, logAction } from "@/lib/services/auditService";

const maintenanceCreateSchema = z.object({
    vendorName: z.string().trim().min(1, "Nama tempat servis atau vendor wajib diisi.").max(191, "Nama tempat servis maksimal 191 karakter."),
    cost: z.number().min(0, "Biaya servis tidak boleh negatif.").default(0),
    startDate: z.string().trim().min(1, "Tanggal mulai servis wajib diisi.").max(50),
    estimatedEndDate: z.string().max(50).optional().nullable(),
    actualEndDate: z.string().max(50).optional().nullable(),
    status: z.enum(["IN_PROGRESS", "COMPLETED", "CANCELLED"]).default("IN_PROGRESS"),
    notes: z.string().max(2000, "Catatan servis maksimal 2000 karakter.").optional().nullable(),
    attachmentUrl: z.string().max(500, "Tautan nota maksimal 500 karakter.").optional().nullable(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const asset = await prisma.asset.findUnique({
            where: { id },
            select: { id: true, status: true, holderType: true },
        });
        if (!asset) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }
        if (!canAccessAssetRecord(session, asset)) {
            return forbiddenResponse();
        }

        const records = await prisma.assetMaintenance.findMany({
            where: { assetId: id },
            orderBy: { startDate: "desc" },
        });
        return NextResponse.json(records);
    } catch (err) {
        return serverErrorResponse("AssetMaintenanceGET", err);
    }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const body = await validateBody(request, maintenanceCreateSchema);
        if ("error" in body) return body.error;

        const startDate = parseOptionalDateToUTC(body.data.startDate, "Tanggal mulai servis");
        if (!startDate) {
            throw new AssetDomainError("Tanggal mulai servis wajib diisi.", 400);
        }
        const estimatedEndDate = parseOptionalDateToUTC(body.data.estimatedEndDate, "Perkiraan selesai servis");
        const actualEndDate = parseOptionalDateToUTC(body.data.actualEndDate, "Tanggal selesai servis");
        const safeAttachmentUrl = sanitizeSafeHttpUrl(body.data.attachmentUrl, "Tautan bukti atau nota");

        if (estimatedEndDate && estimatedEndDate.getTime() < startDate.getTime()) {
            throw new AssetDomainError("Perkiraan selesai tidak boleh lebih awal dari tanggal mulai servis.", 400);
        }
        if (actualEndDate && actualEndDate.getTime() < startDate.getTime()) {
            throw new AssetDomainError("Tanggal selesai tidak boleh lebih awal dari tanggal mulai servis.", 400);
        }

        const result = await prisma.$transaction(async (tx) => {
            const asset = await tx.asset.findUnique({
                where: { id },
                select: { id: true, assetCode: true, status: true, holderType: true },
            });
            if (!asset) return null;

            if (asset.status === "RETIRED") {
                throw new AssetDomainError("Aset berstatus Nonaktif tidak dapat dicatatkan servis baru.", 400);
            }

            const record = await tx.assetMaintenance.create({
                data: {
                    assetId: id,
                    vendorName: body.data.vendorName.trim(),
                    cost: body.data.cost,
                    startDate,
                    estimatedEndDate,
                    actualEndDate: actualEndDate ?? (body.data.status === "COMPLETED" ? new Date() : null),
                    status: body.data.status,
                    notes: body.data.notes?.trim() || null,
                    attachmentUrl: safeAttachmentUrl,
                },
            });

            if (body.data.status === "IN_PROGRESS" && asset.status !== "MAINTENANCE") {
                await tx.asset.update({
                    where: { id },
                    data: { status: "MAINTENANCE" },
                });
            } else if (body.data.status === "COMPLETED" && asset.status === "MAINTENANCE") {
                const restoredStatus =
                    asset.holderType === "COMPANY_OWNED"
                        ? "COMPANY_OWNED"
                        : asset.holderType === "GA_POOL"
                            ? "AVAILABLE"
                            : "IN_USE";
                await tx.asset.update({
                    where: { id },
                    data: { status: restoredStatus },
                });
            }

            return { record, assetCode: asset.assetCode };
        });

        if (!result) {
            return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });
        }

        logger.info("Asset maintenance created", {
            maintenanceId: result.record.id,
            assetId: id,
            assetCode: result.assetCode,
            status: result.record.status,
            performedBy: session.username,
        });
        await logAction("CREATE_MAINTENANCE", "ASSET", actorFromSession(session), id, {
            maintenanceId: result.record.id,
            status: result.record.status,
            vendorName: result.record.vendorName,
        }).catch((error) => logger.error("Gagal mencatat audit log", { error }));

        return NextResponse.json(result.record, { status: 201 });
    } catch (err) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetMaintenancePOST", err);
    }
}
