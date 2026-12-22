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
import { createCapaInternal, listCapaDocuments } from "@/lib/services/capa/service";
import { isCapaSettingsAdmin } from "@/lib/services/capa/settings";
import { createCapaInternalSchema } from "@/lib/validations/capaSchemas";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!session.employeeId && !isCapaSettingsAdmin(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const page = Number(searchParams.get("page") ?? "1");
        const limit = Number(searchParams.get("limit") ?? "20");
        const result = await listCapaDocuments(session, {
            tab: searchParams.get("tab") ?? undefined,
            status: searchParams.get("status") ?? undefined,
            q: searchParams.get("q") ?? undefined,
            overdueOnly: searchParams.get("overdueOnly") === "1",
            page: Number.isFinite(page) ? page : 1,
            limit: Number.isFinite(limit) ? limit : 20,
        });
        return NextResponse.json({ success: true, ...result });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!session.employeeId) return forbiddenResponse();

    try {
        const parsed = await validateBody(request, createCapaInternalSchema);
        if ("error" in parsed) return parsed.error;
        const created = await createCapaInternal(session, parsed.data, {
            userId: session.userId,
            username: session.username,
            name: session.name,
        });
        return NextResponse.json({ success: true, data: created }, { status: 201 });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaPOST", err);
    }
}
