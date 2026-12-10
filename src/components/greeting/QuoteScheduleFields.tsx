"use client";

import { CalendarDays, Clock } from "lucide-react";
import {
    GREETING_QUOTE_SLOTS,
    endOfMonthDateString,
    formatGreetingWindow,
    isValidWibDateString,
    shiftDateString,
    type GreetingQuoteSlotValue,
} from "@/lib/greeting";
import { formatWIBDateTime, wibDateTimeToDate } from "@/lib/timezone";

export type QuoteTimeMode = "PRESET" | "CUSTOM";
export type QuoteDateMode = "FOREVER" | "SINGLE" | "RANGE";

export interface QuoteScheduleDraft {
    timeMode: QuoteTimeMode;
    slot: GreetingQuoteSlotValue;
    startTime: string;
    endTime: string;
    dateMode: QuoteDateMode;
    displayStartDate: string;
    displayEndDate: string;
}

interface QuoteScheduleFieldsProps {
    draft: QuoteScheduleDraft;
    todayWib: string;
    onChange: (patch: Partial<QuoteScheduleDraft>) => void;
    hideDateRange?: boolean;
    idPrefix?: string;
}

export function formatShortWibDate(wibDate: string): string {
    if (!isValidWibDateString(wibDate)) return wibDate;
    return formatWIBDateTime(wibDateTimeToDate(wibDate, "00:00:00"), {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

export function formatCompactWibDate(wibDate: string): string {
    if (!isValidWibDateString(wibDate)) return wibDate;
    return formatWIBDateTime(wibDateTimeToDate(wibDate, "00:00:00"), {
        day: "numeric",
        month: "short",
    });
}

export function formatQuoteDateRangeLabel(
    start: string | null | undefined,
    end: string | null | undefined
): string {
    if (!start && !end) return "Selamanya";
    if (start && end) {
        if (start === end) return formatShortWibDate(start);
        return `${formatCompactWibDate(start)} – ${formatShortWibDate(end)}`;
    }
    if (start) return `Mulai ${formatShortWibDate(start)}`;
    return `Sampai ${formatShortWibDate(end!)}`;
}

export function normalizeScheduleDraftToPayload(draft: QuoteScheduleDraft): {
    slot: GreetingQuoteSlotValue;
    startTime: string | null;
    endTime: string | null;
    displayStartDate: string | null;
    displayEndDate: string | null;
} {
    const isCustomTime = draft.timeMode === "CUSTOM";
    const startTime = isCustomTime ? draft.startTime.trim() || null : null;
    const endTime = isCustomTime ? draft.endTime.trim() || null : null;
    const slot: GreetingQuoteSlotValue = isCustomTime ? "ALL" : draft.slot;

    if (draft.dateMode === "FOREVER") {
        return {
            slot,
            startTime,
            endTime,
            displayStartDate: null,
            displayEndDate: null,
        };
    }
    if (draft.dateMode === "SINGLE") {
        const d = draft.displayStartDate.trim() || null;
        return {
            slot,
            startTime,
            endTime,
            displayStartDate: d,
            displayEndDate: d,
        };
    }
    return {
        slot,
        startTime,
        endTime,
        displayStartDate: draft.displayStartDate.trim() || null,
        displayEndDate: draft.displayEndDate.trim() || null,
    };
}

export function validateScheduleDraft(
    draft: QuoteScheduleDraft,
    options: { requireDate?: boolean; skipDateCheck?: boolean } = {}
): string | null {
    if (draft.timeMode === "CUSTOM") {
        if (!draft.startTime || !draft.endTime) {
            return "Jam mulai dan jam selesai wajib diisi untuk mode Jam Custom.";
        }
        if (draft.startTime === draft.endTime) {
            return "Jam mulai dan jam selesai tidak boleh sama.";
        }
    }
    if (!options.skipDateCheck) {
        if (draft.dateMode === "SINGLE" && !draft.displayStartDate) {
            return "Pilih tanggal tayang terlebih dahulu.";
        }
        if (draft.dateMode === "RANGE") {
            const requireDate = options.requireDate ?? true;
            if (requireDate && !draft.displayStartDate && !draft.displayEndDate) {
                return "Isi minimal tanggal mulai atau tanggal selesai tayang.";
            }
            if (
                draft.displayStartDate &&
                draft.displayEndDate &&
                draft.displayStartDate > draft.displayEndDate
            ) {
                return "Tanggal selesai tayang harus sama atau setelah tanggal mulai.";
            }
        }
    }
    return null;
}

export default function QuoteScheduleFields({
    draft,
    todayWib,
    onChange,
    hideDateRange = false,
    idPrefix = "quote-sched",
}: QuoteScheduleFieldsProps) {
    const tomorrowWib = shiftDateString(todayWib, 1);
    const threeDaysEnd = shiftDateString(todayWib, 2);
    const sevenDaysEnd = shiftDateString(todayWib, 6);
    const monthEnd = endOfMonthDateString(todayWib);

    const timeError =
        draft.timeMode === "CUSTOM" && draft.startTime && draft.endTime && draft.startTime === draft.endTime
            ? "Jam mulai dan jam selesai tidak boleh sama."
            : null;
    const dateError =
        !hideDateRange &&
        draft.dateMode === "RANGE" &&
        draft.displayStartDate &&
        draft.displayEndDate &&
        draft.displayStartDate > draft.displayEndDate
            ? "Tanggal selesai tayang harus sama atau setelah tanggal mulai."
            : null;

    return (
        <div className="space-y-4">
            {/* ── Waktu Tampil (Preset Slot atau Jam Custom) ──────────── */}
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <span className="form-label !mb-0 inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-[var(--primary)]" />
                        Waktu Tampil (WIB)
                    </span>
                    {draft.timeMode === "CUSTOM" && draft.startTime && draft.endTime && !timeError && (
                        <span className="text-[11px] font-semibold text-[var(--primary)]">
                            {formatGreetingWindow(draft.startTime, draft.endTime)}
                        </span>
                    )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                    {GREETING_QUOTE_SLOTS.map((slot) => {
                        const active = draft.timeMode === "PRESET" && draft.slot === slot.value;
                        return (
                            <button
                                key={slot.value}
                                type="button"
                                onClick={() => onChange({ timeMode: "PRESET", slot: slot.value })}
                                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                    active
                                        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                                }`}
                            >
                                {slot.shortLabel}
                            </button>
                        );
                    })}
                    <button
                        type="button"
                        onClick={() =>
                            onChange({
                                timeMode: "CUSTOM",
                                startTime: draft.startTime || "07:00",
                                endTime: draft.endTime || "11:00",
                            })
                        }
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                            draft.timeMode === "CUSTOM"
                                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
                        }`}
                    >
                        Jam Custom
                    </button>
                </div>

                {draft.timeMode === "PRESET" ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                        {
                            GREETING_QUOTE_SLOTS.find((s) => s.value === draft.slot)?.label ??
                            "Semua Waktu (00.00–23.59 WIB)"
                        }
                    </p>
                ) : (
                    <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)] p-3">
                        <div className="grid grid-cols-2 gap-3">
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor={`${idPrefix}-start-time`}>
                                    Jam mulai
                                </label>
                                <input
                                    id={`${idPrefix}-start-time`}
                                    type="time"
                                    value={draft.startTime}
                                    onChange={(e) => onChange({ startTime: e.target.value })}
                                    className="form-input"
                                />
                            </div>
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor={`${idPrefix}-end-time`}>
                                    Jam selesai
                                </label>
                                <input
                                    id={`${idPrefix}-end-time`}
                                    type="time"
                                    value={draft.endTime}
                                    onChange={(e) => onChange({ endTime: e.target.value })}
                                    className="form-input"
                                />
                            </div>
                        </div>
                        {timeError ? (
                            <p className="text-[11px] font-medium text-[var(--destructive-text)]">
                                {timeError}
                            </p>
                        ) : (
                            <p className="text-[10px] text-[var(--text-muted)]">
                                Jam selesai lebih kecil dari jam mulai berarti lintas hari, mis. 22.00–02.00 WIB.
                            </p>
                        )}
                    </div>
                )}
            </div>

            {/* ── Periode Tanggal Tayang ──────────────────────────────── */}
            {!hideDateRange && (
                <div className="space-y-2">
                    <span className="form-label !mb-0 inline-flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 text-[var(--primary)]" />
                        Periode Tanggal Tayang
                    </span>

                    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--secondary)] p-1">
                        {(
                            [
                                { value: "FOREVER", label: "Selamanya" },
                                { value: "SINGLE", label: "1 Hari" },
                                { value: "RANGE", label: "Rentang Tanggal" },
                            ] as const
                        ).map((opt) => {
                            const active = draft.dateMode === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                        if (opt.value === "FOREVER") {
                                            onChange({
                                                dateMode: "FOREVER",
                                                displayStartDate: "",
                                                displayEndDate: "",
                                            });
                                        } else if (opt.value === "SINGLE") {
                                            const d = draft.displayStartDate || todayWib;
                                            onChange({
                                                dateMode: "SINGLE",
                                                displayStartDate: d,
                                                displayEndDate: d,
                                            });
                                        } else {
                                            const s = draft.displayStartDate || todayWib;
                                            const e =
                                                draft.displayEndDate && draft.displayEndDate >= s
                                                    ? draft.displayEndDate
                                                    : shiftDateString(s, 2);
                                            onChange({
                                                dateMode: "RANGE",
                                                displayStartDate: s,
                                                displayEndDate: e,
                                            });
                                        }
                                    }}
                                    className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-all ${
                                        active
                                            ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Chip cepat durasi */}
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Cepat:
                        </span>
                        {(
                            [
                                {
                                    key: "today",
                                    label: "Hari ini",
                                    active:
                                        draft.dateMode === "SINGLE" &&
                                        draft.displayStartDate === todayWib,
                                    apply: {
                                        dateMode: "SINGLE" as const,
                                        displayStartDate: todayWib,
                                        displayEndDate: todayWib,
                                    },
                                },
                                {
                                    key: "tomorrow",
                                    label: "Besok",
                                    active:
                                        draft.dateMode === "SINGLE" &&
                                        draft.displayStartDate === tomorrowWib,
                                    apply: {
                                        dateMode: "SINGLE" as const,
                                        displayStartDate: tomorrowWib,
                                        displayEndDate: tomorrowWib,
                                    },
                                },
                                {
                                    key: "3d",
                                    label: "3 Hari",
                                    active:
                                        draft.dateMode === "RANGE" &&
                                        draft.displayStartDate === todayWib &&
                                        draft.displayEndDate === threeDaysEnd,
                                    apply: {
                                        dateMode: "RANGE" as const,
                                        displayStartDate: todayWib,
                                        displayEndDate: threeDaysEnd,
                                    },
                                },
                                {
                                    key: "7d",
                                    label: "7 Hari",
                                    active:
                                        draft.dateMode === "RANGE" &&
                                        draft.displayStartDate === todayWib &&
                                        draft.displayEndDate === sevenDaysEnd,
                                    apply: {
                                        dateMode: "RANGE" as const,
                                        displayStartDate: todayWib,
                                        displayEndDate: sevenDaysEnd,
                                    },
                                },
                                {
                                    key: "eom",
                                    label: "Sampai Akhir Bulan",
                                    active:
                                        draft.dateMode === "RANGE" &&
                                        draft.displayStartDate === todayWib &&
                                        draft.displayEndDate === monthEnd,
                                    apply: {
                                        dateMode: "RANGE" as const,
                                        displayStartDate: todayWib,
                                        displayEndDate: monthEnd,
                                    },
                                },
                            ] as const
                        ).map((chip) => (
                            <button
                                key={chip.key}
                                type="button"
                                onClick={() => onChange(chip.apply)}
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                                    chip.active
                                        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)] font-semibold"
                                        : "border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                                }`}
                            >
                                {chip.label}
                            </button>
                        ))}
                    </div>

                    {draft.dateMode === "FOREVER" && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                            Tampil terus tanpa batas tanggal sampai diubah atau disembunyikan. Quote bertanggal spesifik tetap diprioritaskan di atas quote selamanya.
                        </p>
                    )}

                    {draft.dateMode === "SINGLE" && (
                        <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)] p-3">
                            <div className="form-group !mb-0">
                                <label className="form-label" htmlFor={`${idPrefix}-single-date`}>
                                    Tanggal tayang
                                </label>
                                <input
                                    id={`${idPrefix}-single-date`}
                                    type="date"
                                    value={draft.displayStartDate}
                                    onChange={(e) =>
                                        onChange({
                                            displayStartDate: e.target.value,
                                            displayEndDate: e.target.value,
                                        })
                                    }
                                    className="form-input"
                                />
                            </div>
                        </div>
                    )}

                    {draft.dateMode === "RANGE" && (
                        <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)] p-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="form-group !mb-0">
                                    <label className="form-label" htmlFor={`${idPrefix}-start-date`}>
                                        Mulai tanggal
                                    </label>
                                    <input
                                        id={`${idPrefix}-start-date`}
                                        type="date"
                                        value={draft.displayStartDate}
                                        onChange={(e) => onChange({ displayStartDate: e.target.value })}
                                        className="form-input"
                                    />
                                </div>
                                <div className="form-group !mb-0">
                                    <label className="form-label" htmlFor={`${idPrefix}-end-date`}>
                                        Sampai tanggal
                                    </label>
                                    <input
                                        id={`${idPrefix}-end-date`}
                                        type="date"
                                        min={draft.displayStartDate || undefined}
                                        value={draft.displayEndDate}
                                        onChange={(e) => onChange({ displayEndDate: e.target.value })}
                                        className="form-input"
                                    />
                                </div>
                            </div>
                            {dateError ? (
                                <p className="text-[11px] font-medium text-[var(--destructive-text)]">
                                    {dateError}
                                </p>
                            ) : (
                                <p className="text-[10px] text-[var(--text-muted)]">
                                    Setelah tanggal selesai terlewati, quote otomatis berhenti tayang dan beranda beralih ke Aturan Sapaan atau bawaan.
                                </p>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
