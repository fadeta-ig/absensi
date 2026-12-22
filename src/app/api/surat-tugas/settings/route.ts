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
import {
    getSptCompanySettings,
    getSptSequenceStatuses,
    updateSptSettings,
} from "@/lib/services/spt/settings";
import { updateSptSettingsSchema } from "@/lib/validations/sptSchemas";

export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const { searchParams } = new URL(request.url);
        const yearParam = searchParams.get("year");
        const year = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : undefined;
        const [companySettings, sequences] = await Promise.all([
            getSptCompanySettings(),
            getSptSequenceStatuses(year),
        ]);
        return NextResponse.json(
            { success: true, data: { companySettings, sequences } },
            { headers: { "Cache-Control": "private, no-store" } }
        );
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptSettingsGET", err);
    }
}

export async function PATCH(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isSptManager(session)) return forbiddenResponse();

    try {
        const parsed = await validateBody(request, updateSptSettingsSchema);
        if ("error" in parsed) return parsed.error;
        const data = await updateSptSettings(parsed.data, actorFromSession(session));
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof SptError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
        }
        return serverErrorResponse("SptSettingsPATCH", err);
    }
}
