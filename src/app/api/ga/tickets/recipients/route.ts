import { NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { isGaOperator } from "@/lib/services/assets/access";
import { listActiveTicketRecipients } from "@/lib/services/assetTicketService";

export async function GET() {
    try {
        const session = await requireAuth();
        if (!session) return unauthorizedResponse();
        if (!isGaOperator(session)) return forbiddenResponse();

        const data = await listActiveTicketRecipients();
        return NextResponse.json({ success: true, data });
    } catch (err) {
        return serverErrorResponse("GATicketRecipientsGET", err);
    }
}
