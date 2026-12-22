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
import { getCapaSettings, isCapaSettingsAdmin, updateCapaSettings } from "@/lib/services/capa/settings";
import { updateCapaSettingsSchema } from "@/lib/validations/capaSchemas";
import { searchActiveEmployees } from "@/lib/services/employeeSearchService";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!session.employeeId && !isCapaSettingsAdmin(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const q = searchParams.get("q");
        if (q !== null) {
            if (!isCapaSettingsAdmin(session)) return forbiddenResponse();
            const rawLimit = Number(searchParams.get("limit") ?? "10");
            const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 25) : 10;
            const employees = await searchActiveEmployees({ q, limit });
            return NextResponse.json({ success: true, data: employees });
        }

        const data = await getCapaSettings(session);
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaSettingsGET", err);
    }
}

export async function PATCH(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!isCapaSettingsAdmin(session)) return forbiddenResponse();

    try {
        const parsed = await validateBody(request, updateCapaSettingsSchema);
        if ("error" in parsed) return parsed.error;
        const data = await updateCapaSettings(session, parsed.data, session.userId);
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaSettingsPATCH", err);
    }
}
