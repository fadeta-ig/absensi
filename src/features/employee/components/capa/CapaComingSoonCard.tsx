"use client";

import Link from "next/link";
import { ArrowLeft, Lock, ShieldCheck } from "lucide-react";
import {
    CAPA_COMING_SOON_BADGE,
    CAPA_COMING_SOON_DESCRIPTION,
    CAPA_COMING_SOON_TITLE,
    CAPA_SETTINGS_COMING_SOON_DESCRIPTION,
} from "@/lib/constants/capaFeature";

interface CapaComingSoonCardProps {
    variant?: "workspace" | "settings";
    backHref?: string;
    backLabel?: string;
    onBack?: () => void;
}

/**
 * Tampilan terkunci ramah pengguna ("Segera Hadir") ketika `CAPA_INTERNAL_ENABLED === false`.
 * Seluruh kode dan alur CAPA Internal tetap tersimpan utuh di codebase — lihat `docs/specs/CAPA_INTERNAL_STATUS.md`.
 */
export default function CapaComingSoonCard({
    variant = "workspace",
    backHref,
    backLabel = "Kembali ke Daftar Tugas",
    onBack,
}: CapaComingSoonCardProps) {
    const description =
        variant === "settings"
            ? CAPA_SETTINGS_COMING_SOON_DESCRIPTION
            : CAPA_COMING_SOON_DESCRIPTION;

    return (
        <section
            className="emp-surface p-6 sm:p-8 text-center space-y-4 border border-[var(--border)] rounded-2xl"
            aria-label={CAPA_COMING_SOON_TITLE}
        >
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] flex items-center justify-center relative">
                <ShieldCheck className="w-7 h-7 text-[var(--primary)]" aria-hidden="true" />
                <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[var(--card)] border border-[var(--border)] flex items-center justify-center shadow-sm">
                    <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                </span>
            </div>

            <div className="space-y-2 max-w-md mx-auto">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--secondary)] text-[var(--text-secondary)] border border-[var(--border)]">
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    {CAPA_COMING_SOON_BADGE}
                </span>
                <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                    {CAPA_COMING_SOON_TITLE}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                    {description}
                </p>
            </div>

            {(onBack || backHref) && (
                <div className="pt-1">
                    {onBack ? (
                        <button
                            type="button"
                            onClick={onBack}
                            className="btn btn-secondary btn-sm min-h-10 inline-flex items-center gap-1.5"
                        >
                            <ArrowLeft className="w-4 h-4" />
                            {backLabel}
                        </button>
                    ) : backHref ? (
                        <Link
                            href={backHref}
                            className="btn btn-secondary btn-sm min-h-10 inline-flex items-center gap-1.5"
                        >
                            <ArrowLeft className="w-4 h-4" />
                            {backLabel}
                        </Link>
                    ) : null}
                </div>
            )}
        </section>
    );
}
