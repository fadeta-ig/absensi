"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
    CakeSlice,
    Calendar as CalendarIcon,
    ChevronLeft,
    ChevronRight,
    ExternalLink,
    Loader2,
    Lock,
    Newspaper,
    RotateCcw,
    X,
} from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import { useCompanyCalendar } from "@/hooks/useCompanyCalendar";
import {
    buildMonthMatrix,
    formatAgendaDateRange,
    formatCalendarDateHeading,
    formatHolidayDisplayText,
    partitionCalendarEvents,
    WEEKDAY_HEADERS_SHORT,
} from "@/lib/calendar/monthGrid";
import {
    CALENDAR_SOURCE_LABELS,
    type CalendarDbEventSource,
    type CalendarEvent,
    type CalendarEventSource,
    type CalendarScope,
} from "@/lib/calendar/types";

type SourceFilter = "all" | CalendarEventSource;

const LEAVE_TYPE_CHIP_CLASSES: Record<string, string> = {
    annual: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800",
    sick: "bg-red-100 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800",
    personal: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800",
    maternity: "bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-200 dark:border-purple-800",
    paternity: "bg-teal-100 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-800",
    default: "bg-[var(--secondary)] text-[var(--text-secondary)] border-[var(--border)]",
};

function getLeaveChipClass(event: CalendarEvent): string {
    if (event.meta?.status === "pending") {
        return "bg-[var(--card)] text-orange-600 dark:text-orange-300 border-orange-300 dark:border-orange-800";
    }
    const leaveType = typeof event.meta?.leaveType === "string" ? event.meta.leaveType : "default";
    return LEAVE_TYPE_CHIP_CLASSES[leaveType] ?? LEAVE_TYPE_CHIP_CLASSES.default;
}

export interface CompanyCalendarFullProps {
    scope?: CalendarScope;
    sources?: readonly CalendarDbEventSource[];
    viewerKey?: string | null;
    serverWibDate?: string | null;
    title?: string;
    refreshKey?: string | number | null;
}

/**
 * Varian kalender desktop penuh berbasis Core Calendar Engine.
 * Menampilkan chip agenda langsung di sel tanggal, filter sumber interaktif,
 * tombol Hari ini berbasis WIB server, serta modal detail lengkap saat sel diklik.
 */
export default function CompanyCalendarFull({
    scope = "hr",
    sources,
    viewerKey,
    serverWibDate,
    title = "Kalender Perusahaan",
    refreshKey,
}: CompanyCalendarFullProps) {
    const calendar = useCompanyCalendar({
        scope,
        sources,
        viewerKey,
        serverWibDate,
        refreshKey,
    });

    const [activeFilter, setActiveFilter] = useState<SourceFilter>("all");
    const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

    const matrix = useMemo(
        () => buildMonthMatrix(calendar.viewYear, calendar.viewMonth, { includeAdjacentDays: true }),
        [calendar.viewYear, calendar.viewMonth],
    );

    const allowedSourceSet = useMemo(() => {
        if (sources && sources.length > 0) return new Set<CalendarDbEventSource>(sources);
        return new Set<CalendarDbEventSource>(
            scope === "hr" ? ["news", "leave", "birthday"] : ["news", "leave"],
        );
    }, [scope, sources]);

    const filterOptions = useMemo<Array<{ key: SourceFilter; label: string }>>(() => {
        const list: Array<{ key: SourceFilter; label: string }> = [
            { key: "all", label: "Semua" },
        ];
        if (allowedSourceSet.has("news")) {
            list.push({ key: "news", label: CALENDAR_SOURCE_LABELS.news });
        }
        if (allowedSourceSet.has("leave")) {
            list.push({ key: "leave", label: CALENDAR_SOURCE_LABELS.leave });
        }
        if (scope === "hr" && allowedSourceSet.has("birthday")) {
            list.push({ key: "birthday", label: CALENDAR_SOURCE_LABELS.birthday });
        }
        list.push({ key: "holiday", label: CALENDAR_SOURCE_LABELS.holiday });
        return list;
    }, [scope, allowedSourceSet]);

    const handleStepMonth = (delta: -1 | 1) => {
        setSelectedDateKey(null);
        calendar.stepMonth(delta);
    };

    const handleJumpToday = () => {
        setSelectedDateKey(null);
        calendar.jumpToday();
    };

    const warningMessages = [
        calendar.eventsError,
        calendar.holidayError,
        calendar.failedSources.length > 0
            ? `Sebagian sumber kalender belum termuat (${calendar.failedSources.map((s) => CALENDAR_SOURCE_LABELS[s]).join(", ")}).`
            : "",
    ]
        .filter(Boolean)
        .join(" ");

    const selectedHolidays = selectedDateKey
        ? (calendar.holidaysByDate.get(selectedDateKey) ?? [])
        : [];
    const selectedEvents = useMemo(
        () => (selectedDateKey ? (calendar.eventsByDate.get(selectedDateKey) ?? []) : []),
        [selectedDateKey, calendar.eventsByDate],
    );
    const partitionedSelected = useMemo(
        () => partitionCalendarEvents(selectedEvents),
        [selectedEvents],
    );
    const selectedHeading = useMemo(
        () =>
            selectedDateKey
                ? formatCalendarDateHeading(
                      selectedDateKey,
                      calendar.todayWib,
                      calendar.tomorrowWib,
                  )
                : "",
        [selectedDateKey, calendar.todayWib, calendar.tomorrowWib],
    );

    return (
        <div className="card overflow-hidden">
            {/* Header kalender + kontrol navigasi */}
            <div className="p-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--secondary)]/50">
                <div className="flex min-w-0 items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-[var(--primary)] shrink-0" />
                    <h3 className="font-bold text-sm text-[var(--text-primary)] truncate">
                        {title}
                    </h3>
                    {(calendar.isLoadingEvents || calendar.isLoadingHolidays) && (
                        <Loader2
                            className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)] shrink-0"
                            aria-label="Memuat data kalender"
                        />
                    )}
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                    {!calendar.isViewingCurrentMonth && (
                        <button
                            type="button"
                            onClick={handleJumpToday}
                            aria-label="Kembali ke bulan ini"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--primary)] shadow-sm transition-all hover:bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] active:scale-95"
                        >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>Hari ini</span>
                        </button>
                    )}

                    <span
                        className="text-xs font-semibold text-[var(--text-secondary)] capitalize tabular-nums min-w-[110px] text-center"
                        aria-live="polite"
                    >
                        {calendar.monthName} {calendar.viewYear}
                    </span>

                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => handleStepMonth(-1)}
                            className="p-1.5 hover:bg-[var(--secondary)] rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                            aria-label="Bulan sebelumnya"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => handleStepMonth(1)}
                            className="p-1.5 hover:bg-[var(--secondary)] rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                            aria-label="Bulan berikutnya"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Filter sumber agenda */}
            <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--card)] flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Filter kategori kalender">
                    {filterOptions.map((option) => {
                        const isActive = activeFilter === option.key;
                        return (
                            <button
                                key={option.key}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => setActiveFilter(option.key)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                                    isActive
                                        ? "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm"
                                        : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                            >
                                {option.label}
                            </button>
                        );
                    })}
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                    Klik tanggal untuk detail lengkap
                </span>
            </div>

            {warningMessages && (
                <div className="px-4 pt-3">
                    <FeedbackMessage variant="warning" compact title="Data kalender belum lengkap">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span>{warningMessages}</span>
                            <button
                                type="button"
                                onClick={calendar.retry}
                                className="font-semibold text-[var(--primary)] underline"
                            >
                                Muat ulang
                            </button>
                        </div>
                    </FeedbackMessage>
                </div>
            )}

            {/* Header nama hari */}
            <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--secondary)]/30">
                {WEEKDAY_HEADERS_SHORT.map((label, index) => (
                    <div
                        key={label}
                        className={`py-2 text-center text-[10px] font-bold uppercase tracking-wider ${
                            index === 0
                                ? "bg-red-50 text-red-700 dark:bg-red-950/25 dark:text-red-300"
                                : index === 6
                                    ? "bg-slate-100 text-slate-600 dark:bg-slate-800/50 dark:text-slate-300"
                                    : "text-[var(--text-muted)]"
                        }`}
                    >
                        {label}
                    </div>
                ))}
            </div>

            {/* Grid tanggal bulanan */}
            <div className="grid grid-cols-7 auto-rows-[minmax(82px,auto)] divide-x divide-y divide-[var(--border)] border-l border-t border-[var(--border)] sm:auto-rows-[minmax(96px,auto)]">
                {matrix.map((cell) => {
                    const allDayEvents = cell.inCurrentMonth
                        ? (calendar.eventsByDate.get(cell.dateKey) ?? [])
                        : [];
                    const allDayHolidays = cell.inCurrentMonth
                        ? (calendar.holidaysByDate.get(cell.dateKey) ?? [])
                        : [];

                    const visibleHolidays =
                        activeFilter === "all" || activeFilter === "holiday"
                            ? allDayHolidays
                            : [];
                    const visibleEvents =
                        activeFilter === "all"
                            ? allDayEvents
                            : activeFilter === "holiday"
                                ? []
                                : allDayEvents.filter((e) => e.source === activeFilter);

                    const {
                        news: visibleNews,
                        birthdays: visibleBirthdays,
                        leaves: visibleLeaves,
                        others: visibleOthers,
                    } = partitionCalendarEvents(visibleEvents);

                    const isToday = cell.inCurrentMonth && cell.dateKey === calendar.todayWib;
                    const cellBackground = !cell.inCurrentMonth
                        ? "bg-[var(--secondary)]/50"
                        : visibleHolidays.length > 0
                            ? "bg-rose-50/90 dark:bg-rose-950/35"
                            : cell.isSunday
                                ? "bg-red-50/70 dark:bg-red-950/25"
                                : cell.isSaturday
                                    ? "bg-slate-100/75 dark:bg-slate-800/45"
                                    : "bg-[var(--card)]";
                    const dayColor = visibleHolidays.length > 0 || cell.isSunday
                        ? "text-red-700 dark:text-red-300"
                        : cell.isSaturday
                            ? "text-slate-600 dark:text-slate-300"
                            : "text-[var(--text-primary)]";

                    const maxLeavesShown = visibleNews.length > 0 ? 1 : 2;
                    const overflowCount =
                        Math.max(0, visibleHolidays.length - 1)
                        + Math.max(0, visibleNews.length - 1)
                        + Math.max(0, visibleBirthdays.length - 1)
                        + Math.max(0, visibleLeaves.length - maxLeavesShown)
                        + Math.max(0, visibleOthers.length - 1);

                    return (
                        <button
                            key={cell.dateKey}
                            type="button"
                            disabled={!cell.inCurrentMonth}
                            onClick={() => cell.inCurrentMonth && setSelectedDateKey(cell.dateKey)}
                            aria-label={
                                cell.inCurrentMonth
                                    ? `Lihat detail ${cell.day} ${calendar.monthName} ${calendar.viewYear}`
                                    : undefined
                            }
                            className={`p-1.5 text-left align-top flex flex-col transition-colors ${cellBackground} ${
                                cell.inCurrentMonth
                                    ? "hover:ring-1 hover:ring-inset hover:ring-[var(--primary)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]"
                                    : "cursor-default"
                            }`}
                        >
                            <div className="flex justify-between items-start mb-1">
                                <span
                                    className={`text-[11px] font-bold tabular-nums ${
                                        cell.inCurrentMonth
                                            ? isToday
                                                ? "w-5 h-5 bg-[var(--primary)] text-[var(--primary-foreground)] rounded-full flex items-center justify-center -mt-0.5"
                                                : dayColor
                                            : "text-[var(--text-muted)] opacity-50"
                                    }`}
                                >
                                    {cell.day}
                                </span>
                            </div>

                            <div className="space-y-1 w-full min-w-0">
                                {visibleHolidays.slice(0, 1).map((holiday) => (
                                    <div
                                        key={`${holiday.date}-${holiday.name}`}
                                        className="truncate rounded border border-red-200 bg-red-100 px-1.5 py-0.5 text-[9px] font-semibold text-red-800 dark:border-red-800/70 dark:bg-red-900/50 dark:text-red-100"
                                        title={formatHolidayDisplayText(holiday)}
                                    >
                                        {holiday.name}
                                    </div>
                                ))}

                                {visibleNews.slice(0, 1).map((event) => (
                                    <div
                                        key={event.id}
                                        className="flex min-w-0 items-center gap-1 rounded border border-[color-mix(in_srgb,var(--primary)_35%,transparent)] bg-[var(--accent)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--primary)]"
                                        title={`${event.badge ?? "Agenda"}: ${event.title}`}
                                    >
                                        {event.meta?.audience === "SELECTED" ? (
                                            <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        ) : (
                                            <Newspaper className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        )}
                                        <span className="truncate">{event.title}</span>
                                    </div>
                                ))}

                                {visibleBirthdays.slice(0, 1).map((event) => (
                                    <div
                                        key={event.id}
                                        className="flex min-w-0 items-center gap-1 rounded border border-cyan-200 bg-cyan-100 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-800 dark:border-cyan-800/70 dark:bg-cyan-900/50 dark:text-cyan-100"
                                        title={`Ulang tahun: ${event.title}`}
                                    >
                                        <CakeSlice className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        <span className="truncate">{event.title}</span>
                                    </div>
                                ))}

                                {visibleLeaves.slice(0, maxLeavesShown).map((event) => (
                                    <div
                                        key={event.id}
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-medium border truncate ${getLeaveChipClass(event)}`}
                                        title={`${event.title}${event.subtitle ? ` (${event.subtitle})` : ""}`}
                                    >
                                        <div className="flex items-center gap-1 min-w-0">
                                            {event.meta?.status === "pending" && (
                                                <span className="w-1 h-1 rounded-full bg-orange-500 shrink-0" />
                                            )}
                                            <span className="truncate">{event.title}</span>
                                        </div>
                                    </div>
                                ))}

                                {visibleOthers.slice(0, 1).map((event) => (
                                    <div
                                        key={event.id}
                                        className="truncate rounded border border-[var(--border)] bg-[var(--secondary)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--text-primary)]"
                                        title={event.title}
                                    >
                                        {event.title}
                                    </div>
                                ))}

                                {overflowCount > 0 && (
                                    <div className="text-[9px] text-[var(--primary)] font-bold pl-1">
                                        +{overflowCount} lainnya
                                    </div>
                                )}
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Footer legenda */}
            <div className="p-3 bg-[var(--secondary)]/50 border-t border-[var(--border)] flex flex-wrap gap-x-4 gap-y-2 items-center justify-center">
                {allowedSourceSet.has("news") && (
                    <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-2.5 rounded border border-[color-mix(in_srgb,var(--primary)_40%,transparent)] bg-[var(--accent)]" />
                        <span className="text-[10px] text-[var(--text-secondary)] font-medium">
                            Agenda WITS News
                        </span>
                    </div>
                )}
                <div className="flex items-center gap-1.5">
                    <div className="h-2.5 w-2.5 rounded border border-red-200 bg-red-100 dark:border-red-800 dark:bg-red-900/50" />
                    <span className="text-[10px] text-[var(--text-secondary)] font-medium">
                        Libur Nasional
                    </span>
                </div>
                {scope === "hr" && allowedSourceSet.has("birthday") && (
                    <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-2.5 rounded border border-cyan-200 bg-cyan-100 dark:border-cyan-800 dark:bg-cyan-900/50" />
                        <span className="text-[10px] text-[var(--text-secondary)] font-medium">
                            Ulang Tahun
                        </span>
                    </div>
                )}
                {allowedSourceSet.has("leave") && (
                    <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-2.5 rounded border border-blue-200 bg-blue-100 dark:border-blue-800 dark:bg-blue-900/50" />
                        <span className="text-[10px] text-[var(--text-secondary)] font-medium">
                            Cuti Disetujui
                        </span>
                    </div>
                )}
                {scope === "hr" && allowedSourceSet.has("leave") && (
                    <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-2.5 rounded border border-orange-300 bg-[var(--card)]" />
                        <span className="text-[10px] text-[var(--text-secondary)] font-medium">
                            Cuti Pending
                        </span>
                    </div>
                )}
            </div>

            {/* Modal detail tanggal lengkap saat HR mengklik sel */}
            {selectedDateKey && (
                <AccessibleModal
                    ariaLabel={`Detail kalender ${selectedHeading}`}
                    onClose={() => setSelectedDateKey(null)}
                    className="!max-w-lg"
                >
                    <div className="modal-header">
                        <div>
                            <h2 className="modal-title">{selectedHeading}</h2>
                            <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                {selectedHolidays.length + selectedEvents.length} item tercatat pada tanggal ini
                            </p>
                        </div>
                        <button
                            type="button"
                            className="modal-close"
                            onClick={() => setSelectedDateKey(null)}
                            aria-label="Tutup detail tanggal"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                        {selectedHolidays.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    Hari Libur
                                </p>
                                {selectedHolidays.map((holiday) => (
                                    <div
                                        key={`${holiday.date}-${holiday.name}`}
                                        className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                                    >
                                        {formatHolidayDisplayText(holiday)}
                                    </div>
                                ))}
                            </div>
                        )}

                        {partitionedSelected.news.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    Agenda WITS News
                                </p>
                                {partitionedSelected.news.map((event) => {
                                    const isMultiDay = event.startDate !== event.endDate;
                                    return (
                                        <div
                                            key={event.id}
                                            className="flex items-start justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] bg-[var(--accent)] p-3"
                                        >
                                            <div className="min-w-0 space-y-1">
                                                <p className="text-xs font-bold text-[var(--text-primary)]">
                                                    {event.title}
                                                </p>
                                                {(event.badge || isMultiDay) && (
                                                    <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--text-secondary)]">
                                                        {event.badge && (
                                                            <span className="rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] px-2 py-0.5 text-[10px] font-bold text-[var(--primary)]">
                                                                {event.badge}
                                                            </span>
                                                        )}
                                                        {isMultiDay && (
                                                            <span>
                                                                {formatAgendaDateRange(event.startDate, event.endDate)}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                            {event.href && (
                                                <Link
                                                    href={event.href}
                                                    onClick={() => setSelectedDateKey(null)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--primary)] hover:border-[var(--primary)] shrink-0"
                                                >
                                                    Buka
                                                    <ExternalLink className="w-3 h-3" />
                                                </Link>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {partitionedSelected.birthdays.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    Ulang Tahun Karyawan
                                </p>
                                {partitionedSelected.birthdays.map((event) => (
                                        <div
                                            key={event.id}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-cyan-200 bg-cyan-50/70 px-3 py-2 text-xs dark:border-cyan-900 dark:bg-cyan-950/30"
                                        >
                                            <span className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                                                <CakeSlice className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                                                {event.title}
                                            </span>
                                            {event.href && (
                                                <Link
                                                    href={event.href}
                                                    onClick={() => setSelectedDateKey(null)}
                                                    className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
                                                >
                                                    Kelola
                                                </Link>
                                            )}
                                        </div>
                                    ))}
                            </div>
                        )}

                        {partitionedSelected.leaves.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    Cuti Karyawan
                                </p>
                                {partitionedSelected.leaves.map((event) => {
                                    const isMultiDay = event.startDate !== event.endDate;
                                    const isPending = event.meta?.status === "pending";
                                    const detailParts: string[] = [];
                                    if (isPending && event.subtitle) {
                                        detailParts.push(event.subtitle);
                                    }
                                    if (isMultiDay) {
                                        detailParts.push(formatAgendaDateRange(event.startDate, event.endDate));
                                    }
                                    return (
                                        <div
                                            key={event.id}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 px-3 py-2"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                                    {event.title}
                                                </p>
                                                {detailParts.length > 0 && (
                                                    <p className="text-[11px] text-[var(--text-muted)]">
                                                        {detailParts.join(" · ")}
                                                    </p>
                                                )}
                                            </div>
                                            {event.badge && (
                                                <span
                                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold shrink-0 ${getLeaveChipClass(event)}`}
                                                >
                                                    {event.badge}
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {partitionedSelected.others.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                    Agenda Lainnya
                                </p>
                                {partitionedSelected.others.map((event) => (
                                        <div
                                            key={event.id}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 px-3 py-2"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                                    {event.title}
                                                </p>
                                                {event.subtitle && (
                                                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                                                        {event.subtitle}
                                                    </p>
                                                )}
                                            </div>
                                            {event.href && (
                                                <Link
                                                    href={event.href}
                                                    onClick={() => setSelectedDateKey(null)}
                                                    className="text-[11px] font-semibold text-[var(--primary)] hover:underline shrink-0"
                                                >
                                                    Buka
                                                </Link>
                                            )}
                                        </div>
                                    ))}
                            </div>
                        )}

                        {selectedHolidays.length === 0 && selectedEvents.length === 0 && (
                            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                                Tidak ada agenda, cuti, ulang tahun, atau hari libur pada tanggal ini.
                            </p>
                        )}
                    </div>
                </AccessibleModal>
            )}
        </div>
    );
}
