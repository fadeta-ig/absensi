"use client";

import CapaComingSoonCard from "@/features/employee/components/capa/CapaComingSoonCard";
import CapaSettingsCard from "@/features/employee/components/capa/CapaSettingsCard";
import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";

export default function DashboardCapaSettingsPage() {
    return (
        <div className="w-full min-w-0 space-y-4">
            <div>
                <h1 className="text-lg font-extrabold text-[var(--text-primary)]">Pengaturan Peran CAPA Internal</h1>
                <p className="text-xs text-[var(--text-muted)]">
                    Atur daftar Tim QA / APJ dan Kepala Bagian Quality untuk CAPA Internal.
                </p>
            </div>
            {CAPA_INTERNAL_ENABLED ? (
                <div className="card p-4">
                    <CapaSettingsCard hideHeader />
                </div>
            ) : (
                <CapaComingSoonCard variant="settings" />
            )}
        </div>
    );
}
