import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { canManageGa } from "@/lib/permissions";
import { AssetDomainError, assignAsset } from "@/lib/services/assetService";
import { z } from "zod";
import { actorFromSession } from "@/lib/services/auditService";

const assignSchema = z.object({
    assetId: z.string().min(1, "Aset yang akan diserahkan harus dipilih."),
    toHolderType: z.enum(["EMPLOYEE", "FORMER_EMPLOYEE", "TEAM", "GA_POOL"]),
    toName: z.string().nullable().optional(),
    toEmployeeId: z.string().nullable().optional(),
    kondisi: z.enum(["BAIK", "KURANG_BAIK", "RUSAK"]).optional(),
    notes: z.string().optional(),
});

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!canManageGa(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, assignSchema);
        if ("error" in result) return result.error;

        const { assetId, toHolderType, toName, toEmployeeId, kondisi, notes } = result.data;

        if (toHolderType !== "GA_POOL" && !toName?.trim()) {
            return NextResponse.json({ error: "Nama pemegang aset wajib diisi." }, { status: 400 });
        }

        if (toHolderType === "EMPLOYEE" && !toEmployeeId?.trim()) {
            return NextResponse.json({ error: "Pilih karyawan penerima dari daftar terlebih dahulu." }, { status: 400 });
        }

        const asset = await assignAsset(
            assetId,
            { toHolderType, toName: toName?.trim() ?? null, toEmployeeId: toEmployeeId ?? null, kondisi, notes },
            actorFromSession(session)
        );

        if (!asset) return NextResponse.json({ error: "Aset tidak ditemukan." }, { status: 404 });

        return NextResponse.json(asset);
    } catch (err) {
        if (err instanceof AssetDomainError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("AssetAssign", err);
    }
}
