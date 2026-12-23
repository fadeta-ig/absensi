"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import {
    LayoutDashboard,
    Users,
    ClipboardList,
    CalendarOff,
    Megaphone,
    MapPinned,
    FileDown,
    Database,
    Settings2,
    Package,
    FileText,
    ShieldAlert,
    Cake,
    CalendarCheck,
    HeartPulse,
    MessageSquareText,
    ShieldCheck,
    Briefcase,
} from "lucide-react";
import NotificationCenter from "@/components/NotificationCenter";
import PushNotificationManager from "@/components/PushNotificationManager";
import { unsubscribePush } from "@/lib/pushClient";
import AppShell, { AppShellLoading, AppShellUser, NavItem } from "@/components/layout/AppShell";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/Toast";
import { storeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { CAPA_COMING_SOON_SHORT_BADGE, CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { clearAuthApiCaches, notifyAuthChanged, subscribeAuthChanged } from "@/lib/authEvents";
import { canManageHr, getLandingPath } from "@/lib/permissions";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

const navItems: NavItem[] = [
    { href: "/dashboard", icon: LayoutDashboard, label: "Dashboard" },
    { href: "/dashboard/attendance", icon: ClipboardList, label: "Presensi" },
    { href: "/dashboard/visits", icon: MapPinned, label: "Kunjungan" },
    { href: "/dashboard/leave", icon: CalendarOff, label: "Cuti" },
    { href: "/dashboard/birthdays", icon: Cake, label: "Ulang Tahun" },
    { href: "/dashboard/stressmeter", icon: HeartPulse, label: "Stressmeter" },
    {
        label: "Master Data",
        icon: Database,
        subItems: [
            { href: "/dashboard/employees", label: "Karyawan" },
            { href: "/dashboard/shifts", label: "Jam Kerja" },
            { href: "/dashboard/shifts/roster", label: "Roster Shift" },
            { href: "/dashboard/shifts/smart-rotation", label: "Rotasi 3-Shift Otomatis" },
            { href: "/dashboard/master-data", label: "Pengaturan Data" },
        ],
    },
    {
        label: "Master Payroll",
        icon: Settings2,
        subItems: [
            { href: "/dashboard/overtime", label: "Lembur" },
            { href: "/dashboard/payroll", label: "Payroll" },
            { href: "/dashboard/master-payroll", label: "Pengaturan Payroll" },
            { href: "/dashboard/pph21-calculator", label: "Kalkulator PPh 21" },
            { href: "/dashboard/bpjs-calculator", label: "Kalkulator BPJS" },
            { href: "/dashboard/overtime-calculator", label: "Kalkulator Lembur" },
        ],
    },
    { href: "/dashboard/reports", icon: FileDown, label: "Laporan" },
    { href: "/dashboard/audit", icon: ShieldAlert, label: "Audit Trail" },
    { href: "/dashboard/news", icon: Megaphone, label: "WITS News" },
    { href: "/dashboard/letter-requests", icon: FileText, label: "Surat Karyawan" },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const toast = useToast();
    const [user, setUser] = useState<AppShellUser | null>(null);
    const [authChecked, setAuthChecked] = useState(false);
    const [categories, setCategories] = useState<{ id: string; name: string; prefix: string }[]>([]);
    const [loggingOut, setLoggingOut] = useState(false);
    const fetchedRef = useRef(false);

    const checkAuth = useCallback(async () => {
        setAuthChecked(false);
        setUser(null);

        try {
            const meRes = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });

            if (!meRes.ok) {
                storeAuthRedirectMessage("Sesi Anda berakhir atau belum login. Silakan masuk kembali.");
                router.replace("/");
                return;
            }

            const data = await meRes.json();
            const principal = {
                roles: Array.isArray(data.roles) ? data.roles : [],
                permissions: Array.isArray(data.permissions) ? data.permissions : [],
                employeeId: data.employeeId ?? null,
            };
            if (!canManageHr(principal)) {
                storeAuthRedirectMessage("Akses dialihkan sesuai role akun Anda.");
                router.replace(getLandingPath(principal));
                return;
            }

            setUser(data);

            const catRes = await fetch("/api/assets/categories");
            if (catRes.ok) {
                const catData = await catRes.json();
                setCategories(catData);
            }
        } catch (error) {
            reportClientError("DashboardLayout", "Gagal memverifikasi sesi dashboard", error);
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

    useEffect(() => subscribeAuthChanged((event) => {
        if (event.reason === "logout") {
            setUser(null);
            setAuthChecked(true);
            router.replace("/");
            return;
        }

        void checkAuth();
    }), [checkAuth, router]);

    const handleLogout = useCallback(async () => {
        if (loggingOut) return;
        setLoggingOut(true);
        toast("Memproses logout...", "info");
        try {
            await unsubscribePush();
            const res = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal logout."));
            await clearAuthApiCaches();
            notifyAuthChanged("logout");
            router.replace("/");
        } catch (error) {
            reportClientError("DashboardLayout", "Logout dashboard gagal", error);
            toast(error instanceof Error ? error.message : "Gagal logout.", "error");
            setLoggingOut(false);
        }
    }, [loggingOut, router, toast]);

    const handleNotificationAccessDenied = useCallback(() => {
        void checkAuth();
    }, [checkAuth]);

    if (!authChecked || !user) {
        return <AppShellLoading message="Memuat Dashboard..." />;
    }

    // Susun item menu dinamis
    const dynamicNavItems: NavItem[] = [
        ...navItems,
        ...(user.permissions?.includes("user.manage") ? [{
            href: "/dashboard/users",
            icon: Users,
            label: "User",
        }] : []),
        {
            label: "Aset Perusahaan",
            icon: Package,
            subItems: [
                { href: "/dashboard/assets", label: "Semua Aset" },
                ...categories.map(cat => ({
                    href: `/dashboard/assets?category=${cat.prefix}`,
                    label: cat.name
                }))
            ],
        },
        {
            href: "/dashboard/green-meeting",
            icon: CalendarCheck,
            label: "Green Meeting (GA)",
        },
        ...(user.username === "WIG001" ? [{
            href: "/dashboard/surat-tugas",
            icon: Briefcase,
            label: "Surat Tugas",
            alsoMatchPaths: ["/dashboard/surat-tugas"],
        }] : []),
        ...(user.username === "WIG001" ? [{
            icon: MessageSquareText,
            label: "Sapaan Beranda",
            subItems: [
                { href: "/dashboard/greeting-settings", label: "Aturan Sapaan" },
                { href: "/dashboard/greeting-settings?tab=quotes", label: "Quotes Karyawan" },
            ],
        }] : []),
        ...((user.username === "WIG001" || user.permissions?.includes("user.manage")) ? [{
            href: "/dashboard/capa-settings",
            icon: ShieldCheck,
            label: CAPA_INTERNAL_ENABLED ? "Peran CAPA" : `Peran CAPA (${CAPA_COMING_SOON_SHORT_BADGE})`,
        }] : []),
    ];

    return (
        <AppShell
            user={user}
            navItems={dynamicNavItems}
            mobileTitle="WITS HR"
            storageKey="sidebar-collapsed"
            onLogout={handleLogout}
            logoutLoading={loggingOut}
            mobileHeaderRight={
                <div className="flex items-center gap-1">
                    <ThemeToggle />
                    <PushNotificationManager />
                    <NotificationCenter
                        enabled={Boolean(user.permissions?.includes("hr.manage"))}
                        onAccessDenied={handleNotificationAccessDenied}
                    />
                </div>
            }
        >
            {children}
        </AppShell>
    );
}
