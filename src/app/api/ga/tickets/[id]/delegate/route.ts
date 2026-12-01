import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
    validateBody,
} from "@/lib/middleware/apiGuard";
import { isGaOperator } from "@/lib/services/assets/access";
import {
    AssetTicketError,
    delegateTicketToEmployee,
    extendTicketTaskDeadline,
    gaDelegateTicketSchema,
    gaExtendTicketDeadlineSchema,
    notifyEmployeeDeadlineExtended,
    notifyEmployeeDelegated,
    notifyEmployeeDelegationCancelled,
} from "@/lib/services/assetTicketService";

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!isGaOperator(session)) return forbiddenResponse();

        const { id } = await params;
        const result = await validateBody(request, gaDelegateTicketSchema);
        if ("error" in result) return result.error;

        const delegated = await delegateTicketToEmployee(session, id, result.data);

        if (delegated.previousAssigneeEmployeeId) {
            void notifyEmployeeDelegationCancelled({
                assigneeEmployeeId: delegated.previousAssigneeEmployeeId,
                ticketCode: delegated.ticket.ticketCode,
                title: delegated.ticket.title,
                reason: "Delegasi dipindahkan oleh Admin GA ke karyawan lain.",
            });
        }

        if (delegated.ticket.delegatedToEmployeeId) {
            void notifyEmployeeDelegated({
                assigneeEmployeeId: delegated.ticket.delegatedToEmployeeId,
                ticketId: delegated.ticket.id,
                ticketCode: delegated.ticket.ticketCode,
                title: delegated.ticket.title,
                taskId: delegated.taskId,
                dueDateLabel: delegated.dueDateLabel,
            });
        }

        return NextResponse.json(delegated.ticket);
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GATicketDelegatePOST", err);
    }
}

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!isGaOperator(session)) return forbiddenResponse();

        const { id } = await params;
        const result = await validateBody(request, gaExtendTicketDeadlineSchema);
        if ("error" in result) return result.error;

        const extended = await extendTicketTaskDeadline(session, id, result.data);

        if (extended.assigneeEmployeeId) {
            void notifyEmployeeDeadlineExtended({
                assigneeEmployeeId: extended.assigneeEmployeeId,
                ticketId: extended.ticket.id,
                ticketCode: extended.ticket.ticketCode,
                title: extended.ticket.title,
                nextDueDate: extended.nextDueDate,
            });
        }

        return NextResponse.json(extended.ticket);
    } catch (err) {
        if (err instanceof AssetTicketError) {
            return NextResponse.json({ error: err.message }, { status: err.statusCode });
        }
        return serverErrorResponse("GATicketExtendPATCH", err);
    }
}
