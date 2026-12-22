"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, Check, Loader2, Plus, Trash2 } from "lucide-react";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import DraftNotice from "@/components/ui/DraftNotice";
import CapaEmployeePicker, { type CapaRecipientOption } from "@/features/employee/components/capa/CapaEmployeePicker";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import { isPlainObject } from "@/lib/formPersistence";
import { toWIBDateString } from "@/lib/timezone";
import {
    CAPA_CATEGORY_LABELS,
    CAPA_COMPANY_OPTIONS,
    CAPA_FINDING_CATEGORIES,
    type CapaCompanyCode,
    type CapaFindingCategoryValue,
} from "@/lib/services/capa/types";

export type { CapaRecipientOption };

export interface CapaFindingDraftRow {
    finding: string;
    category: CapaFindingCategoryValue;
    requirement: string;
}

interface CapaRequestFormProps {
    myEmployeeId: string | null;
    recipients: CapaRecipientOption[];
    canQuickRelease?: boolean;
    mode?: "create" | "resubmit";
    capaId?: string;
    initialValue?: {
        companyCode: CapaCompanyCode | string;
        purpose: string;
        auditDateWib: string;
        auditorEmployeeId: string;
        auditeeEmployeeId: string;
        knownByEmployeeId: string;
        items: CapaFindingDraftRow[];
    };
    onSuccess: (capaId: string, wasReleased?: boolean) => void;
}

const EMPTY_ITEM: CapaFindingDraftRow = {
    finding: "",
    category: "MINOR",
    requirement: "",
};

function sanitizeCompanyCode(value: unknown): CapaCompanyCode | "" {
    if (value === "MKI" || value === "WIG") return value;
    return "";
}

export default function CapaRequestForm({
    myEmployeeId,
    recipients,
    canQuickRelease = false,
    mode = "create",
    capaId,
    initialValue,
    onSuccess,
}: CapaRequestFormProps) {
    const todayWib = useMemo(() => toWIBDateString(new Date()), []);
    const [companyCode, setCompanyCode] = useState<CapaCompanyCode | "">(
        initialValue ? sanitizeCompanyCode(initialValue.companyCode) : ""
    );
    const [purpose, setPurpose] = useState(initialValue?.purpose ?? "");
    const [auditDateWib, setAuditDateWib] = useState(initialValue?.auditDateWib ?? todayWib);
    const [auditorEmployeeId, setAuditorEmployeeId] = useState(initialValue?.auditorEmployeeId ?? myEmployeeId ?? "");
    const [auditeeEmployeeId, setAuditeeEmployeeId] = useState(initialValue?.auditeeEmployeeId ?? "");
    const [knownByEmployeeId, setKnownByEmployeeId] = useState(initialValue?.knownByEmployeeId ?? "");
    const [items, setItems] = useState<CapaFindingDraftRow[]>(
        initialValue?.items?.length ? initialValue.items : [{ ...EMPTY_ITEM }]
    );
    const [releaseImmediately, setReleaseImmediately] = useState(false);
    const [qaReleaseNote, setQaReleaseNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!initialValue && myEmployeeId && !auditorEmployeeId) {
            setAuditorEmployeeId(myEmployeeId);
        }
    }, [initialValue, myEmployeeId, auditorEmployeeId]);

    const draftEnabled = mode === "create";
    const { restored, clearDraft, discardDraft } = useEmployeeDraft<{
        companyCode: CapaCompanyCode | "";
        purpose: string;
        auditDateWib: string;
        auditorEmployeeId: string;
        auditeeEmployeeId: string;
        knownByEmployeeId: string;
        items: CapaFindingDraftRow[];
    }>({
        formKey: "capa-internal:create",
        enabled: draftEnabled,
        value: {
            companyCode,
            purpose,
            auditDateWib,
            auditorEmployeeId,
            auditeeEmployeeId,
            knownByEmployeeId,
            items,
        },
        isDirty: (d) =>
            d.purpose.trim().length > 0 ||
            d.auditeeEmployeeId.length > 0 ||
            d.items.some((i) => i.finding.trim().length > 0 || i.requirement.trim().length > 0),
        validate: (raw): raw is {
            companyCode: CapaCompanyCode | "";
            purpose: string;
            auditDateWib: string;
            auditorEmployeeId: string;
            auditeeEmployeeId: string;
            knownByEmployeeId: string;
            items: CapaFindingDraftRow[];
        } =>
            isPlainObject(raw) &&
            typeof raw.purpose === "string" &&
            typeof raw.auditDateWib === "string" &&
            typeof raw.auditorEmployeeId === "string" &&
            typeof raw.auditeeEmployeeId === "string" &&
            typeof raw.knownByEmployeeId === "string" &&
            Array.isArray(raw.items) &&
            raw.items.length > 0,
        onRestore: (d) => {
            setCompanyCode(sanitizeCompanyCode(d.companyCode));
            setPurpose(d.purpose);
            setAuditDateWib(d.auditDateWib || todayWib);
            setAuditorEmployeeId(d.auditorEmployeeId || myEmployeeId || "");
            setAuditeeEmployeeId(d.auditeeEmployeeId);
            setKnownByEmployeeId(d.knownByEmployeeId);
            setItems(d.items);
        },
    });

    function updateItem(idx: number, patch: Partial<CapaFindingDraftRow>) {
        setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
    }

    function addItem() {
        if (items.length >= 30) return;
        setItems((prev) => [...prev, { ...EMPTY_ITEM }]);
    }

    function removeItem(idx: number) {
        if (items.length <= 1) return;
        setItems((prev) => prev.filter((_, i) => i !== idx));
    }

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError("");

        if (companyCode !== "MKI" && companyCode !== "WIG") {
            setError("Pilih perusahaan (MKI atau WIG) terlebih dahulu.");
            return;
        }
        if (purpose.trim().length < 3) {
            setError("Tujuan audit wajib diisi minimal 3 karakter.");
            return;
        }
        if (!auditorEmployeeId || !auditeeEmployeeId) {
            setError("Auditor dan Auditee wajib dipilih.");
            return;
        }
        if (auditorEmployeeId === auditeeEmployeeId) {
            setError("Auditor dan Auditee harus orang yang berbeda.");
            return;
        }
        for (let i = 0; i < items.length; i++) {
            const row = items[i];
            if (row.finding.trim().length < 5) {
                setError(`Temuan ${i + 1}: uraian temuan minimal 5 karakter.`);
                return;
            }
            if (row.requirement.trim().length < 2) {
                setError(`Temuan ${i + 1}: dasar persyaratan wajib diisi.`);
                return;
            }
        }

        setBusy(true);
        try {
            const url = mode === "resubmit" && capaId ? `/api/capa/${capaId}/resubmit` : "/api/capa";
            const method = mode === "resubmit" ? "PATCH" : "POST";
            const res = await fetch(url, {
                method,
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    companyCode,
                    purpose: purpose.trim(),
                    auditDateWib,
                    auditorEmployeeId,
                    auditeeEmployeeId,
                    knownByEmployeeId: knownByEmployeeId.trim() || null,
                    ...(mode === "create"
                        ? {
                              releaseImmediately: canQuickRelease && releaseImmediately,
                              qaReleaseNote: canQuickRelease && releaseImmediately ? qaReleaseNote.trim() || null : null,
                          }
                        : {}),
                    items: items.map((r) => ({
                        finding: r.finding.trim(),
                        category: r.category,
                        requirement: r.requirement.trim(),
                    })),
                }),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan pengajuan CAPA Internal."));
            }
            const json = await res.json();
            if (draftEnabled) clearDraft();
            onSuccess(json.data.id, Boolean(canQuickRelease && releaseImmediately));
        } catch (err) {
            reportClientError("CapaRequestForm", "Gagal menyimpan CAPA Internal", err);
            setError(err instanceof Error ? err.message : "Gagal menyimpan pengajuan CAPA Internal.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            {error && <FeedbackMessage variant="error">{error}</FeedbackMessage>}

            {draftEnabled && (
                <DraftNotice
                    compact
                    visible={restored}
                    onDiscard={() => {
                        discardDraft();
                        setCompanyCode("");
                        setPurpose("");
                        setAuditDateWib(todayWib);
                        setAuditorEmployeeId(myEmployeeId ?? "");
                        setAuditeeEmployeeId("");
                        setKnownByEmployeeId("");
                        setItems([{ ...EMPTY_ITEM }]);
                    }}
                />
            )}

            {mode === "create" && (
                <p className="text-xs text-[var(--text-secondary)]">
                    Lengkapi data audit dan daftar temuan di bawah ini. Nomor CAPA diterbitkan QA sesuai perusahaan yang Anda pilih.
                </p>
            )}

            <div className="space-y-1.5">
                <span className="form-label">Perusahaan *</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Pilih perusahaan kop CAPA">
                    {CAPA_COMPANY_OPTIONS.map((opt) => {
                        const selected = companyCode === opt.code;
                        return (
                            <button
                                key={opt.code}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => setCompanyCode(opt.code)}
                                className={`w-full text-left rounded-xl p-3 flex items-start justify-between gap-2.5 transition-colors ${
                                    selected
                                        ? "border-2 border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_9%,transparent)]"
                                        : "border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--secondary)]"
                                }`}
                            >
                                <span className="flex items-start gap-2.5 min-w-0">
                                    <Building2
                                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                                            selected ? "text-[var(--primary)]" : "text-[var(--text-muted)]"
                                        }`}
                                    />
                                    <span className="min-w-0">
                                        <span className="block text-sm font-bold text-[var(--text-primary)]">
                                            {opt.displayName} ({opt.code})
                                        </span>
                                        <span className="block text-xs text-[var(--text-muted)] mt-0.5">
                                            Nomor dokumen diawali {opt.code}/QA/R/...
                                        </span>
                                    </span>
                                </span>
                                {selected && (
                                    <span className="w-5 h-5 rounded-full bg-[var(--primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                                        <Check className="w-3 h-3" />
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                    <label htmlFor="capa-purpose" className="form-label">Tujuan Audit *</label>
                    <input
                        id="capa-purpose"
                        type="text"
                        value={purpose}
                        onChange={(e) => setPurpose(e.target.value)}
                        maxLength={300}
                        placeholder="Contoh: Audit Internal CPKB Gudang & Ekspor"
                        className="form-input"
                        required
                    />
                </div>
                <div>
                    <label htmlFor="capa-audit-date" className="form-label">Tanggal Audit *</label>
                    <input
                        id="capa-audit-date"
                        type="date"
                        value={auditDateWib}
                        onChange={(e) => setAuditDateWib(e.target.value)}
                        className="form-input"
                        required
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <CapaEmployeePicker
                    id="capa-auditor"
                    label="Auditor"
                    value={auditorEmployeeId}
                    onChange={setAuditorEmployeeId}
                    options={recipients}
                    required
                />
                <CapaEmployeePicker
                    id="capa-auditee"
                    label="Auditee"
                    value={auditeeEmployeeId}
                    onChange={setAuditeeEmployeeId}
                    options={recipients}
                    excludeEmployeeId={auditorEmployeeId}
                    required
                />
                <CapaEmployeePicker
                    id="capa-known-by"
                    label="Mengetahui"
                    value={knownByEmployeeId}
                    onChange={setKnownByEmployeeId}
                    options={recipients}
                    optionalText="opsional"
                />
            </div>

            <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        Daftar Temuan ({items.length})
                    </h3>
                    <button
                        type="button"
                        onClick={addItem}
                        disabled={items.length >= 30}
                        className="btn btn-secondary btn-sm min-h-9"
                    >
                        <Plus className="w-4 h-4" /> Tambah Temuan
                    </button>
                </div>

                {items.map((row, idx) => (
                    <div
                        key={idx}
                        className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3.5 space-y-3"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--primary)]">
                                Temuan {idx + 1}
                            </span>
                            {items.length > 1 && (
                                <button
                                    type="button"
                                    onClick={() => removeItem(idx)}
                                    className="text-xs font-semibold text-[var(--destructive-text)] inline-flex items-center gap-1 hover:underline"
                                >
                                    <Trash2 className="w-3.5 h-3.5" /> Hapus
                                </button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label htmlFor={`cat-${idx}`} className="form-label">Kategori Temuan *</label>
                                <select
                                    id={`cat-${idx}`}
                                    value={row.category}
                                    onChange={(e) => updateItem(idx, { category: e.target.value as CapaFindingCategoryValue })}
                                    className="form-input"
                                >
                                    {CAPA_FINDING_CATEGORIES.map((cat) => (
                                        <option key={cat} value={cat}>
                                            {CAPA_CATEGORY_LABELS[cat]}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="md:col-span-2">
                                <label htmlFor={`req-${idx}`} className="form-label">
                                    Dasar Persyaratan *
                                </label>
                                <input
                                    id={`req-${idx}`}
                                    type="text"
                                    value={row.requirement}
                                    onChange={(e) => updateItem(idx, { requirement: e.target.value })}
                                    maxLength={2000}
                                    placeholder="Contoh: CPKB Bab 7 atau ISO 9001 Klausul 10.2"
                                    className="form-input"
                                    required
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor={`find-${idx}`} className="form-label">Uraian Temuan *</label>
                            <textarea
                                id={`find-${idx}`}
                                rows={3}
                                value={row.finding}
                                onChange={(e) => updateItem(idx, { finding: e.target.value })}
                                maxLength={4000}
                                placeholder="Jelaskan ketidaksesuaian yang ditemukan secara jelas dan spesifik..."
                                className="form-textarea"
                                required
                            />
                        </div>
                    </div>
                ))}
            </div>

            {canQuickRelease && mode === "create" && (
                <div className="rounded-xl border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] p-3.5 space-y-2">
                    <label className="flex items-start gap-2.5 cursor-pointer text-xs">
                        <input
                            type="checkbox"
                            checked={releaseImmediately}
                            onChange={(e) => setReleaseImmediately(e.target.checked)}
                            className="mt-0.5"
                        />
                        <span>
                            <span className="block font-bold text-[var(--text-primary)]">
                                Langsung terbitkan nomor CAPA sekarang
                            </span>
                            <span className="block text-[var(--text-muted)]">
                                {companyCode
                                    ? `Nomor dokumen langsung diterbitkan dengan awalan ${companyCode}/QA/R/... dan batas 30 hari kerja mulai berjalan.`
                                    : "Nomor dokumen langsung diterbitkan sesuai perusahaan pilihan Anda dan batas 30 hari kerja mulai berjalan."}
                            </span>
                        </span>
                    </label>
                    {releaseImmediately && (
                        <input
                            type="text"
                            value={qaReleaseNote}
                            onChange={(e) => setQaReleaseNote(e.target.value)}
                            maxLength={2000}
                            placeholder="Catatan penerbitan QA (opsional)"
                            className="form-input text-xs"
                        />
                    )}
                </div>
            )}

            <button
                type="submit"
                disabled={busy}
                className="btn btn-primary w-full min-h-11 text-sm"
            >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === "resubmit"
                    ? "Simpan & Ajukan Ulang"
                    : canQuickRelease && releaseImmediately
                        ? "Ajukan & Terbitkan Nomor CAPA"
                        : "Ajukan CAPA Internal"}
            </button>
        </form>
    );
}
