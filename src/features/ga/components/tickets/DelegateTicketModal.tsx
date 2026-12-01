"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Loader2, Search, UserCheck, X } from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    getWibDeadlinePresets,
    type GaTicketItem,
    type TicketRecipientOption,
} from "@/features/ga/lib/assetTicketTypes";

interface DelegateTicketModalProps {
    ticket: GaTicketItem;
    recipients: TicketRecipientOption[];
    loadingRecipients: boolean;
    onClose: () => void;
    onSuccess: () => Promise<void> | void;
}

const MAX_VISIBLE_RECIPIENTS = 40;

export default function DelegateTicketModal({
    ticket,
    recipients,
    loadingRecipients,
    onClose,
    onSuccess,
}: DelegateTicketModalProps) {
    const toast = useToast();
    const confirm = useConfirm();
    const presets = useMemo(() => getWibDeadlinePresets(), []);

    const [query, setQuery] = useState("");
    const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
        ticket.delegatedToEmployeeId ?? ""
    );
    const [dueDate, setDueDate] = useState(presets[1]?.dueDate ?? "");
    const [dueTime, setDueTime] = useState(presets[1]?.dueTime ?? "17:00");
    const [delegationNote, setDelegationNote] = useState(ticket.delegationNote ?? "");
    const [submitting, setSubmitting] = useState(false);

    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    const filteredRecipients = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return recipients;
        return recipients.filter(
            (r) =>
                r.name.toLowerCase().includes(q) ||
                r.employeeId.toLowerCase().includes(q) ||
                r.department.toLowerCase().includes(q) ||
                r.position.toLowerCase().includes(q)
        );
    }, [recipients, query]);

    const visibleRecipients = filteredRecipients.slice(0, MAX_VISIBLE_RECIPIENTS);
    const selectedRecipient = useMemo(
        () => recipients.find((r) => r.employeeId === selectedEmployeeId) ?? null,
        [recipients, selectedEmployeeId]
    );

    const isReassign = Boolean(
        ticket.activeTask &&
            !ticket.activeTask.isCancelled &&
            ticket.activeTask.assigneeStatus !== "SELESAI" &&
            ticket.delegatedToEmployeeId
    );

    const executeDelegate = async () => {
        setSubmitting(true);
        try {
            const res = await fetch(`/api/ga/tickets/${encodeURIComponent(ticket.id)}/delegate`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    assigneeEmployeeId: selectedEmployeeId,
                    dueDate,
                    dueTime,
                    delegationNote: delegationNote.trim() || null,
                }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Delegasi tiket belum berhasil disimpan."));
            }
            toast(
                `Tiket ${ticket.ticketCode} berhasil didelegasikan kepada ${selectedRecipient?.name ?? selectedEmployeeId}.`,
                "success"
            );
            onClose();
            await onSuccess();
        } catch (err) {
            reportClientError("DelegateTicketModal", "Gagal mendelegasikan tiket GA", err, {
                ticketId: ticket.id,
            });
            toast(
                getFriendlyClientErrorMessage(
                    err,
                    "Delegasi tiket gagal disimpan. Periksa koneksi lalu coba lagi."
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
        if (!selectedEmployeeId) {
            toast("Pilih karyawan penerima delegasi terlebih dahulu.", "warning");
            return;
        }
        if (!dueDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) {
            toast("Isi tanggal dan jam tenggat WIB dengan format yang benar.", "warning");
            return;
        }

        const recipientLabel = selectedRecipient
            ? `${selectedRecipient.name} (${selectedRecipient.employeeId})`
            : selectedEmployeeId;

        confirm({
            title: isReassign ? "Pindahkan delegasi tiket?" : "Delegasikan tiket ini?",
            message: isReassign
                ? `Tiket ${ticket.ticketCode} akan dipindahkan kepada ${recipientLabel} dengan tenggat ${dueDate} ${dueTime} WIB. Tugas delegasi sebelumnya di Tugas Saya akan otomatis dibatalkan.`
                : `Tiket ${ticket.ticketCode} ("${ticket.title}") akan didelegasikan kepada ${recipientLabel} dengan tenggat ${dueDate} ${dueTime} WIB dan langsung masuk ke Tugas Saya penerima.`,
            confirmLabel: isReassign ? "Pindahkan Delegasi" : "Delegasikan Sekarang",
            cancelLabel: "Batal",
            variant: isReassign ? "warning" : "info",
            onConfirm: executeDelegate,
        });
    };

    return (
        <AccessibleModal
            ariaLabel={`Delegasikan tiket ${ticket.ticketCode}`}
            onClose={() => {
                if (!submitting && !hasTopDialogOpen()) onClose();
            }}
            className="max-w-xl"
            disableClose={submitting}
        >
            <div className="modal-header">
                <h2 className="modal-title flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-[var(--accent-foreground)]" />
                    {isReassign ? "Pindahkan Delegasi Tiket" : "Delegasikan Tiket ke Karyawan"}
                </h2>
                <button
                    type="button"
                    className="modal-close"
                    onClick={() => !submitting && !hasTopDialogOpen() && onClose()}
                    disabled={submitting}
                    aria-label="Tutup jendela delegasi tiket"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="p-3.5 bg-[var(--secondary)] rounded-lg border border-[var(--border)] mb-4 space-y-1">
                <p className="text-sm font-bold text-[var(--text-primary)]">
                    {ticket.ticketCode} - {ticket.title}
                </p>
                {isReassign && ticket.delegatedTo && (
                    <p className="text-xs text-[var(--warning)] font-medium">
                        Saat ini didelegasikan ke {ticket.delegatedTo.name}. Memindahkan PIC akan membatalkan tugas lama di Tugas Saya.
                    </p>
                )}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                {/* Pilih Karyawan */}
                <div className="space-y-2">
                    <label htmlFor="delegate-search-employee" className="form-label !mb-0">
                        Pilih Karyawan Penerima (1 PIC) *
                    </label>
                    <div className="relative">
                        <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            id="delegate-search-employee"
                            type="text"
                            className="form-input pl-9"
                            placeholder="Cari nama, NIP, departemen, atau jabatan..."
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                        />
                    </div>

                    {selectedRecipient && (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] border border-[var(--primary)] text-xs">
                            <span className="font-semibold text-[var(--text-primary)]">
                                Terpilih: {selectedRecipient.name} ({selectedRecipient.employeeId}) · {selectedRecipient.department}
                            </span>
                            <button
                                type="button"
                                onClick={() => setSelectedEmployeeId("")}
                                className="text-[var(--text-muted)] hover:text-[var(--destructive-text)]"
                                aria-label="Hapus pilihan karyawan"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}

                    <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--border)] divide-y divide-[var(--border)] bg-[var(--card)]">
                        {loadingRecipients ? (
                            <div className="p-4 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Memuat daftar karyawan aktif...
                            </div>
                        ) : visibleRecipients.length === 0 ? (
                            <p className="p-4 text-center text-xs text-[var(--text-muted)]">
                                Tidak ada karyawan aktif yang cocok dengan pencarian.
                            </p>
                        ) : (
                            visibleRecipients.map((emp) => {
                                const active = selectedEmployeeId === emp.employeeId;
                                return (
                                    <button
                                        key={emp.employeeId}
                                        type="button"
                                        onClick={() => setSelectedEmployeeId(emp.employeeId)}
                                        className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between gap-2 ${
                                            active
                                                ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)] font-semibold"
                                                : "hover:bg-[var(--secondary)] text-[var(--text-primary)]"
                                        }`}
                                    >
                                        <span className="min-w-0 truncate">
                                            <span className="block truncate font-semibold">{emp.name}</span>
                                            <span className="block text-[11px] text-[var(--text-muted)] truncate">
                                                {emp.employeeId} · {emp.department} · {emp.position}
                                            </span>
                                        </span>
                                        {active && <UserCheck className="w-4 h-4 shrink-0" />}
                                    </button>
                                );
                            })
                        )}
                    </div>
                    {filteredRecipients.length > MAX_VISIBLE_RECIPIENTS && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                            Menampilkan {MAX_VISIBLE_RECIPIENTS} dari {filteredRecipients.length} karyawan. Ketik pencarian untuk menyaring lebih spesifik.
                        </p>
                    )}
                </div>

                {/* Tenggat Waktu WIB */}
                <div className="space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="form-label !mb-0 inline-flex items-center gap-1.5">
                            <CalendarClock className="w-4 h-4 text-[var(--text-muted)]" />
                            Tenggat Penyelesaian (WIB) *
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            {presets.map((p) => (
                                <button
                                    key={p.label}
                                    type="button"
                                    onClick={() => {
                                        setDueDate(p.dueDate);
                                        setDueTime(p.dueTime);
                                    }}
                                    className="px-2 py-1 rounded-md text-[11px] font-semibold bg-[var(--secondary)] text-[var(--text-secondary)] hover:bg-[var(--muted)] transition-colors"
                                >
                                    {p.label}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="delegate-due-date" className="text-xs text-[var(--text-muted)] block mb-1">
                                Tanggal
                            </label>
                            <input
                                id="delegate-due-date"
                                type="date"
                                className="form-input"
                                value={dueDate}
                                onChange={(e) => setDueDate(e.target.value)}
                                required
                            />
                        </div>
                        <div>
                            <label htmlFor="delegate-due-time" className="text-xs text-[var(--text-muted)] block mb-1">
                                Jam (WIB)
                            </label>
                            <input
                                id="delegate-due-time"
                                type="time"
                                className="form-input"
                                value={dueTime}
                                onChange={(e) => setDueTime(e.target.value)}
                                required
                            />
                        </div>
                    </div>
                </div>

                {/* Instruksi */}
                <div className="form-group !mb-0">
                    <label htmlFor="delegate-note" className="form-label">
                        Instruksi / Catatan untuk Penerima (Opsional)
                    </label>
                    <textarea
                        id="delegate-note"
                        className="form-textarea"
                        rows={3}
                        maxLength={1000}
                        placeholder="Contoh: Cek kondisi baterai & charger, jika perlu ganti segera lapor ke GA..."
                        value={delegationNote}
                        onChange={(e) => setDelegationNote(e.target.value)}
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
                                Memproses...
                            </>
                        ) : isReassign ? (
                            "Pindahkan Delegasi"
                        ) : (
                            "Delegasikan Tiket"
                        )}
                    </button>
                </div>
            </form>
        </AccessibleModal>
    );
}
