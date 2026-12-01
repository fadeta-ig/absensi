import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr, canReadAssets } from "@/lib/permissions";
import { getSimCards, createSimCard } from "@/lib/services/simCardService";
import { AssetDomainError } from "@/lib/services/assets/types";
import { z } from "zod";
import logger from "@/lib/logger";

const simCardCreateSchema = z.object({
    phoneNumber: z.string().trim().min(1, "Nomor telepon wajib diisi."),
    provider: z.string().trim().min(1, "Nama operator wajib diisi."),
    expiredDate: z.string().nullable().optional(),
    assignedToId: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
});

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session) && !canManageHr(session) && !canReadAssets(session)) return forbiddenResponse();

    try {
        const result = await getSimCards();
        return NextResponse.json({
            data: result,
            meta: { total: result.length, page: 1, limit: result.length, totalPages: 1 },
        });
    } catch (err) {
        return serverErrorResponse("SimCardsGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, simCardCreateSchema);
        if ("error" in result) return result.error;

        const simCard = await createSimCard(result.data);
        logger.info("Kartu SIM ditambahkan", { id: simCard.id, performedBy: session.username });
        return NextResponse.json(simCard, { status: 201 });
    } catch (err) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("SimCardsPOST", err);
    }
}
