"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutDashboard, Phone, Package, QrCode, Ticket, CalendarCheck, ClipboardCheck, CalendarClock, MessageSquareText } from "lucide-react";
import AppShell, { AppShellLoading, NavItem } from "@/components/layout/AppShell";
import PushNotificationManager from "@/components/PushNotificationManager";
import { unsubscribePush } from "@/lib/pushClient";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { storeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { notifyAuthChanged, subscribeAuthChanged } from "@/lib/authEvents";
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
            { href: "/ga/assets", label: "Master Aset" },
        ],
    },
    {
        icon: QrCode,
        label: "Operasional QR",
        subItems: [
            { href: "/ga/scan", label: "Pindai QR" },
            { href: "/ga/assets/print", label: "Cetak Label QR" },
        ],
    },
    { href: "/ga/tickets", icon: Ticket, label: "Tiket Aset" },
    { href: "/ga/sim", icon: Phone, label: "Manajemen SIM" },
    {
        icon: CalendarClock,
        label: "Meeting & Ruang Meeting",
        subItems: [
            { href: "/ga/appointments/incoming", label: "Pemantauan Meeting" },
            { href: "/ga/appointments/settings", label: "Ruang Meeting" },
        ],
    },
    {
        icon: ClipboardCheck,
        label: "Inspeksi",
        subItems: [
            { href: "/ga/outsource-users", label: "Akun Outsource" },
            { href: "/ga/cleaning/settings", label: "Pengaturan" },
            { href: "/ga/cleaning/recap", label: "Rekap Bulanan" },
            { href: "/ga/cleaning/approvals", label: "Tanda Tangan Bulanan" },
            { href: "/ga/equipment/settings", label: "Peralatan" },
            { href: "/ga/equipment/recap", label: "Rekap Peralatan" },
        ],
    },
];

export default function GaLayout({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const toast = useToast();
    const confirm = useConfirm();
    const [user, setUser] = useState<{ name: string; employeeId: string | null; username: string; permissions: string[] } | null>(null);
    const [canTopViewEquipment, setCanTopViewEquipment] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loggingOut, setLoggingOut] = useState(false);
    const fetchedRef = useRef(false);

    const checkAuth = useCallback(async () => {
        setLoading(true);
        setUser(null);
        setCanTopViewEquipment(false);

        try {
            const res = await fetch("/api/auth/me");
            if (!res.ok) {
                storeAuthRedirectMessage("Sesi Anda telah berakhir. Silakan masuk kembali.");
                router.replace("/");
                return;
            }
            const data = await res.json();
            if (!data.permissions?.includes("ga.manage")) {
                storeAuthRedirectMessage("Halaman dialihkan sesuai hak akses akun Anda.");
                router.replace(
                    data.permissions?.includes("hr.manage")
                        ? "/dashboard"
                        : data.employeeId && data.permissions?.includes("employee.self")
                            ? "/employee"
                            : "/"
                );
                return;
            }
            setUser(data);
            if (data.username !== "WIG002" && data.employeeId && data.permissions?.includes("employee.self")) {
                fetch("/api/employee/equipment/capabilities")
                    .then((capRes) => (capRes.ok ? capRes.json() : null))
                    .then((capJson) => setCanTopViewEquipment(capJson?.data?.canTopView === true))
                    .catch(() => setCanTopViewEquipment(false));
            }
        } catch (error) {
            reportClientError("GaLayout", "Gagal memverifikasi sesi GA", error);
            storeAuthRedirectMessage("Sesi tidak dapat diverifikasi. Periksa koneksi lalu masuk kembali.");
            router.replace("/");
        } finally {
            setLoading(false);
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
            void unsubscribePush();
            const res = await fetch("/api/auth/logout", { method: "POST" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal keluar dari akun."));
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

    if (loading || !user) return <AppShellLoading message="Memuat portal GA..." />;

    const isWig002User = user.username === "WIG002";
    const filteredNavItems: NavItem[] = isWig002User
        ? GA_NAV_ITEMS
        : GA_NAV_ITEMS.map((item) => {
              if (!item.subItems) return item;
              const subItems = item.subItems.filter((sub) => {
                  if (sub.href === "/ga/outsource-users") return false;
                  if (sub.href === "/ga/equipment/settings") return false;
                  if (sub.href === "/ga/equipment/recap") return canTopViewEquipment;
                  return true;
              });
              return { ...item, subItems };
          });

    const navItems: NavItem[] = isWig002User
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
