"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck2, Clock4, Users } from "lucide-react";

interface MonitoringNavTabsProps {
    pendingLeaveCount?: number;
    pendingOvertimeCount?: number;
}

/**
 * Tab navigasi terpadu untuk hub Monitoring Tim (`/employee/monitoring/*`).
 * Menyatukan Anggota Tim, Persetujuan Cuti, dan Lembur Tim tanpa menambah menu sidebar baru.
 */
export function MonitoringNavTabs({
    pendingLeaveCount = 0,
    pendingOvertimeCount = 0,
}: MonitoringNavTabsProps) {
    const pathname = usePathname() ?? "";
    const isCutiActive = pathname.startsWith("/employee/monitoring/cuti");
    const isLemburActive = pathname.startsWith("/employee/monitoring/lembur");
    const isMembersActive = !isCutiActive && !isLemburActive;

    return (
        <nav
            aria-label="Navigasi Monitoring Tim"
            className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 p-1"
        >
            <Link
                href="/employee/monitoring"
                aria-current={isMembersActive ? "page" : undefined}
                className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-all ${
                    isMembersActive
                        ? "bg-[var(--card)] text-[var(--primary)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
            >
                <Users className="w-4 h-4 shrink-0" />
                <span className="truncate">Anggota Tim</span>
            </Link>
            <Link
                href="/employee/monitoring/cuti"
                aria-current={isCutiActive ? "page" : undefined}
                className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-all ${
                    isCutiActive
                        ? "bg-[var(--card)] text-[var(--primary)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
            >
                <CalendarCheck2 className="w-4 h-4 shrink-0" />
                <span className="truncate">Cuti Tim</span>
                {pendingLeaveCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums shrink-0">
                        {pendingLeaveCount}
                    </span>
                )}
            </Link>
            <Link
                href="/employee/monitoring/lembur"
                aria-current={isLemburActive ? "page" : undefined}
                className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3 py-2 text-xs sm:text-sm font-semibold transition-all ${
                    isLemburActive
                        ? "bg-[var(--card)] text-[var(--primary)] shadow-sm"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
            >
                <Clock4 className="w-4 h-4 shrink-0" />
                <span className="truncate">Lembur Tim</span>
                {pendingOvertimeCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold tabular-nums shrink-0">
                        {pendingOvertimeCount}
                    </span>
                )}
            </Link>
        </nav>
    );
}
