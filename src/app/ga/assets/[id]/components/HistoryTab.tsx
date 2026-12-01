"use client";

import { useState } from "react";
import { UserCheck, ArrowRight, Trash2, Wrench, AlertCircle, Clock, Upload, Loader2, FileText, Package, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AssetHistoryRow } from "@/lib/types/asset";
import { KondisiBadge } from "@/features/ga/components/badges/AssetBadges";
import { formatFileSize, getHistoryActionLabel, getHolderDisplayName } from "@/features/ga/lib/assetLabels";
import { formatDisplayDateTime } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

const ALLOWED_BAST_TYPES = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
]);

export function HistoryTab({
    history,
    loaded,
    error,
    onRefresh,
}: {
    history: AssetHistoryRow[];
    loaded: boolean;
    error?: string | null;
    onRefresh: () => void | Promise<void>;
}) {
    const toast = useToast();
    const confirm = useConfirm();
    const [uploadingId, setUploadingId] = useState<string | null>(null);
    const [deletingBastId, setDeletingBastId] = useState<string | null>(null);

    const handleUploadBast = (e: React.ChangeEvent<HTMLInputElement>, historyId: string, isRevision: boolean) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;

        if (!ALLOWED_BAST_TYPES.has(file.type)) {
            toast("Format berkas tidak didukung. Gunakan PDF atau gambar JPG, PNG, atau WEBP.", "error");
            return;
        }
        if (file.size <= 0) {
            toast("Berkas kosong tidak dapat diunggah. Pilih berkas BAST yang valid.", "error");
            return;
        }

        confirm({
            title: isRevision ? "Unggah revisi dokumen BAST?" : "Unggah dokumen BAST?",
            message: `Berkas "${file.name}" (${formatFileSize(file.size)}) akan disimpan sebagai bukti serah terima pada riwayat mutasi ini.`,
            confirmLabel: isRevision ? "Unggah Revisi" : "Unggah BAST",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: async () => {
                setUploadingId(historyId);
                const formData = new FormData();
                formData.append("file", file);
                formData.append("historyId", historyId);

                try {
                    const res = await fetch("/api/assets/bast", { method: "POST", body: formData });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Dokumen BAST belum berhasil diunggah."));
                    }
                    await onRefresh();
                    toast("Dokumen BAST berhasil diunggah.", "success");
                } catch (err) {
                    reportClientError("GaAssetHistoryTab", "Gagal mengunggah dokumen BAST", err, { historyId });
                    toast(
                        getFriendlyClientErrorMessage(
                            err,
                            "Dokumen BAST belum terunggah. Periksa koneksi dan ukuran berkas lalu coba lagi."
                        ),
                        "error"
                    );
                } finally {
                    setUploadingId(null);
                }
            },
        });
    };

    const handleDeleteBast = (bastId: string, fileName: string) => {
        confirm({
            title: "Hapus dokumen BAST?",
            message: `Dokumen "${fileName}" akan dihapus permanen dari riwayat mutasi aset ini.`,
            confirmLabel: "Hapus Dokumen",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                setDeletingBastId(bastId);
                try {
                    const res = await fetch(`/api/assets/bast/${encodeURIComponent(bastId)}`, { method: "DELETE" });
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Dokumen BAST belum berhasil dihapus."));
                    await onRefresh();
                    toast("Dokumen BAST berhasil dihapus.", "success");
                } catch (err) {
                    reportClientError("GaAssetHistoryTab", "Gagal menghapus dokumen BAST", err, { bastId });
                    toast(
                        getFriendlyClientErrorMessage(
                            err,
                            "Dokumen BAST belum terhapus. Periksa koneksi lalu coba lagi."
                        ),
                        "error"
                    );
                } finally {
                    setDeletingBastId(null);
                }
            },
        });
    };

    if (!loaded) return <div className="py-8 text-center text-[var(--text-muted)] text-sm">Memuat riwayat mutasi...</div>;
    if (error) {
        return (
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
        );
    }
    if (history.length === 0) {
        return <div className="py-8 text-center text-[var(--text-muted)] text-sm">Belum ada riwayat mutasi untuk aset ini.</div>;
    }

    const ACTION_STYLE: Record<string, { icon: LucideIcon; color: string; bg: string; border: string }> = {
        registered: { icon: Package, color: "var(--success)", bg: "var(--success-bg)", border: "var(--success-border)" },
        assigned: { icon: UserCheck, color: "var(--info)", bg: "var(--info-bg)", border: "var(--info-border)" },
        returned: { icon: ArrowRight, color: "var(--success)", bg: "var(--success-bg)", border: "var(--success-border)" },
        retired: { icon: Trash2, color: "var(--destructive-text)", bg: "var(--destructive-bg)", border: "var(--destructive-border)" },
        sent_to_maintenance: { icon: Wrench, color: "var(--warning)", bg: "var(--warning-bg)", border: "var(--warning-border)" },
        kondisi_changed: { icon: AlertCircle, color: "var(--category-5)", bg: "var(--category-5-bg)", border: "var(--border)" },
    };

    return (
        <div className="space-y-3">
            {history.map(h => {
                const style = ACTION_STYLE[h.action] ?? {
                    icon: Clock,
                    color: "var(--text-secondary)",
                    bg: "var(--secondary)",
                    border: "var(--border)",
                };
                const Icon = style.icon;
                const requiresBast = h.action === "assigned" || h.action === "returned";
                const hasExistingBast = Boolean(h.bastDocuments && h.bastDocuments.length > 0);
                const fromLabel = getHolderDisplayName(h.fromHolderType ?? "GA_POOL", null, h.fromName);
                const toLabel = getHolderDisplayName(h.toHolderType, null, h.toName);

                return (
                    <div
                        key={h.id}
                        className="flex flex-col p-3.5 rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors"
                    >
                        <div className="flex flex-wrap sm:flex-nowrap gap-3 w-full">
                            <div
                                className="w-9 h-9 rounded-lg flex items-center justify-center border shrink-0"
                                style={{ color: style.color, backgroundColor: style.bg, borderColor: style.border }}
                            >
                                <Icon size={16} />
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                                        {getHistoryActionLabel(h.action)}
                                    </span>
                                    <KondisiBadge kondisi={h.kondisiSaat} />
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] mt-1">
                                    {fromLabel} <span className="mx-1">&rarr;</span> {toLabel}
                                </div>
                                {h.notes && <p className="text-xs text-[var(--text-muted)] mt-1 italic">{h.notes}</p>}
                            </div>
                            <div className="text-left sm:text-right shrink-0 w-full sm:w-auto pl-12 sm:pl-0">
                                <span className="text-[11px] text-[var(--text-muted)] block">{formatDisplayDateTime(h.createdAt)}</span>
                                <span className="text-[11px] text-[var(--text-muted)] block">{h.performedBy}</span>
                            </div>
                        </div>

                        {/* Bagian BAST */}
                        {requiresBast && (
                            <div className="mt-3 sm:pl-12 border-t border-dashed border-[var(--border)] pt-3">
                                <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                                    <span className="text-[11px] font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                                        Dokumen BAST
                                    </span>
                                    <label
                                        className={`flex items-center gap-1.5 text-xs font-semibold text-[var(--category-1)] bg-[var(--category-1-bg)] px-2.5 py-1 rounded-lg transition-opacity focus-within:ring-2 focus-within:ring-[var(--ring)] ${
                                            uploadingId === h.id ? "opacity-50 pointer-events-none" : "cursor-pointer hover:opacity-90"
                                        }`}
                                    >
                                        {uploadingId === h.id ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                                        {hasExistingBast ? "Unggah Revisi" : "Unggah BAST"}
                                        <input
                                            type="file"
                                            className="sr-only"
                                            accept=".pdf,image/png,image/jpeg,image/webp"
                                            onChange={(e) => handleUploadBast(e, h.id, hasExistingBast)}
                                            disabled={uploadingId === h.id}
                                        />
                                    </label>
                                </div>

                                {hasExistingBast && h.bastDocuments ? (
                                    <div className="flex flex-col gap-1.5 mt-2">
                                        {h.bastDocuments.map((doc, idx) => (
                                            <div
                                                key={doc.id}
                                                className="flex items-center justify-between bg-[var(--card)] border border-[var(--border)] p-2 rounded-lg text-xs group"
                                            >
                                                <div className="flex items-center gap-2 overflow-hidden">
                                                    <FileText size={14} className="text-[var(--category-1)] shrink-0" />
                                                    <a
                                                        href={`/api/assets/bast/${encodeURIComponent(doc.id)}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-foreground)] hover:underline truncate"
                                                    >
                                                        {doc.fileName}
                                                    </a>
                                                    {idx === 0 && (
                                                        <span className="shrink-0 text-[10px] bg-[var(--success-bg)] text-[var(--success)] border border-[var(--success-border)] px-1.5 py-0.5 rounded font-bold">
                                                            Terbaru
                                                        </span>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteBast(doc.id, doc.fileName)}
                                                    disabled={deletingBastId === doc.id}
                                                    className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 text-[var(--text-muted)] hover:text-[var(--destructive-text)] shrink-0 transition-opacity p-1 disabled:opacity-50"
                                                    title={`Hapus dokumen ${doc.fileName}`}
                                                    aria-label={`Hapus dokumen ${doc.fileName}`}
                                                >
                                                    {deletingBastId === doc.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="text-xs text-[var(--text-muted)] italic">Belum ada dokumen BAST yang diunggah.</div>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
