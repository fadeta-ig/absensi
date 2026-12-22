import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { isSptManager, SptError } from "@/lib/services/spt/types";
import { duplicateSptDocument } from "@/lib/services/spt/service";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { id } = await params;
        const data = await duplicateSptDocument(id, {
            userId: session.userId,
            username: session.username,
        });
        return NextResponse.json({ success: true, data }, { status: 201 });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptDuplicatePOST", err);
    }
}
