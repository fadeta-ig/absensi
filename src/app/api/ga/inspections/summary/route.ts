import { NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import {
    getGaInspectionSummary,
    InspectionSummaryError,
} from "@/lib/services/inspectionSummaryService";

/**
 * GET /api/ga/inspections/summary (read-only).
 * Ringkasan gabungan Inspeksi Ruangan, Inspeksi Peralatan, dan Akun Outsource
 * untuk hub /ga/inspections dengan guard RBAC per domain.
 */
export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.permissions.includes(PERMISSIONS.GA_MANAGE)) {
        return forbiddenResponse();
    }

    try {
        const data = await getGaInspectionSummary(session);
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof InspectionSummaryError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GaInspectionsSummaryGET", err);
    }
}
