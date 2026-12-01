import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { isGaOperator } from "@/lib/services/assets/access";
import {
    AssetTicketError,
    deleteTicketByGa,
    notifyEmployeeDelegationCancelled,
} from "@/lib/services/assetTicketService";

export async function DELETE(
    _request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!isGaOperator(session)) return forbiddenResponse();

        const { id } = await params;
        const deleted = await deleteTicketByGa(session, id);

        if (deleted.cancelledAssigneeEmployeeId) {
            void notifyEmployeeDelegationCancelled({
                assigneeEmployeeId: deleted.cancelledAssigneeEmployeeId,
                ticketCode: deleted.ticketCode,
                title: deleted.title,
                reason: "Tiket telah dihapus oleh Admin GA.",
            });
        }

        return NextResponse.json({ success: true, ticketCode: deleted.ticketCode });
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GATicketDELETE", err);
    }
}
