import { NextResponse } from "next/server";
import { serverErrorResponse } from "@/lib/middleware/apiGuard";

export const LEAVE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const KNOWN_LEAVE_ERROR_NAMES = new Set([
    "LeaveAttachmentError",
    "LeaveQuotaError",
    "LeaveValidationError",
    "LeaveConflictError",
    "LeaveForbiddenError",
    "LeaveDateRangeError",
    "ShiftAssignmentError",
]);

/**
 * Mapper standar error domain cuti -> HTTP status + `{ error, code? }`
 * Dipakai bersama oleh `/api/leave` dan `/api/employee/leave-approvals`.
 */
export function mapLeaveRouteError(scope: string, err: unknown): NextResponse {
    if (err instanceof Error && KNOWN_LEAVE_ERROR_NAMES.has(err.name)) {
        const status = "statusCode" in err && typeof err.statusCode === "number" ? err.statusCode : 400;
        const code = "code" in err && typeof err.code === "string" ? err.code : undefined;
        return NextResponse.json(code ? { error: err.message, code } : { error: err.message }, { status });
    }
    if (err instanceof Error && err.message.includes("Sisa cuti")) {
        return NextResponse.json({ error: err.message, code: "INSUFFICIENT_LEAVE_QUOTA" }, { status: 400 });
    }
    return serverErrorResponse(scope, err);
}

export function formatLeavePeriodShort(startDate: string, endDate: string): string {
    const s = startDate.slice(0, 10);
    const e = endDate.slice(0, 10);
    return s === e ? s : `${s} s/d ${e}`;
}
