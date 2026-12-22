import { NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { CapaError, type CapaCapabilitiesDto } from "@/lib/services/capa/types";
import { getCapaCapabilities } from "@/lib/services/capa/service";
import { isCapaSettingsAdmin } from "@/lib/services/capa/settings";

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId && !isCapaSettingsAdmin(session)) return forbiddenResponse();

    if (!CAPA_INTERNAL_ENABLED) {
        const lockedData: CapaCapabilitiesDto = {
            enabled: false,
            isQaOfficer: false,
            isQualityHead: false,
            isSettingsAdmin: false,
            canViewAll: false,
            counts: {
                myAction: 0,
                pendingQaRelease: 0,
                awaitingMatrix: 0,
                matrixUnderReview: 0,
                awaitingQaFinal: 0,
                overdue: 0,
            },
        };
        return NextResponse.json({ success: true, data: lockedData });
    }

    try {
        const data = await getCapaCapabilities(session);
        return NextResponse.json({ success: true, data: { enabled: true, ...data } });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaCapabilitiesGET", err);
    }
}
