import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import {
    AssetTicketError,
    getDelegatedTicketDetailForEmployee,
} from "@/lib/services/assetTicketService";

export async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
            return forbiddenResponse();
        }

        const { id } = await params;
        const data = await getDelegatedTicketDetailForEmployee(session.employeeId, id);
        return NextResponse.json(
            { success: true, data },
            { headers: { "Cache-Control": "private, no-store" } }
        );
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("EmployeeAssetTaskDetailGET", err);
    }
}
