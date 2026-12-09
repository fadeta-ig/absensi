import logger from "@/lib/logger";
import { toWIBDateString } from "@/lib/timezone";
import { getMonthBounds } from "@/lib/calendar/monthGrid";
import { birthdayCalendarProvider } from "@/lib/calendar/providers/birthdayCalendarProvider";
import { leaveCalendarProvider } from "@/lib/calendar/providers/leaveCalendarProvider";
import { newsCalendarProvider } from "@/lib/calendar/providers/newsCalendarProvider";
import {
    CALENDAR_SOURCE_ORDER,
    type CalendarDbEventSource,
    type CalendarEvent,
    type CalendarEventProvider,
    type CalendarEventsResponse,
    type CalendarProviderContext,
    type CalendarScope,
} from "@/lib/calendar/types";

/**
 * Registry tunggal seluruh provider Kalender Global berbasis database.
 *
 * Cara mendaftarkan sumber agenda dari modul baru (future dev):
 * 1. Implementasikan `CalendarEventProvider` di `src/lib/calendar/providers/<modul>CalendarProvider.ts`.
 * 2. Tambahkan ke array `CALENDAR_PROVIDERS` di bawah ini.
 * 3. Seluruh komponen kalender (`CompanyCalendarCompact` & `CompanyCalendarFull`) yang
 *    masuk ke `allowedScopes` akan otomatis menampilkan agenda modul tersebut.
 */
export const CALENDAR_PROVIDERS: readonly CalendarEventProvider[] = [
    newsCalendarProvider,
    birthdayCalendarProvider,
    leaveCalendarProvider,
];

export interface GetCompanyCalendarEventsInput {
    year: number;
    month: number;
    scope: CalendarScope;
    viewerUserId: string;
    viewerEmployeeId: string | null;
    isHr: boolean;
    requestedSources?: readonly CalendarDbEventSource[];
    providers?: readonly CalendarEventProvider[];
}

function compareCalendarEvents(a: CalendarEvent, b: CalendarEvent): number {
    const byDate = a.startDate.localeCompare(b.startDate);
    if (byDate !== 0) return byDate;

    const bySource = CALENDAR_SOURCE_ORDER[a.source] - CALENDAR_SOURCE_ORDER[b.source];
    if (bySource !== 0) return bySource;

    const aPinned = a.meta?.isPinned === true ? 0 : 1;
    const bPinned = b.meta?.isPinned === true ? 0 : 1;
    if (aPinned !== bPinned) return aPinned - bPinned;

    return a.title.localeCompare(b.title, "id-ID") || a.id.localeCompare(b.id);
}

/**
 * Orchestrator Kalender Global:
 * - Memilih provider yang diizinkan untuk `scope` aktif (server-side RBAC).
 * - Menjalankan seluruh provider secara paralel dengan `Promise.allSettled`
 *   sehingga kegagalan 1 modul tidak mematikan kalender modul lain.
 * - Mengembalikan kontrak `CalendarEventsResponse` yang terurut deterministik.
 */
export async function getCompanyCalendarEvents(
    input: GetCompanyCalendarEventsInput,
): Promise<CalendarEventsResponse> {
    const registry = input.providers ?? CALENDAR_PROVIDERS;
    const requestedSet =
        input.requestedSources && input.requestedSources.length > 0
            ? new Set<CalendarDbEventSource>(input.requestedSources)
            : null;

    const activeProviders = registry.filter((provider) => {
        if (!provider.allowedScopes.includes(input.scope)) return false;
        if (requestedSet && !requestedSet.has(provider.source)) return false;
        return true;
    });

    const { monthStartKey, monthEndKey } = getMonthBounds(input.year, input.month);
    const ctx: CalendarProviderContext = {
        year: input.year,
        month: input.month,
        monthStartKey,
        monthEndKey,
        scope: input.scope,
        viewerUserId: input.viewerUserId,
        viewerEmployeeId: input.viewerEmployeeId,
        isHr: input.isHr,
    };

    const settled = await Promise.allSettled(
        activeProviders.map((provider) => provider.fetchEvents(ctx)),
    );

    const events: CalendarEvent[] = [];
    const failedSources: CalendarDbEventSource[] = [];

    settled.forEach((outcome, index) => {
        const provider = activeProviders[index];
        if (outcome.status === "fulfilled") {
            events.push(...outcome.value);
            return;
        }
        failedSources.push(provider.source);
        logger.error("[CompanyCalendar] Provider kalender gagal dimuat", {
            source: provider.source,
            scope: input.scope,
            year: input.year,
            month: input.month,
            error: outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason),
        });
    });

    events.sort(compareCalendarEvents);

    return {
        year: input.year,
        month: input.month,
        scope: input.scope,
        serverWibDate: toWIBDateString(),
        sources: activeProviders.map((p) => p.source),
        failedSources,
        events,
    };
}
