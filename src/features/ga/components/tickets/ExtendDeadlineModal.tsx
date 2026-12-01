"use client";

import { useState } from "react";
import { CalendarClock, Loader2, X } from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { addCalendarDays, toWIBDateString } from "@/lib/timezone";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import type { GaTicketItem } from "@/features/ga/lib/assetTicketTypes";

interface ExtendDeadlineModalProps {
    ticket: GaTicketItem;
    onClose: () => void;
    onSuccess: () => Promise<void> | void;
}

export default function ExtendDeadlineModal({
    ticket,
    onClose,
    onSuccess,
}: ExtendDeadlineModalProps) {
    const toast = useToast();
    const confirm = useConfirm();

    const baseDate = ticket.activeTask?.deadlineDate ?? toWIBDateString(new Date());
    const [proposedDate, setProposedDate] = useState(addCalendarDays(baseDate, 2));
    const [reason, setReason] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    const executeExtend = async () => {
        setSubmitting(true);
        try {
            const res = await fetch(`/api/ga/tickets/${encodeURIComponent(ticket.id)}/delegate`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    proposedDate,
                    reason: reason.trim(),
                }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Perpanjangan tenggat belum berhasil disimpan."));
            }
            toast(`Tenggat tiket ${ticket.ticketCode} berhasil diperpanjang ke ${proposedDate}.`, "success");
            onClose();
            await onSuccess();
        } catch (err) {
            reportClientError("ExtendDeadlineModal", "Gagal memperpanjang tenggat tiket GA", err, {
                ticketId: ticket.id,
            });
            toast(
                getFriendlyClientErrorMessage(
                    err,
                    "Tenggat belum berhasil diperpanjang. Periksa koneksi lalu coba lagi."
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
        if (!proposedDate) {
            toast("Pilih tanggal tenggat baru terlebih dahulu.", "warning");
            return;
        }
        if (reason.trim().length < 5) {
            toast("Alasan perpanjangan wajib diisi minimal 5 karakter.", "warning");
            return;
        }

        confirm({
            title: "Perpanjang tenggat tugas delegasi?",
            message: `Tenggat tugas ${ticket.ticketCode} untuk ${ticket.delegatedTo?.name ?? "penerima"} akan diperpanjang ke ${proposedDate} (23:59 WIB). Perpanjangan hanya dapat dilakukan 1 kali.`,
            confirmLabel: "Perpanjang Tenggat",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeExtend,
        });
    };

    return (
        <AccessibleModal
            ariaLabel={`Perpanjang tenggat tiket ${ticket.ticketCode}`}
            onClose={() => {
                if (!submitting && !hasTopDialogOpen()) onClose();
            }}
            className="max-w-md"
            disableClose={submitting}
        >
            <div className="modal-header">
                <h2 className="modal-title flex items-center gap-2">
                    <CalendarClock className="w-5 h-5 text-[var(--accent-foreground)]" />
                    Perpanjang Tenggat
                </h2>
                <button
                    type="button"
                    className="modal-close"
                    onClick={() => !submitting && !hasTopDialogOpen() && onClose()}
                    disabled={submitting}
                    aria-label="Tutup jendela perpanjang tenggat"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="p-3 rounded-lg bg-[var(--secondary)] border border-[var(--border)] mb-4 text-xs space-y-1">
                <p className="font-bold text-[var(--text-primary)]">
                    {ticket.ticketCode} - {ticket.title}
                </p>
                <p className="text-[var(--text-muted)]">
                    Tenggat saat ini: <strong className="text-[var(--text-primary)]">{baseDate}</strong>
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="form-group !mb-0">
                    <label htmlFor="extend-new-date" className="form-label">
                        Tanggal Tenggat Baru (WIB) *
                    </label>
                    <input
                        id="extend-new-date"
                        type="date"
                        className="form-input"
                        value={proposedDate}
                        onChange={(e) => setProposedDate(e.target.value)}
                        required
                    />
                </div>

                <div className="form-group !mb-0">
                    <label htmlFor="extend-reason" className="form-label">
                        Alasan Perpanjangan *
                    </label>
                    <textarea
                        id="extend-reason"
                        className="form-textarea"
                        rows={3}
                        maxLength={500}
                        placeholder="Contoh: Menunggu suku cadang dari vendor tiba..."
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        required
                    />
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
                            "Simpan Perpanjangan"
                        )}
                    </button>
                </div>
            </form>
        </AccessibleModal>
    );
}
