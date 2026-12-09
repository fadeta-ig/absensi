"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useGlobalHolidays } from "@/hooks/useGlobalHolidays";
import { subscribeAuthChanged } from "@/lib/authEvents";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    getMonthBounds,
    getMonthDisplayName,
    getMonthKey,
    indexEventsByDate,
    parseDateParts,
    stepYearMonth,
} from "@/lib/calendar/monthGrid";
import type {
    CalendarDbEventSource,
    CalendarEvent,
    CalendarScope,
} from "@/lib/calendar/types";
import type { IndonesianHoliday } from "@/lib/services/holidayService";
import { addCalendarDays, isValidCalendarDate, toWIBDateString } from "@/lib/timezone";

interface CachedCalendarEntry {
    events: CalendarEvent[];
    failedSources: CalendarDbEventSource[];
    serverWibDate: string | null;
    refreshTag: string;
    fetchedAt: number;
}

const CALENDAR_CACHE_TTL_MS = 60_000;
const calendarMonthCache = new Map<string, CachedCalendarEntry>();

export function clearCompanyCalendarCache(): void {
    calendarMonthCache.clear();
}

let authCacheListenerBound = false;
function ensureAuthCacheIsolation(): void {
    if (authCacheListenerBound || typeof window === "undefined") return;
    authCacheListenerBound = true;
    // Pastikan pergantian akun / logout di tab atau perangkat bersama langsung menghapus cache kalender privat.
    subscribeAuthChanged(() => {
        calendarMonthCache.clear();
    });
}

function buildCacheKey(
    scope: CalendarScope,
    viewerKey: string,
    sourcesKey: string,
    year: number,
    month: number,
): string {
    return `${scope}:${viewerKey}:${sourcesKey}:${getMonthKey(year, month)}`;
}

function getFreshCache(cacheKey: string, refreshTag: string): CachedCalendarEntry | null {
    const entry = calendarMonthCache.get(cacheKey);
    if (!entry) return null;
    if (entry.refreshTag !== refreshTag || Date.now() - entry.fetchedAt > CALENDAR_CACHE_TTL_MS) {
        calendarMonthCache.delete(cacheKey);
        return null;
    }
    return entry;
}

export interface UseCompanyCalendarOptions {
    scope: CalendarScope;
    sources?: readonly CalendarDbEventSource[];
    /** Identitas sesi opsional (mis. userId) untuk partisi cache antar-akun di perangkat bersama. */
    viewerKey?: string | null;
    /** Tanggal WIB dari konteks server bila sudah dimiliki halaman induk. */
    serverWibDate?: string | null;
    /** Kunci opsional untuk memaksa refresh ketika halaman induk memperbarui data. */
    refreshKey?: string | number | null;
}

export interface UseCompanyCalendarResult {
    todayWib: string;
    tomorrowWib: string;
    viewYear: number;
    viewMonth: number;
    monthName: string;
    monthStartKey: string;
    monthEndKey: string;
    daysInMonth: number;
    firstWeekday: number;
    totalRows: number;
    isViewingCurrentMonth: boolean;
    events: CalendarEvent[];
    eventsByDate: Map<string, CalendarEvent[]>;
    holidaysByDate: Map<string, IndonesianHoliday[]>;
    failedSources: CalendarDbEventSource[];
    isLoadingEvents: boolean;
    isLoadingHolidays: boolean;
    eventsError: string;
    holidayError: string;
    stepMonth: (delta: -1 | 1) => void;
    jumpToday: () => void;
    retry: () => void;
}

/**
 * Hook tunggal Kalender Global WITS.
 * Dipakai bersama oleh `CompanyCalendarCompact` (mobile/widget) dan `CompanyCalendarFull` (desktop).
 * - Menggabungkan `/api/calendar/events` (per bulan, TTL 60 detik) + `useGlobalHolidays` (per tahun).
 * - Bebas `setState` sinkron di dalam `useEffect` (kompatibel penuh React 19).
 */
export function useCompanyCalendar({
    scope,
    sources,
    viewerKey,
    serverWibDate,
    refreshKey,
}: UseCompanyCalendarOptions): UseCompanyCalendarResult {
    useEffect(() => {
        ensureAuthCacheIsolation();
    }, []);

    const normalizedSources = useMemo(
        () => (sources && sources.length > 0 ? [...new Set(sources)].sort() : []),
        [sources],
    );
    const sourcesKey = normalizedSources.join(",");
    const normalizedViewerKey = viewerKey?.trim() || "session";

    const [fallbackServerDate, setFallbackServerDate] = useState<string | null>(null);
    const todayWib = useMemo(() => {
        if (serverWibDate && isValidCalendarDate(serverWibDate)) return serverWibDate;
        if (fallbackServerDate && isValidCalendarDate(fallbackServerDate)) return fallbackServerDate;
        return toWIBDateString();
    }, [serverWibDate, fallbackServerDate]);

    const todayParts = useMemo(() => parseDateParts(todayWib), [todayWib]);
    const tomorrowWib = useMemo(() => addCalendarDays(todayWib, 1), [todayWib]);

    // null berarti pengguna belum menavigasi manual -> selalu selaras dengan bulan WIB aktif.
    const [selectedPeriod, setSelectedPeriod] = useState<{ year: number; month: number } | null>(
        null,
    );
    const viewYear = selectedPeriod ? selectedPeriod.year : todayParts.year;
    const viewMonth = selectedPeriod ? selectedPeriod.month : todayParts.month;

    const bounds = useMemo(() => getMonthBounds(viewYear, viewMonth), [viewYear, viewMonth]);
    const cacheKey = buildCacheKey(scope, normalizedViewerKey, sourcesKey, viewYear, viewMonth);

    const [reloadToken, setReloadToken] = useState(0);
    const [fetchResult, setFetchResult] = useState<{
        requestKey: string;
        events: CalendarEvent[];
        failedSources: CalendarDbEventSource[];
        error: string;
    } | null>(null);

    const refreshTag = String(refreshKey ?? "");
    const requestKey = `${cacheKey}#${reloadToken}#${refreshTag}`;
    const cachedEntry = useMemo(() => {
        if (reloadToken > 0) return null;
        return getFreshCache(cacheKey, refreshTag);
    }, [cacheKey, reloadToken, refreshTag]);

    const hasResolvedCurrentRequest = fetchResult?.requestKey === requestKey;
    const needsFetch = !cachedEntry && !hasResolvedCurrentRequest;

    useEffect(() => {
        if (!needsFetch) return;

        const controller = new AbortController();
        const params = new URLSearchParams({
            year: String(viewYear),
            month: String(viewMonth),
            scope,
        });
        if (sourcesKey) {
            params.set("sources", sourcesKey);
        }

        void (async () => {
            try {
                const response = await fetch(`/api/calendar/events?${params.toString()}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (!response.ok) {
                    throw new Error(
                        await getResponseErrorMessage(response, "Kalender belum dapat dimuat."),
                    );
                }
                const payload: unknown = await response.json();
                const data =
                    payload && typeof payload === "object"
                        ? (payload as {
                              events?: unknown;
                              failedSources?: unknown;
                              serverWibDate?: unknown;
                          })
                        : null;

                const nextEvents = Array.isArray(data?.events)
                    ? (data.events as CalendarEvent[])
                    : [];
                const nextFailed = Array.isArray(data?.failedSources)
                    ? (data.failedSources as CalendarDbEventSource[])
                    : [];
                const nextServerDate =
                    typeof data?.serverWibDate === "string"
                    && isValidCalendarDate(data.serverWibDate)
                        ? data.serverWibDate
                        : null;

                if (controller.signal.aborted) return;

                calendarMonthCache.set(cacheKey, {
                    events: nextEvents,
                    failedSources: nextFailed,
                    serverWibDate: nextServerDate,
                    refreshTag,
                    fetchedAt: Date.now(),
                });

                if (nextServerDate && !serverWibDate) {
                    setFallbackServerDate(nextServerDate);
                }
                setFetchResult({
                    requestKey,
                    events: nextEvents,
                    failedSources: nextFailed,
                    error: "",
                });
            } catch (err) {
                if (controller.signal.aborted) return;
                reportClientError(
                    "useCompanyCalendar",
                    "Gagal memuat data Kalender Global",
                    err,
                    { scope, year: viewYear, month: viewMonth },
                );
                setFetchResult({
                    requestKey,
                    events: [],
                    failedSources: [],
                    error: err instanceof Error ? err.message : "Kalender belum dapat dimuat.",
                });
            }
        })();

        return () => controller.abort();
    }, [needsFetch, cacheKey, refreshTag, requestKey, scope, sourcesKey, viewYear, viewMonth, serverWibDate]);

    const {
        holidaysByDate,
        isLoading: isLoadingHolidays,
        error: holidayError,
    } = useGlobalHolidays(viewYear);

    const events = useMemo(() => {
        if (hasResolvedCurrentRequest && fetchResult) return fetchResult.events;
        if (cachedEntry) return cachedEntry.events;
        return [];
    }, [hasResolvedCurrentRequest, fetchResult, cachedEntry]);

    const failedSources = useMemo(() => {
        if (hasResolvedCurrentRequest && fetchResult) return fetchResult.failedSources;
        if (cachedEntry) return cachedEntry.failedSources;
        return [];
    }, [hasResolvedCurrentRequest, fetchResult, cachedEntry]);

    const eventsError = hasResolvedCurrentRequest && fetchResult ? fetchResult.error : "";
    const isLoadingEvents = needsFetch;

    const eventsByDate = useMemo(
        () => indexEventsByDate(events, bounds.monthStartKey, bounds.monthEndKey),
        [events, bounds.monthStartKey, bounds.monthEndKey],
    );

    const stepMonth = useCallback(
        (delta: -1 | 1) => {
            setSelectedPeriod(stepYearMonth(viewYear, viewMonth, delta));
            setReloadToken(0);
        },
        [viewYear, viewMonth],
    );

    const jumpToday = useCallback(() => {
        setSelectedPeriod({ year: todayParts.year, month: todayParts.month });
        setReloadToken(0);
    }, [todayParts.year, todayParts.month]);

    const retry = useCallback(() => {
        calendarMonthCache.delete(cacheKey);
        setReloadToken((token) => token + 1);
    }, [cacheKey]);

    const isViewingCurrentMonth =
        viewYear === todayParts.year && viewMonth === todayParts.month;

    return {
        todayWib,
        tomorrowWib,
        viewYear,
        viewMonth,
        monthName: getMonthDisplayName(viewMonth),
        monthStartKey: bounds.monthStartKey,
        monthEndKey: bounds.monthEndKey,
        daysInMonth: bounds.daysInMonth,
        firstWeekday: bounds.firstWeekday,
        totalRows: bounds.totalRows,
        isViewingCurrentMonth,
        events,
        eventsByDate,
        holidaysByDate,
        failedSources,
        isLoadingEvents,
        isLoadingHolidays,
        eventsError,
        holidayError,
        stepMonth,
        jumpToday,
        retry,
    };
}
