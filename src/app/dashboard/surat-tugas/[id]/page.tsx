"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
    ArrowLeft,
    Briefcase,
    Copy,
    Download,
    ExternalLink,
    FileCheck2,
    Loader2,
    Pencil,
    Send,
    Trash2,
    UploadCloud,
    XCircle,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import SectionCard from "@/components/ui/SectionCard";
import StatusBadge from "@/components/ui/StatusBadge";
import StateCard from "@/components/ui/StateCard";
import { NoticeBox } from "@/components/ui/NoticeBox";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    SPT_STATUS_META,
    formatRupiahSpt,
    formatSptDateLong,
    formatSptDateRange,
    type SptBootstrapDto,
    type SptDocumentDetailDto,
} from "@/lib/services/spt/types";
import SptFormEditor from "../components/SptFormEditor";

const MAX_CLIENT_SCAN_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_CLIENT_SCAN_MIMES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export default function SuratTugasDetailPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const searchParams = useSearchParams();
    const toast = useToast();
    const confirm = useConfirm();

    const [doc, setDoc] = useState<SptDocumentDetailDto | null>(null);
    const [bootstrap, setBootstrap] = useState<SptBootstrapDto | null>(null);
    const [loadingBootstrap, setLoadingBootstrap] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [editMode, setEditMode] = useState(searchParams.get("edit") === "1");

    const [exportingPdf, setExportingPdf] = useState(false);
    const [busyAction, setBusyAction] = useState(false);
    const busyRef = useRef(false);

    // Sheet Unggah Scan Basah
    const [scanSheetOpen, setScanSheetOpen] = useState(false);
    const [scanFile, setScanFile] = useState<File | null>(null);
    const [uploadingScan, setUploadingScan] = useState(false);

    // Sheet Batalkan Surat
    const [cancelSheetOpen, setCancelSheetOpen] = useState(false);
    const [cancelReason, setCancelReason] = useState("");

    const loadDoc = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setError("");
        try {
            const docRes = await fetch(`/api/surat-tugas/${params.id}`, {
                credentials: "same-origin",
                cache: "no-store",
                signal,
            });
            if (docRes.status === 403 || docRes.status === 401) {
                setError("Halaman ini khusus untuk akun HR pengelola Surat Perintah Tugas (WIG001).");
                return;
            }
            if (!docRes.ok) throw new Error(await getResponseErrorMessage(docRes, "Surat tugas tidak ditemukan."));
            const docJson = await docRes.json();
            setDoc(docJson.data as SptDocumentDetailDto);
        } catch (err) {
            if ((err as Error)?.name === "AbortError") return;
            const msg = err instanceof Error ? err.message : "Gagal memuat surat tugas. Coba muat ulang halaman.";
            setError(msg);
            reportClientError("SuratTugasDetailPage", msg, err);
        } finally {
            if (!signal?.aborted) {
                setLoading(false);
            }
        }
    }, [params.id]);

    useEffect(() => {
        const controller = new AbortController();
        void loadDoc(controller.signal);
        return () => controller.abort();
    }, [loadDoc]);

    // Muat bootstrap master data secara lazy hanya ketika pengguna masuk ke mode Edit
    useEffect(() => {
        if (!editMode || bootstrap || !doc) return;
        const controller = new AbortController();
        setLoadingBootstrap(true);
        void (async () => {
            try {
                const bootRes = await fetch("/api/surat-tugas/bootstrap", {
                    credentials: "same-origin",
                    cache: "no-store",
                    signal: controller.signal,
                });
                if (!bootRes.ok) throw new Error(await getResponseErrorMessage(bootRes, "Gagal memuat formulir ubah surat."));
                const bootJson = await bootRes.json();
                setBootstrap(bootJson.data as SptBootstrapDto);
            } catch (err) {
                if ((err as Error)?.name === "AbortError") return;
                const msg = err instanceof Error ? err.message : "Gagal memuat formulir ubah surat. Coba lagi.";
                toast(msg, "error");
                setEditMode(false);
                reportClientError("SuratTugasDetailPage", msg, err);
            } finally {
                if (!controller.signal.aborted) {
                    setLoadingBootstrap(false);
                }
            }
        })();
        return () => controller.abort();
    }, [editMode, bootstrap, doc, toast]);

    const groupedDailyCosts = useMemo(() => {
        if (!doc) return [];
        const byDate = new Map<string, typeof doc.dailyCosts>();
        for (const c of doc.dailyCosts) {
            const list = byDate.get(c.costDateWib) ?? [];
            list.push(c);
            byDate.set(c.costDateWib, list);
        }
        return [...byDate.entries()].map(([date, rows]) => ({ date, rows }));
    }, [doc]);

    const assigneeById = useMemo(
        () => new Map((doc?.assignees ?? []).map((a) => [a.id, a])),
        [doc]
    );

    const handleDownloadPdf = async () => {
        if (!doc || exportingPdf) return;
        setExportingPdf(true);
        try {
            const { exportSptPdf } = await import("@/lib/exportSptPdf");
            await exportSptPdf(doc);
            toast("PDF surat tugas diunduh.", "success");
        } catch (err) {
            reportClientError("SuratTugasDetailPage", "Gagal mengunduh PDF SPT", err);
            toast("Gagal membuat PDF. Coba lagi beberapa saat.", "error");
        } finally {
            setExportingPdf(false);
        }
    };

    const handleIssueDraft = () => {
        if (!doc) return;
        confirm({
            title: "Terbitkan surat tugas?",
            message: "Nomor surat resmi akan diberikan otomatis dan surat siap dicetak untuk ditandatangani.",
            confirmLabel: "Terbitkan Surat",
            variant: "info",
            onConfirm: async () => {
                if (busyRef.current) return;
                busyRef.current = true;
                setBusyAction(true);
                try {
                    const res = await fetch(`/api/surat-tugas/${doc.id}`, {
                        method: "PATCH",
                        credentials: "same-origin",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "ISSUE" }),
                    });
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menerbitkan surat."));
                    const json = await res.json();
                    setDoc(json.data as SptDocumentDetailDto);
                    toast(`Surat terbit dengan nomor ${json.data.letterNumber}.`, "success");
                } catch (err) {
                    const msg = err instanceof Error ? err.message : "Gagal menerbitkan surat.";
                    toast(msg, "error");
                    reportClientError("SuratTugasDetailPage", msg, err);
                } finally {
                    busyRef.current = false;
                    setBusyAction(false);
                }
            },
        });
    };

    const handleDuplicate = async () => {
        if (!doc || busyRef.current) return;
        busyRef.current = true;
        setBusyAction(true);
        try {
            const res = await fetch(`/api/surat-tugas/${doc.id}/duplicate`, {
                method: "POST",
                credentials: "same-origin",
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyalin surat tugas."));
            const json = await res.json();
            toast("Salinan draf dibuat. Silakan sesuaikan isinya.", "success");
            router.push(`/dashboard/surat-tugas/${json.data.id}?edit=1`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyalin surat tugas. Coba lagi.";
            toast(msg, "error");
            reportClientError("SuratTugasDetailPage", msg, err);
        } finally {
            busyRef.current = false;
            setBusyAction(false);
        }
    };

    const handlePickScanFile = (file: File | null) => {
        if (!file) {
            setScanFile(null);
            return;
        }
        if (file.size > MAX_CLIENT_SCAN_BYTES) {
            toast("Ukuran berkas scan melebihi batas maksimal 10 MB.", "warning");
            setScanFile(null);
            return;
        }
        if (file.type && !ALLOWED_CLIENT_SCAN_MIMES.has(file.type)) {
            toast("Format berkas harus berupa PDF, JPG, PNG, atau WEBP.", "warning");
            setScanFile(null);
            return;
        }
        setScanFile(file);
    };

    const handleUploadScan = async () => {
        if (!doc || !scanFile || busyRef.current) return;
        busyRef.current = true;
        setUploadingScan(true);
        try {
            const form = new FormData();
            form.append("file", scanFile);
            const res = await fetch(`/api/surat-tugas/${doc.id}/scan`, {
                method: "POST",
                credentials: "same-origin",
                body: form,
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal mengunggah berkas scan."));
            const json = await res.json();
            setDoc(json.data as SptDocumentDetailDto);
            setScanFile(null);
            setScanSheetOpen(false);
            toast("Arsip scan disimpan. Status surat kini Selesai.", "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal mengunggah berkas scan. Coba lagi.";
            toast(msg, "error");
            reportClientError("SuratTugasDetailPage", msg, err);
        } finally {
            busyRef.current = false;
            setUploadingScan(false);
        }
    };

    const handleRemoveScan = () => {
        if (!doc) return;
        confirm({
            title: "Hapus arsip scan?",
            message: "Berkas scan akan dihapus dan status surat kembali menjadi Terbit.",
            confirmLabel: "Hapus Scan",
            variant: "danger",
            onConfirm: async () => {
                if (busyRef.current) return;
                busyRef.current = true;
                setBusyAction(true);
                try {
                    const res = await fetch(`/api/surat-tugas/${doc.id}/scan`, {
                        method: "DELETE",
                        credentials: "same-origin",
                    });
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menghapus berkas scan."));
                    const json = await res.json();
                    setDoc(json.data as SptDocumentDetailDto);
                    toast("Berkas scan dihapus.", "success");
                } catch (err) {
                    const msg = err instanceof Error ? err.message : "Gagal menghapus berkas scan.";
                    toast(msg, "error");
                    reportClientError("SuratTugasDetailPage", msg, err);
                } finally {
                    busyRef.current = false;
                    setBusyAction(false);
                }
            },
        });
    };

    const handleConfirmCancel = async () => {
        if (!doc || busyRef.current) return;
        if (cancelReason.trim().length < 5) {
            toast("Tuliskan alasan pembatalan minimal 5 karakter.", "warning");
            return;
        }
        busyRef.current = true;
        setBusyAction(true);
        try {
            const res = await fetch(`/api/surat-tugas/${doc.id}`, {
                method: "PATCH",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "CANCEL", cancelReason: cancelReason.trim() }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal membatalkan surat."));
            const json = await res.json();
            setDoc(json.data as SptDocumentDetailDto);
            setCancelSheetOpen(false);
            setCancelReason("");
            toast("Surat tugas dibatalkan. Nomor surat tetap tercatat di arsip.", "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal membatalkan surat. Coba lagi.";
            toast(msg, "error");
            reportClientError("SuratTugasDetailPage", msg, err);
        } finally {
            busyRef.current = false;
            setBusyAction(false);
        }
    };

    if (loading) return <StateCard variant="loading" title="Memuat detail surat tugas…" />;
    if (error || !doc) {
        return (
            <StateCard
                variant="error"
                title="Surat belum bisa dimuat"
                description={error || "Surat tugas tidak ditemukan."}
                action={
                    <Link href="/dashboard/surat-tugas" className="btn btn-secondary btn-sm">
                        Kembali ke Daftar
                    </Link>
                }
            />
        );
    }

    const statusMeta = SPT_STATUS_META[doc.status];

    return (
        <div className="space-y-5 animate-[fadeIn_0.35s_ease]">
            <div className="flex items-start gap-2.5">
                <Link
                    href="/dashboard/surat-tugas"
                    className="btn btn-secondary btn-sm min-h-10 shrink-0"
                    aria-label="Kembali ke daftar Surat Tugas"
                >
                    <ArrowLeft className="w-4 h-4" />
                </Link>
                <PageHeader
                    className="min-w-0 flex-1"
                    title={doc.letterNumber ?? "Draf Surat Perintah Tugas"}
                    subtitle={`${doc.companyProfile.companyName} · Tujuan ${doc.destination} (${formatSptDateRange(doc.startDateWib, doc.endDateWib)})`}
                    icon={Briefcase}
                    action={
                        <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                            {!editMode && (
                                <>
                                    <button
                                        type="button"
                                        disabled={exportingPdf}
                                        onClick={() => void handleDownloadPdf()}
                                        className="btn btn-primary btn-sm"
                                    >
                                        {exportingPdf ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <Download className="w-4 h-4" />
                                        )}
                                        Unduh PDF
                                    </button>
                                    {doc.status === "DRAFT" && (
                                        <button
                                            type="button"
                                            disabled={busyAction}
                                            onClick={handleIssueDraft}
                                            className="btn btn-success btn-sm"
                                        >
                                            <Send className="w-3.5 h-3.5" /> Terbitkan
                                        </button>
                                    )}
                                    {doc.status !== "CANCELLED" && (
                                        <button
                                            type="button"
                                            onClick={() => setEditMode(true)}
                                            className="btn btn-secondary btn-sm"
                                        >
                                            <Pencil className="w-3.5 h-3.5" /> Ubah
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => void handleDuplicate()}
                                        className="btn btn-secondary btn-sm"
                                    >
                                        <Copy className="w-3.5 h-3.5" /> Duplikat
                                    </button>
                                    {doc.status !== "CANCELLED" && (
                                        <button
                                            type="button"
                                            onClick={() => setCancelSheetOpen(true)}
                                            className="btn btn-secondary btn-sm text-[var(--destructive-text)]"
                                        >
                                            <XCircle className="w-3.5 h-3.5" /> Batalkan
                                        </button>
                                    )}
                                </>
                            )}
                        </div>
                    }
                />
            </div>

            {doc.status === "CANCELLED" && doc.cancelReason && (
                <NoticeBox kind="error">
                    <strong>Alasan pembatalan:</strong> {doc.cancelReason}
                </NoticeBox>
            )}

            {editMode ? (
                bootstrap && !loadingBootstrap ? (
                    <SptFormEditor
                        bootstrap={bootstrap}
                        initialDoc={doc}
                        onCancel={() => setEditMode(false)}
                        onSaved={(saved) => {
                            setDoc(saved);
                            setEditMode(false);
                        }}
                    />
                ) : (
                    <StateCard variant="loading" title="Menyiapkan formulir ubah surat…" />
                )
            ) : (
                <div className="space-y-5">
                    {/* Kartu Arsip Scan Bertanda Tangan (satu pintu) */}
                    {(doc.status === "ISSUED" || doc.status === "COMPLETED") && (
                        <div className="card p-4 border border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-primary/10 text-[var(--primary)] flex items-center justify-center shrink-0">
                                    <FileCheck2 className="w-5 h-5" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-[var(--text-primary)]">
                                        Arsip Scan Bertanda Tangan
                                    </p>
                                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                                        {doc.hasSignedScan
                                            ? `${doc.signedScanFileName ?? "scan-spt"} — sudah diarsipkan`
                                            : "Sudah dicetak dan ditandatangani? Unggah hasil scan (PDF atau foto) untuk mengarsipkan surat ini."}
                                    </p>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {doc.hasSignedScan ? (
                                    <>
                                        <a
                                            href={`/api/surat-tugas/${doc.id}/scan`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="btn btn-secondary btn-sm text-xs"
                                        >
                                            <ExternalLink className="w-3.5 h-3.5" /> Lihat
                                        </a>
                                        <a
                                            href={`/api/surat-tugas/${doc.id}/scan?download=1`}
                                            className="btn btn-secondary btn-sm text-xs"
                                        >
                                            <Download className="w-3.5 h-3.5" /> Unduh
                                        </a>
                                        <button
                                            type="button"
                                            onClick={() => setScanSheetOpen(true)}
                                            className="btn btn-secondary btn-sm text-xs"
                                        >
                                            <UploadCloud className="w-3.5 h-3.5" /> Ganti
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleRemoveScan}
                                            className="btn btn-secondary btn-sm text-xs text-[var(--destructive-text)]"
                                            aria-label="Hapus arsip scan"
                                            title="Hapus arsip scan"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setScanSheetOpen(true)}
                                        className="btn btn-primary btn-sm text-xs"
                                    >
                                        <UploadCloud className="w-3.5 h-3.5" /> Unggah Scan
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Preview Halaman 1 — Surat Perintah Tugas */}
                    <SectionCard
                        title="Halaman 1 — Surat Perintah Tugas"
                        description={`${doc.companyProfile.companyName} · ${doc.issueCity}, ${formatSptDateLong(doc.issueDateWib)}`}
                    >
                        <div className="space-y-4 text-xs text-[var(--text-secondary)]">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <p className="font-bold text-[var(--text-primary)]">Menimbang</p>
                                    <p className="leading-relaxed">{doc.consideringText}</p>
                                </div>
                                <div className="space-y-2">
                                    <p className="font-bold text-[var(--text-primary)]">Penandatangan</p>
                                    <dl className="space-y-1">
                                        <div className="flex gap-2">
                                            <dt className="w-20 text-[var(--text-muted)] shrink-0">Nama</dt>
                                            <dd className="font-semibold text-[var(--text-primary)]">{doc.signerNameFull}</dd>
                                        </div>
                                        <div className="flex gap-2">
                                            <dt className="w-20 text-[var(--text-muted)] shrink-0">NIP</dt>
                                            <dd className="font-mono">{doc.signerNip}</dd>
                                        </div>
                                        <div className="flex gap-2">
                                            <dt className="w-20 text-[var(--text-muted)] shrink-0">Jabatan</dt>
                                            <dd>{doc.signerPosition}</dd>
                                        </div>
                                        <div className="flex gap-2">
                                            <dt className="w-20 text-[var(--text-muted)] shrink-0">Nama TTD</dt>
                                            <dd className="underline font-semibold text-[var(--text-primary)]">
                                                {doc.signerNameSignature}
                                            </dd>
                                        </div>
                                    </dl>
                                </div>
                            </div>

                            <div className="pt-3 border-t border-[var(--border)] grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <p className="font-bold text-[var(--text-primary)]">
                                        Kepada ({doc.assignees.length} Karyawan)
                                    </p>
                                    <ol className="list-decimal list-inside space-y-1">
                                        {doc.assignees.map((a) => (
                                            <li key={a.id} className="text-[var(--text-primary)] font-medium">
                                                {a.displayName}{" "}
                                                <span className="text-[var(--text-muted)] font-normal">({a.positionName})</span>
                                            </li>
                                        ))}
                                    </ol>
                                </div>
                                <div className="space-y-3">
                                    <div className="space-y-1">
                                        <p className="font-bold text-[var(--text-primary)]">Untuk</p>
                                        <p className="font-semibold text-[var(--text-primary)]">{doc.purposeDisplayText}</p>
                                    </div>
                                    {doc.showParafBox && doc.parafRoles.length > 0 && (
                                        <div className="space-y-1">
                                            <p className="font-bold text-[var(--text-primary)]">Kotak Paraf</p>
                                            <ol className="list-decimal list-inside space-y-0.5">
                                                {doc.parafRoles.map((r, i) => (
                                                    <li key={i}>{r}</li>
                                                ))}
                                            </ol>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {doc.notes && (
                                <div className="pt-3 border-t border-[var(--border)]">
                                    <p className="text-[11px] font-semibold text-[var(--text-muted)]">Catatan Internal HR:</p>
                                    <p className="mt-0.5 whitespace-pre-wrap">{doc.notes}</p>
                                </div>
                            )}
                        </div>
                    </SectionCard>

                    {/* Preview Halaman 2 — Lampiran Biaya Dinas */}
                    {doc.includeCostAttachment && doc.dailyCosts.length > 0 ? (
                        <SectionCard
                            title="Halaman 2 — Lampiran Biaya Insentif & Uang Makan"
                            description={doc.attachmentTitle}
                        >
                            <div className="space-y-5">
                                <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                                    <table className="w-full text-xs border-collapse min-w-[680px]">
                                        <thead>
                                            <tr className="bg-[var(--secondary)] text-[var(--text-primary)] border-b border-[var(--border)]">
                                                <th rowSpan={2} className="px-3 py-2 text-center font-bold border-r border-[var(--border)]">Tanggal</th>
                                                <th rowSpan={2} className="px-3 py-2 text-left font-bold border-r border-[var(--border)]">Komponen</th>
                                                <th rowSpan={2} className="px-3 py-2 text-right font-bold border-r border-[var(--border)]">Insentif</th>
                                                <th colSpan={3} className="px-3 py-1.5 text-center font-bold border-b border-r border-[var(--border)]">Uang Makan</th>
                                                <th rowSpan={2} className="px-3 py-2 text-right font-bold">Total</th>
                                            </tr>
                                            <tr className="bg-[var(--secondary)] text-[var(--text-primary)] border-b border-[var(--border)]">
                                                <th className="px-2 py-1.5 text-right font-bold border-r border-[var(--border)]">Pagi</th>
                                                <th className="px-2 py-1.5 text-right font-bold border-r border-[var(--border)]">Siang</th>
                                                <th className="px-2 py-1.5 text-right font-bold border-r border-[var(--border)]">Malam</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--border)]">
                                            {groupedDailyCosts.map((group) =>
                                                group.rows.map((row, rIdx) => {
                                                    const emp = assigneeById.get(row.assigneeId);
                                                    return (
                                                        <tr key={row.id}>
                                                            {rIdx === 0 && (
                                                                <td
                                                                    rowSpan={group.rows.length}
                                                                    className="px-3 py-2 text-center font-semibold border-r border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_25%,transparent)] whitespace-nowrap"
                                                                >
                                                                    {formatSptDateLong(group.date, false)}
                                                                </td>
                                                            )}
                                                            <td className="px-3 py-2 border-r border-[var(--border)]">
                                                                {emp ? `${emp.componentRoleLabel} – ${emp.shortName}` : row.employeeId}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                                {formatRupiahSpt(row.incentive, true)}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                                {formatRupiahSpt(row.mealBreakfast, true)}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                                {formatRupiahSpt(row.mealLunch, true)}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                                {formatRupiahSpt(row.mealDinner, true)}
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-mono font-bold">
                                                                {formatRupiahSpt(row.rowTotal)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                        <tfoot>
                                            <tr className="bg-[color-mix(in_srgb,var(--success-bg)_55%,transparent)] border-t-2 border-[var(--border)] font-bold">
                                                <td colSpan={2} className="px-3 py-2 border-r border-[var(--border)]">Total</td>
                                                <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                    {formatRupiahSpt(doc.columnTotals.incentive)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                    {formatRupiahSpt(doc.columnTotals.mealBreakfast)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                    {formatRupiahSpt(doc.columnTotals.mealLunch)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono border-r border-[var(--border)]">
                                                    {formatRupiahSpt(doc.columnTotals.mealDinner)}
                                                </td>
                                                <td />
                                            </tr>
                                            <tr className="bg-[var(--success-bg)] text-[var(--success)] font-extrabold border-t border-[var(--border)]">
                                                <td colSpan={6} className="px-3 py-2.5 text-sm">GRAND TOTAL</td>
                                                <td className="px-3 py-2.5 text-right font-mono text-sm">
                                                    {formatRupiahSpt(doc.grandTotal)}
                                                </td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>

                                {/* Rekap per Penerima */}
                                <div className="overflow-x-auto rounded-xl border border-[var(--border)] max-w-2xl">
                                    <table className="w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-[var(--secondary)] text-[var(--text-primary)] border-b border-[var(--border)]">
                                                <th className="px-3 py-2 text-center w-10">No</th>
                                                <th className="px-3 py-2 text-left">Nama</th>
                                                <th className="px-3 py-2 text-left">Jabatan</th>
                                                <th className="px-3 py-2 text-right">Subtotal</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--border)]">
                                            {doc.assignees.map((a, idx) => (
                                                <tr key={a.id}>
                                                    <td className="px-3 py-2 text-center font-mono">{idx + 1}</td>
                                                    <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{a.displayName}</td>
                                                    <td className="px-3 py-2 text-[var(--text-secondary)]">{a.positionName}</td>
                                                    <td className="px-3 py-2 text-right font-mono font-semibold">
                                                        {formatRupiahSpt(a.subtotal)}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot>
                                            <tr className="bg-[var(--success-bg)] text-[var(--success)] font-extrabold border-t border-[var(--border)]">
                                                <td colSpan={3} className="px-3 py-2">GRAND TOTAL</td>
                                                <td className="px-3 py-2 text-right font-mono">
                                                    {formatRupiahSpt(doc.grandTotal)}
                                                </td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            </div>
                        </SectionCard>
                    ) : (
                        <NoticeBox kind="info">
                            Surat ini tidak menyertakan Lampiran Biaya Dinas (hanya mencetak Halaman 1).
                        </NoticeBox>
                    )}
                </div>
            )}

            {/* Sheet Unggah Scan Bertanda Tangan */}
            <ResponsiveSheet
                isOpen={scanSheetOpen}
                onClose={() => setScanSheetOpen(false)}
                title="Unggah Scan Bertanda Tangan"
                description="Pilih berkas PDF atau foto surat yang sudah diparaf dan ditandatangani (maks. 10 MB)."
                disableClose={uploadingScan}
                footer={
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            disabled={uploadingScan}
                            onClick={() => setScanSheetOpen(false)}
                            className="btn btn-secondary btn-sm"
                        >
                            Batal
                        </button>
                        <button
                            type="button"
                            disabled={!scanFile || uploadingScan}
                            onClick={() => void handleUploadScan()}
                            className="btn btn-primary btn-sm"
                        >
                            {uploadingScan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                            Simpan Arsip Scan
                        </button>
                    </div>
                }
            >
                <div className="space-y-3">
                    <div>
                        <label htmlFor="spt-scan-file" className="form-label">Berkas scan (PDF, JPG, PNG, atau WEBP)</label>
                        <input
                            id="spt-scan-file"
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,.webp"
                            onChange={(e) => handlePickScanFile(e.target.files?.[0] ?? null)}
                            className="form-input text-xs"
                        />
                    </div>
                    {scanFile && (
                        <p className="text-xs text-[var(--text-secondary)]">
                            Berkas dipilih: <strong>{scanFile.name}</strong> ({(scanFile.size / 1024 / 1024).toFixed(2)} MB)
                        </p>
                    )}
                </div>
            </ResponsiveSheet>

            {/* Sheet Batalkan SPT */}
            <ResponsiveSheet
                isOpen={cancelSheetOpen}
                onClose={() => setCancelSheetOpen(false)}
                title="Batalkan Surat Tugas?"
                description="Status surat akan menjadi Dibatalkan, sedangkan nomor surat tetap tercatat di arsip."
                disableClose={busyAction}
                footer={
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => setCancelSheetOpen(false)}
                            className="btn btn-secondary btn-sm"
                        >
                            Tutup
                        </button>
                        <button
                            type="button"
                            disabled={busyAction || cancelReason.trim().length < 5}
                            onClick={() => void handleConfirmCancel()}
                            className="btn btn-danger btn-sm"
                        >
                            {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Batalkan Surat
                        </button>
                    </div>
                }
            >
                <div className="space-y-2">
                    <label className="form-label" htmlFor="spt-cancel-reason">Alasan Pembatalan *</label>
                    <textarea
                        id="spt-cancel-reason"
                        className="form-textarea text-xs"
                        rows={3}
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Contoh: Jadwal pertemuan vendor di Surabaya diundur ke bulan depan"
                    />
                </div>
            </ResponsiveSheet>
        </div>
    );
}
