import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canReadGaAssets, isGaOperator } from "@/lib/services/assetService";
import { getSimCardById, updateSimCard, deleteSimCard } from "@/lib/services/simCardService";
import { AssetDomainError } from "@/lib/services/assets/types";
import { actorFromSession } from "@/lib/services/auditService";
import { z } from "zod";
import logger from "@/lib/logger";

const simCardUpdateSchema = z.object({
    phoneNumber: z.string().trim().min(1, "Nomor telepon wajib diisi.").max(50, "Nomor telepon maksimal 50 karakter.").optional(),
    provider: z.string().trim().min(1, "Nama operator wajib diisi.").max(191, "Nama operator maksimal 191 karakter.").optional(),
    expiredDate: z.string().max(50).nullable().optional(),
    assignedToId: z.string().max(191).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canReadGaAssets(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const simCard = await getSimCardById(id);
        if (!simCard) return NextResponse.json({ error: "Kartu SIM tidak ditemukan." }, { status: 404 });

        return NextResponse.json(simCard);
    } catch (err) {
        return serverErrorResponse("SimCardGET", err);
    }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const result = await validateBody(request, simCardUpdateSchema);
        if ("error" in result) return result.error;

        const simCard = await updateSimCard(id, result.data, actorFromSession(session));
        if (!simCard) return NextResponse.json({ error: "Kartu SIM tidak ditemukan." }, { status: 404 });

        logger.info("Kartu SIM diperbarui", { id: simCard.id, performedBy: session.username });
        return NextResponse.json(simCard);
    } catch (err) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("SimCardPUT", err);
    }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const success = await deleteSimCard(id, actorFromSession(session));
        if (!success) return NextResponse.json({ error: "Kartu SIM tidak ditemukan." }, { status: 404 });

        logger.warn("Kartu SIM dihapus", { id, performedBy: session.username });
        return NextResponse.json({ success: true, message: "Kartu SIM berhasil dihapus." });
    } catch (err) {
        return serverErrorResponse("SimCardDELETE", err);
    }
}
