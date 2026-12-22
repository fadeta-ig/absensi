"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
    AlertTriangle,
    ArrowLeft,
    CalendarClock,
    CheckCircle2,
    Download,
    ExternalLink,
    FileCheck2,
    History,
    Loader2,
    RotateCcw,
    ShieldCheck,
    XCircle,
} from "lucide-react";
import EmptyState from "@/components/ui/EmptyState";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import PageHeader from "@/components/ui/PageHeader";
import SectionCard from "@/components/ui/SectionCard";
import SignaturePad from "@/components/ui/SignaturePad";
import StateCard from "@/components/ui/StateCard";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";
import CapaComingSoonCard from "@/features/employee/components/capa/CapaComingSoonCard";
import CapaEmployeePicker, { type CapaRecipientOption } from "@/features/employee/components/capa/CapaEmployeePicker";
import CapaRequestForm from "@/features/employee/components/capa/CapaRequestForm";
import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { exportCapaPdf } from "@/lib/exportCapaPdf";
import { formatWIBDateTime } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import {
    CAPA_CATEGORY_LABELS,
    CAPA_DOCUMENT_STATUS_META,
    CAPA_HISTORY_ACTION_LABELS,
    CAPA_ITEM_STATUS_META,
    CAPA_SUBMISSION_VERDICT_LABELS,
    getCapaCompanyProfile,
    type CapaCompanyCode,
    type CapaDocumentDto,
} from "@/lib/services/capa/types";

interface MatrixRowState {
    itemId: string;
    rootCauseAnalysis: string;
    correctiveAction: string;
    preventiveAction: string;
    picEmployeeId: string;
    dueDateWib: string;
}

function formatDateId(wibDate: string | null | undefined): string {
    if (!wibDate || !/^\d{4}-\d{2}-\d{2}$/.test(wibDate)) return "-";
    const [y, m, d] = wibDate.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    });
}

function resolveStageProgress(status: CapaDocumentDto["status"]): number {
    switch (status) {
        case "PENDING_QA_RELEASE":
        case "RETURNED_TO_MAKER":
            return 1;
        case "AWAITING_MATRIX":
        case "MATRIX_UNDER_REVIEW":
        case "MATRIX_REVISION":
            return 2;
        case "IN_PROGRESS":
            return 3;
        case "AWAITING_QA_FINAL":
            return 4;
        case "CLOSED":
            return 5;
        default:
            return 0;
    }
}

export default function CapaDetailPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const confirm = useConfirm();
    const toast = useToast();

    const [doc, setDoc] = useState<CapaDocumentDto | null>(null);
    const [myEmployeeId, setMyEmployeeId] = useState<string | null>(null);
    const [myName, setMyName] = useState("");
    const [recipients, setRecipients] = useState<CapaRecipientOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [exportingPdf, setExportingPdf] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const [qaNote, setQaNote] = useState("");
    const [qaReturnReason, setQaReturnReason] = useState("");

    const [matrixRows, setMatrixRows] = useState<Record<string, MatrixRowState>>({});

    const [auditorNote, setAuditorNote] = useState("");
    const [auditorReviseReason, setAuditorReviseReason] = useState("");

    const [finalNote, setFinalNote] = useState("");
    const [showFinalReject, setShowFinalReject] = useState(false);
    const [finalRejectNote, setFinalRejectNote] = useState("");
    const [finalRejectItemIds, setFinalRejectItemIds] = useState<string[]>([]);
    const [sigError, setSigError] = useState<string | null>(null);

    const [reissueReason, setReissueReason] = useState("");
    const [cancelReason, setCancelReason] = useState("");
    const [showCancelBox, setShowCancelBox] = useState(false);

    const load = useCallback(async () => {
        if (!CAPA_INTERNAL_ENABLED) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const [meRes, docRes, recRes] = await Promise.all([
                fetch("/api/auth/me", { credentials: "same-origin" }),
                fetch(`/api/capa/${params.id}`, { credentials: "same-origin" }),
                fetch("/api/my-tasks/recipients", { credentials: "same-origin" }),
            ]);
            if (meRes.ok) {
                const me = await meRes.json();
                setMyEmployeeId(me.employeeId ?? null);
                setMyName(me.name ?? "");
            }
            if (recRes.ok) {
                const recJson = await recRes.json();
                setRecipients(Array.isArray(recJson.data) ? (recJson.data as CapaRecipientOption[]) : []);
            }
            if (!docRes.ok) {
                throw new Error(await getResponseErrorMessage(docRes, "Gagal memuat dokumen CAPA."));
            }
            const json = await docRes.json();
            const loaded = json.data as CapaDocumentDto;
            setDoc(loaded);

            const initialMatrix: Record<string, MatrixRowState> = {};
            for (const item of loaded.items) {
                initialMatrix[item.id] = {
                    itemId: item.id,
                    rootCauseAnalysis: item.rootCauseAnalysis ?? "",
                    correctiveAction: item.correctiveAction ?? "",
                    preventiveAction: item.preventiveAction ?? "",
                    picEmployeeId: item.picEmployeeId ?? "",
                    dueDateWib: item.dueDateWib ?? loaded.dueDateWib ?? "",
                };
            }
            setMatrixRows(initialMatrix);
        } catch (err) {
            reportClientError("CapaDetailPage", "Gagal memuat dokumen CAPA", err);
            setError(err instanceof Error ? err.message : "Gagal memuat dokumen CAPA.");
        } finally {
            setLoading(false);
        }
    }, [params.id]);

    useEffect(() => {
        void load();
    }, [load]);

    const picOptions = useMemo(() => {
        if (!doc) return recipients;
        return recipients.filter((r) => r.employeeId !== doc.auditor.employeeId);
    }, [recipients, doc]);

    async function postAction(endpoint: string, body: Record<string, unknown>, okMessage: string) {
        setBusy(true);
        setError("");
        setSuccess("");
        try {
            const res = await fetch(endpoint, {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memproses perubahan CAPA."));
            }
            const json = await res.json();
            setSuccess(okMessage);
            toast(okMessage, "success");
            if (endpoint.endsWith("/reissue") && json.data?.id && json.data.id !== params.id) {
                router.push(`/employee/capa/${json.data.id}`);
                return;
            }
            await load();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal memproses perubahan CAPA.";
            setError(msg);
            reportClientError("CapaDetailPage", msg, err);
        } finally {
            setBusy(false);
        }
    }

    async function handleExportPdf() {
        if (!doc) return;
        setExportingPdf(true);
        try {
            await exportCapaPdf(doc);
            toast(`Dokumen PDF ${doc.capaCode ?? "CAPA"} berhasil diunduh.`, "success");
        } catch (err) {
            reportClientError("CapaDetailPage", "Gagal mengekspor PDF CAPA", err);
            toast("Gagal mengunduh dokumen PDF. Silakan coba lagi.", "error");
        } finally {
            setExportingPdf(false);
        }
    }

    async function handleSubmitMatrix(e: React.FormEvent) {
        e.preventDefault();
        if (!doc) return;
        const rows = doc.items.map((item) => matrixRows[item.id]).filter(Boolean);
        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            if (r.rootCauseAnalysis.trim().length < 5 || r.correctiveAction.trim().length < 5 || r.preventiveAction.trim().length < 5) {
                setError(`Temuan ${i + 1}: akar penyebab, tindakan perbaikan, dan tindakan pencegahan wajib diisi minimal 5 karakter.`);
                return;
            }
            if (!r.picEmployeeId) {
                setError(`Temuan ${i + 1}: pilih PIC pelaksana terlebih dahulu.`);
                return;
            }
            if (!r.dueDateWib) {
                setError(`Temuan ${i + 1}: batas waktu wajib diisi.`);
                return;
            }
        }
        await postAction(
            `/api/capa/${doc.id}/matrix`,
            {
                items: rows.map((r) => ({
                    itemId: r.itemId,
                    rootCauseAnalysis: r.rootCauseAnalysis.trim(),
                    correctiveAction: r.correctiveAction.trim(),
                    preventiveAction: r.preventiveAction.trim(),
                    picEmployeeId: r.picEmployeeId,
                    dueDateWib: r.dueDateWib,
                })),
            },
            "Rencana perbaikan dikirim ke Auditor untuk ditinjau."
        );
    }

    if (!CAPA_INTERNAL_ENABLED) {
        return (
            <div className="space-y-4">
                <CapaComingSoonCard backHref="/employee/my-tasks" />
            </div>
        );
    }

    if (loading) return <StateCard variant="loading" title="Memuat dokumen CAPA Internal…" />;
    if (!doc) return <StateCard variant="error" description={error || "Dokumen CAPA tidak ditemukan."} />;

    const companyProfile = getCapaCompanyProfile(doc.companyCode);
    const statusMeta = CAPA_DOCUMENT_STATUS_META[doc.status];
    const stageIndex = resolveStageProgress(doc.status);
    const steps = [
        { num: 1, label: "Pengajuan" },
        { num: 2, label: "Penerbitan QA" },
        { num: 3, label: "Perbaikan" },
        { num: 4, label: "Pengesahan" },
    ];
    const isEditingFindingsInline = doc.actions.canResubmitRequest || doc.actions.canSubmitMatrix;

    return (
        <div className="space-y-5">
            <div className="flex items-start gap-2">
                <button
                    type="button"
                    onClick={() => router.push("/employee/my-tasks?view=capa")}
                    className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition-colors hover:bg-[var(--secondary)]"
                    aria-label="Kembali ke Tugas Saya"
                >
                    <ArrowLeft className="w-5 h-5" />
                </button>
                <PageHeader
                    className="min-w-0 flex-1"
                    title={doc.capaCode ?? "Pengajuan CAPA Internal"}
                    subtitle={doc.purpose}
                    icon={ShieldCheck}
                    action={
                        doc.actions.canExportPdf ? (
                            <button
                                type="button"
                                disabled={exportingPdf}
                                onClick={() => void handleExportPdf()}
                                className="btn btn-secondary btn-sm min-h-10"
                            >
                                {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                                Unduh PDF
                            </button>
                        ) : undefined
                    }
                />
            </div>

            {error && <FeedbackMessage variant="error">{error}</FeedbackMessage>}
            {success && <FeedbackMessage variant="success">{success}</FeedbackMessage>}

            <section className="emp-surface p-4 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={(statusMeta?.tone ?? "neutral") as StatusTone}>
                        {statusMeta?.label ?? doc.status}
                    </StatusBadge>
                    {doc.isOverdue && (
                        <StatusBadge tone="danger" icon={AlertTriangle}>
                            {(doc.remainingWorkingDays ?? 0) !== 0
                                ? `Terlambat ${Math.abs(doc.remainingWorkingDays ?? 0)} hari kerja`
                                : "Melewati batas waktu"}
                        </StatusBadge>
                    )}
                    {!doc.isOverdue && doc.dueDateWib && doc.remainingWorkingDays !== null && doc.status !== "CLOSED" && doc.status !== "CANCELLED" && doc.status !== "REISSUED" && (
                        <StatusBadge tone={doc.remainingWorkingDays <= 3 ? "warning" : "info"} icon={CalendarClock}>
                            {doc.remainingWorkingDays === 0
                                ? "Batas waktu hari ini"
                                : `Sisa ${doc.remainingWorkingDays} hari kerja`}
                        </StatusBadge>
                    )}
                    {doc.reissueCount > 0 && (
                        <StatusBadge tone="warning">CAPA Ulang ke-{doc.reissueCount}</StatusBadge>
                    )}
                </div>

                {stageIndex > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {steps.map((s) => {
                            const done = stageIndex > s.num;
                            const active = stageIndex === s.num;
                            return (
                                <div
                                    key={s.num}
                                    className={`rounded-xl border px-3 py-2 text-xs ${
                                        done
                                            ? "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)]"
                                            : active
                                                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)] font-semibold"
                                                : "border-[var(--border)] text-[var(--text-muted)]"
                                    }`}
                                >
                                    <span className="block text-[10px]">Langkah {s.num}</span>
                                    <span>{s.label}</span>
                                </div>
                            );
                        })}
                    </div>
                )}

                {doc.reissuedFrom && (
                    <FeedbackMessage variant="warning">
                        Dokumen ini adalah penerbitan ulang dari{" "}
                        <Link href={`/employee/capa/${doc.reissuedFrom.id}`} className="font-bold underline">
                            {doc.reissuedFrom.capaCode ?? "CAPA sebelumnya"}
                        </Link>
                        {doc.reissueReason ? ` — Alasan: ${doc.reissueReason}` : "."}
                    </FeedbackMessage>
                )}

                {doc.reissuedChild && (
                    <FeedbackMessage variant="info">
                        Dokumen ini telah diterbitkan ulang menjadi{" "}
                        <Link href={`/employee/capa/${doc.reissuedChild.id}`} className="font-bold underline">
                            {doc.reissuedChild.capaCode ?? "CAPA baru"}
                        </Link>
                        .
                    </FeedbackMessage>
                )}

                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-[var(--border)] pt-3">
                    <div>
                        <dt className="text-[var(--text-muted)]">Perusahaan</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">
                            {companyProfile.displayName} ({companyProfile.code})
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Tanggal Audit</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">{formatDateId(doc.auditDateWib)}</dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Tanggal Terbit</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">
                            {doc.releasedDateWib ? formatDateId(doc.releasedDateWib) : "Belum terbit"}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Batas Waktu</dt>
                        <dd className={`font-semibold ${doc.isOverdue ? "text-[var(--destructive-text)]" : "text-[var(--text-primary)]"}`}>
                            {formatDateId(doc.dueDateWib)}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Pengaju</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">{stripGelar(doc.maker.name)}</dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Auditor</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">{stripGelar(doc.auditor.name)}</dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Auditee</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">{stripGelar(doc.auditee.name)}</dd>
                    </div>
                    <div>
                        <dt className="text-[var(--text-muted)]">Mengetahui</dt>
                        <dd className="font-semibold text-[var(--text-primary)]">
                            {doc.knownBy ? stripGelar(doc.knownBy.name) : "-"}
                        </dd>
                    </div>
                </dl>

                {doc.finalVerifiedByName && (
                    <div className="border-t border-[var(--border)] pt-3 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div className="space-y-1">
                            <p className="font-semibold text-[var(--text-primary)]">
                                Disahkan oleh {stripGelar(doc.finalVerifiedByName)} (Kepala Bagian Quality)
                            </p>
                            {doc.finalVerifiedAt && (
                                <p className="text-[var(--text-muted)]">
                                    Tanggal: {formatWIBDateTime(new Date(doc.finalVerifiedAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} WIB
                                </p>
                            )}
                            {doc.finalVerifyNote && <p className="text-[var(--text-secondary)]">Catatan: {doc.finalVerifyNote}</p>}
                        </div>
                        {doc.finalSignaturePayload && (
                            <Image
                                src={doc.finalSignaturePayload}
                                alt="Tanda tangan Kepala Bagian Quality"
                                width={180}
                                height={64}
                                unoptimized
                                className="h-16 w-auto rounded border border-[var(--border)] bg-white px-2 py-1 object-contain"
                            />
                        )}
                    </div>
                )}
            </section>

            {doc.actions.canReissue && (
                <SectionCard
                    title="Terbitkan CAPA Ulang"
                    icon={AlertTriangle}
                    bodyClassName="space-y-3"
                >
                    <p className="text-xs text-[var(--text-secondary)]">
                        Dokumen ini telah melewati batas 30 hari kerja sejak diterbitkan. QA dapat menerbitkan CAPA ulang agar temuan yang belum selesai mendapatkan nomor dokumen baru dan tenggat 30 hari kerja baru.
                    </p>
                    <textarea
                        value={reissueReason}
                        onChange={(e) => setReissueReason(e.target.value)}
                        rows={2}
                        maxLength={2000}
                        placeholder="Tuliskan alasan penerbitan CAPA ulang (minimal 5 karakter)"
                        className="form-textarea"
                    />
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                            if (reissueReason.trim().length < 5) {
                                setError("Alasan penerbitan CAPA ulang minimal 5 karakter.");
                                return;
                            }
                            confirm({
                                title: "Terbitkan CAPA Ulang?",
                                message: "Dokumen ini akan ditutup, tugas perbaikan yang belum selesai dibatalkan, dan dokumen CAPA baru akan diterbitkan untuk Auditee.",
                                confirmLabel: "Ya, Terbitkan CAPA Ulang",
                                variant: "warning",
                                onConfirm: () => {
                                    void postAction(
                                        `/api/capa/${doc.id}/reissue`,
                                        { reason: reissueReason.trim() },
                                        "CAPA ulang berhasil diterbitkan."
                                    );
                                },
                            });
                        }}
                        className="btn btn-primary min-h-10 text-sm"
                    >
                        Terbitkan CAPA Ulang
                    </button>
                </SectionCard>
            )}

            {doc.actions.canResubmitRequest && (
                <SectionCard title="Perbaiki & Ajukan Ulang" icon={RotateCcw} bodyClassName="space-y-3">
                    {doc.qaReturnNote && (
                        <FeedbackMessage variant="warning">Catatan dari QA: {doc.qaReturnNote}</FeedbackMessage>
                    )}
                    <CapaRequestForm
                        myEmployeeId={myEmployeeId}
                        recipients={recipients}
                        mode="resubmit"
                        capaId={doc.id}
                        initialValue={{
                            companyCode: doc.companyCode as CapaCompanyCode,
                            purpose: doc.purpose,
                            auditDateWib: doc.auditDateWib,
                            auditorEmployeeId: doc.auditor.employeeId,
                            auditeeEmployeeId: doc.auditee.employeeId,
                            knownByEmployeeId: doc.knownBy?.employeeId ?? "",
                            items: doc.items.map((i) => ({
                                finding: i.finding,
                                category: i.category,
                                requirement: i.requirement,
                            })),
                        }}
                        onSuccess={() => {
                            setSuccess("Pengajuan CAPA berhasil diperbarui dan dikirim ke QA.");
                            void load();
                        }}
                    />
                </SectionCard>
            )}

            {doc.actions.canQaReview && (
                <SectionCard title="Verifikasi & Terbitkan Nomor CAPA" icon={ShieldCheck} bodyClassName="space-y-3">
                    <p className="text-xs text-[var(--text-secondary)]">
                        Periksa kesesuaian temuan dan dasar persyaratan di bawah. Jika sesuai, terbitkan nomor CAPA resmi untuk{" "}
                        <strong>{companyProfile.displayName}</strong> dan mulai batas waktu 30 hari kerja.
                    </p>
                    <input
                        type="text"
                        value={qaNote}
                        onChange={(e) => setQaNote(e.target.value)}
                        maxLength={2000}
                        placeholder="Catatan penerbitan QA (opsional)"
                        className="form-input text-xs"
                    />
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                            confirm({
                                title: "Setujui & Terbitkan Nomor CAPA?",
                                message: "Nomor CAPA resmi akan diterbitkan dan batas waktu 30 hari kerja mulai berjalan untuk Auditee.",
                                confirmLabel: "Ya, Terbitkan Nomor CAPA",
                                variant: "info",
                                onConfirm: () => {
                                    void postAction(
                                        `/api/capa/${doc.id}/qa-review`,
                                        { decision: "RELEASE", note: qaNote.trim() || null },
                                        "Nomor CAPA resmi berhasil diterbitkan."
                                    );
                                },
                            });
                        }}
                        className="btn btn-primary w-full min-h-11 text-sm"
                    >
                        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                        Setujui &amp; Terbitkan Nomor CAPA
                    </button>

                    <div className="border-t border-[var(--border)] pt-3 space-y-2">
                        <textarea
                            value={qaReturnReason}
                            onChange={(e) => setQaReturnReason(e.target.value)}
                            rows={2}
                            maxLength={2000}
                            placeholder="Tuliskan alasan jika pengajuan perlu diperbaiki (minimal 5 karakter)"
                            className="form-textarea text-xs"
                        />
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                if (qaReturnReason.trim().length < 5) {
                                    setError("Alasan pengembalian minimal 5 karakter.");
                                    return;
                                }
                                void postAction(
                                    `/api/capa/${doc.id}/qa-review`,
                                    { decision: "RETURN", note: qaReturnReason.trim() },
                                    "Pengajuan dikembalikan kepada pengaju untuk diperbaiki."
                                );
                            }}
                            className="btn btn-secondary w-full min-h-10 text-sm text-[var(--destructive-text)]"
                        >
                            Kembalikan ke Pengaju
                        </button>
                    </div>
                </SectionCard>
            )}

            {doc.actions.canSubmitMatrix && (
                <SectionCard title="Lengkapi Rencana Perbaikan" icon={FileCheck2} bodyClassName="space-y-4">
                    {doc.status === "MATRIX_REVISION" && doc.matrixReviewNote && (
                        <FeedbackMessage variant="warning">
                            Catatan revisi dari Auditor: {doc.matrixReviewNote}
                        </FeedbackMessage>
                    )}
                    <p className="text-xs text-[var(--text-secondary)]">
                        Isi analisis penyebab, tindakan perbaikan, pencegahan, PIC pelaksana, dan target selesai paling lambat{" "}
                        <strong>{formatDateId(doc.dueDateWib)}</strong>.
                    </p>
                    <form onSubmit={handleSubmitMatrix} className="space-y-4">
                        {doc.items.map((item) => {
                            const row = matrixRows[item.id];
                            if (!row) return null;
                            const updateRow = (patch: Partial<MatrixRowState>) =>
                                setMatrixRows((prev) => ({
                                    ...prev,
                                    [item.id]: { ...prev[item.id], ...patch },
                                }));
                            return (
                                <div key={item.id} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
                                    <div className="space-y-1">
                                        <p className="text-xs font-bold text-[var(--primary)]">
                                            Temuan {item.itemNo} · {CAPA_CATEGORY_LABELS[item.category]}
                                        </p>
                                        <p className="text-xs text-[var(--text-primary)] font-medium">{item.finding}</p>
                                        <p className="text-[11px] text-[var(--text-muted)]">Dasar persyaratan: {item.requirement}</p>
                                    </div>
                                    <div>
                                        <label className="form-label">Akar Penyebab (Root Cause Analysis) *</label>
                                        <textarea
                                            rows={2}
                                            value={row.rootCauseAnalysis}
                                            onChange={(e) => updateRow({ rootCauseAnalysis: e.target.value })}
                                            maxLength={4000}
                                            className="form-textarea"
                                            placeholder="Jelaskan akar penyebab terjadinya temuan..."
                                            required
                                        />
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                        <div>
                                            <label className="form-label">Tindakan Perbaikan (Corrective Action) *</label>
                                            <textarea
                                                rows={2}
                                                value={row.correctiveAction}
                                                onChange={(e) => updateRow({ correctiveAction: e.target.value })}
                                                maxLength={4000}
                                                className="form-textarea"
                                                placeholder="Langkah perbaikan langsung yang akan dilakukan..."
                                                required
                                            />
                                        </div>
                                        <div>
                                            <label className="form-label">Tindakan Pencegahan (Preventive Action) *</label>
                                            <textarea
                                                rows={2}
                                                value={row.preventiveAction}
                                                onChange={(e) => updateRow({ preventiveAction: e.target.value })}
                                                maxLength={4000}
                                                className="form-textarea"
                                                placeholder="Langkah pencegahan agar temuan tidak terulang..."
                                                required
                                            />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                        <CapaEmployeePicker
                                            id={`pic-${item.id}`}
                                            label="PIC Pelaksana"
                                            value={row.picEmployeeId}
                                            onChange={(picEmployeeId) => updateRow({ picEmployeeId })}
                                            options={picOptions}
                                            required
                                            placeholder="Cari nama atau NIP PIC..."
                                        />
                                        <div>
                                            <label className="form-label">
                                                Batas Waktu *{" "}
                                                <span className="font-normal text-[var(--text-muted)]">
                                                    (maksimal {formatDateId(doc.dueDateWib)})
                                                </span>
                                            </label>
                                            <input
                                                type="date"
                                                value={row.dueDateWib}
                                                min={doc.releasedDateWib ?? undefined}
                                                max={doc.dueDateWib ?? undefined}
                                                onChange={(e) => updateRow({ dueDateWib: e.target.value })}
                                                className="form-input"
                                                required
                                            />
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                        <button type="submit" disabled={busy} className="btn btn-primary w-full min-h-11 text-sm">
                            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                            Kirim Rencana Perbaikan ke Auditor
                        </button>
                    </form>
                </SectionCard>
            )}

            {doc.actions.canAuditorReviewMatrix && (
                <SectionCard title="Tinjau Rencana Perbaikan" icon={CheckCircle2} bodyClassName="space-y-3">
                    <p className="text-xs text-[var(--text-secondary)]">
                        Periksa rencana perbaikan, PIC, dan target waktu pada daftar temuan di bawah. Jika sesuai, setujui agar tugas otomatis dikirim ke halaman <strong>Tugas Saya</strong> masing-masing PIC.
                    </p>
                    <input
                        type="text"
                        value={auditorNote}
                        onChange={(e) => setAuditorNote(e.target.value)}
                        maxLength={2000}
                        placeholder="Catatan persetujuan (opsional)"
                        className="form-input text-xs"
                    />
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                            confirm({
                                title: "Setujui Rencana & Kirim Tugas ke PIC?",
                                message: `Tugas perbaikan untuk ${doc.items.length} temuan akan langsung dikirim ke Tugas Saya masing-masing PIC.`,
                                confirmLabel: "Ya, Setujui & Kirim Tugas",
                                variant: "info",
                                onConfirm: () => {
                                    void postAction(
                                        `/api/capa/${doc.id}/auditor-review`,
                                        { decision: "APPROVE", note: auditorNote.trim() || null },
                                        "Rencana perbaikan disetujui dan tugas telah dikirim ke PIC."
                                    );
                                },
                            });
                        }}
                        className="btn btn-primary w-full min-h-11 text-sm"
                    >
                        Setujui Rencana &amp; Kirim Tugas ke PIC
                    </button>

                    <div className="border-t border-[var(--border)] pt-3 space-y-2">
                        <textarea
                            value={auditorReviseReason}
                            onChange={(e) => setAuditorReviseReason(e.target.value)}
                            rows={2}
                            maxLength={2000}
                            placeholder="Catatan revisi untuk Auditee (wajib minimal 5 karakter)"
                            className="form-textarea text-xs"
                        />
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                if (auditorReviseReason.trim().length < 5) {
                                    setError("Catatan revisi minimal 5 karakter.");
                                    return;
                                }
                                void postAction(
                                    `/api/capa/${doc.id}/auditor-review`,
                                    { decision: "REVISE", note: auditorReviseReason.trim() },
                                    "Rencana perbaikan dikembalikan ke Auditee untuk direvisi."
                                );
                            }}
                            className="btn btn-secondary w-full min-h-10 text-sm text-[var(--destructive-text)]"
                        >
                            Minta Revisi ke Auditee
                        </button>
                    </div>
                </SectionCard>
            )}

            {doc.actions.canQualityHeadFinalVerify && (
                <SectionCard
                    title="Pengesahan Akhir Dokumen"
                    icon={ShieldCheck}
                    bodyClassName="space-y-4"
                >
                    <p className="text-xs text-[var(--text-secondary)]">
                        Seluruh temuan telah selesai diperbaiki dan diverifikasi Auditor. Bubuhkan tanda tangan digital di bawah ini untuk mengesahkan dan menutup dokumen CAPA.
                    </p>
                    <input
                        type="text"
                        value={finalNote}
                        onChange={(e) => setFinalNote(e.target.value)}
                        maxLength={2000}
                        placeholder="Catatan pengesahan akhir (opsional)"
                        className="form-input text-xs"
                    />
                    <SignaturePad
                        signerName={stripGelar(myName)}
                        saving={busy}
                        error={sigError}
                        onClearError={() => setSigError(null)}
                        onSave={async (dataUrl) => {
                            await postAction(
                                `/api/capa/${doc.id}/final-verify`,
                                {
                                    decision: "APPROVE",
                                    signatureDataUrl: dataUrl,
                                    note: finalNote.trim() || null,
                                },
                                "Dokumen CAPA Internal resmi disahkan dan ditutup."
                            );
                        }}
                    />

                    <div className="border-t border-[var(--border)] pt-3 space-y-2">
                        <button
                            type="button"
                            onClick={() => setShowFinalReject((v) => !v)}
                            className="text-xs font-semibold text-[var(--destructive-text)] hover:underline"
                        >
                            {showFinalReject ? "Tutup opsi kembalikan perbaikan" : "Perlu perbaikan ulang? Kembalikan ke PIC/Auditor"}
                        </button>
                        {showFinalReject && (
                            <div className="space-y-2 pt-1">
                                <div className="space-y-1 text-xs">
                                    <p className="font-medium text-[var(--text-secondary)]">
                                        Pilih temuan yang perlu diperbaiki ulang (kosongkan jika semua temuan):
                                    </p>
                                    {doc.items.map((it) => (
                                        <label key={it.id} className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={finalRejectItemIds.includes(it.id)}
                                                onChange={(e) =>
                                                    setFinalRejectItemIds((prev) =>
                                                        e.target.checked ? [...prev, it.id] : prev.filter((id) => id !== it.id)
                                                    )
                                                }
                                            />
                                            <span>
                                                Temuan {it.itemNo}: {it.finding.slice(0, 70)}
                                            </span>
                                        </label>
                                    ))}
                                </div>
                                <textarea
                                    value={finalRejectNote}
                                    onChange={(e) => setFinalRejectNote(e.target.value)}
                                    rows={2}
                                    maxLength={2000}
                                    placeholder="Alasan pengembalian (wajib minimal 5 karakter)"
                                    className="form-textarea text-xs"
                                />
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                        if (finalRejectNote.trim().length < 5) {
                                            setError("Alasan pengembalian minimal 5 karakter.");
                                            return;
                                        }
                                        void postAction(
                                            `/api/capa/${doc.id}/final-verify`,
                                            {
                                                decision: "REJECT",
                                                note: finalRejectNote.trim(),
                                                ...(finalRejectItemIds.length > 0 ? { itemIds: finalRejectItemIds } : {}),
                                            },
                                            "Dokumen dikembalikan untuk perbaikan oleh PIC dan Auditor."
                                        );
                                    }}
                                    className="btn btn-secondary btn-sm text-[var(--destructive-text)]"
                                >
                                    Kembalikan untuk Perbaikan
                                </button>
                            </div>
                        )}
                    </div>
                </SectionCard>
            )}

            {!isEditingFindingsInline && (
                <SectionCard title={`Daftar Temuan (${doc.items.length})`} icon={FileCheck2} bodyClassName="space-y-3">
                    {doc.items.map((item) => {
                        const itemMeta = CAPA_ITEM_STATUS_META[item.status];
                        const latestSub = item.submissions[item.submissions.length - 1] ?? null;
                        const hasMatrixContent = Boolean(
                            item.rootCauseAnalysis || item.correctiveAction || item.preventiveAction
                        );
                        const hasMetaRow = Boolean(item.pic || item.dueDateWib || latestSub);
                        return (
                            <article key={item.id} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-bold text-[var(--primary)]">Temuan {item.itemNo}</span>
                                            <StatusBadge tone="neutral">{CAPA_CATEGORY_LABELS[item.category]}</StatusBadge>
                                            <StatusBadge tone={(itemMeta?.tone ?? "neutral") as StatusTone}>
                                                {itemMeta?.label ?? item.status}
                                            </StatusBadge>
                                        </div>
                                        <p className="text-xs text-[var(--text-muted)]">
                                            <strong>Dasar persyaratan:</strong> {item.requirement}
                                        </p>
                                    </div>
                                    {item.meetingTaskId && (
                                        <Link
                                            href={`/employee/my-tasks/${item.meetingTaskId}`}
                                            className="btn btn-primary btn-sm min-h-9 shrink-0"
                                        >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                            {item.picEmployeeId === myEmployeeId && item.status === "IN_PROGRESS"
                                                ? "Kerjakan Tugas"
                                                : doc.auditor.employeeId === myEmployeeId && item.status === "SUBMITTED"
                                                    ? "Verifikasi Bukti"
                                                    : "Lihat Tugas"}
                                        </Link>
                                    )}
                                </div>

                                <p className="text-xs text-[var(--text-primary)] whitespace-pre-wrap">{item.finding}</p>

                                {hasMatrixContent && (
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-[var(--border)] pt-2.5 text-xs">
                                        <div>
                                            <span className="block text-[10px] font-semibold text-[var(--text-muted)]">
                                                Akar Penyebab
                                            </span>
                                            <p className="text-[var(--text-secondary)] whitespace-pre-wrap mt-0.5">
                                                {item.rootCauseAnalysis ?? "-"}
                                            </p>
                                        </div>
                                        <div>
                                            <span className="block text-[10px] font-semibold text-[var(--text-muted)]">
                                                Tindakan Perbaikan
                                            </span>
                                            <p className="text-[var(--text-secondary)] whitespace-pre-wrap mt-0.5">
                                                {item.correctiveAction ?? "-"}
                                            </p>
                                        </div>
                                        <div>
                                            <span className="block text-[10px] font-semibold text-[var(--text-muted)]">
                                                Tindakan Pencegahan
                                            </span>
                                            <p className="text-[var(--text-secondary)] whitespace-pre-wrap mt-0.5">
                                                {item.preventiveAction ?? "-"}
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {hasMetaRow && (
                                    <div className="flex flex-wrap gap-4 border-t border-[var(--border)] pt-2 text-xs text-[var(--text-secondary)]">
                                        {item.pic && (
                                            <span>
                                                <strong>PIC:</strong> {stripGelar(item.pic.name)}
                                            </span>
                                        )}
                                        {item.dueDateWib && (
                                            <span>
                                                <strong>Batas Waktu:</strong> {formatDateId(item.dueDateWib)}
                                            </span>
                                        )}
                                        {latestSub && (
                                            <span>
                                                <strong>Pengumpulan ke-{latestSub.attemptNo}:</strong>{" "}
                                                {CAPA_SUBMISSION_VERDICT_LABELS[latestSub.verdict] ?? latestSub.verdict}
                                            </span>
                                        )}
                                    </div>
                                )}

                                {latestSub && latestSub.attachments.length > 0 && (
                                    <div className="flex flex-wrap gap-2 text-xs">
                                        {latestSub.attachments.map((att, idx) => (
                                            <a
                                                key={att.id}
                                                href={`/api/my-tasks/submissions/attachments/${att.id}`}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-[var(--primary)] font-semibold hover:underline"
                                            >
                                                Lampiran {idx + 1} ({Math.max(1, Math.round(att.size / 1024))} KB)
                                            </a>
                                        ))}
                                    </div>
                                )}
                            </article>
                        );
                    })}
                </SectionCard>
            )}

            <SectionCard title="Riwayat Aktivitas" icon={History} bodyClassName="space-y-2">
                {doc.histories.length === 0 ? (
                    <EmptyState icon={History} title="Belum ada riwayat aktivitas." className="p-4" />
                ) : (
                    <ul className="space-y-2.5 text-xs">
                        {doc.histories.map((h) => (
                            <li key={h.id} className="border-l-2 border-[var(--border)] pl-3 space-y-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-[var(--text-primary)]">
                                        {CAPA_HISTORY_ACTION_LABELS[h.action] ?? "Pembaruan dokumen"}
                                    </span>
                                    <span className="text-[11px] text-[var(--text-muted)]">
                                        {stripGelar(h.actorName)} · {formatWIBDateTime(new Date(h.createdAt), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} WIB
                                    </span>
                                </div>
                                {h.note && <p className="text-[var(--text-secondary)]">{h.note}</p>}
                            </li>
                        ))}
                    </ul>
                )}
            </SectionCard>

            {doc.actions.canCancel && (
                <section className="emp-surface p-4 space-y-2">
                    <button
                        type="button"
                        onClick={() => setShowCancelBox((v) => !v)}
                        className="text-xs font-semibold text-[var(--destructive-text)] inline-flex items-center gap-1 hover:underline"
                    >
                        <XCircle className="w-3.5 h-3.5" /> Batalkan Dokumen CAPA ini
                    </button>
                    {showCancelBox && (
                        <div className="space-y-2 pt-2">
                            <input
                                type="text"
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                maxLength={2000}
                                placeholder="Tuliskan alasan pembatalan (minimal 5 karakter)"
                                className="form-input text-xs"
                            />
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    if (cancelReason.trim().length < 5) {
                                        setError("Alasan pembatalan minimal 5 karakter.");
                                        return;
                                    }
                                    confirm({
                                        title: "Batalkan dokumen CAPA ini?",
                                        message: "Seluruh tugas perbaikan terkait pada dokumen ini ikut dibatalkan dan dokumen tidak dapat dilanjutkan.",
                                        confirmLabel: "Ya, Batalkan CAPA",
                                        variant: "danger",
                                        onConfirm: () => {
                                            void postAction(
                                                `/api/capa/${doc.id}/cancel`,
                                                { reason: cancelReason.trim() },
                                                "Dokumen CAPA berhasil dibatalkan."
                                            );
                                        },
                                    });
                                }}
                                className="btn btn-secondary btn-sm text-[var(--destructive-text)]"
                            >
                                Konfirmasi Pembatalan
                            </button>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}
