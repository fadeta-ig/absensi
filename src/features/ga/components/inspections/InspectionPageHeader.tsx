"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    ArrowLeft,
    CalendarDays,
    CalendarOff,
    ClipboardCheck,
    ClipboardList,
    DoorOpen,
    FileCheck2,
    SlidersHorizontal,
    Users,
    Wrench,
    type LucideIcon,
} from "lucide-react";

export type InspectionDomain = "hub" | "cleaning" | "equipment" | "outsource";

interface DomainMeta {
    contextLabel: string;
    icon: LucideIcon;
}

const DOMAIN_META: Record<InspectionDomain, DomainMeta> = {
    hub: {
        contextLabel: "Inspeksi · Ruangan & Peralatan",
        icon: ClipboardCheck,
    },
    cleaning: {
        contextLabel: "Inspeksi Ruangan",
        icon: DoorOpen,
    },
    equipment: {
        contextLabel: "Inspeksi Peralatan",
        icon: Wrench,
    },
    outsource: {
        contextLabel: "Lintas Inspeksi · Outsource",
        icon: Users,
    },
};

interface DomainNavItem {
    href: string;
    label: string;
    shortLabel: string;
    icon: LucideIcon;
}

const CLEANING_NAV_TABS: DomainNavItem[] = [
    { href: "/ga/cleaning/recap", label: "Rekap Ruangan", shortLabel: "Rekap", icon: CalendarDays },
    { href: "/ga/cleaning/approvals", label: "Tanda Tangan Bulanan", shortLabel: "TTD Bulanan", icon: FileCheck2 },
    { href: "/ga/cleaning/holidays", label: "Hari Libur", shortLabel: "Libur", icon: CalendarOff },
    { href: "/ga/cleaning/settings", label: "Pengaturan Ruangan", shortLabel: "Pengaturan", icon: SlidersHorizontal },
];

const EQUIPMENT_NAV_TABS: DomainNavItem[] = [
    { href: "/ga/equipment/recap", label: "Rekap Peralatan", shortLabel: "Rekap", icon: ClipboardList },
    { href: "/ga/equipment/settings", label: "Pengaturan Peralatan", shortLabel: "Pengaturan", icon: SlidersHorizontal },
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

/**
 * Header & sub-navigasi seragam seluruh halaman modul Inspeksi GA.
 * Memakai token warna kanonik WITS (--primary, --accent, --card, --secondary, --border)
 * dan pola segmented tab yang identik dengan modul Green Meeting.
 */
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
    const DomainIcon = meta.icon;

    const tabs: DomainNavItem[] =
        domain === "cleaning"
            ? CLEANING_NAV_TABS
            : domain === "equipment"
                ? EQUIPMENT_NAV_TABS.filter(
                      (tab) => !(hideEquipmentSettingsTab && tab.href === "/ga/equipment/settings")
                  )
                : [];

    const hasDomainTabs = showDomainNav && tabs.length > 0;

    return (
        <header className="mb-6 space-y-4">
            {/* Baris konteks domain + pintasan kembali ke Ringkasan Inspeksi */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-foreground)] border border-[var(--border)]">
                    <DomainIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {meta.contextLabel}
                </span>

                {domain !== "hub" && (
                    <Link
                        href="/ga/inspections"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        Ringkasan Inspeksi
                    </Link>
                )}
            </div>

            {/* Judul halaman & aksi kanan — seragam dengan /ga dan /ga/tickets */}
            <div
                className={`flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 ${
                    hasDomainTabs ? "" : "border-b border-[var(--border)] pb-5"
                }`}
            >
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
                        <DomainIcon className="w-6 h-6 shrink-0 text-[var(--accent-foreground)]" aria-hidden="true" />
                        <span className="truncate">{title}</span>
                    </h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-3xl">
                        {description}
                    </p>
                </div>
                {actions && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {actions}
                    </div>
                )}
            </div>

            {/* Segmented Tab Bar per domain — identik dengan GreenMeetingNavTabs */}
            {hasDomainTabs && (
                <nav
                    aria-label={
                        domain === "cleaning"
                            ? "Navigasi Inspeksi Ruangan"
                            : "Navigasi Inspeksi Peralatan"
                    }
                    className="bg-[var(--secondary)] p-1.5 rounded-xl border border-[var(--border)] flex items-center gap-1 overflow-x-auto no-scrollbar"
                >
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const isActive =
                            pathname === tab.href || pathname.startsWith(`${tab.href}/`);
                        return (
                            <Link
                                key={tab.href}
                                href={tab.href}
                                aria-current={isActive ? "page" : undefined}
                                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap min-w-0 ${
                                    isActive
                                        ? "bg-[var(--card)] text-[var(--text-primary)] shadow-sm border border-[var(--border)]"
                                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--card)]/60"
                                }`}
                            >
                                <Icon
                                    className={`w-4 h-4 shrink-0 ${
                                        isActive ? "text-[var(--primary)]" : ""
                                    }`}
                                    aria-hidden="true"
                                />
                                <span className="sm:hidden">{tab.shortLabel}</span>
                                <span className="hidden sm:inline">{tab.label}</span>
                            </Link>
                        );
                    })}
                </nav>
            )}
        </header>
    );
}
