import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
    validateBody,
} from "@/lib/middleware/apiGuard";
import { AppSettingsError } from "@/lib/services/appSettingsService";
import {
    bulkDeleteEmployeeGreetingQuotes,
    bulkUpdateEmployeeGreetingQuotes,
    canManageGreeting,
} from "@/lib/services/greetingSettingsService";
import {
    greetingQuoteBulkDeleteSchema,
    greetingQuoteBulkUpdateSchema,
} from "../../schema";

/**
 * PATCH /api/ga/greeting-settings/quotes/bulk — penjadwalan estafet (rolling),
 * penjadwalan serentak (uniform), atau ubah status massal secara atomik.
 * DELETE /api/ga/greeting-settings/quotes/bulk — hapus massal quotes terpilih.
 * Dapat diakses oleh WIG001, WIG002, atau karyawan editor terpilih.
 */
export async function PATCH(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!(await canManageGreeting(session))) return forbiddenResponse();

    const validation = await validateBody(request, greetingQuoteBulkUpdateSchema);
    if ("error" in validation) return validation.error;

    try {
        const result = await bulkUpdateEmployeeGreetingQuotes(validation.data, session.userId);
        return NextResponse.json({ success: true, data: result });
    } catch (err) {
        if (err instanceof AppSettingsError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GreetingQuotesBulkPATCH", err);
    }
}

export async function DELETE(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!(await canManageGreeting(session))) return forbiddenResponse();

    const validation = await validateBody(request, greetingQuoteBulkDeleteSchema);
    if ("error" in validation) return validation.error;

    try {
        const result = await bulkDeleteEmployeeGreetingQuotes(validation.data.ids);
        return NextResponse.json({ success: true, data: result });
    } catch (err) {
        if (err instanceof AppSettingsError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GreetingQuotesBulkDELETE", err);
    }
}
