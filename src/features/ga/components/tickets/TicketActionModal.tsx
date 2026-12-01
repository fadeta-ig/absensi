"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, MessageSquare, X } from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    TICKET_STATUS_META,
    getTicketStatusLabel,
    type TicketStatus,
} from "@/features/ga/lib/assetLabels";
import type { GaTicketItem } from "@/features/ga/lib/assetTicketTypes";

const TICKET_STATUS_LIST: TicketStatus[] = [
    "PENDING",
    "IN_PROGRESS",
    "APPROVED",
    "RESOLVED",
    "REJECTED",
];

interface TicketActionModalProps {
    ticket: GaTicketItem;
    onClose: () => void;
    onSuccess: () => Promise<void> | void;
}

export default function TicketActionModal({
    ticket,
    onClose,
    onSuccess,
}: TicketActionModalProps) {
    const toast = useToast();
    const confirm = useConfirm();

    const [newStatus, setNewStatus] = useState<TicketStatus>(
        ticket.status === "PENDING" ? "RESOLVED" : ticket.status
    );
    const [gaResponse, setGaResponse] = useState(ticket.gaResponse ?? "");
    const [takeOver, setTakeOver] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    const hasOpenDelegation = Boolean(
        ticket.activeTask &&
            !ticket.activeTask.isCancelled &&
            ticket.activeTask.assigneeStatus !== "SELESAI" &&
            ticket.activeTask.assigneeStatus !== "DIBATALKAN"
    );

    const willCancelDelegation =
        hasOpenDelegation &&
        (takeOver ||
            newStatus === "RESOLVED" ||
            newStatus === "REJECTED" ||
            newStatus === "APPROVED" ||
            newStatus === "PENDING");

    const executeSubmit = async () => {
        setSubmitting(true);
        try {
            const res = await fetch("/api/ga/tickets", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: ticket.id,
                    status: newStatus,
                    gaResponse: gaResponse.trim(),
                    takeOver,
                }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Status tiket belum berhasil diperbarui."));
            }
            toast("Tindak lanjut tiket berhasil disimpan.", "success");
            onClose();
            await onSuccess();
        } catch (err) {
            reportClientError("TicketActionModal", "Gagal memperbarui status tiket GA", err, {
                ticketId: ticket.id,
                status: newStatus,
            });
            toast(
                getFriendlyClientErrorMessage(
                    err,
                    "Status tiket belum tersimpan. Periksa koneksi lalu coba lagi."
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
        if (!gaResponse.trim()) {
            toast("Isi tanggapan atau catatan GA terlebih dahulu.", "warning");
            return;
        }

        const targetLabel = getTicketStatusLabel(newStatus);
        const delegationNotice = willCancelDelegation
            ? ` Tugas delegasi aktif milik ${ticket.delegatedTo?.name ?? "penerima"} di Tugas Saya akan otomatis dibatalkan.`
            : "";

        confirm({
            title: newStatus === "REJECTED" ? "Tolak tiket ini?" : "Simpan tindak lanjut tiket?",
            message: `Status tiket ${ticket.ticketCode} ("${ticket.title}") akan diubah menjadi ${targetLabel}.${delegationNotice}`,
            confirmLabel: newStatus === "REJECTED" ? "Tolak Tiket" : "Simpan Tindak Lanjut",
            cancelLabel: "Batal",
            variant: newStatus === "REJECTED" ? "danger" : willCancelDelegation ? "warning" : "info",
            onConfirm: executeSubmit,
        });
    };

    return (
        <AccessibleModal
            ariaLabel={`Tindak lanjut tiket ${ticket.title}`}
            onClose={() => {
                if (!submitting && !hasTopDialogOpen()) onClose();
            }}
            className="max-w-lg"
            disableClose={submitting}
        >
            <div className="modal-header">
                <h2 className="modal-title flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-[var(--accent-foreground)]" />
                    Tindak Lanjut Langsung
                </h2>
                <button
                    type="button"
                    className="modal-close"
                    onClick={() => !submitting && !hasTopDialogOpen() && onClose()}
                    disabled={submitting}
                    aria-label="Tutup jendela tindak lanjut tiket"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="p-3.5 bg-[var(--secondary)] border border-[var(--border)] mb-4 space-y-1 rounded-lg">
                <p className="text-sm font-bold text-[var(--text-primary)]">
                    {ticket.ticketCode} - {ticket.title}
                </p>
                {ticket.employee ? (
                    <p className="text-xs text-[var(--text-muted)]">
                        Pelapor:{" "}
                        <strong className="text-[var(--text-primary)]">{ticket.employee.name}</strong> (
                        {ticket.employee.employeeId})
                    </p>
                ) : (
                    <p className="text-xs text-[var(--text-muted)]">Tiket Internal GA</p>
                )}
                <p className="text-xs text-[var(--text-secondary)] italic whitespace-pre-line">
                    {ticket.description}
                </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="form-group !mb-0">
                    <label htmlFor="ticket-status-select" className="form-label">
                        Ubah Status Tiket
                    </label>
                    <select
                        id="ticket-status-select"
                        className="form-select"
                        value={newStatus}
                        onChange={(e) => setNewStatus(e.target.value as TicketStatus)}
                        required
                    >
                        {TICKET_STATUS_LIST.map((st) => (
                            <option key={st} value={st}>
                                {TICKET_STATUS_META[st].label} ({TICKET_STATUS_META[st].optionDescription})
                            </option>
                        ))}
                    </select>
                </div>

                {hasOpenDelegation && newStatus === "IN_PROGRESS" && (
                    <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] text-xs cursor-pointer">
                        <input
                            type="checkbox"
                            checked={takeOver}
                            onChange={(e) => setTakeOver(e.target.checked)}
                            className="mt-0.5 accent-[var(--primary)]"
                        />
                        <span className="text-[var(--text-primary)]">
                            <strong>Ambil alih langsung oleh Admin GA</strong> — batalkan tugas delegasi aktif milik{" "}
                            <strong>{ticket.delegatedTo?.name ?? "penerima"}</strong> di Tugas Saya.
                        </span>
                    </label>
                )}

                {willCancelDelegation && (
                    <div className="flex items-start gap-2 p-3 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] text-xs text-[var(--warning)]">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                            Menyimpan perubahan ini akan otomatis membatalkan tugas delegasi aktif milik{" "}
                            <strong>{ticket.delegatedTo?.name ?? "penerima"}</strong> di Tugas Saya dan mengirimkan pemberitahuan.
                        </span>
                    </div>
                )}

                <div className="form-group !mb-0">
                    <label htmlFor="ticket-ga-response" className="form-label">
                        Tanggapan / Catatan GA *
                    </label>
                    <textarea
                        id="ticket-ga-response"
                        className="form-textarea"
                        rows={4}
                        maxLength={2000}
                        placeholder="Tuliskan informasi tindak lanjut, penyelesaian, atau arahan untuk pelapor..."
                        value={gaResponse}
                        onChange={(e) => setGaResponse(e.target.value)}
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
                            "Simpan Tindak Lanjut"
                        )}
                    </button>
                </div>
            </form>
        </AccessibleModal>
    );
}
