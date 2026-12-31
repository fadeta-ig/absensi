"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import {
    Home, Camera, ClipboardList, FileText, CalendarOff,
    Newspaper, NotebookPen, MapPinned, Clock4, Users, Monitor, User,
    CalendarCheck, CalendarClock, CalendarDays, Wrench, Eye, SlidersHorizontal, MessageSquareHeart, Ticket,
} from "lucide-react";
import AppShell, { AppShellLoading, AppShellUser, NavItem } from "@/components/layout/AppShell";
import PasskeyPrompt from "@/components/PasskeyPrompt";
import { EmployeeNotificationPanel } from "@/components/layout/EmployeeNotificationPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { storeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { subscribeAuthChanged } from "@/lib/authEvents";
import { canUseEmployeePortal, getLandingPath } from "@/lib/permissions";
import { reportClientError } from "@/lib/clientErrors";
import { useEmployeeLogout } from "@/hooks/useEmployeeLogout";
import { EmployeeDraftProvider } from "@/components/employee/EmployeeDraftContext";
import { EmployeeNewsSheetProvider } from "@/components/news/EmployeeNewsSheetContext";
import { ACTIVE_SEASONAL_THEME } from "@/lib/constants/seasonalTheme";

// Code-split dekorasi bottom-nav per tema agar tema nonaktif tidak masuk bundle awal client
const ChristmasBottomNavSnow = dynamic(
    () => import("@/components/ChristmasDecorations").then((m) => m.ChristmasBottomNavSnow),
    { ssr: false }
);
const NewYearBottomNavCrown = dynamic(
    () => import("@/components/NewYearDecorations").then((m) => m.NewYearBottomNavCrown),
    { ssr: false }
);
import {
    buildOwnerScope,
    clearAllEmployeeDrafts,
    syncActiveDraftOwner,
} from "@/lib/formPersistence";

interface EmployeeSessionUser extends AppShellUser {
    userId?: string;
}


const navItems: NavItem[] = [
    { href: "/employee", icon: Home, label: "Beranda" },
    { href: "/employee/attendance", icon: Camera, label: "Presensi" },
    { href: "/employee/attendance-history", icon: ClipboardList, label: "Riwayat" },
    { href: "/employee/schedule", icon: CalendarDays, label: "Jadwal" },
    { href: "/employee/attendance/correction", icon: FileText, label: "Koreksi" },
    { href: "/employee/visits", icon: MapPinned, label: "Kunjungan" },
    { href: "/employee/overtime", icon: Clock4, label: "Lembur" },
    { href: "/employee/payslip", icon: FileText, label: "Slip Gaji" },
    { href: "/employee/leave", icon: CalendarOff, label: "Cuti" },
    { href: "/employee/documents", icon: FileText, label: "Dokumen" },
    { href: "/employee/assets", icon: Monitor, label: "Aset Saya" },
    { href: "/employee/asset-tasks", icon: Ticket, label: "Penanganan Aset" },
    { href: "/employee/equipment", icon: Wrench, label: "Inspeksi Alat" },
    { href: "/employee/equipment/settings", icon: SlidersHorizontal, label: "Pengaturan Alat" },
    { href: "/employee/news", icon: Newspaper, label: "Berita" },
    { href: "/employee/appointments", icon: CalendarClock, label: "E Meeting" },
    {
        href: "/employee/my-tasks",
        icon: ClipboardList,
        label: "Tugas Saya",
        alsoMatchPaths: ["/employee/my-tasks", "/employee/capa"],
        excludeMatchPaths: ["/employee/my-tasks/monitoring"],
    },
    { href: "/employee/my-tasks/monitoring", icon: Eye, label: "Pantau Tugas" },
    { href: "/employee/green-meeting", icon: CalendarCheck, label: "Green Meeting" },
    { href: "/employee/todos", icon: NotebookPen, label: "To-Do" },
    { href: "/employee/anonymous-sharing", icon: MessageSquareHeart, label: "Sharing Anonim" },
    { href: "/employee/profile", icon: User, label: "Profil" },
];

function MobileBottomNav({ items, pathname, onNavigate }: {
    items: NavItem[];
    pathname: string;
    onNavigate: (href: string) => void;
}) {
    // Mobile nav items: Beranda, Riwayat, Presensi, Koreksi, Profil
    const mobileItems = [
        items.find(i => i.href === "/employee"),
        items.find(i => i.href === "/employee/attendance-history"),
        items.find(i => i.href === "/employee/attendance"),
        items.find(i => i.href === "/employee/attendance/correction"),
        items.find(i => i.href === "/employee/profile"),
    ];

    const isChristmas = ACTIVE_SEASONAL_THEME === "christmas";
    const isNewYear = ACTIVE_SEASONAL_THEME === "new-year-2027";
    const hasSeasonalRim = isChristmas || isNewYear;

    return (
        <div className="fixed bottom-0 left-0 right-0 z-50 lg:hidden pointer-events-none px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <nav
                className={`pointer-events-auto bg-white/60 dark:bg-[#121212]/60 backdrop-blur-2xl backdrop-saturate-[1.8] border border-white/40 dark:border-white/10 rounded-[2rem] flex items-center justify-around pb-2 px-2 shadow-[0_8px_32px_rgba(0,0,0,0.12),inset_0_1px_1px_rgba(255,255,255,0.6)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.4),inset_0_1px_1px_rgba(255,255,255,0.05)] relative ${
                    hasSeasonalRim ? "pt-2.5" : "pt-2"
                }`}
            >
                {/* Dekorasi musiman custom SVG di tepi atas MobileBottomNav (Natal / Tahun Baru 2027) */}
                {isChristmas && <ChristmasBottomNavSnow />}
                {isNewYear && <NewYearBottomNavCrown />}

                {/* Ambient liquid glow behind the nav */}
                <div className="absolute inset-0 rounded-[2rem] bg-gradient-to-r from-primary/10 via-transparent to-accent/10 blur-xl -z-10" />

                {mobileItems.map((item) => {
                    if (!item) return null;
                    const isActive = pathname === item.href;
                    const Icon = item.icon;

                    return (
                        <button
                            key={item.href}
                            onClick={() => onNavigate(item.href!)}
                            className="group relative flex flex-col items-center gap-1.5 py-2 px-3 min-w-[64px] transition-all duration-300"
                        >
                            {/* Active pill glassmorphism background */}
                            {isActive && (
                                <div className="absolute inset-0 bg-primary/10 dark:bg-primary/20 rounded-2xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] transition-opacity duration-300" />
                            )}
                            
                            {/* Icon with 3D lift on active/hover */}
                            <div className="relative z-10 transition-transform duration-300 ease-out group-hover:-translate-y-1">
                                <Icon className={`w-5 h-5 transition-colors duration-300 ${isActive ? "text-[var(--primary)] drop-shadow-sm" : "text-[var(--text-muted)] group-hover:text-[color-mix(in_srgb,var(--primary)_70%,transparent)]"}`} />
                            </div>
                            
                            <span className={`text-[10px] font-semibold relative z-10 transition-colors duration-300 ${isActive ? "text-[var(--primary)]" : "text-[var(--text-muted)]"}`}>
                                {item.label}
                            </span>
                        </button>
                    );
                })}
            </nav>
        </div>
    );
}

export default function EmployeeLayout({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const pathname = usePathname();
    const [user, setUser] = useState<EmployeeSessionUser | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const { logout: handleLogout, loggingOut } = useEmployeeLogout();
    const [equipmentVisible, setEquipmentVisible] = useState(false);
    const [equipmentSettingsVisible, setEquipmentSettingsVisible] = useState(false);
    const [monitorVisible, setMonitorVisible] = useState(false);
    const [assetTasksVisible, setAssetTasksVisible] = useState(false);
    const [assetTasksOpenCount, setAssetTasksOpenCount] = useState(0);
    const [leaveApprovalsVisible, setLeaveApprovalsVisible] = useState(false);
    const [leaveApprovalsPendingCount, setLeaveApprovalsPendingCount] = useState(0);
    const [overtimeApprovalsVisible, setOvertimeApprovalsVisible] = useState(false);
    const [overtimeApprovalsPendingCount, setOvertimeApprovalsPendingCount] = useState(0);
    const fetchedRef = useRef(false);

    const checkAuth = useCallback(async () => {
        setAuthChecked(false);
        setUser(null);

        try {
            const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
            if (!res.ok) {
                storeAuthRedirectMessage("Sesi Anda berakhir atau belum login. Silakan masuk kembali.");
                router.replace("/");
                return;
            }
            const data = await res.json();
            const principal = {
                roles: Array.isArray(data.roles) ? data.roles : [],
                permissions: Array.isArray(data.permissions) ? data.permissions : [],
                employeeId: data.employeeId ?? null,
            };
            if (!canUseEmployeePortal(principal)) {
                storeAuthRedirectMessage("Akses dialihkan sesuai role akun Anda.");
                router.replace(getLandingPath(principal));
                return;
            }
            const ownerScope = buildOwnerScope(data.userId ?? data.employeeId, data.employeeId);
            if (ownerScope) {
                syncActiveDraftOwner(ownerScope);
            }
            setUser({
                ...data,
                hasSubordinates:
                    typeof data.hasSubordinates === "boolean"
                        ? data.hasSubordinates
                        : Array.isArray(data.subordinates) && data.subordinates.length > 0,
            });
        } catch (error) {
            reportClientError("EmployeeLayout", "Gagal memverifikasi sesi employee", error);
            storeAuthRedirectMessage("Sesi tidak dapat diverifikasi. Silakan masuk kembali.");
            router.replace("/");
        } finally {
            setAuthChecked(true);
        }
    }, [router]);

    useEffect(() => {
        if (fetchedRef.current) return;
        fetchedRef.current = true;
        void checkAuth();
    }, [checkAuth]);

    // Pantau Tugas tampil bila terdaftar sebagai pemantau (WIG002).
    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        fetch("/api/my-tasks/capabilities", { credentials: "same-origin", cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((json: unknown) => {
                if (cancelled || !json || typeof json !== "object") return;
                const data = (json as { data?: { canMonitor?: boolean } }).data;
                if (data?.canMonitor === true) setMonitorVisible(true);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [user]);
    // Inspeksi Alat tampil bila ditugaskan WIG002 (canExecute) atau QC (canReview) —
    // kecuali atasan murni (topViewer tanpa peran QC).
    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        fetch("/api/employee/equipment/capabilities", { credentials: "same-origin", cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((json: unknown) => {
                if (cancelled || !json || typeof json !== "object") return;
                const data = (json as { data?: { canExecute?: boolean; canReview?: boolean; canTopView?: boolean; canManageSettings?: boolean } }).data;
                const isTopOnly = data?.canTopView === true && data?.canReview !== true;
                if ((data?.canExecute || data?.canReview) && !isTopOnly) setEquipmentVisible(true);
                if (data?.canManageSettings === true) setEquipmentSettingsVisible(true);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [user]);

    // Penanganan Aset tampil otomatis bila karyawan pernah/sedang didelegasikan tiket aset oleh WIG002.
    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        fetch("/api/employee/asset-tasks/capabilities", { credentials: "same-origin", cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((json: unknown) => {
                if (cancelled || !json || typeof json !== "object") return;
                const data = (json as { data?: { hasAccess?: boolean; openCount?: number } }).data;
                if (data?.hasAccess === true) {
                    setAssetTasksVisible(true);
                    setAssetTasksOpenCount(typeof data.openCount === "number" ? data.openCount : 0);
                }
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [user, pathname]);

    // Persetujuan Cuti & Lembur Tim tampil otomatis bagi atasan langsung (punya bawahan aktif atau riwayat approval).
    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        Promise.all([
            fetch("/api/employee/leave-approvals?countOnly=1", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .catch(() => null),
            fetch("/api/employee/overtime-approvals?countOnly=1", { credentials: "same-origin", cache: "no-store" })
                .then((res) => (res.ok ? res.json() : null))
                .catch(() => null),
        ])
            .then(([leaveJson, overtimeJson]) => {
                if (cancelled) return;
                if (leaveJson && typeof leaveJson === "object") {
                    const data = leaveJson as { hasAccess?: boolean; pendingCount?: number };
                    setLeaveApprovalsVisible(data.hasAccess === true);
                    setLeaveApprovalsPendingCount(typeof data.pendingCount === "number" ? data.pendingCount : 0);
                }
                if (overtimeJson && typeof overtimeJson === "object") {
                    const data = overtimeJson as { hasAccess?: boolean; pendingCount?: number };
                    setOvertimeApprovalsVisible(data.hasAccess === true);
                    setOvertimeApprovalsPendingCount(typeof data.pendingCount === "number" ? data.pendingCount : 0);
                }
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [user, pathname]);

    useEffect(() => subscribeAuthChanged((event) => {
        if (event.reason === "logout") {
            clearAllEmployeeDrafts();
            setUser(null);
            setAuthChecked(true);
            router.replace("/");
            return;
        }

        void checkAuth();
    }), [checkAuth, router]);

    const handleNavigate = useCallback((href: string) => {
        router.push(href);
    }, [router]);

    const handleNotificationAccessDenied = useCallback(() => {
        void checkAuth();
    }, [checkAuth]);

    if (!authChecked || !user) {
        return <AppShellLoading message="Memuat..." />;
    }

    // Menu Management: satu pintu Monitoring Tim (memuat Anggota Tim + Cuti Tim + Lembur Tim + Profil 360)
    const showManagementSection = Boolean(user.hasSubordinates || leaveApprovalsVisible || overtimeApprovalsVisible);
    const totalTeamPendingCount = leaveApprovalsPendingCount + overtimeApprovalsPendingCount;
    const monitoringNav = showManagementSection ? (
        <div className="mt-4 pt-4 border-t border-[var(--border)]">
            <p className="text-[10px] font-bold text-[var(--text-muted)] px-3 mb-2 uppercase tracking-widest">
                Management
            </p>
            <button
                onClick={() => router.push("/employee/monitoring")}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 w-full text-left ${pathname.startsWith("/employee/monitoring")
                    ? "bg-[var(--primary)] text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)]"
                    }`}
            >
                <span className="flex items-center gap-3 min-w-0">
                    <Users className="w-[18px] h-[18px] shrink-0" />
                    <span className="truncate">Monitoring Tim</span>
                </span>
                {totalTeamPendingCount > 0 && (
                    <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${pathname.startsWith("/employee/monitoring")
                            ? "bg-white/20 text-white"
                            : "bg-amber-500 text-white"
                            }`}
                    >
                        {totalTeamPendingCount}
                    </span>
                )}
            </button>
        </div>
    ) : null;

    return (
        <EmployeeNewsSheetProvider viewerKey={user.userId ?? user.employeeId}>
            <AppShell
                user={user}
                navItems={
                    navItems
                        .filter(
                            (i) =>
                                (i.href !== "/employee/asset-tasks" || assetTasksVisible) &&
                                (i.href !== "/employee/equipment" || equipmentVisible) &&
                                (i.href !== "/employee/equipment/settings" || equipmentSettingsVisible) &&
                                (i.href !== "/employee/my-tasks/monitoring" || monitorVisible)
                        )
                        .map((i) =>
                            i.href === "/employee/asset-tasks" && assetTasksOpenCount > 0
                                ? { ...i, badge: assetTasksOpenCount }
                                : i
                        )
                }
                mobileTitle="WITS"
                storageKey="employee-sidebar-collapsed"
                onLogout={handleLogout}
                logoutLoading={loggingOut}
                hideMobileHamburger={true}
                seasonalTheme={true}
                extraNav={monitoringNav}
                mobileHeaderRight={
                    <div className="flex items-center gap-1">
                        <ThemeToggle />
                        <EmployeeNotificationPanel
                            enabled={Boolean(user.employeeId && user.permissions?.includes("employee.self"))}
                            onAccessDenied={handleNotificationAccessDenied}
                        />
                    </div>
                }
                mobileBottomNav={
                    <MobileBottomNav
                        items={navItems}
                        pathname={pathname}
                        onNavigate={handleNavigate}
                    />
                }
            >
                <EmployeeDraftProvider userId={user.userId ?? user.employeeId} employeeId={user.employeeId}>
                    <div className={`w-full min-w-0 mx-auto ${pathname.startsWith("/employee/green-meeting") || pathname.startsWith("/employee/monitoring") || pathname.startsWith("/employee/attendance-history") || pathname.startsWith("/employee/appointments") || pathname.startsWith("/employee/equipment/settings") || pathname.startsWith("/employee/greeting-settings") || pathname.startsWith("/employee/asset-tasks") || pathname.startsWith("/employee/my-tasks") || pathname.startsWith("/employee/capa") ? "max-w-4xl" : "max-w-md"}`}>
                        {children}
                    </div>
                </EmployeeDraftProvider>
                <PasskeyPrompt ownerKey={user.employeeId} />
            </AppShell>
        </EmployeeNewsSheetProvider>
    );
}
