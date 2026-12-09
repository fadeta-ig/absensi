/**
 * Kontrak inti Kalender Global WITS (SSOT lintas server & client).
 *
 * File ini sengaja murni TypeScript (tanpa impor React, DOM, atau Prisma) agar
 * aman dipakai bersama oleh:
 * - Provider kalender di server (`src/lib/calendar/providers/*`)
 * - Orchestrator & route handler (`src/lib/services/companyCalendarService.ts`, `/api/calendar/events`)
 * - Hook & komponen UI (`useCompanyCalendar`, `CompanyCalendarCompact`, `CompanyCalendarFull`)
 *
 * Untuk mendaftarkan sumber agenda dari modul baru:
 * 1. Tambahkan nama sumber pada `CALENDAR_EVENT_SOURCES` dan labelnya di `CALENDAR_SOURCE_LABELS`.
 * 2. Buat file provider yang mengimplementasikan `CalendarEventProvider` di `src/lib/calendar/providers/`.
 * 3. Daftarkan provider di `CALENDAR_PROVIDERS` pada `src/lib/services/companyCalendarService.ts`.
 */

export const CALENDAR_MIN_YEAR = 1995;
export const CALENDAR_MAX_YEAR = 2100;

export const CALENDAR_SCOPES = ["employee", "hr"] as const;
export type CalendarScope = (typeof CALENDAR_SCOPES)[number];

/**
 * Daftar seluruh sumber agenda yang dikenali oleh Kalender Global.
 * `holiday` disediakan melalui `useGlobalHolidays` (cache tahunan),
 * sedangkan sumber berbasis database dilayani oleh provider di server.
 */
export const CALENDAR_EVENT_SOURCES = ["holiday", "news", "leave", "birthday"] as const;
export type CalendarEventSource = (typeof CALENDAR_EVENT_SOURCES)[number];

export const CALENDAR_DB_SOURCES = ["news", "leave", "birthday"] as const;
export type CalendarDbEventSource = (typeof CALENDAR_DB_SOURCES)[number];

export type CalendarEventTone =
    | "danger"
    | "primary"
    | "info"
    | "warning"
    | "success"
    | "neutral";

/** Representasi seragam 1 item agenda di Kalender Global WITS. */
export interface CalendarEvent {
    id: string;
    source: CalendarEventSource;
    title: string;
    startDate: string; // YYYY-MM-DD (WIB)
    endDate: string; // YYYY-MM-DD (WIB)
    tone: CalendarEventTone;
    /** Label ringkas opsional, misal "(CUTI)", "Pending", "Khusus Anda", atau "Acara". */
    badge?: string;
    /** Subjudul singkat opsional, misal kategori berita atau jenis cuti (khusus scope berizin). */
    subtitle?: string;
    /** Tautan internal opsional ketika item diklik, misal "/employee/news?id=...". */
    href?: string;
    /** Metadata ringan non-PII yang mungkin dibutuhkan varian UI tertentu. */
    meta?: Record<string, string | number | boolean | null>;
}

export interface CalendarEventsResponse {
    year: number;
    month: number;
    scope: CalendarScope;
    serverWibDate: string;
    sources: CalendarDbEventSource[];
    failedSources: CalendarDbEventSource[];
    events: CalendarEvent[];
}

export interface CalendarProviderContext {
    year: number;
    month: number;
    monthStartKey: string; // YYYY-MM-DD (WIB)
    monthEndKey: string; // YYYY-MM-DD (WIB)
    scope: CalendarScope;
    viewerUserId: string;
    viewerEmployeeId: string | null;
    isHr: boolean;
}

/**
 * Kontrak plug-in provider untuk modul apa pun yang ingin muncul di Kalender Global.
 * Setiap provider bertanggung jawab menegakkan batas privasi sesuai `ctx.scope`.
 */
export interface CalendarEventProvider {
    readonly source: CalendarDbEventSource;
    readonly allowedScopes: readonly CalendarScope[];
    readonly fetchEvents: (ctx: CalendarProviderContext) => Promise<CalendarEvent[]>;
}

export const CALENDAR_SOURCE_LABELS: Record<CalendarEventSource, string> = {
    holiday: "Libur",
    news: "Agenda",
    leave: "Cuti",
    birthday: "Ulang Tahun",
};

export const CALENDAR_SOURCE_FULL_LABELS: Record<CalendarEventSource, string> = {
    holiday: "Libur Nasional / Cuti Bersama",
    news: "Agenda WITS News",
    leave: "Cuti Karyawan",
    birthday: "Ulang Tahun",
};

export const CALENDAR_SOURCE_ORDER: Record<CalendarEventSource, number> = {
    holiday: 0,
    news: 1,
    birthday: 2,
    leave: 3,
};

const SCOPE_SET = new Set<string>(CALENDAR_SCOPES);
const DB_SOURCE_SET = new Set<string>(CALENDAR_DB_SOURCES);

export function isCalendarScope(value: string | null | undefined): value is CalendarScope {
    return typeof value === "string" && SCOPE_SET.has(value);
}

export function isCalendarDbEventSource(
    value: string | null | undefined,
): value is CalendarDbEventSource {
    return typeof value === "string" && DB_SOURCE_SET.has(value);
}
