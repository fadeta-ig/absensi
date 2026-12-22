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
import { createSptTier, listSptTiers } from "@/lib/services/spt/settings";
import { sptTierSchema } from "@/lib/validations/sptSchemas";

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const data = await listSptTiers();
        return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptTiersGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const parsed = await validateBody(request, sptTierSchema);
        if ("error" in parsed) return parsed.error;
        const data = await createSptTier(parsed.data, actorFromSession(session));
        return NextResponse.json({ success: true, data }, { status: 201 });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptTiersPOST", err);
    }
}
