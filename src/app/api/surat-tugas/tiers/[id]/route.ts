import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    validateBody,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { actorFromSession } from "@/lib/services/auditService";
import { isSptManager, SptError } from "@/lib/services/spt/types";
import { deleteSptTier, updateSptTier } from "@/lib/services/spt/settings";
import { sptTierSchema } from "@/lib/validations/sptSchemas";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const parsed = await validateBody(request, sptTierSchema);
        if ("error" in parsed) return parsed.error;
        const data = await updateSptTier(id, parsed.data, actorFromSession(session));
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptTiersPATCH", err);
    }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        await deleteSptTier(id, actorFromSession(session));
        return NextResponse.json({ success: true });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptTiersDELETE", err);
    }
}
