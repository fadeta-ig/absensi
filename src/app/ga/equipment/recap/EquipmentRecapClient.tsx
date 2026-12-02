"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Wrench, X } from "lucide-react";
import {
    getFriendlyClientErrorMessage,
    getResponseErrorMessage,
    reportClientError,
} from "@/lib/clientErrors";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import AccessibleModal from "@/components/ui/AccessibleModal";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import StateCard from "@/components/ui/StateCard";
import EmptyState from "@/components/ui/EmptyState";
import { EquipmentEvidencePanel } from "@/components/equipment/EquipmentEvidencePanel";
import { EquipmentCompanyBadge } from "@/components/equipment/EquipmentStatusBadge";
import InspectionPageHeader from "@/features/ga/components/inspections/InspectionPageHeader";
import { stripGelar } from "@/lib/utils/formatters";

interface RecapUnitOption {
    id: string;
    name: string;
    company: "WIG" | "MKI" | null;
    isSharedBoth?: boolean;
    companies?: Array<"WIG" | "MKI">;
}

interface RecapSummary {
    open: number;
    submitted: number;
    done: number;
    approved: number;
    total: number;
}

interface RecapInspection {
    id: string;
    unit: {
        id: string;
        name: string;
        brand: string | null;
        company: "WIG" | "MKI" | null;
        isSharedBoth?: boolean;
        companies?: Array<"WIG" | "MKI">;
    };
    startedBy: { employeeId: string; name: string; isOutsource?: boolean };
    status: string;
    createdAt: string;
}

interface RecapDetailItem {
    id: string;
    itemNameSnapshot: string;
    isPass: boolean | null;
    note: string | null;
}

interface RecapDetail {
    id: string;
    unit: {
        id: string;
        name: string;
        brand: string | null;
        company: "WIG" | "MKI" | null;
        isSharedBoth?: boolean;
        companies?: Array<"WIG" | "MKI">;
    };
    startedBy: { employeeId: string; name: string; isOutsource?: boolean };
    status: string;
    createdAt: string;
    submittedAt: string | null;
    checkedBy: { employeeId: string; name: string } | null;
    checkedByNameSnapshot: string | null;
    checkedAt: string | null;
    qcNote: string | null;
    approvedBy: { employeeId: string; name: string } | null;
    approvedByNameSnapshot: string | null;
    approvedAt: string | null;
    items: RecapDetailItem[];
}

const STATUS_OPTIONS = ["", "OPEN", "SUBMITTED", "DONE", "APPROVED"] as const;
const VALID_STATUS_SET = new Set<string>(STATUS_OPTIONS);

const STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
    OPEN: { label: "Berjalan", tone: "warning" },
    SUBMITTED: { label: "Menunggu Verifikasi", tone: "info" },
    DONE: { label: "Menunggu Approval", tone: "warning" },
    APPROVED: { label: "Selesai", tone: "success" },
};

function formatDateTime(value: string): string {
    return new Date(value).toLocaleString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export default function EquipmentRecapClient({
    canManageEquipment,
}: {
    canManageEquipment: boolean;
}) {
    const router = useRouter();
    const searchParams = useSearchParams();

    const initialStatusParam = searchParams.get("status") ?? "";
    const initialStatus = VALID_STATUS_SET.has(initialStatusParam) ? initialStatusParam : "";
    const initialUnitId = searchParams.get("unitId") ?? "";
    const initialCompanyParam = searchParams.get("company") ?? "";
    const initialCompany =
        initialCompanyParam === "WIG" || initialCompanyParam === "MKI" ? initialCompanyParam : "";
    const initialProductId = searchParams.get("productId") ?? "";
    const initialFrom = searchParams.get("from") ?? "";
    const initialTo = searchParams.get("to") ?? "";

    const [unitOptions, setUnitOptions] = useState<RecapUnitOption[]>([]);
    const [unitId, setUnitId] = useState(initialUnitId);
    const [status, setStatus] = useState<string>(initialStatus);
    const [from, setFrom] = useState(initialFrom);
    const [to, setTo] = useState(initialTo);
    const [company, setCompany] = useState(initialCompany);
    const [productId, setProductId] = useState(initialProductId);
    const [products, setProducts] = useState<Array<{ id: string; name: string; company: string }>>([]);
    const [summary, setSummary] = useState<RecapSummary | null>(null);
    const [inspections, setInspections] = useState<RecapInspection[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [forbidden, setForbidden] = useState(false);

    const fetchRecap = useCallback(
        async (filters?: {
            unitId?: string;
            status?: string;
            from?: string;
            to?: string;
            company?: string;
            productId?: string;
        }) => {
            setLoading(true);
            setError(null);
            setForbidden(false);
            try {
                const params = new URLSearchParams();
                const f = filters ?? { unitId, status, from, to, company, productId };
                if (f.unitId) params.set("unitId", f.unitId);
                if (f.status) params.set("status", f.status);
                if (f.company) params.set("company", f.company);
                if (f.productId) params.set("productId", f.productId);
                if (f.from) params.set("from", f.from);
                if (f.to) params.set("to", f.to);
                const query = params.toString();
                const res = await fetch(`/api/ga/equipment/recap${query ? `?${query}` : ""}`);
                if (res.status === 403) {
                    setForbidden(true);
                    return;
                }
                if (!res.ok) {
                    throw new Error(await getResponseErrorMessage(res, "Gagal memuat rekap peralatan."));
                }
                const json = await res.json();
                setSummary(json.data?.summary ?? null);
                setInspections(json.data?.inspections ?? []);
            } catch (err) {
                const msg = getFriendlyClientErrorMessage(
                    err,
                    "Gagal memuat rekap peralatan. Periksa koneksi Anda lalu coba lagi."
                );
                setError(msg);
                reportClientError("EquipmentRecap", msg, err);
            } finally {
                setLoading(false);
            }
        },
        [unitId, status, from, to, company, productId]
    );

    useEffect(() => {
        void (async () => {
            try {
                const res = await fetch("/api/ga/equipment/units");
                if (res.ok) {
                    const json = await res.json();
                    setUnitOptions(
                        (json.data ?? []).map((u: { id: string; name: string; company?: string | null }) => ({
                            id: u.id,
                            name: u.name,
                            company: u.company ?? null,
                        }))
                    );
                }
            } catch (err) {
                reportClientError("EquipmentRecap", "Unit options load failed", err);
            }
            try {
                const [wigRes, mkiRes] = await Promise.all([
                    fetch("/api/ga/equipment/products?company=WIG"),
                    fetch("/api/ga/equipment/products?company=MKI"),
                ]);
                const list: Array<{ id: string; name: string; company: string }> = [];
                for (const res of [wigRes, mkiRes]) {
                    if (!res.ok) continue;
                    const json = await res.json();
                    if (Array.isArray(json.data)) list.push(...json.data);
                }
                setProducts(list);
            } catch (err) {
                reportClientError("EquipmentRecap", "Product options load failed", err);
            }
            await fetchRecap({
                unitId: initialUnitId,
                status: initialStatus,
                from: initialFrom,
                to: initialTo,
                company: initialCompany,
                productId: initialProductId,
            });
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const applyFilters = useCallback(() => {
        void fetchRecap();
    }, [fetchRecap]);

    const applyStatusFilter = useCallback(
        (nextStatus: string) => {
            setStatus(nextStatus);
            void fetchRecap({ unitId, status: nextStatus, from, to, company, productId });
        },
        [fetchRecap, unitId, from, to, company, productId]
    );

    const resetFilters = useCallback(() => {
        setUnitId("");
        setStatus("");
        setFrom("");
        setTo("");
        setCompany("");
        setProductId("");
        if (searchParams.toString()) {
            router.replace("/ga/equipment/recap", { scroll: false });
        }
        void fetchRecap({ unitId: "", status: "", from: "", to: "", company: "", productId: "" });
    }, [fetchRecap, router, searchParams]);

    const [detailId, setDetailId] = useState<string | null>(null);
    const [detail, setDetail] = useState<RecapDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);

    const openDetail = useCallback(async (id: string) => {
        setDetailId(id);
        setDetail(null);
        setDetailError(null);
        setDetailLoading(true);
        try {
            const res = await fetch(`/api/ga/equipment/inspections/${id}`);
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat detail inspeksi."));
            }
            const json = await res.json();
            setDetail(json.data as RecapDetail);
        } catch (err) {
            const msg = getFriendlyClientErrorMessage(
                err,
                "Gagal memuat detail inspeksi. Periksa koneksi Anda lalu coba lagi."
            );
            setDetailError(msg);
            reportClientError("EquipmentRecap", msg, err);
        } finally {
            setDetailLoading(false);
        }
    }, []);

    const closeDetail = useCallback(() => {
        setDetailId(null);
        setDetail(null);
        setDetailError(null);
    }, []);

    function todayRange(): { from: string; to: string } {
        const now = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        const toDate = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
        return { from: today, to: toDate };
    }

    const showToday = useCallback(() => {
        const { from: f, to: t } = todayRange();
        setFrom(f);
        setTo(t);
        void fetchRecap({ unitId, status, from: f, to: t, company, productId });
    }, [fetchRecap, unitId, status, company, productId]);

    return (
        <div className="space-y-6">
            <InspectionPageHeader
                domain="equipment"
                title="Rekap Inspeksi Peralatan"
                description="Pantau riwayat dan status verifikasi inspeksi alat produksi berdasarkan unit, status alur, perusahaan, produk, dan rentang tanggal."
                hideEquipmentSettingsTab={!canManageEquipment}
            />

            {forbidden && !loading && (
                <EmptyState
                    icon={Wrench}
                    title="Rekap tidak tersedia untuk akun Anda"
                    description="Halaman ini hanya untuk Admin GA atau atasan yang ditunjuk."
                />
            )}

            {!forbidden && (
                <>
                    {/* Bar Filter — memakai .card, .form-select, .form-input, .btn bawaan globals.css */}
                    <div className="card p-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div>
                                <label className="form-label block mb-1">Unit Alat</label>
                                <select
                                    value={unitId}
                                    onChange={(e) => setUnitId(e.target.value)}
                                    className="form-select"
                                >
                                    <option value="">Semua unit</option>
                                    {unitOptions.map((u) => (
                                        <option key={u.id} value={u.id}>
                                            {u.name}{u.company ? ` (${u.company})` : ""}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="form-label block mb-1">Status</label>
                                <select
                                    value={status}
                                    onChange={(e) => setStatus(e.target.value)}
                                    className="form-select"
                                >
                                    {STATUS_OPTIONS.map((s) => (
                                        <option key={s} value={s}>
                                            {s === "" ? "Semua status" : (STATUS_META[s]?.label ?? s)}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="form-label block mb-1">Perusahaan</label>
                                <select
                                    value={company}
                                    onChange={(e) => {
                                        setCompany(e.target.value);
                                        setProductId("");
                                    }}
                                    className="form-select"
                                >
                                    <option value="">Semua perusahaan</option>
                                    <option value="WIG">WIG</option>
                                    <option value="MKI">MKI</option>
                                </select>
                            </div>
                            <div>
                                <label className="form-label block mb-1">Produk</label>
                                <select
                                    value={productId}
                                    onChange={(e) => setProductId(e.target.value)}
                                    className="form-select"
                                >
                                    <option value="">Semua produk</option>
                                    {products
                                        .filter((p) => !company || p.company === company)
                                        .map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name}
                                                {company ? "" : ` (${p.company})`}
                                            </option>
                                        ))}
                                </select>
                            </div>
                            <div>
                                <label className="form-label block mb-1">Dari Tanggal</label>
                                <input
                                    type="date"
                                    value={from}
                                    onChange={(e) => setFrom(e.target.value)}
                                    className="form-input"
                                />
                            </div>
                            <div>
                                <label className="form-label block mb-1">Sampai Tanggal</label>
                                <input
                                    type="date"
                                    value={to}
                                    onChange={(e) => setTo(e.target.value)}
                                    className="form-input"
                                />
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-[var(--border)]">
                            <button
                                type="button"
                                onClick={applyFilters}
                                disabled={loading}
                                className="btn btn-primary btn-sm"
                            >
                                {loading ? "Memuat..." : "Tampilkan"}
                            </button>
                            <button
                                type="button"
                                onClick={showToday}
                                disabled={loading}
                                className="btn btn-secondary btn-sm"
                            >
                                Hari Ini
                            </button>
                            <button
                                type="button"
                                onClick={resetFilters}
                                disabled={loading}
                                className="btn btn-secondary btn-sm"
                            >
                                Atur Ulang
                            </button>
                        </div>
                    </div>

                    {loading && (
                        <StateCard
                            variant="loading"
                            title="Memuat rekap inspeksi peralatan..."
                        />
                    )}

                    {error && !loading && (
                        <StateCard
                            variant="error"
                            title="Gagal memuat rekap peralatan"
                            description={error}
                            action={
                                <button
                                    type="button"
                                    onClick={applyFilters}
                                    className="btn btn-secondary btn-sm"
                                >
                                    Coba Lagi
                                </button>
                            }
                        />
                    )}

                    {!loading && !error && summary && (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                            {(
                                [
                                    ["Berjalan", summary.open, "OPEN", "text-[var(--warning)]"],
                                    ["Verifikasi QC", summary.submitted, "SUBMITTED", "text-[var(--info)]"],
                                    ["Approval", summary.done, "DONE", "text-[var(--warning)]"],
                                    ["Selesai", summary.approved, "APPROVED", "text-[var(--success)]"],
                                    ["Total", summary.total, "", "text-[var(--text-primary)]"],
                                ] as [string, number, string, string][]
                            ).map(([label, value, statusKey, valueClass]) => {
                                const isActiveCard = status === statusKey;
                                return (
                                    <button
                                        key={label}
                                        type="button"
                                        aria-pressed={isActiveCard}
                                        onClick={() => applyStatusFilter(statusKey)}
                                        className={`card p-3.5 text-left transition-all ${
                                            isActiveCard
                                                ? "!border-[var(--primary)] !bg-[var(--accent)]/50"
                                                : "hover:!border-[var(--primary)]/40"
                                        }`}
                                    >
                                        <p className="text-[11px] font-semibold uppercase text-[var(--text-muted)]">
                                            {label}
                                        </p>
                                        <p className={`text-xl font-extrabold mt-1 tabular-nums ${valueClass}`}>
                                            {value.toLocaleString("id-ID")}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {!loading && !error && (
                        <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-sm">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Unit</TableHead>
                                        <TableHead>Pemulai</TableHead>
                                        <TableHead>Status</TableHead>
                                        <TableHead>Tanggal</TableHead>
                                        <TableHead>Aksi</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {inspections.map((item) => {
                                        const st = STATUS_META[item.status] ?? {
                                            label: item.status,
                                            tone: "neutral" as StatusTone,
                                        };
                                        return (
                                            <TableRow key={item.id}>
                                                <TableCell>
                                                    <p className="font-medium text-[var(--text-primary)]">
                                                        {item.unit.name}{" "}
                                                        <EquipmentCompanyBadge
                                                            company={item.unit.company}
                                                            isSharedBoth={item.unit.isSharedBoth}
                                                            companies={item.unit.companies}
                                                        />
                                                    </p>
                                                    {item.unit.brand && (
                                                        <p className="text-xs text-[var(--text-muted)]">{item.unit.brand}</p>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <p className="text-sm text-[var(--text-primary)] inline-flex items-center gap-1.5">
                                                        <span>{item.startedBy.name}</span>
                                                        {item.startedBy.isOutsource && (
                                                            <StatusBadge tone="neutral">OS</StatusBadge>
                                                        )}
                                                    </p>
                                                    <p className="text-xs text-[var(--text-muted)]">
                                                        {item.startedBy.isOutsource
                                                            ? item.startedBy.employeeId && item.startedBy.employeeId !== "Outsource"
                                                                ? `@${item.startedBy.employeeId}`
                                                                : "Outsource"
                                                            : item.startedBy.employeeId}
                                                    </p>
                                                </TableCell>
                                                <TableCell>
                                                    <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                                                </TableCell>
                                                <TableCell>
                                                    <span className="text-xs text-[var(--text-muted)]">
                                                        {formatDateTime(item.createdAt)}
                                                    </span>
                                                </TableCell>
                                                <TableCell>
                                                    <button
                                                        type="button"
                                                        onClick={() => void openDetail(item.id)}
                                                        className="text-xs font-semibold text-[var(--accent-foreground)] hover:underline min-h-9 px-2"
                                                    >
                                                        Lihat
                                                    </button>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                            {inspections.length === 0 && (
                                <div className="p-6">
                                    <EmptyState
                                        icon={Wrench}
                                        title="Tidak ada inspeksi yang cocok dengan filter"
                                        description="Ubah kriteria filter atau tekan Atur Ulang untuk melihat seluruh riwayat inspeksi peralatan."
                                    />
                                </div>
                            )}
                        </div>
                    )}
                </>
            )}

            {detailId && (
                <AccessibleModal ariaLabel="Detail inspeksi peralatan" onClose={closeDetail} className="!max-w-2xl !p-6">
                    <div className="modal-header !mb-4 pb-4 border-b border-[var(--border)]">
                        <div>
                            <h2 className="modal-title">
                                {detail ? (
                                    <>
                                        {detail.unit.name}{" "}
                                        <EquipmentCompanyBadge
                                            company={detail.unit.company}
                                            isSharedBoth={detail.unit.isSharedBoth}
                                            companies={detail.unit.companies}
                                        />
                                    </>
                                ) : (
                                    "Memuat..."
                                )}
                            </h2>
                            {detail && (
                                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                    {detail.startedBy.name} ·{" "}
                                    {new Date(detail.createdAt).toLocaleDateString("id-ID", {
                                        day: "numeric",
                                        month: "short",
                                        year: "numeric",
                                    })}
                                </p>
                            )}
                        </div>
                        <button type="button" className="modal-close" onClick={closeDetail} aria-label="Tutup detail">
                            <X className="h-5 w-5" />
                        </button>
                    </div>

                    {detailLoading && (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 className="h-8 w-8 animate-spin text-[var(--primary)]" />
                        </div>
                    )}

                    {!detailLoading && detailError && (
                        <p className="text-sm text-[var(--destructive-text)] text-center py-8">{detailError}</p>
                    )}

                    {!detailLoading && !detailError && detail && (
                        <div className="space-y-3">
                            {detail.items.map((item) => (
                                <div key={item.id} className="rounded-lg border border-[var(--border)] px-3 py-2">
                                    <p className="text-sm font-medium text-[var(--text-primary)]">
                                        {item.itemNameSnapshot}{" "}
                                        <span className="font-normal text-[var(--text-muted)]">
                                            — {item.isPass === true ? "Baik" : item.isPass === false ? "Rusak" : "Belum dinilai"}
                                        </span>
                                    </p>
                                    {item.note && <p className="text-xs text-[var(--text-muted)] mt-0.5">Catatan: {item.note}</p>}
                                </div>
                            ))}

                            <div className="rounded-lg border border-[var(--border)] px-3 py-2">
                                <p className="text-sm font-medium text-[var(--text-primary)]">Foto dokumentasi produksi</p>
                                <div className="mt-1.5">
                                    <EquipmentEvidencePanel
                                        inspectionId={detail.id}
                                        collapsible
                                        listUrl={`/api/ga/equipment/evidence?inspectionId=${encodeURIComponent(detail.id)}`}
                                        fileUrl={(id) => `/api/ga/equipment/evidence/${id}`}
                                    />
                                </div>
                            </div>

                            {(detail.checkedByNameSnapshot || detail.checkedBy) && (
                                <div className="rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2.5">
                                    <p className="text-sm font-semibold text-[var(--success)]">
                                        Diperiksa QC — {stripGelar(detail.checkedByNameSnapshot ?? detail.checkedBy?.name ?? "")}
                                    </p>
                                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                        {detail.checkedAt ? formatDateTime(detail.checkedAt) : ""}
                                    </p>
                                    {detail.qcNote && (
                                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                                            Catatan QC: {detail.qcNote}
                                        </p>
                                    )}
                                    {(detail.approvedByNameSnapshot || detail.approvedBy) && (
                                        <p className="text-xs font-semibold text-[var(--success)] mt-1">
                                            Disetujui Final — {stripGelar(detail.approvedByNameSnapshot ?? detail.approvedBy?.name ?? "")}
                                            {detail.approvedAt ? ` · ${formatDateTime(detail.approvedAt)}` : ""}
                                        </p>
                                    )}
                                    <div className="mt-1.5">
                                        <EquipmentEvidencePanel
                                            inspectionId={detail.id}
                                            collapsible
                                            listUrl={`/api/ga/equipment/qc-evidence?inspectionId=${encodeURIComponent(detail.id)}`}
                                            fileUrl={(id) => `/api/ga/equipment/qc-evidence/${id}`}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </AccessibleModal>
            )}
        </div>
    );
}
