import { NextRequest, NextResponse } from "next/server";
import {
    forbiddenResponse,
    requireAuth,
    serverErrorResponse,
    unauthorizedResponse,
} from "@/lib/middleware/apiGuard";
import { canManageHr, PERMISSIONS } from "@/lib/permissions";
import {
    CALENDAR_MAX_YEAR,
    CALENDAR_MIN_YEAR,
    isCalendarDbEventSource,
    isCalendarScope,
    type CalendarDbEventSource,
    type CalendarScope,
} from "@/lib/calendar/types";
import { getCompanyCalendarEvents } from "@/lib/services/companyCalendarService";
import { toWIBDateString } from "@/lib/timezone";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;
const MAX_SOURCE_TOKENS = 10;

/**
 * GET /api/calendar/events?year=YYYY&month=MM&scope=employee|hr&sources=news,leave
 *
 * Endpoint tunggal Kalender Global berbasis provider registry.
 * Otorisasi ditegakkan ketat di server per `scope`:
 * - `scope=employee`: wajib memiliki `employeeId` & `PERMISSIONS.EMPLOYEE_SELF`.
 * - `scope=hr`: wajib `canManageHr(session) || session.role === "hr"`.
 */
export async function GET(request: NextRequest) {
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    const searchParams = request.nextUrl?.searchParams ?? new URL(request.url).searchParams;
    const rawScope = searchParams.get("scope")?.trim() ?? "";
    const isHr = canManageHr(session) || session.role === "hr";

    let scope: CalendarScope;
    if (!rawScope) {
        scope = isHr && !session.employeeId ? "hr" : "employee";
    } else if (isCalendarScope(rawScope)) {
        scope = rawScope;
    } else {
        return NextResponse.json(
            { error: "Parameter scope kalender tidak valid." },
            { status: 400, headers: NO_STORE_HEADERS },
        );
    }

    if (scope === "hr" && !isHr) {
        return forbiddenResponse();
    }
    if (
        scope === "employee"
        && (!session.employeeId || !session.permissions.includes(PERMISSIONS.EMPLOYEE_SELF))
    ) {
        return forbiddenResponse();
    }

    try {
        const serverWibDate = toWIBDateString();
        const [defaultYear, defaultMonth] = serverWibDate.split("-").map(Number);

        const rawYear = searchParams.get("year");
        const rawMonth = searchParams.get("month");

        const year = rawYear === null || rawYear === "" ? defaultYear : Number(rawYear);
        if (!Number.isInteger(year) || year < CALENDAR_MIN_YEAR || year > CALENDAR_MAX_YEAR) {
            return NextResponse.json(
                {
                    error: `Tahun harus berupa angka antara ${CALENDAR_MIN_YEAR} dan ${CALENDAR_MAX_YEAR}.`,
                },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        const month = rawMonth === null || rawMonth === "" ? defaultMonth : Number(rawMonth);
        if (!Number.isInteger(month) || month < 1 || month > 12) {
            return NextResponse.json(
                { error: "Bulan harus berupa angka antara 1 sampai 12." },
                { status: 400, headers: NO_STORE_HEADERS },
            );
        }

        const rawSources = searchParams.get("sources")?.trim() ?? "";
        let requestedSources: CalendarDbEventSource[] | undefined;
        if (rawSources) {
            const tokens = rawSources
                .split(",")
                .map((token) => token.trim())
                .filter(Boolean);
            if (tokens.length > MAX_SOURCE_TOKENS) {
                return NextResponse.json(
                    { error: "Terlalu banyak filter sumber kalender." },
                    { status: 400, headers: NO_STORE_HEADERS },
                );
            }
            const validated: CalendarDbEventSource[] = [];
            for (const token of tokens) {
                if (!isCalendarDbEventSource(token)) {
                    return NextResponse.json(
                        { error: `Sumber kalender tidak dikenal: ${token}.` },
                        { status: 400, headers: NO_STORE_HEADERS },
                    );
                }
                if (!validated.includes(token)) validated.push(token);
            }
            requestedSources = validated;
        }

        const result = await getCompanyCalendarEvents({
            year,
            month,
            scope,
            viewerUserId: session.userId,
            viewerEmployeeId: session.employeeId ?? null,
            isHr,
            requestedSources,
        });

        return NextResponse.json(result, { headers: NO_STORE_HEADERS });
    } catch (err) {
        return serverErrorResponse("CalendarEventsGET", err);
    }
}
