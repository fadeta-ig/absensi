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
import { qualityHeadFinalVerify } from "@/lib/services/capa/service";
import { qualityHeadFinalVerifySchema } from "@/lib/validations/capaSchemas";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    const locked = capaLockedResponse();
    if (locked) return locked;
    if (!session.employeeId) return forbiddenResponse();

    try {
        const { id } = await params;
        const parsed = await validateBody(request, qualityHeadFinalVerifySchema);
        if ("error" in parsed) return parsed.error;
        const data = await qualityHeadFinalVerify(session, id, parsed.data, {
            userId: session.userId,
            username: session.username,
            name: session.name,
        });
        return NextResponse.json({ success: true, data });
    } catch (err) {
        if (err instanceof CapaError) return NextResponse.json({ error: err.message }, { status: err.statusCode });
        return serverErrorResponse("CapaFinalVerifyPOST", err);
    }
}
