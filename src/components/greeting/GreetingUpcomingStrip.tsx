"use client";

import { useState } from "react";
import { CalendarRange, ChevronDown, ChevronUp, Clock, Sparkles } from "lucide-react";
import {
    GREETING_DAYS,
    formatGreetingQuoteTimeLabel,
    type EmployeeGreetingQuoteView,
    type GreetingUpcomingDayPreview,
    type GreetingUpcomingQuoteItem,
} from "@/lib/greeting";
import { formatCompactWibDate } from "@/components/greeting/QuoteScheduleFields";

interface GreetingUpcomingStripProps {
    preview: GreetingUpcomingDayPreview[];
    todayWib: string;
    onSelectQuote: (item: EmployeeGreetingQuoteView) => void;
}

function toQuoteViewFromPreview(item: GreetingUpcomingQuoteItem): EmployeeGreetingQuoteView {
    return {
        id: item.id,
        employeeId: item.employeeId,
        submitterName: item.submitterName,
        departmentName: item.departmentName,
        shiftDate: item.shiftDate,
        greeting: item.greeting,
        quote: item.quote,
        authorName: item.authorName,
        slot: item.slot,
        startTime: item.startTime,
        endTime: item.endTime,
        displayStartDate: item.displayStartDate,
        displayEndDate: item.displayEndDate,
        status: item.status,
        scheduleState: item.scheduleState,
        reviewedAt: item.reviewedAt,
        createdAt: item.createdAt,
    };
}

export default function GreetingUpcomingStrip({
    preview,
    todayWib,
    onSelectQuote,
}: GreetingUpcomingStripProps) {
    const [expanded, setExpanded] = useState(true);

    if (preview.length === 0) return null;

    const filledDays = preview.filter((day) => day.quotes.length > 0).length;

    return (
        <section className="card p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)] shrink-0">
                        <CalendarRange className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                        <h2 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] leading-tight">
                            Jadwal Tayang 7 Hari Ke Depan
                        </h2>
                        <p className="text-[11px] text-[var(--text-muted)]">
                            {filledDays} dari {preview.length} hari terisi Quotes Karyawan. Klik quote untuk langsung mengubah jadwalnya.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    aria-expanded={expanded}
                    className="btn btn-secondary btn-sm text-xs"
                >
                    {expanded ? (
                        <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Lipat
                        </>
                    ) : (
                        <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Lihat Peta
                        </>
                    )}
                </button>
            </div>

            {expanded && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
                    {preview.map((day, idx) => {
                        const isToday = day.date === todayWib;
                        const dayMeta = GREETING_DAYS.find((d) => d.value === day.dayOfWeek);
                        const dayLabel = isToday
                            ? "Hari ini"
                            : idx === 1
                                ? "Besok"
                                : dayMeta?.short ?? "";
                        const visibleQuotes = day.quotes.slice(0, 2);
                        const hiddenCount = Math.max(0, day.quotes.length - visibleQuotes.length);

                        return (
                            <div
                                key={day.date}
                                className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 ${
                                    isToday
                                        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_6%,var(--card))]"
                                        : "border-[var(--border)] bg-[var(--card)]"
                                }`}
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span
                                        className={`text-[11px] font-bold truncate ${
                                            isToday
                                                ? "text-[var(--primary)]"
                                                : "text-[var(--text-primary)]"
                                        }`}
                                    >
                                        {dayLabel}
                                    </span>
                                    <span className="text-[10px] font-medium text-[var(--text-muted)] shrink-0 tabular-nums">
                                        {formatCompactWibDate(day.date)}
                                    </span>
                                </div>

                                {visibleQuotes.length === 0 ? (
                                    <div className="flex-1 flex items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--secondary)]/40 px-2 py-2.5 text-center">
                                        <span className="text-[10px] font-medium text-[var(--text-muted)] leading-snug">
                                            {day.hasActiveRule ? "Aturan Sapaan" : "Sapaan Bawaan"}
                                        </span>
                                    </div>
                                ) : (
                                    <div className="flex-1 space-y-1.5">
                                        {visibleQuotes.map((q) => (
                                            <button
                                                key={`${day.date}-${q.id}`}
                                                type="button"
                                                onClick={() => onSelectQuote(toQuoteViewFromPreview(q))}
                                                title={`Klik untuk atur jadwal quote ${q.authorName || q.submitterName}`}
                                                className="w-full text-left rounded-lg border border-[var(--border)] bg-[var(--secondary)]/65 hover:border-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary)_8%,var(--card))] p-1.5 transition-colors space-y-0.5"
                                            >
                                                <div className="flex items-center justify-between gap-1">
                                                    <span className="text-[10px] font-bold text-[var(--text-primary)] truncate">
                                                        {q.authorName || q.submitterName}
                                                    </span>
                                                    {q.isBoundedDate && (
                                                        <Sparkles
                                                            className="h-2.5 w-2.5 text-[var(--primary)] shrink-0"
                                                            aria-label="Jadwal tanggal khusus"
                                                        />
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-[var(--text-secondary)] line-clamp-2 leading-snug">
                                                    “{q.quote}”
                                                </p>
                                                <span className="inline-flex items-center gap-0.5 text-[9px] font-medium text-[var(--text-muted)] truncate max-w-full">
                                                    <Clock className="h-2.5 w-2.5 shrink-0" />
                                                    <span className="truncate">
                                                        {formatGreetingQuoteTimeLabel(q)}
                                                    </span>
                                                </span>
                                            </button>
                                        ))}
                                        {hiddenCount > 0 && (
                                            <p className="text-[10px] font-semibold text-center text-[var(--primary)]">
                                                +{hiddenCount} quote rotasi lain
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
