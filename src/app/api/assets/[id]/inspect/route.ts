import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { prisma } from "@/lib/prisma";
import {
    AssetDomainError,
    canAccessAssetRecord,
    canReadGaAssets,
    createAssetInspection,
    getAssetInspections,
    InspectionChecklist,
    isGaOperator,
} from "@/lib/services/assetService";
import { z } from "zod";
import { actorFromSession } from "@/lib/services/auditService";

const inspectionSchema = z.object({
    kondisiSaat: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]),
    checklist: z
        .record(z.string().trim().min(1, "Nama poin pemeriksaan wajib diisi.").max(100), z.boolean())
        .refine((obj) => Object.keys(obj).length >= 1 && Object.keys(obj).length <= 50, {
            message: "Daftar pemeriksaan harus berisi antara 1 hingga 50 poin.",
        }),
    notes: z.string().max(500, "Catatan inspeksi maksimal 500 karakter.").nullable().optional(),
});

/**
 * POST /api/assets/[id]/inspect
 * Khusus operator GA: menyimpan hasil inspeksi fisik dan menyinkronkan kondisi aset.
 */
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const { id } = await params;

        const result = await validateBody(request, inspectionSchema);
        if ("error" in result) return result.error;

        const { kondisiSaat, checklist, notes } = result.data;

        const inspection = await createAssetInspection({
            assetId: id,
            kondisiSaat,
            checklist: checklist as InspectionChecklist,
            notes: notes ?? null,
            performedBy: actorFromSession(session),
        });

        return NextResponse.json(inspection, { status: 201 });
    } catch (err: unknown) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetInspect", err);
    }
}

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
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

        const inspections = await getAssetInspections(id);
        return NextResponse.json(inspections);
    } catch (err: unknown) {
        return serverErrorResponse("AssetInspectGET", err);
    }
}
