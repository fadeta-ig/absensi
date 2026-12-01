"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    ArrowLeft,
    Building2,
    CalendarDays,
    CalendarOff,
    ClipboardCheck,
    ClipboardList,
    FileCheck2,
    SlidersHorizontal,
    Users,
    Wrench,
} from "lucide-react";

export type InspectionDomain = "hub" | "cleaning" | "equipment" | "outsource";

interface DomainMeta {
    badgeLabel: string;
    icon: typeof ClipboardCheck;
    badgeClass: string;
    activeTabClass: string;
}

const DOMAIN_META: Record<InspectionDomain, DomainMeta> = {
    hub: {
        badgeLabel: "Pusat Inspeksi · Ruangan & Peralatan",
        icon: ClipboardCheck,
        badgeClass:
            "bg-[var(--secondary)] text-[var(--primary)] border-[var(--border)]",
        activeTabClass: "border-[var(--primary)] text-[var(--primary)]",
    },
    cleaning: {
        badgeLabel: "Inspeksi Ruangan · Kebersihan",
        icon: Building2,
        badgeClass:
            "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
        activeTabClass:
            "border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-300",
    },
    equipment: {
        badgeLabel: "Inspeksi Peralatan · Alat Produksi",
        icon: Wrench,
        badgeClass:
            "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
        activeTabClass:
            "border-amber-600 text-amber-800 dark:border-amber-400 dark:text-amber-300",
    },
    outsource: {
        badgeLabel: "Lintas Inspeksi · Ruangan & Peralatan",
        icon: Users,
        badgeClass:
            "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60",
        activeTabClass:
            "border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300",
    },
};

interface DomainNavItem {
    href: string;
    label: string;
    icon: typeof ClipboardList;
}

const CLEANING_NAV_TABS: DomainNavItem[] = [
    { href: "/ga/cleaning/recap", label: "Rekap Ruangan", icon: CalendarDays },
    { href: "/ga/cleaning/approvals", label: "Tanda Tangan Bulanan", icon: FileCheck2 },
    { href: "/ga/cleaning/holidays", label: "Hari Libur", icon: CalendarOff },
    { href: "/ga/cleaning/settings", label: "Pengaturan Ruangan", icon: SlidersHorizontal },
];

const EQUIPMENT_NAV_TABS: DomainNavItem[] = [
    { href: "/ga/equipment/recap", label: "Rekap Peralatan", icon: ClipboardList },
    { href: "/ga/equipment/settings", label: "Pengaturan Peralatan", icon: Wrench },
];

export interface InspectionPageHeaderProps {
    domain: InspectionDomain;
    title: string;
    description: string;
    actions?: ReactNode;
    /** Tampilkan bar tab sub-navigasi domain (default: true untuk cleaning & equipment). */
    showDomainNav?: boolean;
    /** Sembunyikan tab Pengaturan Peralatan (contoh: untuk top viewer non-WIG002). */
    hideEquipmentSettingsTab?: boolean;
}

export default function InspectionPageHeader({
    domain,
    title,
    description,
    actions,
    showDomainNav = domain === "cleaning" || domain === "equipment",
    hideEquipmentSettingsTab = false,
}: InspectionPageHeaderProps) {
    const pathname = usePathname();
    const meta = DOMAIN_META[domain];
    const BadgeIcon = meta.icon;

    const tabs: DomainNavItem[] =
        domain === "cleaning"
            ? CLEANING_NAV_TABS
            : domain === "equipment"
                ? EQUIPMENT_NAV_TABS.filter(
                      (tab) => !(hideEquipmentSettingsTab && tab.href === "/ga/equipment/settings")
                  )
                : [];

    return (
        <header className="mb-6 space-y-4">
            {/* Baris penanda domain + pintasan kembali ke Ringkasan Inspeksi */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${meta.badgeClass}`}
                >
                    <BadgeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {meta.badgeLabel}
                </span>

                {domain !== "hub" && (
                    <Link
                        href="/ga/inspections"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Ringkasan Inspeksi
                    </Link>
                )}
            </div>

            {/* Judul halaman & aksi kanan */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                        {title}
                    </h1>
                    <p className="text-sm text-[var(--text-muted)] mt-1 max-w-3xl">
                        {description}
                    </p>
                </div>
                {actions && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {actions}
                    </div>
                )}
            </div>

            {/* Sub-navigasi antar halaman dalam satu domain */}
            {showDomainNav && tabs.length > 0 && (
                <nav
                    aria-label={
                        domain === "cleaning"
                            ? "Navigasi Inspeksi Ruangan"
                            : "Navigasi Inspeksi Peralatan"
                    }
                    className="border-b border-[var(--border)] -mx-1 px-1 overflow-x-auto no-scrollbar"
                >
                    <div className="flex items-center gap-1 -mb-px min-w-max">
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            const isActive =
                                pathname === tab.href || pathname.startsWith(`${tab.href}/`);
                            return (
                                <Link
                                    key={tab.href}
                                    href={tab.href}
                                    aria-current={isActive ? "page" : undefined}
                                    className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap min-h-[42px] ${
                                        isActive
                                            ? meta.activeTabClass
                                            : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border)]"
                                    }`}
                                >
                                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                    <span>{tab.label}</span>
                                </Link>
                            );
                        })}
                    </div>
                </nav>
            )}
        </header>
    );
}
