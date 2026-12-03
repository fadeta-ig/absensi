import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
    validateBody,
} from "@/lib/middleware/apiGuard";
import {
    AssetTicketError,
    createEmployeeTicket,
    employeeCreateTicketSchema,
    listEmployeeAssetsWithTimelines,
    notifyGaNewTicket,
} from "@/lib/services/assetTicketService";

export async function GET() {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!session.employeeId) return forbiddenResponse();

        const data = await listEmployeeAssetsWithTimelines(session);
        return NextResponse.json(data);
    } catch (err) {
        return serverErrorResponse("EmpAssetGET", err);
    }
}

export async function POST(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!session.employeeId) return forbiddenResponse();

        const result = await validateBody(request, employeeCreateTicketSchema);
        if ("error" in result) return result.error;

        const created = await createEmployeeTicket(session, result.data);

        void notifyGaNewTicket({
            id: created.id,
            ticketCode: created.ticketCode,
            title: created.title,
            requesterName: created.requesterName,
        });

        return NextResponse.json(created, { status: 201 });
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("EmpAssetPOST", err);
    }
}
