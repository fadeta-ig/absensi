"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
    CakeSlice,
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    Loader2,
    Lock,
    Newspaper,
    RotateCcw,
    X,
} from "lucide-react";
import {
    clearCompanyCalendarCache,
    useCompanyCalendar,
} from "@/hooks/useCompanyCalendar";
import { useOptionalEmployeeNewsSheet } from "@/components/news/EmployeeNewsSheetContext";
import { extractNewsIdFromHref } from "@/components/news/NewsDetailSheet";
import {
    formatAgendaDateRange,
    formatCalendarDateHeading,
    formatHolidayDisplayText,
    partitionCalendarEvents,
    pickCellDotEvents,
    WEEKDAY_HEADERS_SHORT,
} from "@/lib/calendar/monthGrid";
import type {
    CalendarDbEventSource,
    CalendarEvent,
    CalendarScope,
} from "@/lib/calendar/types";

export { clearCompanyCalendarCache };

interface PopoverPosition {
    placement: "top" | "bottom";
    width: number;
    left: number;
    top?: number;
    bottom?: number;
    arrowLeft: number;
}

const useIsomorphicLayoutEffect =
    typeof window !== "undefined" ? useLayoutEffect : useEffect;

const MAX_CELL_DOTS = 3;
const POPOVER_EDGE_PAD = 8;
const POPOVER_GAP = 8;
const POPOVER_MAX_WIDTH = 284;
const POPOVER_MIN_WIDTH = 228;

function getInitialChar(name: string): string {
    const trimmed = name.trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : "K";
}

function getDotColorVar(event: CalendarEvent): string {
    switch (event.tone) {
        case "primary":
            return "var(--primary)";
        case "success":
            return "var(--success)";
        case "warning":
            return "var(--warning)";
        case "danger":
            return "var(--destructive-text)";
        case "info":
        case "neutral":
        default:
            return "var(--info)";
    }
}

export interface CompanyCalendarCompactProps {
    scope?: CalendarScope;
    sources?: readonly CalendarDbEventSource[];
    viewerKey?: string | null;
    /** Tanggal WIB dari konteks server (`/api/attendance/context`) bila tersedia. */
    serverWibDate?: string | null;
    title?: string;
    refreshKey?: string | number | null;
}

/**
 * Varian kalender ringkas (mobile-first / widget) berbasis Core Calendar Engine.
 * Otomatis menampilkan seluruh provider yang diizinkan untuk `scope` aktif
 * (libur nasional, agenda WITS News yang dapat diklik, cuti karyawan, dll.).
 */
export default function CompanyCalendarCompact({
    scope = "employee",
    sources,
    viewerKey,
    serverWibDate,
    title = "Kalender",
    refreshKey,
}: CompanyCalendarCompactProps) {
    const calendar = useCompanyCalendar({
        scope,
        sources,
        viewerKey,
        serverWibDate,
        refreshKey,
    });
    const newsSheet = useOptionalEmployeeNewsSheet();

    const [openDate, setOpenDate] = useState<string | null>(null);
    const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);

    const sectionRef = useRef<HTMLElement | null>(null);
    const gridRef = useRef<HTMLDivElement | null>(null);
    const popoverRef = useRef<HTMLDivElement | null>(null);
    const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

    const paddedMonth = String(calendar.viewMonth).padStart(2, "0");

    const computePopoverPosition = useCallback(
        (dateKey: string): PopoverPosition => {
            const container = gridRef.current;
            const cell = cellRefs.current.get(dateKey);

            const dayNumber = Number(dateKey.slice(8, 10));
            const cellIndex = calendar.firstWeekday + (Number.isFinite(dayNumber) ? dayNumber - 1 : 0);
            const rowIndex = Math.floor(cellIndex / 7);
            const colIndex = ((cellIndex % 7) + 7) % 7;

            const containerWidth = container?.clientWidth || 340;
            const containerHeight = container?.clientHeight || calendar.totalRows * 44;
            const width = Math.min(
                POPOVER_MAX_WIDTH,
                Math.max(POPOVER_MIN_WIDTH, containerWidth - POPOVER_EDGE_PAD * 2),
            );

            const hasMeasuredCell = Boolean(cell && cell.offsetWidth > 0 && cell.offsetHeight > 0);
            const cellLeft = hasMeasuredCell && cell
                ? cell.offsetLeft
                : (colIndex / 7) * containerWidth;
            const cellTop = hasMeasuredCell && cell
                ? cell.offsetTop
                : rowIndex * 44;
            const cellWidth = hasMeasuredCell && cell
                ? cell.offsetWidth
                : containerWidth / 7;
            const cellHeight = hasMeasuredCell && cell
                ? cell.offsetHeight
                : 40;

            const cellCenterX = cellLeft + cellWidth / 2;
            const maxLeft = Math.max(POPOVER_EDGE_PAD, containerWidth - width - POPOVER_EDGE_PAD);
            const left = Math.max(
                POPOVER_EDGE_PAD,
                Math.min(cellCenterX - width / 2, maxLeft),
            );
            const arrowLeft = Math.max(18, Math.min(cellCenterX - left, width - 18));

            const openBelow = rowIndex < Math.ceil(calendar.totalRows / 2);
            if (openBelow) {
                return {
                    placement: "bottom",
                    width,
                    left,
                    top: cellTop + cellHeight + POPOVER_GAP,
                    arrowLeft,
                };
            }

            return {
                placement: "top",
                width,
                left,
                bottom: Math.max(POPOVER_GAP, containerHeight - cellTop + POPOVER_GAP),
                arrowLeft,
            };
        },
        [calendar.firstWeekday, calendar.totalRows],
    );

    useIsomorphicLayoutEffect(() => {
        if (!openDate) return;
        setPopoverPos(computePopoverPosition(openDate));
    }, [openDate, computePopoverPosition]);

    useEffect(() => {
        if (!openDate) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (popoverRef.current?.contains(target)) return;
            if (sectionRef.current?.contains(target)) {
                const targetEl = target instanceof Element ? target : target.parentElement;
                if (targetEl?.closest("button[data-date], button[data-today-trigger]")) {
                    return;
                }
            }
            setOpenDate(null);
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                const anchor = cellRefs.current.get(openDate);
                setOpenDate(null);
                anchor?.focus();
            }
        };

        const handleResize = () => {
            setPopoverPos(computePopoverPosition(openDate));
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        window.addEventListener("resize", handleResize);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("resize", handleResize);
        };
    }, [openDate, computePopoverPosition]);

    const handleStepMonth = useCallback(
        (delta: -1 | 1) => {
            setOpenDate(null);
            setPopoverPos(null);
            calendar.stepMonth(delta);
        },
        [calendar],
    );

    const handleJumpToday = useCallback(() => {
        setOpenDate(null);
        setPopoverPos(null);
        calendar.jumpToday();
    }, [calendar]);

    const handleToggleDate = useCallback((dateKey: string) => {
        setOpenDate((current) => {
            if (current === dateKey) {
                setPopoverPos(null);
                return null;
            }
            return dateKey;
        });
    }, []);

    const handleClosePopover = useCallback(() => {
        setOpenDate((current) => {
            if (current) {
                cellRefs.current.get(current)?.focus();
            }
            setPopoverPos(null);
            return null;
        });
    }, []);

    const activeEvents = useMemo(
        () => (openDate ? (calendar.eventsByDate.get(openDate) ?? []) : []),
        [openDate, calendar.eventsByDate],
    );
    const {
        news: activeNews,
        birthdays: activeBirthdays,
        leaves: activeLeaves,
        others: activeOtherEvents,
    } = useMemo(() => partitionCalendarEvents(activeEvents), [activeEvents]);
    const activeHolidays = openDate ? (calendar.holidaysByDate.get(openDate) ?? []) : [];

    const activeHeading = useMemo(
        () =>
            openDate
                ? formatCalendarDateHeading(openDate, calendar.todayWib, calendar.tomorrowWib)
                : "",
        [openDate, calendar.todayWib, calendar.tomorrowWib],
    );

    const activeTotalCount =
        activeNews.length
        + activeBirthdays.length
        + activeLeaves.length
        + activeOtherEvents.length;

    return (
        <section
            ref={sectionRef}
            aria-label={title}
            className="emp-surface relative z-10"
        >
            {/* Baris 1: Judul & tombol Hari ini (muncul saat berada di bulan lain) */}
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2 min-h-[46px]">
                <div className="flex items-center gap-1.5 shrink-0">
                    <h2 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5 text-[var(--primary)]" />
                        {title}
                    </h2>
                    {calendar.isLoadingEvents && (
                        <Loader2
                            aria-label="Memuat kalender"
                            className="w-3 h-3 animate-spin text-[var(--primary)]"
                        />
                    )}
                </div>

                {!calendar.isViewingCurrentMonth && (
                    <button
                        type="button"
                        data-today-trigger="true"
                        onClick={handleJumpToday}
                        aria-label="Kembali ke bulan ini"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--primary)] shadow-sm transition-all duration-150 hover:bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] active:scale-95 shrink-0"
                    >
                        <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Hari ini</span>
                    </button>
                )}
            </div>

            {/* Baris 2: Navigasi bulan terpusat */}
            <div className="flex items-center justify-between px-3 pb-2">
                <button
                    type="button"
                    onClick={() => handleStepMonth(-1)}
                    aria-label="Bulan sebelumnya"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
                >
                    <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-[var(--text-primary)] text-center tabular-nums">
                    {calendar.monthName} {calendar.viewYear}
                </span>
                <button
                    type="button"
                    onClick={() => handleStepMonth(1)}
                    aria-label="Bulan berikutnya"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
                >
                    <ChevronRight className="w-4 h-4" />
                </button>
            </div>

            {/* Baris hari (Min - Sab) */}
            <div className="grid grid-cols-7 px-3 pb-1 text-center" aria-hidden="true">
                {WEEKDAY_HEADERS_SHORT.map((label, idx) => (
                    <span
                        key={label}
                        className={`text-[10px] font-bold py-0.5 ${
                            idx === 0
                                ? "text-[var(--destructive-text)]"
                                : "text-[var(--text-muted)]"
                        }`}
                    >
                        {label}
                    </span>
                ))}
            </div>

            {/* Grid tanggal bulanan + popover terjangkar di posisi tanggal */}
            <div ref={gridRef} className="relative px-3 pb-3">
                <div className="grid grid-cols-7 gap-y-1 gap-x-0.5">
                    {Array.from({ length: calendar.firstWeekday }).map((_, index) => (
                        <div key={`pad-${index}`} aria-hidden="true" className="h-10" />
                    ))}

                    {Array.from({ length: calendar.daysInMonth }, (_, index) => {
                        const day = index + 1;
                        const dateKey = `${calendar.viewYear}-${paddedMonth}-${String(day).padStart(2, "0")}`;
                        const weekday = (calendar.firstWeekday + index) % 7;
                        const isSunday = weekday === 0;
                        const isToday = dateKey === calendar.todayWib;
                        const isOpen = dateKey === openDate;
                        const dayEvents = calendar.eventsByDate.get(dateKey) ?? [];
                        const dayHolidays = calendar.holidaysByDate.get(dateKey) ?? [];
                        const hasHoliday = dayHolidays.length > 0;

                        const partitionedDay = partitionCalendarEvents(dayEvents);
                        const newsCount = partitionedDay.news.length;
                        const leaveCount = partitionedDay.leaves.length;
                        const dotEvents = pickCellDotEvents(dayEvents, MAX_CELL_DOTS);

                        const ariaParts = [`${day} ${calendar.monthName} ${calendar.viewYear}`];
                        if (hasHoliday) {
                            ariaParts.push(dayHolidays.map((h) => h.name).join(", "));
                        }
                        if (newsCount > 0) {
                            ariaParts.push(`${newsCount} agenda`);
                        }
                        if (leaveCount > 0) {
                            ariaParts.push(`${leaveCount} orang cuti`);
                        }

                        let cellClass = "text-[var(--text-primary)] hover:bg-[var(--secondary)]";
                        if (isOpen) {
                            cellClass =
                                "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm scale-[1.03]";
                        } else if (isToday) {
                            cellClass =
                                "bg-[var(--accent)] text-[var(--accent-foreground)] ring-1 ring-inset ring-[var(--primary)] font-bold";
                        } else if (hasHoliday) {
                            cellClass =
                                "bg-[color-mix(in_srgb,var(--destructive-bg)_65%,transparent)] text-[var(--destructive-text)] font-bold hover:bg-[var(--destructive-bg)]";
                        } else if (isSunday) {
                            cellClass =
                                "text-[var(--destructive-text)] opacity-85 hover:bg-[var(--secondary)]";
                        }

                        return (
                            <button
                                key={dateKey}
                                ref={(el) => {
                                    if (el) {
                                        cellRefs.current.set(dateKey, el);
                                    } else {
                                        cellRefs.current.delete(dateKey);
                                    }
                                }}
                                type="button"
                                onClick={() => handleToggleDate(dateKey)}
                                aria-label={ariaParts.join(", ")}
                                aria-haspopup="dialog"
                                aria-expanded={isOpen}
                                data-date={dateKey}
                                className={`h-10 rounded-xl flex flex-col items-center justify-center transition-all duration-150 active:scale-95 ${cellClass}`}
                            >
                                <span className="text-xs leading-none tabular-nums font-semibold">
                                    {day}
                                </span>
                                <span
                                    className="h-2 mt-1 flex items-center justify-center gap-0.5"
                                    aria-hidden="true"
                                >
                                    {dotEvents.length > 0 ? (
                                        dotEvents.map((event) => (
                                            <span
                                                key={`${dateKey}-${event.id}`}
                                                className={`w-1.5 h-1.5 rounded-full ${
                                                    isOpen ? "ring-1 ring-white/80" : ""
                                                }`}
                                                style={{
                                                    backgroundColor: isOpen
                                                        ? "rgba(255, 255, 255, 0.92)"
                                                        : getDotColorVar(event),
                                                }}
                                            />
                                        ))
                                    ) : hasHoliday ? (
                                        <span
                                            className="w-2.5 h-0.5 rounded-full"
                                            style={{
                                                backgroundColor: isOpen
                                                    ? "rgba(255, 255, 255, 0.85)"
                                                    : "var(--destructive-text)",
                                            }}
                                        />
                                    ) : null}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {/* Modal popup kecil terjangkar tepat pada posisi tanggal terpilih */}
                {openDate && popoverPos && (
                    <div
                        key={openDate}
                        ref={popoverRef}
                        role="dialog"
                        aria-label={activeHeading}
                        data-testid="calendar-date-popover"
                        data-placement={popoverPos.placement}
                        className="absolute z-20 rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-xl ring-1 ring-black/[0.04] dark:ring-white/[0.08] animate-in fade-in-0 zoom-in-95 duration-150"
                        style={{
                            width: `${popoverPos.width}px`,
                            left: `${popoverPos.left}px`,
                            top: popoverPos.top !== undefined ? `${popoverPos.top}px` : undefined,
                            bottom: popoverPos.bottom !== undefined
                                ? `${popoverPos.bottom}px`
                                : undefined,
                            transformOrigin: `${popoverPos.arrowLeft}px ${
                                popoverPos.placement === "bottom" ? "top" : "bottom"
                            }`,
                        }}
                    >
                        <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute w-2.5 h-2.5 rotate-45 bg-[var(--card)] ${
                                popoverPos.placement === "bottom"
                                    ? "-top-[6px] border-t border-l border-[var(--border)]"
                                    : "-bottom-[6px] border-b border-r border-[var(--border)]"
                            }`}
                            style={{ left: `${popoverPos.arrowLeft - 5}px` }}
                        />

                        {/* Header mini modal */}
                        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[var(--border)]">
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold text-[var(--text-primary)] leading-tight truncate">
                                    {activeHeading}
                                </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                                {!calendar.isLoadingEvents && activeTotalCount > 0 && (
                                    <span
                                        className="rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums"
                                        style={{
                                            backgroundColor: "var(--accent)",
                                            color: "var(--primary)",
                                        }}
                                    >
                                        {activeTotalCount} item
                                    </span>
                                )}
                                <button
                                    type="button"
                                    onClick={handleClosePopover}
                                    aria-label="Tutup detail tanggal"
                                    className="w-6 h-6 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)] transition-colors"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>

                        {/* Isi mini modal */}
                        <div className="p-2.5 max-h-[240px] overflow-y-auto space-y-2">
                            {activeHolidays.length > 0 && (
                                <div className="space-y-1.5">
                                    {activeHolidays.map((holiday) => (
                                        <div
                                            key={`${holiday.date}-${holiday.name}`}
                                            className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold leading-snug"
                                            style={{
                                                backgroundColor: "var(--destructive-bg)",
                                                color: "var(--destructive-text)",
                                                border: "1px solid var(--destructive-border)",
                                            }}
                                        >
                                            <span
                                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                                style={{ backgroundColor: "var(--destructive-text)" }}
                                                aria-hidden="true"
                                            />
                                            <span className="min-w-0 break-words">
                                                {formatHolidayDisplayText(holiday)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {calendar.isLoadingEvents ? (
                                <div className="flex items-center justify-center gap-2 py-3 text-[11px] text-[var(--text-muted)]">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />
                                    <span>Memuat jadwal...</span>
                                </div>
                            ) : calendar.eventsError ? (
                                <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--destructive-bg)]/60 px-2.5 py-2 text-[11px]">
                                    <span className="text-[var(--destructive-text)] font-medium">
                                        {calendar.eventsError}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={calendar.retry}
                                        className="font-bold text-[var(--primary)] underline shrink-0"
                                    >
                                        Coba lagi
                                    </button>
                                </div>
                            ) : (
                                <>
                                    {/* Agenda WITS News (klik langsung ke detail berita) */}
                                    {activeNews.length > 0 && (
                                        <ul className="space-y-1.5">
                                            {activeNews.map((event) => {
                                                const isPrivate = event.meta?.audience === "SELECTED";
                                                const isMultiDay = event.startDate !== event.endDate;
                                                const content = (
                                                    <div className="flex items-start justify-between gap-2">
                                                        <div className="flex items-start gap-2 min-w-0">
                                                            <span
                                                                aria-hidden="true"
                                                                className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--primary)]"
                                                            >
                                                                {isPrivate ? (
                                                                    <Lock className="w-3.5 h-3.5" />
                                                                ) : (
                                                                    <Newspaper className="w-3.5 h-3.5" />
                                                                )}
                                                            </span>
                                                            <div className="min-w-0">
                                                                <p className="text-[11px] font-bold text-[var(--text-primary)] leading-snug line-clamp-2">
                                                                    {event.title}
                                                                </p>
                                                                <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                                                    {event.badge && (
                                                                        <span className="inline-flex items-center rounded-full px-1.5 py-0.25 text-[9px] font-bold bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]">
                                                                            {event.badge}
                                                                        </span>
                                                                    )}
                                                                    {isMultiDay && (
                                                                        <span className="text-[9px] font-medium text-[var(--text-muted)]">
                                                                            {formatAgendaDateRange(event.startDate, event.endDate)}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        {event.href && (
                                                            <ChevronRight
                                                                aria-hidden="true"
                                                                className="w-3.5 h-3.5 text-[var(--primary)] shrink-0 mt-1"
                                                            />
                                                        )}
                                                    </div>
                                                );

                                                const newsId =
                                                    typeof event.meta?.newsId === "string" && event.meta.newsId.trim()
                                                        ? event.meta.newsId.trim()
                                                        : extractNewsIdFromHref(event.href);
                                                const canOpenInPlace = Boolean(newsSheet && newsId);

                                                return (
                                                    <li key={event.id}>
                                                        {canOpenInPlace ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setOpenDate(null);
                                                                    setPopoverPos(null);
                                                                    newsSheet!.openNewsById(newsId!, {
                                                                        title: event.title,
                                                                    });
                                                                }}
                                                                className="w-full text-left block rounded-xl px-2.5 py-2 border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] bg-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] transition-colors"
                                                            >
                                                                {content}
                                                            </button>
                                                        ) : event.href ? (
                                                            <Link
                                                                href={event.href}
                                                                onClick={() => setOpenDate(null)}
                                                                className="block rounded-xl px-2.5 py-2 border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] bg-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] transition-colors"
                                                            >
                                                                {content}
                                                            </Link>
                                                        ) : (
                                                            <div className="rounded-xl px-2.5 py-2 border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] bg-[var(--accent)]">
                                                                {content}
                                                            </div>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}

                                    {/* Ulang Tahun (khusus scope yang mengizinkan) */}
                                    {activeBirthdays.length > 0 && (
                                        <ul className="space-y-1.5">
                                            {activeBirthdays.map((event) => (
                                                <li
                                                    key={event.id}
                                                    className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 border border-emerald-200/70 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/35"
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <CakeSlice className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                                        <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                                            {event.title}
                                                        </span>
                                                    </div>
                                                    <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                                                        Ulang Tahun
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}

                                    {/* Cuti Karyawan */}
                                    {activeLeaves.length > 0 && (
                                        <ul className="space-y-1.5">
                                            {activeLeaves.map((event) => (
                                                <li
                                                    key={event.id}
                                                    className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5"
                                                    style={{
                                                        backgroundColor: "var(--secondary)",
                                                        border: "1px solid var(--border)",
                                                    }}
                                                >
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <span
                                                            aria-hidden="true"
                                                            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0"
                                                            style={{
                                                                backgroundColor: "var(--info-bg)",
                                                                color: "var(--info)",
                                                                border: "1px solid var(--info-border)",
                                                            }}
                                                        >
                                                            {getInitialChar(event.title)}
                                                        </span>
                                                        <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                                            {event.title}
                                                        </span>
                                                    </div>
                                                    {event.badge && (
                                                        <span
                                                            className="rounded-full px-2 py-0.5 text-[9px] font-bold tracking-wide shrink-0"
                                                            style={{
                                                                backgroundColor: "var(--info-bg)",
                                                                color: "var(--info)",
                                                                border: "1px solid var(--info-border)",
                                                            }}
                                                        >
                                                            {event.badge}
                                                        </span>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    )}

                                    {/* Sumber modul masa depan (generic plug-in fallback) */}
                                    {activeOtherEvents.length > 0 && (
                                        <ul className="space-y-1.5">
                                            {activeOtherEvents.map((event) => {
                                                const body = (
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <p className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                                                {event.title}
                                                            </p>
                                                            {event.subtitle && (
                                                                <p className="text-[10px] text-[var(--text-muted)] truncate">
                                                                    {event.subtitle}
                                                                </p>
                                                            )}
                                                        </div>
                                                        {event.badge && (
                                                            <span className="rounded-full bg-[var(--secondary)] border border-[var(--border)] px-2 py-0.5 text-[9px] font-bold text-[var(--text-secondary)] shrink-0">
                                                                {event.badge}
                                                            </span>
                                                        )}
                                                    </div>
                                                );
                                                return (
                                                    <li key={event.id}>
                                                        {event.href ? (
                                                            <Link
                                                                href={event.href}
                                                                onClick={() => setOpenDate(null)}
                                                                className="block rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 hover:border-[var(--primary)] px-2.5 py-1.5 transition-colors"
                                                            >
                                                                {body}
                                                            </Link>
                                                        ) : (
                                                            <div className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 px-2.5 py-1.5">
                                                                {body}
                                                            </div>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}

                                    {calendar.failedSources.length > 0 && (
                                        <p className="rounded-lg bg-[var(--warning-bg)] px-2 py-1 text-[10px] text-[var(--warning)]">
                                            Sebagian sumber agenda belum termuat.
                                        </p>
                                    )}

                                    {activeTotalCount === 0 && activeHolidays.length === 0 && (
                                        <p className="py-1.5 text-center text-[11px] text-[var(--text-muted)]">
                                            Tidak ada agenda pada tanggal ini.
                                        </p>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Footer legenda ringkas */}
            <div className="border-t border-[var(--border)] px-4 py-2 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                        <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: "var(--primary)" }}
                            aria-hidden="true"
                        />
                        Agenda
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                        <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: "var(--info)" }}
                            aria-hidden="true"
                        />
                        Cuti
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                        <span
                            className="w-2.5 h-0.5 rounded-full shrink-0"
                            style={{ backgroundColor: "var(--destructive-text)" }}
                            aria-hidden="true"
                        />
                        Libur
                    </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)]">
                    Ketuk tanggal
                </span>
            </div>
        </section>
    );
}
