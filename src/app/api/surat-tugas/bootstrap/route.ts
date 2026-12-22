import { NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { isSptManager, SptError } from "@/lib/services/spt/types";
import { getSptBootstrap } from "@/lib/services/spt/service";

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const data = await getSptBootstrap();
        return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptBootstrapGET", err);
    }
}
