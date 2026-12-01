"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Loader2, Plus, Search, UserCheck, X } from "lucide-react";
import AccessibleModal from "@/components/ui/AccessibleModal";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    getWibDeadlinePresets,
    type TicketRecipientOption,
} from "@/features/ga/lib/assetTicketTypes";

interface SimpleAssetOption {
    id: string;
    assetCode: string;
    name: string;
    status: string;
    holderType: string;
}

interface SimpleSimOption {
    id: string;
    phoneNumber: string;
    provider: string;
    expiredDate: string | null;
}

interface CreateGaTicketModalProps {
    recipients: TicketRecipientOption[];
    loadingRecipients: boolean;
    onClose: () => void;
    onSuccess: () => Promise<void> | void;
}

type RefKind = "NONE" | "ASSET" | "SIM";

export default function CreateGaTicketModal({
    recipients,
    loadingRecipients,
    onClose,
    onSuccess,
}: CreateGaTicketModalProps) {
    const toast = useToast();
    const confirm = useConfirm();
    const presets = useMemo(() => getWibDeadlinePresets(), []);

    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [refKind, setRefKind] = useState<RefKind>("NONE");
    const [assetId, setAssetId] = useState("");
    const [simCardId, setSimCardId] = useState("");
    const [assets, setAssets] = useState<SimpleAssetOption[]>([]);
    const [simCards, setSimCards] = useState<SimpleSimOption[]>([]);
    const [loadingRefs, setLoadingRefs] = useState(false);

    const [delegateNow, setDelegateNow] = useState(true);
    const [empQuery, setEmpQuery] = useState("");
    const [delegateEmployeeId, setDelegateEmployeeId] = useState("");
    const [dueDate, setDueDate] = useState(presets[1]?.dueDate ?? "");
    const [dueTime, setDueTime] = useState(presets[1]?.dueTime ?? "17:00");
    const [delegationNote, setDelegationNote] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const hasTopDialogOpen = () =>
        typeof document !== "undefined" &&
        document.querySelectorAll('[role="dialog"][aria-modal="true"]').length > 1;

    useEffect(() => {
        if (refKind === "NONE") return;
        const controller = new AbortController();
        setLoadingRefs(true);
        void (async () => {
            try {
                if (refKind === "ASSET" && assets.length === 0) {
                    const res = await fetch("/api/assets?limit=200", { signal: controller.signal });
                    if (res.ok) {
                        const json = await res.json();
                        const list = Array.isArray(json.data) ? json.data : [];
                        // Filter aset non-COMPANY_OWNED agar aman saat didelegasikan ke karyawan
                        setAssets(
                            list.filter(
                                (a: SimpleAssetOption) =>
                                    a.status !== "COMPANY_OWNED" && a.holderType !== "COMPANY_OWNED"
                            )
                        );
                    }
                } else if (refKind === "SIM" && simCards.length === 0) {
                    const res = await fetch("/api/sim-cards", { signal: controller.signal });
                    if (res.ok) {
                        const json = await res.json();
                        setSimCards(Array.isArray(json.data) ? json.data : Array.isArray(json) ? json : []);
                    }
                }
            } catch (err) {
                if (!(err instanceof DOMException && err.name === "AbortError")) {
                    reportClientError("CreateGaTicketModal", "Gagal memuat referensi aset/SIM", err);
                }
            } finally {
                if (!controller.signal.aborted) setLoadingRefs(false);
            }
        })();
        return () => controller.abort();
    }, [refKind, assets.length, simCards.length]);

    const filteredRecipients = useMemo(() => {
        const q = empQuery.trim().toLowerCase();
        if (!q) return recipients.slice(0, 30);
        return recipients
            .filter(
                (r) =>
                    r.name.toLowerCase().includes(q) ||
                    r.employeeId.toLowerCase().includes(q) ||
                    r.department.toLowerCase().includes(q) ||
                    r.position.toLowerCase().includes(q)
            )
            .slice(0, 30);
    }, [recipients, empQuery]);

    const selectedEmp = useMemo(
        () => recipients.find((r) => r.employeeId === delegateEmployeeId) ?? null,
        [recipients, delegateEmployeeId]
    );

    const executeCreate = async () => {
        setSubmitting(true);
        try {
            const payload = {
                title: title.trim(),
                description: description.trim(),
                assetId: refKind === "ASSET" && assetId ? assetId : null,
                simCardId: refKind === "SIM" && simCardId ? simCardId : null,
                ...(delegateNow && delegateEmployeeId
                    ? {
                          delegateToEmployeeId: delegateEmployeeId,
                          dueDate,
                          dueTime,
                          delegationNote: delegationNote.trim() || null,
                      }
                    : {}),
            };
            const res = await fetch("/api/ga/tickets", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Tiket internal belum berhasil dibuat."));
            }
            toast(
                delegateNow
                    ? "Tiket internal GA dibuat dan langsung didelegasikan ke Tugas Saya penerima."
                    : "Tiket internal GA berhasil dibuat.",
                "success"
            );
            onClose();
            await onSuccess();
        } catch (err) {
            reportClientError("CreateGaTicketModal", "Gagal membuat tiket internal GA", err);
            toast(
                getFriendlyClientErrorMessage(
                    err,
                    "Tiket internal gagal dibuat. Periksa koneksi lalu coba lagi."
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
        if (title.trim().length < 3) {
            toast("Judul tiket minimal 3 karakter.", "warning");
            return;
        }
        if (description.trim().length < 5) {
            toast("Deskripsi tugas minimal 5 karakter.", "warning");
            return;
        }
        if (delegateNow) {
            if (!delegateEmployeeId) {
                toast("Pilih karyawan penerima delegasi terlebih dahulu, atau matikan opsi delegasi langsung.", "warning");
                return;
            }
            if (!dueDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) {
                toast("Isi tanggal dan jam tenggat WIB dengan benar.", "warning");
                return;
            }
        }

        confirm({
            title: delegateNow ? "Buat dan delegasikan tiket internal?" : "Buat tiket internal GA?",
            message: delegateNow
                ? `Tiket "${title.trim()}" akan dibuat dan langsung didelegasikan kepada ${selectedEmp?.name ?? delegateEmployeeId} (tenggat ${dueDate} ${dueTime} WIB).`
                : `Tiket internal "${title.trim()}" akan masuk ke daftar antrean Tiket GA.`,
            confirmLabel: delegateNow ? "Buat & Delegasikan" : "Buat Tiket",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeCreate,
        });
    };

    return (
        <AccessibleModal
            ariaLabel="Buat tiket atau tugas internal GA"
            onClose={() => {
                if (!submitting && !hasTopDialogOpen()) onClose();
            }}
            className="max-w-xl"
            disableClose={submitting}
        >
            <div className="modal-header">
                <h2 className="modal-title flex items-center gap-2">
                    <Plus className="w-5 h-5 text-[var(--accent-foreground)]" />
                    Buat Tiket / Tugas Internal GA
                </h2>
                <button
                    type="button"
                    className="modal-close"
                    onClick={() => !submitting && !hasTopDialogOpen() && onClose()}
                    disabled={submitting}
                    aria-label="Tutup jendela buat tiket internal"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="form-group !mb-0">
                    <label htmlFor="ga-new-ticket-title" className="form-label">
                        Judul Tugas / Tiket *
                    </label>
                    <input
                        id="ga-new-ticket-title"
                        type="text"
                        className="form-input"
                        maxLength={180}
                        placeholder="Contoh: Perpanjang masa aktif kartu SIM operasional / Perbaiki laptop gudang"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        required
                    />
                </div>

                <div className="form-group !mb-0">
                    <label htmlFor="ga-new-ticket-desc" className="form-label">
                        Rincian Kebutuhan / Kendala *
                    </label>
                    <textarea
                        id="ga-new-ticket-desc"
                        className="form-textarea"
                        rows={3}
                        maxLength={2000}
                        placeholder="Tuliskan konteks pekerjaan, lokasi, atau kendala yang perlu ditangani..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        required
                    />
                </div>

                {/* Referensi Opsional Aset / Kartu SIM */}
                <div className="space-y-2">
                    <span className="form-label !mb-0">Tautkan ke Inventaris (Opsional)</span>
                    <div className="flex gap-2 flex-wrap">
                        {(
                            [
                                { key: "NONE", label: "Tanpa Tautan" },
                                { key: "ASSET", label: "Tautkan Aset" },
                                { key: "SIM", label: "Tautkan Kartu SIM" },
                            ] as const
                        ).map((opt) => (
                            <button
                                key={opt.key}
                                type="button"
                                onClick={() => {
                                    setRefKind(opt.key);
                                    if (opt.key !== "ASSET") setAssetId("");
                                    if (opt.key !== "SIM") setSimCardId("");
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                    refKind === opt.key
                                        ? "bg-[var(--primary)] text-white"
                                        : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:bg-[var(--muted)]"
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {refKind === "ASSET" && (
                        <select
                            aria-label="Pilih aset terkait"
                            className="form-select"
                            value={assetId}
                            onChange={(e) => setAssetId(e.target.value)}
                            disabled={loadingRefs}
                        >
                            <option value="">
                                {loadingRefs ? "Memuat daftar aset..." : "-- Pilih aset terkait --"}
                            </option>
                            {assets.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.assetCode} - {a.name}
                                </option>
                            ))}
                        </select>
                    )}

                    {refKind === "SIM" && (
                        <select
                            aria-label="Pilih kartu SIM terkait"
                            className="form-select"
                            value={simCardId}
                            onChange={(e) => setSimCardId(e.target.value)}
                            disabled={loadingRefs}
                        >
                            <option value="">
                                {loadingRefs ? "Memuat daftar kartu SIM..." : "-- Pilih kartu SIM terkait --"}
                            </option>
                            {simCards.map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.phoneNumber} ({s.provider})
                                </option>
                            ))}
                        </select>
                    )}
                </div>

                {/* Toggle Delegasi Langsung */}
                <div className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--secondary)] space-y-3">
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={delegateNow}
                            onChange={(e) => setDelegateNow(e.target.checked)}
                            className="w-4 h-4 accent-[var(--primary)]"
                        />
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                            Langsung delegasikan ke karyawan (masuk Tugas Saya & Penanganan Aset)
                        </span>
                    </label>

                    {delegateNow && (
                        <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                            <div className="relative">
                                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    className="form-input pl-9 bg-[var(--card)]"
                                    placeholder="Cari penerima delegasi (nama, NIP, departemen)..."
                                    value={empQuery}
                                    onChange={(e) => setEmpQuery(e.target.value)}
                                    aria-label="Cari karyawan penerima delegasi"
                                />
                            </div>
                            {selectedEmp && (
                                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--primary)] text-xs">
                                    <span className="font-semibold text-[var(--primary)]">
                                        {selectedEmp.name} ({selectedEmp.employeeId}) · {selectedEmp.department}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setDelegateEmployeeId("")}
                                        className="text-[var(--text-muted)] hover:text-[var(--destructive-text)]"
                                        aria-label="Hapus penerima terpilih"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}
                            <div className="max-h-36 overflow-y-auto rounded-lg border border-[var(--border)] divide-y divide-[var(--border)] bg-[var(--card)]">
                                {loadingRecipients ? (
                                    <p className="p-3 text-center text-xs text-[var(--text-muted)]">Memuat karyawan...</p>
                                ) : filteredRecipients.length === 0 ? (
                                    <p className="p-3 text-center text-xs text-[var(--text-muted)]">Karyawan tidak ditemukan.</p>
                                ) : (
                                    filteredRecipients.map((emp) => (
                                        <button
                                            key={emp.employeeId}
                                            type="button"
                                            onClick={() => setDelegateEmployeeId(emp.employeeId)}
                                            className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                                                delegateEmployeeId === emp.employeeId
                                                    ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)] font-semibold"
                                                    : "hover:bg-[var(--secondary)] text-[var(--text-primary)]"
                                            }`}
                                        >
                                            <span className="truncate">
                                                {emp.name}{" "}
                                                <span className="text-[var(--text-muted)]">
                                                    ({emp.department} · {emp.position})
                                                </span>
                                            </span>
                                            {delegateEmployeeId === emp.employeeId && (
                                                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                                            )}
                                        </button>
                                    ))
                                )}
                            </div>

                            <div className="space-y-2">
                                <div className="flex items-center justify-between flex-wrap gap-1.5">
                                    <span className="text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1">
                                        <CalendarClock className="w-3.5 h-3.5" /> Tenggat (WIB) *
                                    </span>
                                    <div className="flex gap-1 flex-wrap">
                                        {presets.map((p) => (
                                            <button
                                                key={p.label}
                                                type="button"
                                                onClick={() => {
                                                    setDueDate(p.dueDate);
                                                    setDueTime(p.dueTime);
                                                }}
                                                className="px-2 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--primary)]"
                                            >
                                                {p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <input
                                        type="date"
                                        aria-label="Tanggal tenggat"
                                        className="form-input bg-[var(--card)]"
                                        value={dueDate}
                                        onChange={(e) => setDueDate(e.target.value)}
                                        required={delegateNow}
                                    />
                                    <input
                                        type="time"
                                        aria-label="Jam tenggat WIB"
                                        className="form-input bg-[var(--card)]"
                                        value={dueTime}
                                        onChange={(e) => setDueTime(e.target.value)}
                                        required={delegateNow}
                                    />
                                </div>
                            </div>

                            <textarea
                                className="form-textarea bg-[var(--card)]"
                                rows={2}
                                maxLength={1000}
                                placeholder="Catatan instruksi untuk penerima (opsional)"
                                value={delegationNote}
                                onChange={(e) => setDelegationNote(e.target.value)}
                                aria-label="Catatan instruksi delegasi"
                            />
                        </div>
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
                        ) : delegateNow ? (
                            "Buat & Delegasikan"
                        ) : (
                            "Simpan Tiket"
                        )}
                    </button>
                </div>
            </form>
        </AccessibleModal>
    );
}
