"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Image from "next/image";
import { LucideIcon, LogOut, Loader2, Menu, X, ChevronRight } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/Toast";
import { consumeAuthRedirectMessage } from "@/lib/authRedirectMessage";

// ─── Types ────────────────────────────────────────────────────

export interface AppShellUser {
    name: string;
    employeeId: string | null;
    username?: string;
    primaryRole?: string;
    roles?: string[];
    permissions?: string[];
    hasSubordinates?: boolean;
}

export type NavSubGroupTone = "emerald" | "amber" | "indigo" | "neutral";

export interface NavSubItem {
    href: string;
    label: string;
    /** Label sub-grup visual opsional di dalam dropdown sidebar. */
    group?: string;
    /** Warna dot penanda domain untuk label sub-grup. */
    groupTone?: NavSubGroupTone;
    /** Path tambahan yang ikut menandai item ini aktif (contoh: /ga/cleaning/holidays). */
    alsoMatchPaths?: string[];
}

export interface NavItem {
    href?: string;
    icon: LucideIcon;
    label: string;
    badge?: number;
    subItems?: NavSubItem[];
}

interface AppShellProps {
    /** Data user yang sudah diverifikasi */
    user: AppShellUser;
    /** Daftar navigasi sidebar */
    navItems: NavItem[];
    /** Label aksesibilitas nama portal di header (contoh: "WITS HR" / "WITS") */
    mobileTitle: string;
    /** localStorage key untuk state collapsed sidebar (agar berbeda antar portal) */
    storageKey: string;
    /** Slot opsional untuk section nav tambahan (misal: Monitoring Tim) */
    extraNav?: React.ReactNode;
    /** Slot opsional untuk area kanan mobile header (contoh: NotificationCenter) */
    mobileHeaderRight?: React.ReactNode;
    /** Mobile bottom nav — jika ada, tampilkan di bawah layar */
    mobileBottomNav?: React.ReactNode;
    /** Callback logout */
    onLogout: () => void;
    /** Status proses logout */
    logoutLoading?: boolean;
    /** Sembunyikan hamburger menu di mobile header jika navigasi mobile terpusat pada beranda/bottom-nav */
    hideMobileHamburger?: boolean;
    children: React.ReactNode;
}

// ─── Brand Logo (Theme-Aware Landscape) ──────────────────────

function LandscapeBrandLogo({
    alt,
    heightClass,
    sizes,
    priority = false,
}: {
    alt: string;
    heightClass: string;
    sizes: string;
    priority?: boolean;
}) {
    return (
        <span className={`relative inline-block shrink-0 aspect-[747/300] ${heightClass}`}>
            <Image
                src="/assets/logo_landscape_blacktext.png"
                alt={alt}
                fill
                sizes={sizes}
                priority={priority}
                className="object-contain object-left block dark:hidden"
            />
            <Image
                src="/assets/logo_landscape_whitetext.png"
                alt={alt}
                fill
                sizes={sizes}
                priority={priority}
                className="object-contain object-left hidden dark:block"
            />
        </span>
    );
}

// ─── AppShell Component ───────────────────────────────────────

export default function AppShell({
    user,
    navItems,
    mobileTitle,
    storageKey,
    extraNav,
    mobileHeaderRight,
    mobileBottomNav,
    onLogout,
    logoutLoading = false,
    hideMobileHamburger = false,
    children,
}: AppShellProps) {
    const toast = useToast();
    const router   = useRouter();
    const pathname  = usePathname();
    const searchParams = useSearchParams();

    const pathsWithQueryVariants = useMemo(() => {
        const set = new Set<string>();
        for (const item of navItems) {
            if (item.href && item.href.includes("?")) {
                set.add(item.href.split("?")[0]);
            }
            for (const sub of item.subItems ?? []) {
                if (sub.href.includes("?")) {
                    set.add(sub.href.split("?")[0]);
                }
            }
        }
        return set;
    }, [navItems]);

    /**
     * Cek apakah href (bisa dengan query params) cocok dengan URL saat ini.
     * - Href tanpa query params → cocok jika path sama; jika ada sibling query-variant
     *   pada path yang sama, wajib query URL kosong agar tidak bentrok.
     * - Href dengan query params → cocok jika path sama DAN semua query params-nya ada di URL.
     */
    const matchesHref = useCallback((href: string, alsoMatchPaths?: string[]): boolean => {
        const [hrefPath, hrefQuery] = href.split("?");
        if (alsoMatchPaths?.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
            return true;
        }
        if (pathname !== hrefPath) return false;
        if (!hrefQuery) {
            if (pathsWithQueryVariants.has(hrefPath)) {
                return searchParams.toString() === "";
            }
            return true;
        }
        // Cek setiap key-value di href query params harus match
        const hrefParams = new URLSearchParams(hrefQuery);
        for (const [key, val] of hrefParams.entries()) {
            if (searchParams.get(key) !== val) return false;
        }
        return true;
    }, [pathname, searchParams, pathsWithQueryVariants]);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const sidebarOpenRef = useRef(sidebarOpen);
    useEffect(() => {
        sidebarOpenRef.current = sidebarOpen;
    }, [sidebarOpen]);

    // Lazy initializer — membaca localStorage saat pertama render saja untuk menghindari setState-in-effect
    const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
        if (typeof window === "undefined") return false;
        return localStorage.getItem(storageKey) === "true";
    });
    const [openMenus, setOpenMenus] = useState<string[]>([]);

    // Intersepsi tombol kembali pada rute root portal (Double-back to exit)
    const isRootPath = pathname === "/employee" || pathname === "/dashboard" || pathname === "/ga";
    useEffect(() => {
        if (!isRootPath) return;

        if (typeof window !== "undefined" && !window.history.state?.rootGuard) {
            window.history.pushState({ ...window.history.state, rootGuard: true }, "", window.location.href);
        }

        let lastBackPressTime = 0;

        const handlePopState = () => {
            // Jika drawer/sidebar mobile sedang terbuka, prioritaskan tutup drawer
            if (sidebarOpenRef.current) {
                setSidebarOpen(false);
                window.history.pushState({ ...window.history.state, rootGuard: true }, "", window.location.href);
                return;
            }

            const now = Date.now();
            if (now - lastBackPressTime < 2000) {
                // Tekanan kedua dalam rentang 2 detik: keluar aplikasi
                try {
                    window.close();
                } catch {
                    // Fallback jika dibatasi kebijakan browser
                }
                return;
            }

            // Tekanan pertama: beri instruksi dan pertahankan guard
            lastBackPressTime = now;
            toast("Tekan sekali lagi untuk keluar dari aplikasi", "info");
            window.history.pushState({ ...window.history.state, rootGuard: true }, "", window.location.href);
        };

        window.addEventListener("popstate", handlePopState);
        return () => {
            window.removeEventListener("popstate", handlePopState);
        };
    }, [isRootPath, toast]);

    useEffect(() => {
        const message = consumeAuthRedirectMessage();
        if (message) toast(message, "warning");
    }, [toast]);

    // Auto-expand sub-menu jika sub-item aktif (termasuk URL dengan query params atau alsoMatchPaths)
    useEffect(() => {
        navItems.forEach((item) => {
            if (item.subItems?.some((sub) => {
                // Bandingkan base path saja (abaikan query params)
                const subBasePath = sub.href.split("?")[0];
                if (pathname === subBasePath || pathname.startsWith(subBasePath + "/")) return true;
                return sub.alsoMatchPaths?.some((p) => pathname === p || pathname.startsWith(p + "/")) ?? false;
            })) {
                setOpenMenus((prev) =>
                    prev.includes(item.label) ? prev : [...prev, item.label]
                );
            }
        });
    }, [pathname, navItems]);

    const toggleCollapse = useCallback(() => {
        setSidebarCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem(storageKey, String(next));
            return next;
        });
    }, [storageKey]);

    const toggleMenu = (label: string) => {
        setOpenMenus((prev) =>
            prev.includes(label) ? prev.filter((m) => m !== label) : [...prev, label]
        );
    };

    const handleNavClick = (href: string) => {
        router.push(href);
        setSidebarOpen(false);
    };

    return (
        <div className="flex min-h-screen bg-[var(--background)]">

            {/* ── Mobile Header ─────────────────────────────────── */}
            <header className="fixed top-0 left-0 right-0 h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] bg-[var(--card)]/90 backdrop-blur-md border-b border-[var(--border)] px-4 flex items-center justify-between z-50 lg:hidden">
                {hideMobileHamburger ? (
                    <div className="flex items-center gap-2 min-w-0">
                        <LandscapeBrandLogo alt={mobileTitle} heightClass="h-9" sizes="96px" priority />
                        <span className="sr-only">{mobileTitle}</span>
                    </div>
                ) : (
                    <>
                        <button
                            onClick={() => setSidebarOpen(!sidebarOpen)}
                            className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-[var(--secondary)] transition-colors"
                        >
                            <Menu className="w-5 h-5 text-[var(--text-primary)]" />
                        </button>
                        <div className="flex items-center gap-2 min-w-0">
                            <LandscapeBrandLogo alt={mobileTitle} heightClass="h-8" sizes="84px" priority />
                            <span className="sr-only">{mobileTitle}</span>
                        </div>
                    </>
                )}
                <div className="flex items-center gap-1">
                    {mobileHeaderRight}
                </div>
            </header>

            {/* ── Sidebar ───────────────────────────────────────── */}
            <aside className={`fixed left-0 top-0 bottom-0 bg-[var(--card)] border-r border-[var(--border)] flex flex-col z-[200] transition-all duration-300 lg:translate-x-0 ${sidebarCollapsed ? "lg:w-[72px]" : "lg:w-64"} w-64 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>

                {/* Brand */}
                <div className={`px-4 py-3 flex items-center border-b border-[var(--border)] min-h-[64px] relative transition-all ${sidebarCollapsed ? "lg:justify-center lg:px-3" : ""}`}>
                    <div className={`flex items-center w-full min-w-0 pr-7 lg:pr-2 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                        <LandscapeBrandLogo alt={mobileTitle} heightClass="h-11" sizes="120px" priority />
                    </div>

                    {/* Icon-only logo saat collapsed */}
                    <div className={`w-8 h-8 relative shrink-0 rounded-md overflow-hidden ${sidebarCollapsed ? "hidden lg:block" : "hidden"}`}>
                        <Image src="/assets/wits.png" alt="WITS" fill sizes="32px" className="object-contain" />
                    </div>

                    {/* Toggle collapse (desktop) - Floating Button */}
                    <button
                        onClick={toggleCollapse}
                        title={sidebarCollapsed ? "Buka Sidebar" : "Tutup Sidebar"}
                        className="hidden lg:flex absolute -right-3 top-5 w-6 h-6 items-center justify-center rounded-full bg-[var(--card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--primary)] shadow-sm z-[210] transition-colors"
                    >
                        <ChevronRight className={`w-3.5 h-3.5 transition-transform duration-300 ${sidebarCollapsed ? "" : "rotate-180"}`} />
                    </button>

                    {/* Close button (mobile) */}
                    <button
                        onClick={() => setSidebarOpen(false)}
                        className="lg:hidden absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md hover:bg-[var(--secondary)] transition-colors"
                    >
                        <X className="w-4 h-4 text-[var(--text-secondary)]" />
                    </button>
                </div>

                {/* User info */}
                <div className={`p-4 border-b border-[var(--border)] transition-all ${sidebarCollapsed ? "lg:p-3 lg:flex lg:justify-center" : ""}`}>
                    <div className={`flex items-center gap-3 w-full ${sidebarCollapsed ? "lg:justify-center" : ""}`}>
                        <div className={`rounded-full bg-[var(--primary)] flex items-center justify-center text-white font-bold shrink-0 transition-all ${sidebarCollapsed ? "w-9 h-9 text-xs" : "w-10 h-10 text-sm"}`}>
                            {user.name.charAt(0)}
                        </div>
                        <div className={`min-w-0 flex-1 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{user.name}</p>
                            <p className="text-xs text-[var(--text-muted)] truncate">{user.employeeId ?? user.username ?? user.primaryRole}</p>
                        </div>
                    </div>
                </div>

                {/* Navigation */}
                <nav className={`flex-1 p-3 flex flex-col gap-1 overflow-y-auto custom-scrollbar ${sidebarCollapsed ? "lg:items-center" : ""}`}>
                    {navItems.map((item) => {
                        const Icon = item.icon;
                        const hasSubItems = item.subItems && item.subItems.length > 0;
                        const isMenuOpen = openMenus.includes(item.label);
                        const isActive = item.href
                            ? matchesHref(item.href)
                            : item.subItems?.some((s) => matchesHref(s.href, s.alsoMatchPaths));

                        return (
                            <div key={item.label} className="flex flex-col gap-1 w-full">
                                <button
                                    title={sidebarCollapsed ? item.label : undefined}
                                    onClick={() => {
                                        if (hasSubItems) {
                                            if (sidebarCollapsed) {
                                                setSidebarCollapsed(false);
                                                localStorage.setItem(storageKey, "false");
                                                setOpenMenus((prev) =>
                                                    prev.includes(item.label) ? prev : [...prev, item.label]
                                                );
                                            } else {
                                                toggleMenu(item.label);
                                            }
                                        } else if (item.href) {
                                            handleNavClick(item.href);
                                        }
                                    }}
                                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 w-full text-left
                                        ${sidebarCollapsed ? "lg:justify-center lg:px-0" : ""}
                                        ${isActive && !hasSubItems
                                            ? "bg-[var(--primary)] text-white shadow-sm"
                                            : isActive && hasSubItems
                                                ? "text-[var(--primary)] bg-[var(--secondary)]"
                                                : "text-[var(--text-secondary)] hover:bg-[var(--secondary)] hover:text-[var(--text-primary)]"
                                        }`}
                                >
                                    <span className="relative shrink-0">
                                        <Icon className="w-[18px] h-[18px]" />
                                        {sidebarCollapsed && typeof item.badge === "number" && item.badge > 0 && (
                                            <span
                                                className="hidden lg:block absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[var(--destructive-text)]"
                                                aria-hidden="true"
                                            />
                                        )}
                                    </span>
                                    <span className={`flex-1 truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>{item.label}</span>
                                    {!sidebarCollapsed && typeof item.badge === "number" && item.badge > 0 && (
                                        <span
                                            className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold shrink-0 ${
                                                isActive && !hasSubItems
                                                    ? "bg-white/25 text-white"
                                                    : "bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--warning-border)]"
                                            }`}
                                        >
                                            {item.badge > 99 ? "99+" : item.badge}
                                        </span>
                                    )}
                                    {hasSubItems && !sidebarCollapsed ? (
                                        <ChevronRight className={`w-4 h-4 transition-transform duration-200 ${isMenuOpen ? "rotate-90" : ""}`} />
                                    ) : (
                                        !sidebarCollapsed && isActive && <ChevronRight className="w-4 h-4 opacity-70" />
                                    )}
                                </button>

                                {/* Sub-items dropdown */}
                                {hasSubItems && isMenuOpen && !sidebarCollapsed && (
                                    <div className="flex flex-col gap-1 ml-9 mt-1 border-l border-[var(--border)] pl-3">
                                        {item.subItems!.map((sub, idx) => {
                                            const isSubActive = matchesHref(sub.href, sub.alsoMatchPaths);
                                            const prevGroup = idx > 0 ? item.subItems![idx - 1]?.group : undefined;
                                            const showGroupHeader = Boolean(sub.group && sub.group !== prevGroup);
                                            const dotClass =
                                                sub.groupTone === "emerald"
                                                    ? "bg-emerald-500"
                                                    : sub.groupTone === "amber"
                                                        ? "bg-amber-500"
                                                        : sub.groupTone === "indigo"
                                                            ? "bg-indigo-500"
                                                            : "bg-[var(--text-muted)]";
                                            return (
                                                <div key={sub.href} className="flex flex-col gap-1">
                                                    {showGroupHeader && (
                                                        <div
                                                            className={`flex items-center gap-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] select-none ${
                                                                idx === 0 ? "pt-1 pb-0.5" : "pt-2.5 pb-0.5 mt-1 border-t border-[var(--border)]/60"
                                                            }`}
                                                        >
                                                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
                                                            <span className="truncate">{sub.group}</span>
                                                        </div>
                                                    )}
                                                    <button
                                                        onClick={() => handleNavClick(sub.href)}
                                                        className={`px-3 py-2 rounded-md text-xs font-medium transition-all duration-200 text-left w-full
                                                            ${isSubActive
                                                                ? "text-[var(--primary)] bg-[var(--secondary)] font-semibold"
                                                                : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                                                            }`}
                                                    >
                                                        {sub.label}
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {/* Extra nav slot (contoh: Monitoring Tim) */}
                    {extraNav}
                    
                    <div className={`mt-auto pt-3 flex ${sidebarCollapsed ? "justify-center" : "justify-between items-center"}`}>
                        {!sidebarCollapsed && <span className="text-xs font-medium text-[var(--text-muted)] pl-1">Tema Tampilan</span>}
                        <ThemeToggle />
                    </div>
                </nav>

                {/* Logout */}
                <div className={`p-3 border-t border-[var(--border)] ${sidebarCollapsed ? "lg:flex lg:justify-center" : ""}`}>
                    <button
                        onClick={onLogout}
                        disabled={logoutLoading}
                        title={sidebarCollapsed ? "Keluar" : undefined}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${sidebarCollapsed ? "lg:justify-center lg:px-0" : ""}`}
                    >
                        {logoutLoading ? <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin" /> : <LogOut className="w-[18px] h-[18px] shrink-0" />}
                        <span className={sidebarCollapsed ? "lg:hidden" : ""}>{logoutLoading ? "Keluar..." : "Keluar"}</span>
                    </button>
                </div>
            </aside>

            {/* ── Overlay (mobile) ──────────────────────────────── */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-black/30 z-[150] lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* ── Main Content ──────────────────────────────────── */}
            <main className={`flex-1 min-w-0 w-full pt-[calc(3.5rem+env(safe-area-inset-top))] lg:pt-0 min-h-screen transition-all duration-300 overflow-x-hidden ${sidebarCollapsed ? "lg:ml-[72px]" : "lg:ml-64"} ${mobileBottomNav ? "pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-8" : "pb-8"}`}>
                <div className="p-3 sm:p-4 md:p-6 lg:p-8 max-w-[1200px] mx-auto w-full min-w-0">
                    {children}
                </div>
            </main>

            {/* ── Mobile Bottom Nav (opsional) ──────────────────── */}
            {mobileBottomNav}
        </div>
    );
}

// ─── Loading State (shared) ───────────────────────────────────

export function AppShellLoading({ message = "Memuat..." }: { message?: string }) {
    return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[var(--background)]">
            <div className="spinner" />
            <p className="text-sm text-[var(--text-muted)]">{message}</p>
        </div>
    );
}
