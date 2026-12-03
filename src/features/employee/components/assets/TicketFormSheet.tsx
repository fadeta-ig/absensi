"use client";

import { AlertTriangle, Loader2, Package, Send } from "lucide-react";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import DraftNotice from "@/components/ui/DraftNotice";
import { useConfirm } from "@/components/ConfirmModal";
import type { EmployeeAssetItemDto } from "@/lib/services/assetTickets/employeeTimeline";

interface TicketFormSheetProps {
    isOpen: boolean;
    modalType: "NEW_REQUEST" | "DAMAGE_REPORT";
    selectedAsset: EmployeeAssetItemDto | null;
    form: { title: string; description: string };
    submitting: boolean;
    draftRestored: boolean;
    onChangeForm: (next: { title: string; description: string }) => void;
    onDiscardDraft: () => void;
    onClose: () => void;
    onConfirmSubmit: () => Promise<void>;
}

const MAX_TITLE_LENGTH = 150;
const MAX_DESC_LENGTH = 2000;

/**
 * Sheet/Modal formulir pengajuan aset baru atau laporan kerusakan aset.
 * Menggunakan ResponsiveSheet + konfirmasi useConfirm agar seragam dengan seluruh portal employee.
 */
export default function TicketFormSheet({
    isOpen,
    modalType,
    selectedAsset,
    form,
    submitting,
    draftRestored,
    onChangeForm,
    onDiscardDraft,
    onClose,
    onConfirmSubmit,
}: TicketFormSheetProps) {
    const confirm = useConfirm();
    const isDamage = modalType === "DAMAGE_REPORT";
    const canSubmit =
        !submitting &&
        form.title.trim().length >= 3 &&
        form.description.trim().length >= 10;

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;

        confirm({
            title: isDamage ? "Kirim laporan kerusakan aset?" : "Kirim pengajuan aset baru?",
            message: isDamage
                ? `Laporan untuk "${selectedAsset?.name ?? form.title.trim()}" akan langsung diteruskan ke Admin GA agar segera ditinjau dan ditangani.`
                : `Pengajuan "${form.title.trim()}" akan dikirim ke Admin GA untuk ditinjau. Anda dapat memantau progresnya secara langsung di tab Tiket & Progres.`,
            confirmLabel: isDamage ? "Kirim Laporan" : "Kirim Pengajuan",
            cancelLabel: "Periksa Lagi",
            variant: isDamage ? "warning" : "info",
            onConfirm: onConfirmSubmit,
        });
    };

    return (
        <ResponsiveSheet
            isOpen={isOpen}
            onClose={onClose}
            size="lg"
            closeOnBackdrop={false}
            disableClose={submitting}
            title={isDamage ? "Lapor Kerusakan Aset" : "Ajukan Aset Baru"}
            description={
                isDamage
                    ? "Sampaikan kendala secara jelas agar Admin GA dapat menugaskan penanganan dengan cepat."
                    : "Jelaskan kebutuhan perangkat atau perlengkapan kerja yang Anda ajukan ke Admin GA."
            }
            closeLabel="Tutup formulir tiket aset"
            footer={
                <div className="flex items-center justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="btn btn-secondary min-h-[42px] px-4"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        form="employee-asset-ticket-form"
                        disabled={!canSubmit}
                        className="btn btn-primary min-h-[42px] px-5"
                    >
                        {submitting ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                Mengirim...
                            </>
                        ) : (
                            <>
                                <Send className="w-4 h-4" />
                                {isDamage ? "Kirim Laporan" : "Kirim Pengajuan"}
                            </>
                        )}
                    </button>
                </div>
            }
        >
            <form
                id="employee-asset-ticket-form"
                onSubmit={handleFormSubmit}
                className="space-y-4"
            >
                <DraftNotice compact visible={draftRestored} onDiscard={onDiscardDraft} />

                {isDamage && selectedAsset && (
                    <div className="p-3.5 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-start gap-3">
                        <div className="w-9 h-9 rounded-lg bg-[var(--card)] border border-[var(--warning-border)] text-[var(--warning)] flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--warning)]">
                                Aset yang Dilaporkan
                            </p>
                            <p className="text-sm font-bold text-[var(--text-primary)] truncate mt-0.5">
                                {selectedAsset.name}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)] font-mono flex items-center gap-1.5 mt-0.5">
                                <Package className="w-3 h-3 text-[var(--text-muted)]" />
                                {selectedAsset.assetCode}
                                {selectedAsset.serialNumber ? ` · SN ${selectedAsset.serialNumber}` : ""}
                            </p>
                        </div>
                    </div>
                )}

                <div className="form-group !mb-0">
                    <label className="form-label" htmlFor="emp-ticket-title">
                        Subjek / Judul
                    </label>
                    <input
                        id="emp-ticket-title"
                        type="text"
                        className="form-input"
                        placeholder={
                            isDamage
                                ? "Contoh: Layar laptop bergaris saat dinyalakan"
                                : "Contoh: Pengajuan mouse nirkabel untuk kerja harian"
                        }
                        value={form.title}
                        onChange={(e) => onChangeForm({ ...form, title: e.target.value })}
                        required
                        minLength={3}
                        maxLength={MAX_TITLE_LENGTH}
                    />
                    <p className="mt-1 text-right text-[10px] text-[var(--text-muted)] tabular-nums">
                        {form.title.length}/{MAX_TITLE_LENGTH} (min. 3 karakter)
                    </p>
                </div>

                <div className="form-group !mb-0">
                    <label className="form-label" htmlFor="emp-ticket-desc">
                        Deskripsi Detail
                    </label>
                    <textarea
                        id="emp-ticket-desc"
                        className="form-textarea min-h-[120px]"
                        placeholder={
                            isDamage
                                ? "Jelaskan kronologi, gejala kerusakan, dan apakah perangkat masih bisa digunakan..."
                                : "Jelaskan alasan kebutuhan aset, spesifikasi yang dibutuhkan, dan urgensi penggunaannya..."
                        }
                        value={form.description}
                        onChange={(e) => onChangeForm({ ...form, description: e.target.value })}
                        required
                        minLength={10}
                        maxLength={MAX_DESC_LENGTH}
                    />
                    <p className="mt-1 text-right text-[10px] text-[var(--text-muted)] tabular-nums">
                        {form.description.length}/{MAX_DESC_LENGTH} (min. 10 karakter)
                    </p>
                </div>
            </form>
        </ResponsiveSheet>
    );
}
