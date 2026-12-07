"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, RotateCcw, X } from "lucide-react";
import { useGlobalHolidays } from "@/hooks/useGlobalHolidays";
import { INDONESIAN_MONTHS } from "@/lib/birthdayUtils";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import type { IndonesianHoliday } from "@/lib/services/holidayService";
import type { TeamLeaveCalendarItem } from "@/lib/services/leaveCalendarService";
import {
    addCalendarDays,
    formatWIBDateTime,
    isValidCalendarDate,
    toWIBDateString,
    wibDateTimeToDate,
} from "@/lib/timezone";

interface CachedMonthEntry {
    items: TeamLeaveCalendarItem[];
    fetchedAt: number;
}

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

const MONTH_CACHE_TTL_MS = 60_000;
const WEEKDAY_HEADERS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] as const;
const MAX_CELL_DOTS = 3;
const POPOVER_EDGE_PAD = 8;
const POPOVER_GAP = 8;
const POPOVER_MAX_WIDTH = 272;
const POPOVER_MIN_WIDTH = 224;

/**
 * Cache modul per bulan (`YYYY-MM`) dengan TTL 60 detik:
 * perpindahan antarbulan terasa instan tanpa fetch berulang, sementara cuti
 * yang baru disetujui tetap tersinkron otomatis setelah 1 menit.
 */
const monthLeaveCache = new Map<string, CachedMonthEntry>();

export function clearTeamLeaveCalendarCache(): void {
    monthLeaveCache.clear();
}

function getMonthKey(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, "0")}`;
}

function getCachedMonthItems(key: string): TeamLeaveCalendarItem[] | null {
    const entry = monthLeaveCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.fetchedAt > MONTH_CACHE_TTL_MS) {
        monthLeaveCache.delete(key);
        return null;
    }
    return entry.items;
}

function parseDateParts(dateKey: string): { year: number; month: number; day: number } {
    const [year, month, day] = dateKey.split("-").map(Number);
    return { year, month, day };
}

function formatSelectedDateHeading(
    dateKey: string,
    todayWib: string,
    tomorrowWib: string,
): string {
    const dateObj = wibDateTimeToDate(dateKey, "12:00:00");
    if (dateKey === todayWib) {
        const shortLabel = formatWIBDateTime(dateObj, {
            weekday: "long",
            day: "numeric",
            month: "short",
        });
        return `Hari Ini, ${shortLabel}`;
    }
    if (dateKey === tomorrowWib) {
        const shortLabel = formatWIBDateTime(dateObj, {
            weekday: "long",
            day: "numeric",
            month: "short",
        });
        return `Besok, ${shortLabel}`;
    }
    return formatWIBDateTime(dateObj, {
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

function formatHolidayDisplayText(holiday: IndonesianHoliday): string {
    if (holiday.type === "joint-leave") {
        return /^cuti bersama/i.test(holiday.name)
            ? holiday.name
            : `Cuti Bersama: ${holiday.name}`;
    }
    return `Libur Nasional: ${holiday.name}`;
}

function getInitialChar(name: string): string {
    const trimmed = name.trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : "K";
}

export interface EmployeeTeamLeaveCalendarProps {
    /** Tanggal WIB dari konteks server (`/api/attendance/context`) bila tersedia. */
    serverWibDate?: string | null;
}

export default function EmployeeTeamLeaveCalendar({
    serverWibDate,
}: EmployeeTeamLeaveCalendarProps) {
    const initialDate = useMemo(() => {
        if (serverWibDate && isValidCalendarDate(serverWibDate)) {
            return serverWibDate;
        }
        return toWIBDateString();
    }, [serverWibDate]);

    const [todayWib, setTodayWib] = useState<string>(initialDate);
    const initialParts = parseDateParts(initialDate);
    const [viewYear, setViewYear] = useState<number>(initialParts.year);
    const [viewMonth, setViewMonth] = useState<number>(initialParts.month);
    const [openDate, setOpenDate] = useState<string | null>(null);
    const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
    const hasUserNavigatedRef = useRef(false);

    const sectionRef = useRef<HTMLElement | null>(null);
    const gridRef = useRef<HTMLDivElement | null>(null);
    const popoverRef = useRef<HTMLDivElement | null>(null);
    const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

    const [monthItems, setMonthItems] = useState<TeamLeaveCalendarItem[]>(() => {
        return getCachedMonthItems(getMonthKey(initialParts.year, initialParts.month)) ?? [];
    });
    const [isLoadingLeaves, setIsLoadingLeaves] = useState<boolean>(() => {
        return getCachedMonthItems(getMonthKey(initialParts.year, initialParts.month)) === null;
    });
    const [leaveError, setLeaveError] = useState<string>("");
    const [reloadToken, setReloadToken] = useState<number>(0);

    // Sinkronkan tanggal hari ini dari server bila tersedia sebelum pengguna menavigasi.
    useEffect(() => {
        if (!serverWibDate || !isValidCalendarDate(serverWibDate)) return;
        setTodayWib(serverWibDate);
        if (!hasUserNavigatedRef.current) {
            const parts = parseDateParts(serverWibDate);
            setViewYear(parts.year);
            setViewMonth(parts.month);
        }
    }, [serverWibDate]);

    // Reuse cache tahunan kalender libur nasional & cuti bersama global (1 request / tahun).
    const { holidaysByDate } = useGlobalHolidays(viewYear);

    // Ambil data cuti disetujui untuk bulan aktif.
    useEffect(() => {
        const key = getMonthKey(viewYear, viewMonth);
        const cached = reloadToken === 0 ? getCachedMonthItems(key) : null;
        if (cached) {
            setMonthItems(cached);
            setIsLoadingLeaves(false);
            setLeaveError("");
            return;
        }

        const controller = new AbortController();
        setIsLoadingLeaves(true);
        setLeaveError("");

        const params = new URLSearchParams({
            year: String(viewYear),
            month: String(viewMonth),
        });

        void (async () => {
            try {
                const response = await fetch(`/api/employee/leave-calendar?${params.toString()}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (!response.ok) {
                    throw new Error(
                        await getResponseErrorMessage(response, "Kalender belum dapat dimuat."),
                    );
                }
                const payload: unknown = await response.json();
                const data = payload && typeof payload === "object"
                    ? (payload as { items?: unknown; serverWibDate?: unknown })
                    : null;
                const nextItems = Array.isArray(data?.items)
                    ? (data.items as TeamLeaveCalendarItem[])
                    : [];

                monthLeaveCache.set(key, {
                    items: nextItems,
                    fetchedAt: Date.now(),
                });

                if (
                    !controller.signal.aborted
                    && typeof data?.serverWibDate === "string"
                    && isValidCalendarDate(data.serverWibDate)
                ) {
                    setTodayWib(data.serverWibDate);
                    if (!hasUserNavigatedRef.current && !serverWibDate) {
                        const serverParts = parseDateParts(data.serverWibDate);
                        setViewYear(serverParts.year);
                        setViewMonth(serverParts.month);
                    }
                }

                if (!controller.signal.aborted) {
                    setMonthItems(nextItems);
                    setIsLoadingLeaves(false);
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                reportClientError(
                    "EmployeeTeamLeaveCalendar",
                    "Gagal memuat kalender beranda karyawan",
                    err,
                    { year: viewYear, month: viewMonth },
                );
                setMonthItems([]);
                setLeaveError(
                    err instanceof Error ? err.message : "Kalender belum dapat dimuat.",
                );
                setIsLoadingLeaves(false);
            }
        })();

        return () => controller.abort();
    }, [viewYear, viewMonth, reloadToken, serverWibDate]);

    const todayParts = useMemo(() => parseDateParts(todayWib), [todayWib]);
    const tomorrowWib = useMemo(() => addCalendarDays(todayWib, 1), [todayWib]);

    const daysInMonth = useMemo(
        () => new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate(),
        [viewYear, viewMonth],
    );
    const firstWeekday = useMemo(
        () => new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay(),
        [viewYear, viewMonth],
    );
    const totalRows = Math.ceil((firstWeekday + daysInMonth) / 7);

    const paddedMonth = String(viewMonth).padStart(2, "0");
    const monthStartKey = `${viewYear}-${paddedMonth}-01`;
    const monthEndKey = `${viewYear}-${paddedMonth}-${String(daysInMonth).padStart(2, "0")}`;

    // Indeks O(1) per tanggal khusus hari-hari di bulan yang sedang dibuka.
    const leavesByDate = useMemo(() => {
        const index = new Map<string, TeamLeaveCalendarItem[]>();

        for (const item of monthItems) {
            if (!isValidCalendarDate(item.startDate) || !isValidCalendarDate(item.endDate)) {
                continue;
            }
            const effectiveStart = item.startDate < monthStartKey ? monthStartKey : item.startDate;
            const effectiveEnd = item.endDate > monthEndKey ? monthEndKey : item.endDate;
            if (effectiveStart > effectiveEnd) continue;

            let cursor = effectiveStart;
            while (cursor <= effectiveEnd) {
                const list = index.get(cursor);
                if (list) {
                    list.push(item);
                } else {
                    index.set(cursor, [item]);
                }
                if (cursor === effectiveEnd) break;
                cursor = addCalendarDays(cursor, 1);
            }
        }

        return index;
    }, [monthItems, monthStartKey, monthEndKey]);

    // Hitung koordinat modal popup kecil yang menempel presisi pada sel tanggal terpilih.
    const computePopoverPosition = useCallback(
        (dateKey: string): PopoverPosition => {
            const container = gridRef.current;
            const cell = cellRefs.current.get(dateKey);

            const dayNumber = Number(dateKey.slice(8, 10));
            const cellIndex = firstWeekday + (Number.isFinite(dayNumber) ? dayNumber - 1 : 0);
            const rowIndex = Math.floor(cellIndex / 7);
            const colIndex = ((cellIndex % 7) + 7) % 7;

            const containerWidth = container?.clientWidth || 340;
            const containerHeight = container?.clientHeight || totalRows * 44;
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

            const openBelow = rowIndex < Math.ceil(totalRows / 2);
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
        [firstWeekday, totalRows],
    );

    useIsomorphicLayoutEffect(() => {
        if (!openDate) {
            setPopoverPos(null);
            return;
        }
        setPopoverPos(computePopoverPosition(openDate));
    }, [openDate, computePopoverPosition]);

    // Tutup popover saat klik di luar, tekan Escape, dan sesuaikan posisi saat resize.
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
            hasUserNavigatedRef.current = true;
            let nextYear = viewYear;
            let nextMonth = viewMonth + delta;
            if (nextMonth < 1) {
                nextMonth = 12;
                nextYear -= 1;
            } else if (nextMonth > 12) {
                nextMonth = 1;
                nextYear += 1;
            }

            setOpenDate(null);
            setViewYear(nextYear);
            setViewMonth(nextMonth);
            setReloadToken(0);
        },
        [viewYear, viewMonth],
    );

    const handleJumpToday = useCallback(() => {
        hasUserNavigatedRef.current = true;
        if (viewYear === todayParts.year && viewMonth === todayParts.month) {
            setOpenDate((current) => (current === todayWib ? null : todayWib));
            return;
        }
        setOpenDate(null);
        setViewYear(todayParts.year);
        setViewMonth(todayParts.month);
        setReloadToken(0);
    }, [viewYear, viewMonth, todayParts.year, todayParts.month, todayWib]);

    const handleToggleDate = useCallback((dateKey: string) => {
        hasUserNavigatedRef.current = true;
        setOpenDate((current) => (current === dateKey ? null : dateKey));
    }, []);

    const handleClosePopover = useCallback(() => {
        setOpenDate((current) => {
            if (current) {
                cellRefs.current.get(current)?.focus();
            }
            return null;
        });
    }, []);

    const handleRetry = useCallback(() => {
        monthLeaveCache.delete(getMonthKey(viewYear, viewMonth));
        setReloadToken((token) => token + 1);
    }, [viewYear, viewMonth]);

    const isViewingCurrentMonth =
        viewYear === todayParts.year && viewMonth === todayParts.month;

    const activeLeaves = openDate ? (leavesByDate.get(openDate) ?? []) : [];
    const activeHolidays = openDate ? (holidaysByDate.get(openDate) ?? []) : [];
    const activeHeading = useMemo(
        () => (openDate ? formatSelectedDateHeading(openDate, todayWib, tomorrowWib) : ""),
        [openDate, todayWib, tomorrowWib],
    );

    const todayLeaves = leavesByDate.get(todayWib) ?? [];
    const todayHolidays = holidaysByDate.get(todayWib) ?? [];
    const isTodayPopoverOpen = isViewingCurrentMonth && openDate === todayWib;

    const monthName = INDONESIAN_MONTHS[viewMonth - 1] ?? "";

    return (
        <section
            ref={sectionRef}
            aria-label="Kalender"
            className="emp-surface relative z-10"
        >
            {/* Baris 1: Judul & tombol Hari ini (pola Google Calendar, selalu terlihat) */}
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
                <div className="flex items-center gap-1.5 shrink-0">
                    <h2 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5 text-[var(--primary)]" />
                        Kalender
                    </h2>
                    {isLoadingLeaves && (
                        <Loader2
                            aria-label="Memuat kalender"
                            className="w-3 h-3 animate-spin text-[var(--primary)]"
                        />
                    )}
                </div>

                <button
                    type="button"
                    data-today-trigger="true"
                    onClick={handleJumpToday}
                    aria-label={
                        isViewingCurrentMonth
                            ? "Lihat agenda hari ini"
                            : "Kembali ke bulan ini"
                    }
                    aria-pressed={isTodayPopoverOpen}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold shadow-sm transition-all duration-150 active:scale-95 shrink-0 ${
                        isTodayPopoverOpen
                            ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]"
                            : !isViewingCurrentMonth
                                ? "border-[color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[var(--accent)] text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary)_14%,transparent)]"
                                : "border-[var(--border)] bg-[var(--card)] text-[var(--text-primary)] hover:border-[color-mix(in_srgb,var(--primary)_45%,transparent)] hover:text-[var(--primary)]"
                    }`}
                >
                    {!isViewingCurrentMonth ? (
                        <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                        <span
                            aria-hidden="true"
                            className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded text-[10px] font-bold tabular-nums leading-none ${
                                isTodayPopoverOpen
                                    ? "bg-white/20 text-white"
                                    : "bg-[var(--accent)] text-[var(--primary)]"
                            }`}
                        >
                            {todayParts.day}
                        </span>
                    )}
                    <span>Hari ini</span>
                    {isViewingCurrentMonth && !isLoadingLeaves && todayLeaves.length > 0 && (
                        <span
                            aria-hidden="true"
                            className={`rounded px-1.5 py-px text-[9px] font-bold tabular-nums leading-tight ${
                                isTodayPopoverOpen
                                    ? "bg-white/20 text-white"
                                    : "bg-[var(--info-bg)] text-[var(--info)]"
                            }`}
                        >
                            {todayLeaves.length}
                        </span>
                    )}
                    {isViewingCurrentMonth
                        && !isLoadingLeaves
                        && todayLeaves.length === 0
                        && todayHolidays.length > 0 && (
                            <span
                                aria-hidden="true"
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{
                                    backgroundColor: isTodayPopoverOpen
                                        ? "rgba(255, 255, 255, 0.9)"
                                        : "var(--destructive-text)",
                                }}
                            />
                        )}
                </button>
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
                    {monthName} {viewYear}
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
                {WEEKDAY_HEADERS.map((label, idx) => (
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

            {/* Grid tanggal bulanan + modal popup kecil terjangkar di posisi tanggal */}
            <div ref={gridRef} className="relative px-3 pb-3">
                <div className="grid grid-cols-7 gap-y-1 gap-x-0.5">
                    {Array.from({ length: firstWeekday }).map((_, index) => (
                        <div key={`pad-${index}`} aria-hidden="true" className="h-10" />
                    ))}

                    {Array.from({ length: daysInMonth }, (_, index) => {
                        const day = index + 1;
                        const dateKey = `${viewYear}-${paddedMonth}-${String(day).padStart(2, "0")}`;
                        const weekday = (firstWeekday + index) % 7;
                        const isSunday = weekday === 0;
                        const isToday = dateKey === todayWib;
                        const isOpen = dateKey === openDate;
                        const dayLeaves = leavesByDate.get(dateKey) ?? [];
                        const dayHolidays = holidaysByDate.get(dateKey) ?? [];
                        const hasHoliday = dayHolidays.length > 0;
                        const dotCount = Math.min(dayLeaves.length, MAX_CELL_DOTS);

                        const ariaParts = [`${day} ${monthName} ${viewYear}`];
                        if (hasHoliday) {
                            ariaParts.push(dayHolidays.map((h) => h.name).join(", "));
                        }
                        if (dayLeaves.length > 0) {
                            ariaParts.push(`${dayLeaves.length} orang cuti`);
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
                                    {dotCount > 0 ? (
                                        Array.from({ length: dotCount }).map((_, dotIdx) => (
                                            <span
                                                key={`${dateKey}-dot-${dotIdx}`}
                                                className={`w-1.5 h-1.5 rounded-full ${
                                                    isOpen ? "ring-1 ring-white/80" : ""
                                                }`}
                                                style={{
                                                    backgroundColor: isOpen
                                                        ? "rgba(255, 255, 255, 0.92)"
                                                        : "var(--info)",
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
                        {/* Penunjuk arah (caret) selaras pusat sel tanggal */}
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
                                {!isLoadingLeaves && activeLeaves.length > 0 && (
                                    <span
                                        className="rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums"
                                        style={{
                                            backgroundColor: "var(--info-bg)",
                                            color: "var(--info)",
                                        }}
                                    >
                                        {activeLeaves.length} orang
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
                        <div className="p-2.5 max-h-[196px] overflow-y-auto space-y-2">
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

                            {isLoadingLeaves ? (
                                <div className="flex items-center justify-center gap-2 py-3 text-[11px] text-[var(--text-muted)]">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--primary)]" />
                                    <span>Memuat jadwal...</span>
                                </div>
                            ) : leaveError ? (
                                <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--destructive-bg)]/60 px-2.5 py-2 text-[11px]">
                                    <span className="text-[var(--destructive-text)] font-medium">
                                        {leaveError}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleRetry}
                                        className="font-bold text-[var(--primary)] underline shrink-0"
                                    >
                                        Coba lagi
                                    </button>
                                </div>
                            ) : activeLeaves.length > 0 ? (
                                <ul className="space-y-1.5">
                                    {activeLeaves.map((item) => (
                                        <li
                                            key={item.id}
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
                                                    {getInitialChar(item.name)}
                                                </span>
                                                <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                                    {item.name}
                                                </span>
                                            </div>
                                            <span
                                                className="rounded-full px-2 py-0.5 text-[9px] font-bold tracking-wide shrink-0"
                                                style={{
                                                    backgroundColor: "var(--info-bg)",
                                                    color: "var(--info)",
                                                    border: "1px solid var(--info-border)",
                                                }}
                                            >
                                                (CUTI)
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            ) : activeHolidays.length === 0 ? (
                                <p className="py-1.5 text-center text-[11px] text-[var(--text-muted)]">
                                    Tidak ada agenda pada tanggal ini.
                                </p>
                            ) : null}
                        </div>
                    </div>
                )}
            </div>

            {/* Footer legenda ringkas + pintasan cepat hari ini */}
            <div className="border-t border-[var(--border)] px-4 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3.5">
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
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: "var(--destructive-text)" }}
                            aria-hidden="true"
                        />
                        Tanggal Merah
                    </span>
                </div>

                {leaveError && !openDate ? (
                    <button
                        type="button"
                        onClick={handleRetry}
                        className="text-[10px] font-bold text-[var(--primary)] underline shrink-0"
                    >
                        Coba lagi
                    </button>
                ) : (
                    <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                        Ketuk tanggal
                    </span>
                )}
            </div>
        </section>
    );
}
