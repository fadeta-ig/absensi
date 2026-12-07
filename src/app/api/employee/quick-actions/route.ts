import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
    validateBody,
} from "@/lib/middleware/apiGuard";
import {
    QUICK_ACTION_MAX_ITEMS,
    QUICK_ACTION_MIN_ITEMS,
} from "@/lib/constants/employeeQuickActions";
import { PERMISSIONS } from "@/lib/permissions";
import {
    getEmployeeQuickActions,
    QuickActionValidationError,
    resetEmployeeQuickActions,
    saveEmployeeQuickActions,
} from "@/lib/services/employeeQuickActionService";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const quickActionsPutSchema = z.union([
    z
        .object({
            reset: z.literal(true),
        })
        .strict(),
    z
        .object({
            items: z
                .array(z.string().trim().min(1).max(40))
                .min(
                    QUICK_ACTION_MIN_ITEMS,
                    `Pilih minimal ${QUICK_ACTION_MIN_ITEMS} menu cepat.`,
                )
                .max(
                    QUICK_ACTION_MAX_ITEMS,
                    `Maksimal ${QUICK_ACTION_MAX_ITEMS} menu cepat.`,
                ),
        })
        .strict(),
]);

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const result = await getEmployeeQuickActions(session.userId);
        return NextResponse.json(result, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("EmployeeQuickActionsGET", err);
    }
}

export async function PUT(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF)) {
        return forbiddenResponse();
    }

    try {
        const parsed = await validateBody(request, quickActionsPutSchema);
        if ("error" in parsed) return parsed.error;

        const result =
            "reset" in parsed.data
                ? await resetEmployeeQuickActions(session.userId)
                : await saveEmployeeQuickActions(session.userId, parsed.data.items);

        return NextResponse.json(result, { headers: NO_STORE_HEADERS });
    } catch (err) {
        if (err instanceof QuickActionValidationError) {
            return NextResponse.json(
                { error: err.message },
                { status: err.statusCode, headers: NO_STORE_HEADERS },
            );
        }
        return serverErrorResponse("EmployeeQuickActionsPUT", err);
    }
}
