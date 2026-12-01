"use client";

import { ClipboardCheck, CheckCircle, AlertCircle, RefreshCw } from "lucide-react";
import { AssetCondition } from "@/lib/types/asset";
import { KondisiBadge } from "@/features/ga/components/badges/AssetBadges";
import { getChecklistItemLabel } from "@/features/ga/lib/assetLabels";
import { formatDisplayDateTime } from "@/lib/utils";

export type InspectionRow = {
    id: string;
    assetId: string;
    kondisiSaat: AssetCondition;
    checklist: Record<string, boolean> | null;
    notes: string | null;
    performedBy: string;
    inspectedAt: string;
};

export function InspectionTab({
    inspections,
    loaded,
    error,
    onAdd,
    onRefresh,
}: {
    inspections: InspectionRow[];
    loaded: boolean;
    error?: string | null;
    onAdd: () => void;
    onRefresh: () => void | Promise<void>;
}) {
    if (!loaded) return <div className="py-8 text-center text-[var(--text-muted)] text-sm">Memuat riwayat inspeksi...</div>;
    if (error) {
        return (
            <div className="space-y-4">
                <div className="flex justify-end">
                    <button
                        type="button"
                        onClick={onAdd}
                        className="bg-[var(--primary)] text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--primary-light)] transition-colors"
                    >
                        <ClipboardCheck size={14} /> Catat Inspeksi Baru
                    </button>
                </div>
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
            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={onAdd}
                    className="bg-[var(--primary)] text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--primary-light)] transition-colors"
                >
                    <ClipboardCheck size={14} /> Catat Inspeksi Baru
                </button>
            </div>
            {inspections.length === 0 ? (
                <div className="py-8 text-center text-[var(--text-muted)] text-sm">
                    Belum ada riwayat inspeksi. Pindai kode QR atau klik Catat Inspeksi Baru untuk memulai.
                </div>
            ) : (
                <div className="space-y-3">
                    {inspections.map(ins => {
                        const entries = Object.entries(ins.checklist ?? {});
                        const passed = entries.filter(([, ok]) => Boolean(ok)).length;
                        const total = entries.length;
                        const allOk = total > 0 && passed === total;

                        return (
                            <div
                                key={ins.id}
                                className="p-4 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div
                                            className="w-8 h-8 rounded-lg flex items-center justify-center border shrink-0"
                                            style={{
                                                backgroundColor: allOk ? "var(--success-bg)" : "var(--warning-bg)",
                                                borderColor: allOk ? "var(--success-border)" : "var(--warning-border)",
                                                color: allOk ? "var(--success)" : "var(--warning)",
                                            }}
                                        >
                                            {allOk ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
                                        </div>
                                        <div className="min-w-0">
                                            <span className="text-sm font-semibold text-[var(--text-primary)] block">
                                                {formatDisplayDateTime(ins.inspectedAt)}
                                            </span>
                                            <div className="text-[11px] text-[var(--text-muted)] truncate">Petugas: {ins.performedBy}</div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <KondisiBadge kondisi={ins.kondisiSaat} />
                                        <span className="text-[11px] font-bold text-[var(--text-secondary)] bg-[var(--secondary)] border border-[var(--border)] px-2 py-0.5 rounded-full">
                                            {passed}/{total}
                                        </span>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                    {entries.map(([key, ok]) => {
                                        const label = getChecklistItemLabel(key);
                                        return (
                                            <div
                                                key={key}
                                                title={label}
                                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium border"
                                                style={{
                                                    backgroundColor: ok ? "var(--success-bg)" : "var(--destructive-bg)",
                                                    borderColor: ok ? "var(--success-border)" : "var(--destructive-border)",
                                                    color: ok ? "var(--success)" : "var(--destructive-text)",
                                                }}
                                            >
                                                {ok ? <CheckCircle size={12} className="shrink-0" /> : <AlertCircle size={12} className="shrink-0" />}
                                                <span className="truncate">{label}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                {ins.notes && (
                                    <p className="text-xs text-[var(--text-secondary)] mt-2.5 italic border-t border-[var(--border)] pt-2">
                                        {ins.notes}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
