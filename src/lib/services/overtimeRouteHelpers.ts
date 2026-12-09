import { NextResponse } from "next/server";
import { serverErrorResponse } from "@/lib/middleware/apiGuard";
import { formatWIBDateTime, toUTCDateKey } from "@/lib/timezone";

export const OVERTIME_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const KNOWN_OVERTIME_ERROR_NAMES = new Set([
    "OvertimeValidationError",
    "OvertimeForbiddenError",
    "OvertimeConflictError",
]);

/**
 * Mapper standar error domain lembur -> HTTP status + `{ error, code? }`
 * Dipakai bersama oleh `/api/overtime` dan `/api/employee/overtime-approvals`.
 */
export function mapOvertimeRouteError(scope: string, err: unknown): NextResponse {
    if (err instanceof Error && KNOWN_OVERTIME_ERROR_NAMES.has(err.name)) {
        const status = "statusCode" in err && typeof err.statusCode === "number" ? err.statusCode : 400;
        const code = "code" in err && typeof err.code === "string" ? err.code : undefined;
        return NextResponse.json(code ? { error: err.message, code } : { error: err.message }, { status });
    }
    return serverErrorResponse(scope, err);
}

/**
 * Format tanggal lembur ringkas dalam WIB untuk notifikasi & log (mis. "9 Des 2026").
 */
export function formatOvertimeDateShort(dateStr: string): string {
    const key = dateStr.slice(0, 10);
    try {
        return formatWIBDateTime(toUTCDateKey(key), {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    } catch {
        return key;
    }
}
