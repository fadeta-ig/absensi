"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Bell,
    CalendarCheck2,
    ChevronRight,
    ClipboardList,
    Clock,
    LayoutGrid,
    Loader2,
    Lock,
    SlidersHorizontal,
    TrendingUp,
} from "lucide-react";
import Link from "next/link";
import PushNotificationManager from "@/components/PushNotificationManager";
import { useToast } from "@/components/Toast";
import { stripGelar } from "@/lib/utils/formatters";
import {
    FALLBACK_GREETING,
    resolveGreetingForMoment,
    type GreetingQuoteLike,
    type GreetingRuleLike,
} from "@/lib/greeting";
import {
    DEFAULT_QUICK_ACTION_IDS,
    parseStoredQuickActionIds,
    resolveVisibleQuickActionMenus,
    sanitizeQuickActionIds,
    type EmployeeMenuCapabilities,
    type EmployeeQuickActionId,
} from "@/lib/constants/employeeQuickActions";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import AllMenusSheet from "./components/AllMenusSheet";
import QuickActionsCustomizerSheet from "./components/QuickActionsCustomizerSheet";
import { EMPLOYEE_MENU_ICONS } from "./components/employeeMenuIcons";
import CompanyCalendarCompact from "@/components/calendar/CompanyCalendarCompact";
import { useOptionalEmployeeNewsSheet } from "@/components/news/EmployeeNewsSheetContext";
import { PinnedNewsBadge } from "@/components/news/NewsDetailSheet";
import { useAttendanceServerContext } from "@/hooks/useAttendanceServerContext";
import { sortNewsItems } from "@/lib/newsSort";
import { formatDisplayDateTime } from "@/lib/utils";
import type { NewsItem } from "@/types";

interface AttendanceRecord { date: string; clockIn?: string; clockOut?: string; status: string; }

const QUICK_ACTIONS_STORAGE_PREFIX = "wits:home-quick-actions:v1:";

function readUserQuickActionsCache(userId: string): EmployeeQuickActionId[] | null {
    if (typeof window === "undefined") return null;
    try {
        return parseStoredQuickActionIds(
            window.localStorage.getItem(`${QUICK_ACTIONS_STORAGE_PREFIX}${userId}`),
        );
    } catch {
        return null;
    }
}

function writeUserQuickActionsCache(userId: string, items: readonly EmployeeQuickActionId[]): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(
            `${QUICK_ACTIONS_STORAGE_PREFIX}${userId}`,
            JSON.stringify(items),
        );
    } catch {
        // Abaikan bila storage browser penuh atau mode privat
    }
}

export default function EmployeeHomePage() {
    const toast = useToast();
    const newsSheet = useOptionalEmployeeNewsSheet();
    const serverContext = useAttendanceServerContext();
    const [user, setUser] = useState<{ 
        userId?: string;
        name: string; 
        employeeId: string; 
        avatarUrl?: string;
        departmentRel?: { name: string };
        divisionRel?: { name: string };
        positionRel?: { name: string };
        hasSubordinates?: boolean;
        subordinates?: unknown[];
    } | null>(null);
    const [news, setNews] = useState<NewsItem[]>([]);
    const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
    const [cleaningCaps, setCleaningCaps] = useState<{ isReviewer: boolean; isTopViewer: boolean } | null>(null);
    const [equipmentCaps, setEquipmentCaps] = useState<{ canExecute: boolean; canReview: boolean; canTopView: boolean; canApprove: boolean; canManageSettings: boolean } | null>(null);
    const [canMonitorMeeting, setCanMonitorMeeting] = useState<boolean | null>(null);
    const [canAccessAssetTasks, setCanAccessAssetTasks] = useState<boolean | null>(null);
    const [leaveApprovalCaps, setLeaveApprovalCaps] = useState<{ hasAccess: boolean; pendingCount: number }>({
        hasAccess: false,
        pendingCount: 0,
    });
    const [overtimeApprovalCaps, setOvertimeApprovalCaps] = useState<{ hasAccess: boolean; pendingCount: number }>({
        hasAccess: false,
        pendingCount: 0,
    });
    const [loadingData, setLoadingData] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [isAllMenusOpen, setIsAllMenusOpen] = useState(false);
    const [isQuickActionsEditorOpen, setIsQuickActionsEditorOpen] = useState(false);
    const [savingQuickActions, setSavingQuickActions] = useState(false);
    const [quickActionIds, setQuickActionIds] = useState<EmployeeQuickActionId[]>([
        ...DEFAULT_QUICK_ACTION_IDS,
    ]);
    const [greetingRules, setGreetingRules] = useState<GreetingRuleLike[]>([]);
    const [greetingQuotes, setGreetingQuotes] = useState<GreetingQuoteLike[]>([]);
    const [canEditGreeting, setCanEditGreeting] = useState(false);
    const [, setClockTick] = useState(0);

    // Sapaan mengikuti jendela jam; render ulang tiap menit agar batas jam
    // terasa tepat tanpa menunggu refresh konteks server berikutnya.
    useEffect(() => {
        const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;

        const loadHomeData = async () => {
            setLoadingData(true);
            setLoadError("");
            try {
                const [
                    userRes,
                    newsRes,
                    attendanceRes,
                    capsRes,
                    equipCapsRes,
                    monitorCapsRes,
                    greetingRes,
                    assetTaskCapsRes,
                    leaveApprovalCapsRes,
                    overtimeApprovalCapsRes,
                    quickActionsRes,
                ] = await Promise.all([
                    fetch("/api/auth/me", { signal }),
                    fetch("/api/news", { cache: "no-store", signal }),
                    fetch("/api/attendance", { signal }),
                    fetch("/api/employee/cleaning/capabilities", { signal }).catch(() => null),
                    fetch("/api/employee/equipment/capabilities", { signal }).catch(() => null),
                    fetch("/api/employee/meeting-capabilities", { signal }).catch(() => null),
                    fetch("/api/employee/greeting", { cache: "no-store", signal }).catch(() => null),
                    fetch("/api/employee/asset-tasks/capabilities", { cache: "no-store", signal }).catch(() => null),
                    fetch("/api/employee/leave-approvals?countOnly=1", { cache: "no-store", signal }).catch(() => null),
                    fetch("/api/employee/overtime-approvals?countOnly=1", { cache: "no-store", signal }).catch(() => null),
                    fetch("/api/employee/quick-actions", { cache: "no-store", signal }).catch(() => null),
                ]);

                if (signal.aborted) return;
                if (!userRes.ok) throw new Error(await getResponseErrorMessage(userRes, "Gagal memuat data profil."));
                if (!newsRes.ok) throw new Error(await getResponseErrorMessage(newsRes, "Gagal memuat informasi perusahaan."));
                if (!attendanceRes.ok) throw new Error(await getResponseErrorMessage(attendanceRes, "Gagal memuat data kehadiran."));

                const [userData, newsData, attendanceData] = await Promise.all([
                    userRes.json(),
                    newsRes.json(),
                    attendanceRes.json()
                ]);
                if (signal.aborted) return;

                setUser(userData);
                const resolvedUserId = typeof userData?.userId === "string" ? userData.userId : null;
                try {
                    const quickActionsJson =
                        quickActionsRes && quickActionsRes.ok ? await quickActionsRes.json() : null;
                    const serverItems = sanitizeQuickActionIds(quickActionsJson?.items);
                    if (serverItems) {
                        setQuickActionIds(serverItems);
                        if (resolvedUserId) {
                            writeUserQuickActionsCache(resolvedUserId, serverItems);
                        }
                    } else if (resolvedUserId) {
                        const cached = readUserQuickActionsCache(resolvedUserId);
                        if (cached) setQuickActionIds(cached);
                    }
                } catch {
                    if (resolvedUserId) {
                        const cached = readUserQuickActionsCache(resolvedUserId);
                        if (cached) setQuickActionIds(cached);
                    }
                }
                try {
                    const capsJson = capsRes && capsRes.ok ? await capsRes.json() : null;
                    const caps = capsJson?.data;
                    setCleaningCaps(
                        caps && typeof caps.isReviewer === "boolean"
                            ? { isReviewer: caps.isReviewer, isTopViewer: Boolean(caps.isTopViewer) }
                            : { isReviewer: true, isTopViewer: true }
                    );
                } catch {
                    setCleaningCaps({ isReviewer: true, isTopViewer: true });
                }
                try {
                    const equipJson = equipCapsRes && equipCapsRes.ok ? await equipCapsRes.json() : null;
                    const equip = equipJson?.data;
                    setEquipmentCaps(
                        equip && typeof equip.canExecute === "boolean"
                            ? {
                                  canExecute: equip.canExecute,
                                  canReview: Boolean(equip.canReview),
                                  canTopView: Boolean(equip.canTopView),
                                  canApprove: Boolean(equip.canApprove),
                                  canManageSettings: Boolean(equip.canManageSettings),
                              }
                            : null
                    );
                } catch {
                    setEquipmentCaps(null);
                }
                try {
                    const monitorJson = monitorCapsRes && monitorCapsRes.ok ? await monitorCapsRes.json() : null;
                    const canMonitor = monitorJson?.data;
                    setCanMonitorMeeting(canMonitor && typeof canMonitor.canMonitor === "boolean" ? canMonitor.canMonitor : false);
                } catch {
                    setCanMonitorMeeting(false);
                }
                try {
                    const greetingJson = greetingRes && greetingRes.ok ? await greetingRes.json() : null;
                    const greetingData = greetingJson?.data;
                    setGreetingRules(Array.isArray(greetingData?.rules) ? (greetingData.rules as GreetingRuleLike[]) : []);
                    setGreetingQuotes(Array.isArray(greetingData?.quotes) ? (greetingData.quotes as GreetingQuoteLike[]) : []);
                    setCanEditGreeting(Boolean(greetingData?.canEditGreeting));
                } catch {
                    setGreetingRules([]);
                    setGreetingQuotes([]);
                    setCanEditGreeting(false);
                }
                try {
                    const assetTaskJson = assetTaskCapsRes && assetTaskCapsRes.ok ? await assetTaskCapsRes.json() : null;
                    setCanAccessAssetTasks(assetTaskJson?.data?.hasAccess === true);
                } catch {
                    setCanAccessAssetTasks(false);
                }
                try {
                    const leaveAppJson = leaveApprovalCapsRes && leaveApprovalCapsRes.ok ? await leaveApprovalCapsRes.json() : null;
                    setLeaveApprovalCaps({
                        hasAccess: leaveAppJson?.hasAccess === true,
                        pendingCount: typeof leaveAppJson?.pendingCount === "number" ? leaveAppJson.pendingCount : 0,
                    });
                } catch {
                    setLeaveApprovalCaps({ hasAccess: false, pendingCount: 0 });
                }
                try {
                    const otAppJson = overtimeApprovalCapsRes && overtimeApprovalCapsRes.ok ? await overtimeApprovalCapsRes.json() : null;
                    setOvertimeApprovalCaps({
                        hasAccess: otAppJson?.hasAccess === true,
                        pendingCount: typeof otAppJson?.pendingCount === "number" ? otAppJson.pendingCount : 0,
                    });
                } catch {
                    setOvertimeApprovalCaps({ hasAccess: false, pendingCount: 0 });
                }
                setNews(Array.isArray(newsData) ? sortNewsItems(newsData as NewsItem[]) : []);
                setAttendance(Array.isArray(attendanceData) ? attendanceData : []);
            } catch (err) {
                if (signal.aborted) return;
                reportClientError("EmployeeHomePage", "Gagal memuat data beranda employee", err);
                const message = err instanceof Error ? err.message : "Gagal memuat data beranda.";
                setLoadError(message);
                toast(message, "error");
            } finally {
                if (!signal.aborted) {
                    setLoadingData(false);
                }
            }
        };

        void loadHomeData();
        return () => controller.abort();
    }, [toast]);

    const attendanceDate = serverContext.context?.shiftDate;
    const todayRecord = attendanceDate ? attendance.find((record) => record.date === attendanceDate) : undefined;

    const getStatusLabel = (s: string) => {
        switch (s) { case "present": return "Hadir Tepat Waktu"; case "late": return "Terlambat"; default: return s; }
    };

    const greetingMoment = serverContext.displayWibDate
        && serverContext.displayWibHour !== null
        && serverContext.displayWibMinute !== null
        ? {
            wibDate: serverContext.displayWibDate,
            hour: serverContext.displayWibHour,
            minute: serverContext.displayWibMinute,
        }
        : null;
    const activeGreeting = greetingMoment
        ? resolveGreetingForMoment(greetingRules, greetingMoment, greetingQuotes)
        : FALLBACK_GREETING;

    const menuCapabilities = useMemo<EmployeeMenuCapabilities>(
        () => ({
            hasSubordinates: Boolean(user?.hasSubordinates),
            canReviewCleaning: cleaningCaps ? cleaningCaps.isReviewer : null,
            canTopViewCleaning: cleaningCaps ? cleaningCaps.isTopViewer : null,
            canUseEquipment: equipmentCaps
                ? equipmentCaps.canExecute
                    || equipmentCaps.canReview
                    || equipmentCaps.canTopView
                    || equipmentCaps.canApprove
                : null,
            canExecuteEquipment: equipmentCaps ? equipmentCaps.canExecute : null,
            canReviewEquipment: equipmentCaps ? equipmentCaps.canReview : null,
            canTopViewEquipment: equipmentCaps ? equipmentCaps.canTopView : null,
            canApproveEquipment: equipmentCaps ? equipmentCaps.canApprove : null,
            canManageEquipmentSettings: equipmentCaps ? equipmentCaps.canManageSettings : null,
            canMonitorMeeting,
            canEditGreeting,
            canAccessAssetTasks,
            canApproveLeave: leaveApprovalCaps.hasAccess || overtimeApprovalCaps.hasAccess,
        }),
        [
            user?.hasSubordinates,
            cleaningCaps,
            equipmentCaps,
            canMonitorMeeting,
            canEditGreeting,
            canAccessAssetTasks,
            leaveApprovalCaps.hasAccess,
            overtimeApprovalCaps.hasAccess,
        ],
    );

    const visibleQuickActions = useMemo(
        () => resolveVisibleQuickActionMenus(quickActionIds, menuCapabilities),
        [quickActionIds, menuCapabilities],
    );

    const handleSaveQuickActions = useCallback(
        async (nextIds: EmployeeQuickActionId[]) => {
            setSavingQuickActions(true);
            try {
                const res = await fetch("/api/employee/quick-actions", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ items: nextIds }),
                });
                if (!res.ok) {
                    throw new Error(
                        await getResponseErrorMessage(
                            res,
                            "Susunan menu cepat belum dapat disimpan.",
                        ),
                    );
                }
                const payload = (await res.json()) as { items?: unknown };
                const saved = sanitizeQuickActionIds(payload.items) ?? nextIds;
                setQuickActionIds(saved);
                if (user?.userId) {
                    writeUserQuickActionsCache(user.userId, saved);
                }
                setIsQuickActionsEditorOpen(false);
                toast("Menu cepat beranda diperbarui.", "success");
            } catch (err) {
                reportClientError(
                    "EmployeeHomePage",
                    "Gagal menyimpan susunan menu cepat",
                    err,
                );
                toast(
                    err instanceof Error
                        ? err.message
                        : "Susunan menu cepat belum dapat disimpan.",
                    "error",
                );
            } finally {
                setSavingQuickActions(false);
            }
        },
        [toast, user?.userId],
    );

    return (
        <div className="space-y-5">
            
            {/* ─── Header ──────────────────────────────────────── */}
            <div className="grid grid-cols-[1fr_auto] items-center gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    {user?.avatarUrl ? (
                        <img src={user.avatarUrl} alt="Avatar" className="w-12 h-12 rounded-full object-cover border-2 border-[var(--card)] ring-1 ring-[var(--border)] shrink-0" />
                    ) : (
                        <div className="w-12 h-12 rounded-full bg-[var(--primary)] text-white flex items-center justify-center text-lg font-bold border-2 border-[var(--card)] ring-1 ring-[var(--border)] shrink-0">
                            {user?.name?.charAt(0).toUpperCase() ?? "U"}
                        </div>
                    )}
                    <div className="min-w-0">
                        <h1 className="text-base font-extrabold tracking-tight text-[var(--text-primary)] leading-tight truncate">
                            {stripGelar(user?.name) || "Sobat"}
                        </h1>
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)] leading-tight truncate">
                            {user?.positionRel?.name ?? "Karyawan"}
                        </p>
                    </div>
                </div>
                <div className="text-right shrink-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] leading-tight">
                        {serverContext.displayWibDate
                            ? new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${serverContext.displayWibDate}T00:00:00+07:00`))
                            : "Menunggu waktu server"}
                    </p>
                    <p className="text-lg font-bold font-mono tracking-tighter text-[var(--text-primary)] leading-tight mt-0.5">
                        {serverContext.displayWibTime?.slice(0, 5) ?? "--:--"} WIB
                    </p>
                </div>
            </div>

            <PushNotificationManager />

            {loadingData && (
                <div className="emp-surface px-4 py-3 flex items-center gap-3 text-sm text-[var(--text-secondary)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--primary)]" />
                    <span>Memuat data beranda...</span>
                </div>
            )}

            {loadError && (
                <FeedbackMessage variant="error">{loadError}</FeedbackMessage>
            )}

            {(!serverContext.isFresh || !serverContext.isOnline) && (
                <FeedbackMessage variant="warning" role="status">
                    <div className="flex items-start justify-between gap-3">
                        <span>
                            {serverContext.isOnline ? "Konteks waktu server belum segar." : "Perangkat offline."} Waktu yang terlihat adalah snapshot server terakhir dan tidak digunakan untuk mengirim presensi.
                        </span>
                        <button type="button" onClick={() => void serverContext.refresh()} className="font-bold underline text-[var(--primary)] shrink-0 min-h-11">Coba lagi</button>
                    </div>
                </FeedbackMessage>
            )}

            {/* ─── Greeting ────────────────────────────────────── */}
            <figure className="border-l-2 border-[var(--primary)] pl-3 py-0.5">
                <blockquote className="text-[13px] font-semibold italic leading-snug text-[var(--text-primary)]">
                    {activeGreeting.greeting}
                </blockquote>
                <figcaption className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    {activeGreeting.subGreeting}
                </figcaption>
                {activeGreeting.authorName && (
                    <p className="text-[11px] font-medium text-[var(--text-muted)] mt-1">
                        — {activeGreeting.authorName}
                    </p>
                )}
            </figure>

            {/* ─── Banner Persetujuan Cuti Tim (untuk Atasan Langsung) ─── */}
            {leaveApprovalCaps.pendingCount > 0 && (
                <Link
                    href="/employee/monitoring/cuti"
                    className="block rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 transition-all hover:opacity-95 active:scale-[0.99]"
                >
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                                <CalendarCheck2 className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-[var(--text-primary)] leading-snug">
                                    {leaveApprovalCaps.pendingCount} pengajuan cuti tim menunggu persetujuan Anda
                                </p>
                                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                                    Tinjau sekarang agar jadwal tim dan catatan HR segera terbarui.
                                </p>
                            </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[var(--warning)] shrink-0" />
                    </div>
                </Link>
            )}

            {/* ─── Banner Persetujuan Lembur Tim (untuk Atasan Langsung) ─── */}
            {overtimeApprovalCaps.pendingCount > 0 && (
                <Link
                    href="/employee/monitoring/lembur"
                    className="block rounded-2xl border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 transition-all hover:opacity-95 active:scale-[0.99]"
                >
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                                <Clock className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-[var(--text-primary)] leading-snug">
                                    {overtimeApprovalCaps.pendingCount} pengajuan lembur tim menunggu persetujuan Anda
                                </p>
                                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                                    Tinjau sekarang agar catatan lembur dan informasi HR segera terbarui.
                                </p>
                            </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[var(--warning)] shrink-0" />
                    </div>
                </Link>
            )}

            {/* ─── Quick Actions (Dinamis & Dapat Diatur) ──────── */}
            <section aria-label="Menu Cepat" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">
                        Menu Cepat
                    </h2>
                    <button
                        type="button"
                        disabled={loadingData}
                        onClick={() => setIsQuickActionsEditorOpen(true)}
                        aria-label="Atur menu cepat beranda"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] shadow-sm transition-all duration-150 hover:border-[color-mix(in_srgb,var(--primary)_45%,transparent)] hover:text-[var(--primary)] active:scale-95 disabled:opacity-50 disabled:pointer-events-none"
                    >
                        <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                        <span>Atur</span>
                    </button>
                </div>

                <div className="grid grid-cols-4 gap-y-4 gap-x-2">
                    {visibleQuickActions.map((item) => {
                        const Icon = EMPLOYEE_MENU_ICONS[item.id];
                        const badgeCount =
                            item.id === "monitoring" && leaveApprovalCaps.pendingCount > 0
                                ? leaveApprovalCaps.pendingCount
                                : 0;

                        return (
                            <Link key={item.id} href={item.href} className="flex flex-col items-center gap-1.5 group">
                                <div className={`relative w-[52px] h-[52px] rounded-2xl ${item.bg} border border-[var(--border)] flex items-center justify-center transition-all duration-200 active:scale-95 group-hover:border-[var(--primary)]`}>
                                    <Icon className={`w-[22px] h-[22px] ${item.color} stroke-[1.6]`} />
                                    {badgeCount > 0 && (
                                        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                                            {badgeCount}
                                        </span>
                                    )}
                                </div>
                                <span className="text-[10px] font-semibold text-[var(--text-secondary)] text-center leading-tight">
                                    {item.label}
                                </span>
                            </Link>
                        );
                    })}

                    <button
                        type="button"
                        onClick={() => setIsAllMenusOpen(true)}
                        aria-label="Buka semua menu dan layanan WITS"
                        className="flex flex-col items-center gap-1.5 group"
                    >
                        <div className="w-[52px] h-[52px] rounded-2xl bg-[var(--accent)] border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] flex items-center justify-center transition-all duration-200 active:scale-95 group-hover:border-[var(--primary)]">
                            <LayoutGrid className="w-[22px] h-[22px] text-[var(--primary)] stroke-[1.6]" />
                        </div>
                        <span className="text-[10px] font-semibold text-[var(--text-secondary)] group-hover:text-[var(--primary)] transition-colors text-center leading-tight">
                            Lainnya
                        </span>
                    </button>
                </div>
            </section>

            {/* ─── Kalender Global ─────────────────────────────── */}
            <CompanyCalendarCompact
                scope="employee"
                viewerKey={user?.userId}
                serverWibDate={serverContext.displayWibDate}
            />

            {/* ─── Informasi / Pengumuman ──────────────────────── */}
            <div className="emp-surface overflow-hidden">
                <div className="flex items-center justify-between px-4 pt-4 pb-2">
                    <h2 className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5" /> Informasi
                    </h2>
                    {news.length > 0 && (
                        <Link href="/employee/news" className="text-[10px] font-bold text-[var(--text-muted)] hover:text-[var(--text-secondary)] uppercase tracking-wide transition-colors">
                            Lihat Semua
                        </Link>
                    )}
                </div>

                {loadingData ? (
                    <div className="px-4 pb-5 pt-3 text-center">
                        <Loader2 className="w-5 h-5 animate-spin text-[var(--primary)] opacity-60 mx-auto" />
                    </div>
                ) : loadError ? (
                    <div className="px-4 pb-5 pt-3 text-center">
                        <p className="text-xs font-medium text-[var(--destructive-text)]">Informasi belum dapat dimuat.</p>
                    </div>
                ) : news.length === 0 ? (
                    <div className="px-4 pb-5 pt-3 text-center">
                        <p className="text-xs font-medium text-[var(--text-muted)]">Tidak ada informasi aktif.</p>
                    </div>
                ) : (
                    <div className="flex flex-col">
                        {news.slice(0, 6).map((item, index) => {
                            const hasBadges = item.isPinned || item.audience === "SELECTED";
                            const rowBody = (
                                <div className="flex gap-3 items-center">
                                    <div className="w-1.5 h-1.5 rounded-full bg-[color-mix(in_srgb,var(--primary)_60%,transparent)] shrink-0" />
                                    <div className="min-w-0 flex-1">
                                        {hasBadges && (
                                            <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                                {item.isPinned && <PinnedNewsBadge />}
                                                {item.audience === "SELECTED" && (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 px-1.5 py-0.5 text-[10px] font-bold">
                                                        <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                                        Khusus Anda
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                        <p className="text-[13px] font-medium text-[var(--text-secondary)] leading-snug line-clamp-2">
                                            {item.title}
                                        </p>
                                        <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                                            {formatDisplayDateTime(item.createdAt)}
                                        </p>
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 ml-auto" />
                                </div>
                            );

                            return (
                                <div key={item.id}>
                                    {newsSheet ? (
                                        <button
                                            type="button"
                                            onClick={() => newsSheet.openNewsItem(item)}
                                            className="w-full text-left block px-4 py-3.5 hover:bg-[color-mix(in_srgb,var(--secondary)_60%,transparent)] transition-colors"
                                        >
                                            {rowBody}
                                        </button>
                                    ) : (
                                        <Link
                                            href={`/employee/news?id=${item.id}`}
                                            className="block px-4 py-3.5 hover:bg-[color-mix(in_srgb,var(--secondary)_60%,transparent)] transition-colors"
                                        >
                                            {rowBody}
                                        </Link>
                                    )}
                                    {index < Math.min(news.length, 6) - 1 && (
                                        <div className="h-px bg-[var(--secondary)] mx-4" />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* ─── All Menus Bottom Sheet ──────────────────────── */}
            <AllMenusSheet
                isOpen={isAllMenusOpen}
                onClose={() => setIsAllMenusOpen(false)}
                {...menuCapabilities}
                pendingLeaveApprovalCount={leaveApprovalCaps.pendingCount}
                onCustomizeQuickActions={
                    loadingData ? undefined : () => setIsQuickActionsEditorOpen(true)
                }
            />

            {/* ─── Quick Actions Customizer Sheet ─────────────── */}
            <QuickActionsCustomizerSheet
                isOpen={isQuickActionsEditorOpen}
                onClose={() => setIsQuickActionsEditorOpen(false)}
                currentIds={quickActionIds}
                capabilities={menuCapabilities}
                saving={savingQuickActions}
                onSave={handleSaveQuickActions}
            />

        </div>
    );
}

