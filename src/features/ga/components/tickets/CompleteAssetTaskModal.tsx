"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Paperclip, Trash2, UploadCloud, X } from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { formatFileSize } from "@/features/ga/lib/assetLabels";
import type { EmployeeAssetTaskItem } from "@/features/ga/lib/assetTicketTypes";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_FILES = 5;

interface CompleteAssetTaskModalProps {
    task: EmployeeAssetTaskItem;
    onClose: () => void;
    onSuccess: () => Promise<void> | void;
}

export default function CompleteAssetTaskModal({
    task,
    onClose,
    onSuccess,
}: CompleteAssetTaskModalProps) {
    const toast = useToast();
    const confirm = useConfirm();

    const [note, setNote] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [submitting, setSubmitting] = useState(false);

    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const picked = Array.from(e.target.files ?? []);
        if (picked.length === 0) return;
        const valid: File[] = [];
        for (const f of picked) {
            if (!ALLOWED_TYPES.has(f.type)) {
                toast(`Format file "${f.name}" tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.`, "warning");
                continue;
            }
            valid.push(f);
        }
        setFiles((prev) => [...prev, ...valid].slice(0, MAX_FILES));
        e.target.value = "";
    };

    const removeFile = (index: number) => {
        setFiles((prev) => prev.filter((_, i) => i !== index));
    };

    const executeComplete = async () => {
        setSubmitting(true);
        try {
            const formData = new FormData();
            formData.set("note", note.trim());
            for (const f of files.slice(0, MAX_FILES)) {
                formData.append("files", f);
            }

            const res = await fetch(`/api/employee/asset-tasks/${encodeURIComponent(task.ticketId)}/complete`, {
                method: "POST",
                credentials: "same-origin",
                body: formData,
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Penyelesaian tugas belum berhasil dikirim."));
            }

            toast(`Tiket ${task.ticketCode} berhasil diselesaikan dan tersinkron ke Tugas Saya.`, "success");
            onClose();
            await onSuccess();
        } catch (err) {
            reportClientError("CompleteAssetTaskModal", "Gagal menyelesaikan tugas delegasi aset", err, {
                ticketId: task.ticketId,
            });
            toast(
                getFriendlyClientErrorMessage(
                    err,
                    "Tugas belum tersimpan. Periksa koneksi lalu coba lagi."
                ),
                "error"
            );
        } finally {
            setSubmitting(false);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        if (note.trim().length < 5) {
            toast("Catatan penyelesaian wajib diisi minimal 5 karakter.", "warning");
            return;
        }

        confirm({
            title: "Selesaikan tugas tiket aset ini?",
            message: `Tiket ${task.ticketCode} ("${task.title}") dan tugas terkait di Tugas Saya akan langsung berstatus Selesai. Admin GA${task.requester ? " dan pelapor" : ""} akan menerima pemberitahuan.`,
            confirmLabel: "Ya, Selesaikan",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeComplete,
        });
    };

    return (
        <AccessibleModal
            ariaLabel={`Selesaikan tugas ${task.ticketCode}`}
            onClose={() => {
                if (!submitting && !hasTopDialogOpen()) onClose();
            }}
            className="max-w-lg"
            disableClose={submitting}
        >
            <div className="modal-header">
                <h2 className="modal-title flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-[var(--success)]" />
                    Selesaikan Penanganan Tiket
                </h2>
                <button
                    type="button"
                    className="modal-close"
                    onClick={() => !submitting && !hasTopDialogOpen() && onClose()}
                    disabled={submitting}
                    aria-label="Tutup jendela penyelesaian tiket"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="p-3 bg-[var(--secondary)] rounded-lg border border-[var(--border)] mb-4 space-y-1 text-xs">
                <p className="font-bold text-[var(--text-primary)]">
                    {task.ticketCode} - {task.title}
                </p>
                {task.asset && (
                    <p className="text-[var(--text-secondary)]">
                        Aset: {task.asset.name} ({task.asset.assetCode})
                    </p>
                )}
                {task.simCard && (
                    <p className="text-[var(--text-secondary)]">
                        Kartu SIM: {task.simCard.phoneNumber} ({task.simCard.provider})
                    </p>
                )}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="form-group !mb-0">
                    <label htmlFor="complete-asset-note" className="form-label">
                        Catatan Hasil Penanganan *
                    </label>
                    <textarea
                        id="complete-asset-note"
                        className="form-textarea"
                        rows={4}
                        maxLength={2000}
                        placeholder="Jelaskan tindakan perbaikan atau hasil penanganan yang sudah dilakukan (minimal 5 karakter)..."
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        required
                    />
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        Catatan ini akan terlihat oleh Admin GA{task.requester ? " dan pelapor tiket" : ""}.
                    </p>
                </div>

                <div className="space-y-2">
                    <label htmlFor="complete-asset-files" className="form-label !mb-0 inline-flex items-center gap-1.5">
                        <UploadCloud className="w-4 h-4 text-[var(--text-muted)]" />
                        Bukti Foto / Dokumen (Opsional, maks. {MAX_FILES} file)
                    </label>
                    <input
                        id="complete-asset-files"
                        type="file"
                        multiple
                        accept=".jpg,.jpeg,.png,.webp,.pdf"
                        onChange={handleFileChange}
                        disabled={submitting || files.length >= MAX_FILES}
                        className="form-input"
                    />
                    {files.length > 0 && (
                        <ul className="space-y-1.5">
                            {files.map((f, idx) => (
                                <li
                                    key={`${f.name}-${idx}`}
                                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--secondary)] border border-[var(--border)] text-xs"
                                >
                                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate text-[var(--text-primary)]">
                                        <Paperclip className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                                        <span className="truncate">{f.name}</span>
                                        <span className="text-[var(--text-muted)] shrink-0">
                                            ({formatFileSize(f.size)})
                                        </span>
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => removeFile(idx)}
                                        className="text-[var(--destructive-text)] hover:opacity-80 shrink-0"
                                        aria-label={`Hapus lampiran ${f.name}`}
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="modal-footer">
                    <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={onClose}
                        disabled={submitting}
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        className="btn btn-primary inline-flex items-center gap-2"
                        disabled={submitting}
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Menyimpan...
                            </>
                        ) : (
                            "Selesaikan Tugas"
                        )}
                    </button>
                </div>
            </form>
        </AccessibleModal>
    );
}
