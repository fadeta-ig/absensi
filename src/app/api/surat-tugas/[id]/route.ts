import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    validateBody,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { isSptManager, SptError } from "@/lib/services/spt/types";
import {
    deleteSptDraft,
    getSptDocumentById,
    updateSptDocument,
} from "@/lib/services/spt/service";
import { updateSptSchema } from "@/lib/validations/sptSchemas";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const data = await getSptDocumentById(id);
        return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptDetailGET", err);
    }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const parsed = await validateBody(request, updateSptSchema);
        if ("error" in parsed) return parsed.error;
        const data = await updateSptDocument(id, parsed.data, {
            userId: session.userId,
            username: session.username,
        });
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptDetailPATCH", err);
    }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        await deleteSptDraft(id, { userId: session.userId, username: session.username });
        return NextResponse.json({ success: true });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptDetailDELETE", err);
    }
}
