import { NextRequest, NextResponse } from "next/server";
import {
    requireAuth,
    unauthorizedResponse,
    forbiddenResponse,
    validateBody,
    serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { isSptManager, SptError } from "@/lib/services/spt/types";
import { createSptDocument, listSptDocuments } from "@/lib/services/spt/service";
import { createSptSchema } from "@/lib/validations/sptSchemas";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const page = Number(searchParams.get("page") ?? "1");
        const limit = Number(searchParams.get("limit") ?? "20");
        const result = await listSptDocuments({
            q: searchParams.get("q") ?? undefined,
            companyCode: searchParams.get("companyCode") ?? undefined,
            status: searchParams.get("status") ?? undefined,
            startDate: searchParams.get("startDate") ?? undefined,
            endDate: searchParams.get("endDate") ?? undefined,
            page: Number.isFinite(page) ? page : 1,
            limit: Number.isFinite(limit) ? limit : 20,
        });
        return NextResponse.json({ success: true, ...result }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const parsed = await validateBody(request, createSptSchema);
        if ("error" in parsed) return parsed.error;
        const created = await createSptDocument(parsed.data, {
            userId: session.userId,
            username: session.username,
        });
        return NextResponse.json({ success: true, data: created }, { status: 201 });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptPOST", err);
    }
}
