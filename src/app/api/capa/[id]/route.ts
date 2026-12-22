import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { CapaError } from "@/lib/services/capa/types";
import { capaLockedResponse } from "@/lib/services/capa/featureGuard";
import { getCapaDocumentById } from "@/lib/services/capa/service";
import { isCapaSettingsAdmin } from "@/lib/services/capa/settings";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!session.employeeId && !isCapaSettingsAdmin(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const data = await getCapaDocumentById(session, id);
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaDetailGET", err);
    }
}
