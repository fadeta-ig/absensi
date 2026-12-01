"use client";

import { AlertCircle, RefreshCw, Wrench } from "lucide-react";
import { getMaintenanceStatusMeta, isSafeHttpUrl } from "@/features/ga/lib/assetLabels";
import { formatDisplayDate } from "@/lib/utils";
import { formatRupiah } from "@/lib/utils/formatters";

export type MaintenanceRow = {
    id: string;
    assetId: string;
    vendorName: string;
    cost: number;
    startDate: string;
    estimatedEndDate: string | null;
    actualEndDate: string | null;
    status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
    notes: string | null;
    attachmentUrl: string | null;
    createdAt: string;
};

export function MaintenanceTab({
    maintenances,
    loaded,
    error,
    disabledAdd = false,
    onAdd,
    onRefresh,
}: {
    maintenances: MaintenanceRow[];
    loaded: boolean;
    error?: string | null;
    disabledAdd?: boolean;
    onAdd: () => void;
    onRefresh: () => void | Promise<void>;
}) {
    const addButton = !disabledAdd && (
        <div className="flex justify-end">
            <button
                type="button"
                onClick={onAdd}
                className="bg-[var(--primary)] text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--primary-light)] transition-colors"
            >
                <Wrench size={14} /> Catat Servis & Perawatan
            </button>
        </div>
    );

    if (!loaded) return <div className="py-8 text-center text-[var(--text-muted)] text-sm">Memuat riwayat servis...</div>;
    if (error) {
        return (
            <div className="space-y-4">
                {addButton}
                <div className="flex flex-col items-center justify-center gap-3 py-8 text-center text-sm text-[var(--destructive-text)]" role="alert">
                    <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => void onRefresh()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                    >
                        <RefreshCw size={13} /> Coba Lagi
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {addButton}
            {maintenances.length === 0 ? (
                <div className="py-8 text-center text-[var(--text-muted)] text-sm">
                    Belum ada catatan servis atau perawatan untuk aset ini.
                </div>
            ) : (
                <div className="space-y-3">
                    {maintenances.map(maint => {
                        const statusMeta = getMaintenanceStatusMeta(maint.status);
                        const hasSafeLink = isSafeHttpUrl(maint.attachmentUrl);
                        return (
                            <div
                                key={maint.id}
                                className="p-4 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors flex flex-col gap-3"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div
                                            className="w-8 h-8 rounded-lg flex items-center justify-center border shrink-0"
                                            style={{
                                                backgroundColor: statusMeta.bg,
                                                borderColor: statusMeta.border,
                                                color: statusMeta.color,
                                            }}
                                        >
                                            <Wrench size={16} />
                                        </div>
                                        <div className="min-w-0">
                                            <span
                                                className="text-sm font-semibold text-[var(--text-primary)] block truncate"
                                                title={maint.vendorName}
                                            >
                                                {maint.vendorName}
                                            </span>
                                            <span className="text-[11px] text-[var(--text-secondary)] block">
                                                Mulai: {formatDisplayDate(maint.startDate)}
                                                {maint.actualEndDate
                                                    ? ` | Selesai: ${formatDisplayDate(maint.actualEndDate)}`
                                                    : maint.estimatedEndDate
                                                        ? ` | Perkiraan selesai: ${formatDisplayDate(maint.estimatedEndDate)}`
                                                        : ""}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <div
                                            className="text-xs font-bold px-2.5 py-0.5 rounded-full inline-flex border whitespace-nowrap"
                                            style={{
                                                backgroundColor: statusMeta.bg,
                                                borderColor: statusMeta.border,
                                                color: statusMeta.color,
                                            }}
                                        >
                                            {statusMeta.label}
                                        </div>
                                        <div className="text-sm font-bold text-[var(--text-primary)] mt-1">
                                            {formatRupiah(maint.cost ?? 0)}
                                        </div>
                                    </div>
                                </div>
                                {maint.notes && (
                                    <div className="text-xs text-[var(--text-secondary)] bg-[var(--secondary)] p-2.5 rounded-lg border border-[var(--border)]">
                                        {maint.notes}
                                    </div>
                                )}
                                {hasSafeLink && maint.attachmentUrl && (
                                    <div className="text-right">
                                        <a
                                            href={maint.attachmentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-xs font-semibold text-[var(--accent-foreground)] hover:underline"
                                        >
                                            Lihat Bukti / Nota &rarr;
                                        </a>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
