import { NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { PERMISSIONS } from "@/lib/permissions";
import { listDelegatedTicketsForEmployee } from "@/lib/services/assetTicketService";

export async function GET() {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
            return forbiddenResponse();
        }

        const data = await listDelegatedTicketsForEmployee(session.employeeId);
        return NextResponse.json(
            { success: true, data },
            { headers: { "Cache-Control": "private, no-store" } }
        );
    } catch (err) {
        return serverErrorResponse("EmployeeAssetTasksGET", err);
    }
}
