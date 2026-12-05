"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useGlobalHolidays } from "@/hooks/useGlobalHolidays";
import { INDONESIAN_MONTHS } from "@/lib/birthdayUtils";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    getLeaveTypeCalendarStyle,
    LEAVE_TYPE_CALENDAR_STYLES,
    LEAVE_TYPES,
} from "@/lib/constants/leaveLabels";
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

const MONTH_CACHE_TTL_MS = 60_000;
const WEEKDAY_HEADERS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] as const;
const MAX_CELL_DOTS = 3;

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

/**
 * Pilih maksimal 3 warna titik untuk sel tanggal agar tetap rapi di layar
 * ponsel: prioritaskan jenis cuti yang berbeda terlebih dahulu supaya tidak
 * ada jenis cuti yang tertutup ketika beberapa orang cuti di hari yang sama.
 */
function pickCellDotTypes(leaves: readonly TeamLeaveCalendarItem[]): string[] {
    if (leaves.length === 0) return [];
    const seen = new Set<string>();
    const uniqueTypes: string[] = [];
    const overflowTypes: string[] = [];

    for (const leave of leaves) {
        if (!seen.has(leave.type)) {
            seen.add(leave.type);
            uniqueTypes.push(leave.type);
        } else {
            overflowTypes.push(leave.type);
        }
    }

    return [...uniqueTypes, ...overflowTypes].slice(0, MAX_CELL_DOTS);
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
    const [selectedDate, setSelectedDate] = useState<string>(initialDate);
    const hasUserNavigatedRef = useRef(false);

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
            setSelectedDate(serverWibDate);
        }
    }, [serverWibDate]);

    // Reuse cache tahunan kalender libur nasional & cuti bersama global (1 request / tahun).
    const { holidaysByDate } = useGlobalHolidays(viewYear);

    // Ambil data cuti tim yang sudah disetujui untuk bulan aktif.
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
                        await getResponseErrorMessage(response, "Jadwal cuti belum dapat dimuat."),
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
                        setSelectedDate(data.serverWibDate);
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
                    "Gagal memuat kalender cuti tim",
                    err,
                    { year: viewYear, month: viewMonth },
                );
                setMonthItems([]);
                setLeaveError(
                    err instanceof Error ? err.message : "Jadwal cuti belum dapat dimuat.",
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

            setViewYear(nextYear);
            setViewMonth(nextMonth);
            setReloadToken(0);

            if (nextYear === todayParts.year && nextMonth === todayParts.month) {
                setSelectedDate(todayWib);
            } else {
                setSelectedDate(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01`);
            }
        },
        [viewYear, viewMonth, todayParts.year, todayParts.month, todayWib],
    );

    const handleJumpToday = useCallback(() => {
        hasUserNavigatedRef.current = true;
        setViewYear(todayParts.year);
        setViewMonth(todayParts.month);
        setSelectedDate(todayWib);
        setReloadToken(0);
    }, [todayParts.year, todayParts.month, todayWib]);

    const handleSelectDate = useCallback((dateKey: string) => {
        hasUserNavigatedRef.current = true;
        setSelectedDate(dateKey);
    }, []);

    const handleRetry = useCallback(() => {
        monthLeaveCache.delete(getMonthKey(viewYear, viewMonth));
        setReloadToken((token) => token + 1);
    }, [viewYear, viewMonth]);

    const isViewingToday =
        viewYear === todayParts.year
        && viewMonth === todayParts.month
        && selectedDate === todayWib;

    const selectedLeaves = leavesByDate.get(selectedDate) ?? [];
    const selectedHolidays = holidaysByDate.get(selectedDate) ?? [];
    const selectedHeading = useMemo(
        () => formatSelectedDateHeading(selectedDate, todayWib, tomorrowWib),
        [selectedDate, todayWib, tomorrowWib],
    );

    const monthName = INDONESIAN_MONTHS[viewMonth - 1] ?? "";

    return (
        <section
            aria-label="Kalender Cuti"
            className="emp-surface overflow-hidden"
        >
            {/* Header kalender & navigasi bulan */}
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
                <h2 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest flex items-center gap-1.5 shrink-0">
                    <CalendarDays className="w-3.5 h-3.5 text-[var(--primary)]" />
                    Kalender Cuti
                </h2>

                <div className="flex items-center gap-1 min-w-0">
                    {!isViewingToday && (
                        <button
                            type="button"
                            onClick={handleJumpToday}
                            className="mr-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[10px] font-bold text-[var(--accent-foreground)] transition-opacity hover:opacity-85 active:scale-95 shrink-0"
                        >
                            Hari Ini
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => handleStepMonth(-1)}
                        aria-label="Bulan sebelumnya"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-bold text-[var(--text-primary)] min-w-[104px] text-center tabular-nums">
                        {monthName} {viewYear}
                    </span>
                    <button
                        type="button"
                        onClick={() => handleStepMonth(1)}
                        aria-label="Bulan berikutnya"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)] transition-colors active:scale-95"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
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

            {/* Grid tanggal bulanan */}
            <div className="grid grid-cols-7 gap-y-1 gap-x-0.5 px-3 pb-3">
                {Array.from({ length: firstWeekday }).map((_, index) => (
                    <div key={`pad-${index}`} aria-hidden="true" className="h-10" />
                ))}

                {Array.from({ length: daysInMonth }, (_, index) => {
                    const day = index + 1;
                    const dateKey = `${viewYear}-${paddedMonth}-${String(day).padStart(2, "0")}`;
                    const weekday = (firstWeekday + index) % 7;
                    const isSunday = weekday === 0;
                    const isToday = dateKey === todayWib;
                    const isSelected = dateKey === selectedDate;
                    const dayLeaves = leavesByDate.get(dateKey) ?? [];
                    const dayHolidays = holidaysByDate.get(dateKey) ?? [];
                    const hasHoliday = dayHolidays.length > 0;
                    const dotTypes = pickCellDotTypes(dayLeaves);

                    const ariaParts = [`${day} ${monthName} ${viewYear}`];
                    if (hasHoliday) {
                        ariaParts.push(dayHolidays.map((h) => h.name).join(", "));
                    }
                    if (dayLeaves.length > 0) {
                        ariaParts.push(`${dayLeaves.length} karyawan cuti`);
                    }

                    let cellClass = "text-[var(--text-primary)] hover:bg-[var(--secondary)]";
                    if (isSelected) {
                        cellClass = "bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm";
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
                            type="button"
                            onClick={() => handleSelectDate(dateKey)}
                            aria-label={ariaParts.join(", ")}
                            aria-pressed={isSelected}
                            data-date={dateKey}
                            className={`h-10 rounded-xl flex flex-col items-center justify-center transition-colors active:scale-95 ${cellClass}`}
                        >
                            <span className="text-xs leading-none tabular-nums font-semibold">
                                {day}
                            </span>
                            <span
                                className="h-2 mt-1 flex items-center justify-center gap-0.5"
                                aria-hidden="true"
                            >
                                {dotTypes.length > 0 ? (
                                    dotTypes.map((type, dotIdx) => (
                                        <span
                                            key={`${dateKey}-dot-${dotIdx}`}
                                            className={`w-1.5 h-1.5 rounded-full ${
                                                isSelected ? "ring-1 ring-white/80" : ""
                                            }`}
                                            style={{
                                                backgroundColor: getLeaveTypeCalendarStyle(type).dotVar,
                                            }}
                                        />
                                    ))
                                ) : hasHoliday ? (
                                    <span
                                        className="w-2.5 h-0.5 rounded-full"
                                        style={{
                                            backgroundColor: isSelected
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

            {/* Detail tanggal terpilih */}
            <div className="border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_40%,transparent)] px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--text-primary)] leading-snug">
                        {selectedHeading}
                    </p>
                    {isLoadingLeaves ? (
                        <Loader2
                            aria-label="Memuat jadwal cuti"
                            className="w-3.5 h-3.5 animate-spin text-[var(--primary)] shrink-0"
                        />
                    ) : selectedLeaves.length > 0 ? (
                        <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0 tabular-nums">
                            {selectedLeaves.length} orang
                        </span>
                    ) : null}
                </div>

                {selectedHolidays.length > 0 && (
                    <div className="space-y-1.5">
                        {selectedHolidays.map((holiday) => (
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
                                <span className="min-w-0 truncate">
                                    {formatHolidayDisplayText(holiday)}
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                {leaveError ? (
                    <div className="flex items-center justify-between gap-3 text-[11px]">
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
                ) : selectedLeaves.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                        {selectedLeaves.map((item) => {
                            const style = getLeaveTypeCalendarStyle(item.type);
                            return (
                                <span
                                    key={item.id}
                                    title={`${item.name} (${style.label})`}
                                    className="inline-flex items-center gap-1.5 max-w-full rounded-full px-2.5 py-1 text-[11px] font-semibold leading-tight"
                                    style={{
                                        backgroundColor: style.bgVar,
                                        color: style.textVar,
                                        border: `1px solid ${style.borderVar}`,
                                    }}
                                >
                                    <span
                                        className="w-1.5 h-1.5 rounded-full shrink-0"
                                        style={{ backgroundColor: style.dotVar }}
                                        aria-hidden="true"
                                    />
                                    <span className="truncate">{item.name}</span>
                                    <span className="text-[10px] font-medium opacity-75 shrink-0">
                                        {style.shortLabel}
                                    </span>
                                </span>
                            );
                        })}
                    </div>
                ) : !isLoadingLeaves && selectedHolidays.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                        Tidak ada karyawan yang cuti pada tanggal ini.
                    </p>
                ) : null}
            </div>

            {/* Legenda ringkas */}
            <div className="border-t border-[var(--border)] px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {LEAVE_TYPES.map((type) => {
                    const style = LEAVE_TYPE_CALENDAR_STYLES[type];
                    return (
                        <span
                            key={type}
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--text-muted)]"
                        >
                            <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: style.dotVar }}
                                aria-hidden="true"
                            />
                            {style.shortLabel}
                        </span>
                    );
                })}
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--text-muted)]">
                    <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: "var(--destructive-text)" }}
                        aria-hidden="true"
                    />
                    Tanggal Merah
                </span>
            </div>
        </section>
    );
}
