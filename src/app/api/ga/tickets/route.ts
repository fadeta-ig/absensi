import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
    validateBody,
} from "@/lib/middleware/apiGuard";
import { canManageGa, canManageHr } from "@/lib/permissions";
import { isGaOperator } from "@/lib/services/assets/access";
import {
    AssetTicketError,
    countPendingTicketsForGa,
    createInternalGaTicket,
    gaCreateInternalTicketSchema,
    gaUpdateTicketSchema,
    listTicketsForGa,
    notifyEmployeeDelegated,
    notifyEmployeeDelegationCancelled,
    notifyRequesterStatusUpdated,
    updateTicketByGa,
} from "@/lib/services/assetTicketService";

export async function GET(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!canManageGa(session) && !canManageHr(session)) return forbiddenResponse();

        const countPendingOnly = request.nextUrl.searchParams.get("countPendingOnly") === "1";
        if (countPendingOnly) {
            const pendingCount = await countPendingTicketsForGa();
            return NextResponse.json(
                { pendingCount },
                { headers: { "Cache-Control": "private, no-store" } }
            );
        }

        const tickets = await listTicketsForGa();
        return NextResponse.json(tickets, {
            headers: { "Cache-Control": "private, no-store" },
        });
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GATicketGET", err);
    }
}

export async function POST(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!isGaOperator(session)) return forbiddenResponse();

        const result = await validateBody(request, gaCreateInternalTicketSchema);
        if ("error" in result) return result.error;

        const created = await createInternalGaTicket(session, result.data);

        if (created.delegatedToEmployeeId && created.delegatedTaskId && created.dueDateLabel) {
            void notifyEmployeeDelegated({
                assigneeEmployeeId: created.delegatedToEmployeeId,
                ticketId: created.ticket.id,
                ticketCode: created.ticket.ticketCode,
                title: created.ticket.title,
                taskId: created.delegatedTaskId,
                dueDateLabel: created.dueDateLabel,
            });
        }

        return NextResponse.json(created.ticket, { status: 201 });
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GATicketPOST", err);
    }
}

export async function PUT(request: NextRequest) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!isGaOperator(session)) return forbiddenResponse();

        const result = await validateBody(request, gaUpdateTicketSchema);
        if ("error" in result) return result.error;

        const updated = await updateTicketByGa(session, result.data);

        if (updated.cancelledAssigneeEmployeeId && updated.cancelReason) {
            void notifyEmployeeDelegationCancelled({
                assigneeEmployeeId: updated.cancelledAssigneeEmployeeId,
                ticketCode: updated.ticket.ticketCode,
                title: updated.ticket.title,
                reason: updated.cancelReason,
            });
        }

        if (updated.ticket.employeeId) {
            void notifyRequesterStatusUpdated({
                ticketId: updated.ticket.id,
                ticketCode: updated.ticket.ticketCode,
                title: updated.ticket.title,
                requesterEmployeeId: updated.ticket.employeeId,
                status: updated.ticket.status,
            });
        }

        return NextResponse.json(updated.ticket);
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GATicketPUT", err);
    }
}
