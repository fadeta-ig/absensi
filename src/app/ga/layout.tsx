"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, Phone, Package, QrCode, Ticket, CalendarCheck, ClipboardCheck, CalendarClock, MessageSquareText } from "lucide-react";
import AppShell, { AppShellLoading, NavItem } from "@/components/layout/AppShell";
import PushNotificationManager from "@/components/PushNotificationManager";
import { unsubscribePush } from "@/lib/pushClient";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { storeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { clearAuthApiCaches, notifyAuthChanged, subscribeAuthChanged } from "@/lib/authEvents";
import { canManageGa, getLandingPath } from "@/lib/permissions";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

const GA_NAV_ITEMS: NavItem[] = [
    { href: "/ga", icon: LayoutDashboard, label: "Dasbor" },
    {
        icon: CalendarCheck,
        label: "Green Meeting",
        subItems: [
            { href: "/ga/green-meeting/attendance", label: "Presensi Hari Ini" },
            { href: "/ga/green-meeting/notes", label: "Notulensi Rapat" },
            { href: "/ga/green-meeting/tasks", label: "Pelacak Tindak Lanjut" },
            { href: "/ga/green-meeting/settings", label: "Kalender & Departemen" },
            { href: "/ga/green-meeting/recap", label: "Laporan & Ekspor" },
        ],
    },
    {
        icon: Package,
        label: "Data Master",
        subItems: [
            { href: "/ga/categories", label: "Master Kategori" },
            { href: "/ga/assets", label: "Manajemen Aset" },
        ],
    },
    {
        icon: QrCode,
        label: "Operasional QR",
        subItems: [
            { href: "/ga/scan", label: "Pindai QR" },
            { href: "/ga/assets/print", label: "Cetak Label" },
        ],
    },
    { href: "/ga/tickets", icon: Ticket, label: "Tiket Aset" },
    { href: "/ga/sim", icon: Phone, label: "Manajemen SIM" },
    {
        icon: CalendarClock,
        label: "Rapat & Ruang Rapat",
        subItems: [
            { href: "/ga/appointments/incoming", label: "Pemantauan Rapat" },
            { href: "/ga/appointments/settings", label: "Ruang Rapat" },
        ],
    },
    {
        icon: ClipboardCheck,
        label: "Inspeksi",
        subItems: [
            { href: "/ga/inspections", label: "Ringkasan Inspeksi" },
            {
                href: "/ga/cleaning/recap",
                label: "Rekap Ruangan",
                group: "Ruangan & Kebersihan",
            },
            {
                href: "/ga/cleaning/approvals",
                label: "Tanda Tangan Bulanan",
                group: "Ruangan & Kebersihan",
            },
            {
                href: "/ga/cleaning/settings",
                label: "Pengaturan Ruangan",
                group: "Ruangan & Kebersihan",
                alsoMatchPaths: ["/ga/cleaning/holidays"],
            },
            {
                href: "/ga/equipment/recap",
                label: "Rekap Peralatan",
                group: "Alat Produksi",
            },
            {
                href: "/ga/equipment/settings",
                label: "Pengaturan Peralatan",
                group: "Alat Produksi",
            },
            {
                href: "/ga/outsource-users",
                label: "Akun Outsource",
                group: "Lintas Inspeksi",
            },
        ],
    },
];

export default function GaLayout({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const pathname = usePathname();
    const toast = useToast();
    const confirm = useConfirm();
    const [user, setUser] = useState<{ name: string; employeeId: string | null; username: string; permissions: string[] } | null>(null);
    const [canTopViewEquipment, setCanTopViewEquipment] = useState(false);
    const [pendingTicketsCount, setPendingTicketsCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loggingOut, setLoggingOut] = useState(false);
    const fetchedRef = useRef(false);
    const authAbortRef = useRef<AbortController | null>(null);

    const checkAuth = useCallback(async () => {
        authAbortRef.current?.abort();
        const controller = new AbortController();
        authAbortRef.current = controller;

        setLoading(true);
        setUser(null);
        setCanTopViewEquipment(false);

        try {
            const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", signal: controller.signal });
            if (!res.ok) {
                storeAuthRedirectMessage("Sesi Anda telah berakhir. Silakan masuk kembali.");
                router.replace("/");
                return;
            }
            const data = await res.json();
            if (controller.signal.aborted) return;

            const principal = {
                roles: Array.isArray(data.roles) ? data.roles : [],
                permissions: Array.isArray(data.permissions) ? data.permissions : [],
                employeeId: data.employeeId ?? null,
            };
            if (!canManageGa(principal)) {
                storeAuthRedirectMessage("Halaman dialihkan sesuai hak akses akun Anda.");
                router.replace(getLandingPath(principal));
                return;
            }
            setUser(data);
            if (data.username !== "WIG002" && data.employeeId && data.permissions?.includes("employee.self")) {
                fetch("/api/employee/equipment/capabilities", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
                    .then((capRes) => (capRes.ok ? capRes.json() : null))
                    .then((capJson) => {
                        if (!controller.signal.aborted) {
                            setCanTopViewEquipment(capJson?.data?.canTopView === true);
                        }
                    })
                    .catch((err) => {
                        if (!(err instanceof DOMException && err.name === "AbortError")) {
                            setCanTopViewEquipment(false);
                        }
                    });
            }
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            reportClientError("GaLayout", "Gagal memverifikasi sesi GA", error);
            storeAuthRedirectMessage("Sesi tidak dapat diverifikasi. Periksa koneksi lalu masuk kembali.");
            router.replace("/");
        } finally {
            if (!controller.signal.aborted) {
                setLoading(false);
            }
        }
    }, [router]);

    useEffect(() => {
        if (fetchedRef.current) return;
        fetchedRef.current = true;
        void checkAuth();
        return () => {
            authAbortRef.current?.abort();
        };
    }, [checkAuth]);

    useEffect(() => subscribeAuthChanged((event) => {
        if (event.reason === "logout") {
            authAbortRef.current?.abort();
            setUser(null);
            setLoading(false);
            router.replace("/");
            return;
        }

        void checkAuth();
    }), [checkAuth, router]);

    const executeLogout = useCallback(async () => {
        if (loggingOut) return;
        setLoggingOut(true);
        toast("Sedang keluar dari akun...", "info");
        try {
            await unsubscribePush();
            const res = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal keluar dari akun."));
            await clearAuthApiCaches();
            notifyAuthChanged("logout");
            router.replace("/");
        } catch (error) {
            reportClientError("GaLayout", "Proses keluar GA gagal", error);
            toast(
                getFriendlyClientErrorMessage(error, "Belum berhasil keluar. Periksa koneksi lalu coba lagi."),
                "error"
            );
            setLoggingOut(false);
        }
    }, [loggingOut, router, toast]);

    const handleLogout = useCallback(() => {
        if (loggingOut) return;
        confirm({
            title: "Keluar dari portal GA?",
            message: "Sesi aktif akun ini akan diakhiri dan Anda perlu masuk lagi untuk membuka portal GA.",
            confirmLabel: "Keluar",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: executeLogout,
        });
    }, [confirm, executeLogout, loggingOut]);

    useEffect(() => {
        if (!user) return;
        const controller = new AbortController();
        const loadPendingCount = () => {
            fetch("/api/ga/tickets?countPendingOnly=1", { signal: controller.signal })
                .then((res) => (res.ok ? res.json() : null))
                .then((json: { pendingCount?: number } | null) => {
                    if (!controller.signal.aborted && typeof json?.pendingCount === "number") {
                        setPendingTicketsCount(json.pendingCount);
                    }
                })
                .catch(() => undefined);
        };
        loadPendingCount();
        const onVisible = () => {
            if (document.visibilityState === "visible") loadPendingCount();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            controller.abort();
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [user, pathname]);

    const isWig002User = user?.username === "WIG002";

    const navItems = useMemo<NavItem[]>(() => {
        const withBadge = (items: NavItem[]): NavItem[] =>
            items.map((item) =>
                item.href === "/ga/tickets" && pendingTicketsCount > 0
                    ? { ...item, badge: pendingTicketsCount }
                    : item
            );

        const filteredNavItems: NavItem[] = isWig002User
            ? withBadge(GA_NAV_ITEMS)
            : withBadge(GA_NAV_ITEMS).map((item) => {
                  if (!item.subItems) return item;
                  const subItems = item.subItems.filter((sub) => {
                      if (sub.href === "/ga/outsource-users") return false;
                      if (sub.href === "/ga/equipment/settings") return false;
                      if (sub.href === "/ga/equipment/recap") return canTopViewEquipment;
                      return true;
                  });
                  return { ...item, subItems };
              });

        return isWig002User
            ? [
                  ...filteredNavItems,
                  {
                      icon: MessageSquareText,
                      label: "Sapaan Beranda",
                      subItems: [
                          { href: "/ga/greeting-settings", label: "Aturan Sapaan" },
                          { href: "/ga/greeting-settings?tab=quotes", label: "Kutipan Karyawan" },
                      ],
                  },
              ]
            : filteredNavItems;
    }, [isWig002User, canTopViewEquipment, pendingTicketsCount]);

    if (loading || !user) return <AppShellLoading message="Memuat portal GA..." />;

    return (
        <AppShell
            user={user}
            navItems={navItems}
            mobileTitle="WITS GA"
            storageKey="ga-sidebar-collapsed"
            onLogout={handleLogout}
            logoutLoading={loggingOut}
            mobileHeaderRight={<div className="flex items-center gap-1"><PushNotificationManager /><ThemeToggle /></div>}
        >
            {children}
        </AppShell>
    );
}
