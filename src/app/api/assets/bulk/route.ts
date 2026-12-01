import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { AssetDomainError, createBulkAssets, isGaOperator } from "@/lib/services/assetService";
import { actorFromSession } from "@/lib/services/auditService";
import { z } from "zod";

const bulkAssetSchema = z.array(
    z.object({
        categoryPrefix: z.string().trim().min(1, "Kode awalan kategori wajib diisi.").max(10),
        name: z.string().trim().min(1, "Nama aset wajib diisi.").max(191),
        kondisi: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]).default("BAIK"),
        manufacturer: z.string().max(191).optional().nullable(),
        modelName: z.string().max(191).optional().nullable(),
        serialNumber: z.string().max(191).optional().nullable(),
        keterangan: z.string().max(2000).optional().nullable(),
    })
).min(1, "Daftar aset yang akan diimpor masih kosong.").max(300, "Maksimal 300 aset dalam satu kali impor.");

/**
 * POST /api/assets/bulk
 * Menerima daftar aset tervalidasi dari antarmuka impor massal.
 */
export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isGaOperator(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, bulkAssetSchema);
        if ("error" in result) return result.error;

        const importedCount = await createBulkAssets(result.data, actorFromSession(session));

        return NextResponse.json({
            message: "Impor aset massal berhasil.",
            count: importedCount,
        }, { status: 201 });
    } catch (err: unknown) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetBulkPOST", err);
    }
}
