"use client";

import React from "react";
import { RotateCcw, Save } from "lucide-react";

interface GaDraftBannerProps {
    hasDraft: boolean;
    lastSaved: Date | null;
    onReset: () => void;
    className?: string;
}

function formatWibTime(date: Date): string {
    return new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZone: "Asia/Jakarta",
    }).format(date);
}

/**
 * Penanda draf otomatis khusus formulir portal WIG002 dengan token warna tema dan waktu WIB.
 */
export function GaDraftBanner({ hasDraft, lastSaved, onReset, className = "" }: GaDraftBannerProps) {
    if (!hasDraft) return null;

    const timeString = lastSaved ? `${formatWibTime(lastSaved)} WIB` : "Baru saja";

    return (
        <div
            role="status"
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning)] shadow-sm ${className}`}
        >
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-lg bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] shrink-0 mt-0.5 sm:mt-0">
                    <Save className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" />
                </div>
                <div className="text-xs sm:text-sm min-w-0">
                    <span className="font-semibold block sm:inline">Draf isian tersimpan otomatis</span>
                    <span className="hidden sm:inline mx-1.5 opacity-60">•</span>
                    <span className="text-[var(--text-secondary)] text-xs block sm:inline">
                        Terakhir diperbarui: <strong className="text-[var(--text-primary)]">{timeString}</strong>
                    </span>
                </div>
            </div>

            <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--card)] hover:bg-[var(--secondary)] text-[var(--text-primary)] border border-[var(--warning-border)] transition-colors shrink-0"
                title="Hapus draf lokal dan kembalikan isian formulir ke data awal"
            >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Hapus Draf & Atur Ulang
            </button>
        </div>
    );
}
