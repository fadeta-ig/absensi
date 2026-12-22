import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    validateBody,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { CapaError } from "@/lib/services/capa/types";
import { capaLockedResponse } from "@/lib/services/capa/featureGuard";
import { resubmitCapaRequest } from "@/lib/services/capa/service";
import { isCapaSettingsAdmin } from "@/lib/services/capa/settings";
import { resubmitCapaRequestSchema } from "@/lib/validations/capaSchemas";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!session.employeeId && !isCapaSettingsAdmin(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const parsed = await validateBody(request, resubmitCapaRequestSchema);
        if ("error" in parsed) return parsed.error;
        const data = await resubmitCapaRequest(session, id, parsed.data, {
            userId: session.userId,
            username: session.username,
            name: session.name,
        });
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaResubmitPATCH", err);
    }
}
