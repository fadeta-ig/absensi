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
    LETTER_NOTES_MAX_LENGTH,
    LETTER_PURPOSE_MAX_LENGTH,
    LETTER_PURPOSE_MIN_LENGTH,
    LETTER_TYPES,
} from "@/lib/constants/letterLabels";
import logger from "@/lib/logger";
import { PERMISSIONS } from "@/lib/permissions";
import {
    createLetterRequest,
    LetterRequestNotFoundError,
    listAllLetterRequests,
    listEmployeeLetterRequests,
    updateLetterRequestStatus,
} from "@/lib/services/letterRequestService";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const letterRequestCreateSchema = z.object({
    type: z.enum(LETTER_TYPES, { message: "Jenis surat tidak valid." }),
    purpose: z
        .string()
        .trim()
        .min(
            LETTER_PURPOSE_MIN_LENGTH,
            `Keperluan surat minimal ${LETTER_PURPOSE_MIN_LENGTH} karakter.`,
        )
        .max(
            LETTER_PURPOSE_MAX_LENGTH,
            `Keperluan surat maksimal ${LETTER_PURPOSE_MAX_LENGTH} karakter.`,
        ),
});

const letterRequestUpdateSchema = z.object({
    id: z.string().trim().min(1, "ID permintaan surat wajib diisi."),
    status: z.enum(["PROCESSING", "READY", "REJECTED"], { message: "Status tidak valid." }),
    notes: z
        .string()
        .max(LETTER_NOTES_MAX_LENGTH, `Catatan maksimal ${LETTER_NOTES_MAX_LENGTH} karakter.`)
        .nullable()
        .optional(),
});

export type LetterRequestCreateBody = z.infer<typeof letterRequestCreateSchema>;

function isHrSession(session: { role?: string; permissions?: string[] }): boolean {
    return (
        session.role === "hr"
        || Boolean(session.permissions?.includes(PERMISSIONS.HR_MANAGE))
    );
}

function hasEmployeeSelfAccess(session: {
    employeeId?: string | null;
    permissions?: string[];
}): boolean {
    return (
        Boolean(session.employeeId)
        && (session.permissions === undefined
            || session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF))
    );
}

export async function GET() {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    try {
        if (isHrSession(session)) {
            const rows = await listAllLetterRequests();
            return NextResponse.json(rows, { headers: NO_STORE_HEADERS });
        }

        if (!hasEmployeeSelfAccess(session) || !session.employeeId) {
            return forbiddenResponse();
        }

        const rows = await listEmployeeLetterRequests(session.employeeId);
        return NextResponse.json(rows, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("LetterRequestGET", err);
    }
}

export async function POST(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!hasEmployeeSelfAccess(session) || !session.employeeId) {
        return forbiddenResponse();
    }

    try {
        const result = await validateBody(request, letterRequestCreateSchema);
        if ("error" in result) return result.error;

        const created = await createLetterRequest(session.employeeId, result.data);
        logger.info("LetterRequest created", {
            id: created.id,
            by: session.employeeId,
            type: created.type,
        });
        return NextResponse.json(created, { status: 201, headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("LetterRequestPOST", err);
    }
}

export async function PATCH(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();
    if (!isHrSession(session)) return forbiddenResponse();

    try {
        const result = await validateBody(request, letterRequestUpdateSchema);
        if ("error" in result) return result.error;

        const { id, status, notes } = result.data;
        const updated = await updateLetterRequestStatus(id, { status, notes });

        logger.info("LetterRequest updated", { id, status, by: session.username });
        return NextResponse.json(updated, { headers: NO_STORE_HEADERS });
    } catch (err) {
        if (err instanceof LetterRequestNotFoundError) {
            return NextResponse.json(
                { error: err.message },
                { status: err.statusCode, headers: NO_STORE_HEADERS },
            );
        }
        return serverErrorResponse("LetterRequestPATCH", err);
    }
}
