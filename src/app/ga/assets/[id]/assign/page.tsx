"use client";

import { useState, useEffect, useCallback, useRef, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, UserCheck, RefreshCcw, RefreshCw, Search, ChevronsUpDown, Check, AlertCircle, Loader2, Info } from "lucide-react";
import { AssetWithHistory } from "@/lib/types/asset";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import FeedbackMessage from "@/components/ui/FeedbackMessage";
import {
    getAssetKondisiLabel,
    getAssetStatusLabel,
    getHolderDisplayName,
    getHolderTypeLabel,
} from "@/features/ga/lib/assetLabels";

export default function AssignAssetPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const toast = useToast();
    const confirm = useConfirm();
    const [asset, setAsset] = useState<AssetWithHistory | null>(null);
    const [loadingParams, setLoadingParams] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [toHolderType, setToHolderType] = useState("EMPLOYEE");
    const [toName, setToName] = useState("");
    const [toEmployeeId, setToEmployeeId] = useState("");
    const [kondisi, setKondisi] = useState("BAIK");
    const [notes, setNotes] = useState("");

    const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);

    const fetchData = useCallback(async (signal?: AbortSignal) => {
        setLoadingParams(true);
        setError(null);
        try {
            const [assetRes, empRes] = await Promise.all([
                fetch(`/api/assets/${encodeURIComponent(id)}`, { signal }),
                fetch("/api/employees", { signal }),
            ]);

            if (!assetRes.ok) {
                throw new Error(await getResponseErrorMessage(assetRes, "Data aset belum dapat dimuat."));
            }
            if (!empRes.ok) {
                throw new Error(await getResponseErrorMessage(empRes, "Daftar karyawan belum dapat dimuat."));
            }

            const assetData: AssetWithHistory = await assetRes.json();
            const employeeData = await empRes.json();
            if (signal?.aborted) return;

            setAsset(assetData);
            setKondisi(assetData.kondisi);
            if (assetData.status === "IN_USE") {
                setToHolderType("GA_POOL");
            } else {
                setToHolderType("EMPLOYEE");
            }

            const list = Array.isArray(employeeData) ? employeeData : employeeData.data || [];
            setEmployees(list.map((e: { employeeId: string; name: string }) => ({ id: e.employeeId, name: e.name })));
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            reportClientError("AssignAssetPage", "Gagal memuat halaman serah terima aset", err, { assetId: id });
            setAsset(null);
            setEmployees([]);
            setError(
                getFriendlyClientErrorMessage(
                    err,
                    "Halaman serah terima gagal dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            if (!signal?.aborted) {
                setLoadingParams(false);
            }
        }
    }, [id]);

    useEffect(() => {
        const controller = new AbortController();
        void fetchData(controller.signal);
        return () => controller.abort();
    }, [fetchData]);

    const handleEmployeeChange = (eId: string) => {
        setToEmployeeId(eId);
        const emp = employees.find(e => e.id === eId);
        setToName(emp ? emp.name : "");
    };

    const executeSubmit = async () => {
        setError(null);
        setSaving(true);

        const payload = {
            assetId: id,
            toHolderType,
            toName: toHolderType === "GA_POOL" ? null : toName.trim(),
            toEmployeeId: toHolderType === "EMPLOYEE" ? toEmployeeId : null,
            kondisi,
            notes: notes.trim() || undefined,
        };

        try {
            const res = await fetch("/api/assets/assign", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Serah terima aset belum berhasil disimpan."));
            }

            toast(
                toHolderType === "GA_POOL"
                    ? "Aset berhasil dikembalikan ke Stok GA."
                    : "Serah terima aset berhasil disimpan.",
                "success"
            );
            router.push(`/ga/assets/${id}`);
            router.refresh();
        } catch (err: unknown) {
            reportClientError("AssignAssetPage", "Gagal menyimpan serah terima aset", err, { assetId: id, toHolderType });
            setError(
                getFriendlyClientErrorMessage(
                    err,
                    "Serah terima aset belum tersimpan. Periksa data lalu coba lagi."
                )
            );
        } finally {
            setSaving(false);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (saving || !asset) return;

        if (toHolderType === "EMPLOYEE" && !toEmployeeId) {
            setError("Pilih karyawan penerima terlebih dahulu sebelum menyimpan.");
            return;
        }
        if ((toHolderType === "TEAM" || toHolderType === "FORMER_EMPLOYEE") && !toName.trim()) {
            setError("Isi nama pemegang terlebih dahulu sebelum menyimpan.");
            return;
        }

        const isReturning = toHolderType === "GA_POOL";
        const targetLabel = isReturning
            ? "Stok GA (Tersedia)"
            : `${getHolderTypeLabel(toHolderType)} (${toName.trim()})`;

        confirm({
            title: isReturning ? "Kembalikan aset ke Stok GA?" : "Simpan serah terima aset?",
            message: isReturning
                ? `Aset "${asset.name}" (${asset.assetCode}) akan dikembalikan ke Stok GA dengan kondisi ${getAssetKondisiLabel(kondisi)}.`
                : `Aset "${asset.name}" (${asset.assetCode}) akan diserahkan ke ${targetLabel} dengan kondisi ${getAssetKondisiLabel(kondisi)}.`,
            confirmLabel: isReturning ? "Kembalikan Aset" : "Simpan Serah Terima",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeSubmit,
        });
    };

    if (loadingParams) {
        return <div className="p-6 text-sm text-[var(--text-secondary)]" role="status">Memuat data serah terima...</div>;
    }

    if (error && !asset) {
        return (
            <div className="max-w-3xl mx-auto">
                <div className="card p-8 text-center space-y-4">
                    <AlertCircle className="w-10 h-10 text-[var(--destructive-text)] opacity-80 mx-auto" />
                    <p className="text-sm font-semibold text-[var(--destructive-text)]">{error}</p>
                    <div className="flex items-center justify-center gap-3">
                        <button
                            type="button"
                            onClick={() => void fetchData()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                        >
                            <RefreshCw size={14} /> Coba Lagi
                        </button>
                        <Link
                            href={`/ga/assets/${id}`}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                            Kembali ke Detail Aset
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    if (!asset) return <div className="p-6 text-sm text-[var(--text-secondary)]">Aset tidak ditemukan.</div>;

    const isLocked =
        asset.status === "RETIRED" ||
        asset.status === "MAINTENANCE" ||
        asset.status === "COMPANY_OWNED" ||
        asset.holderType === "COMPANY_OWNED";
    const mustReturnFirst = asset.status === "IN_USE";
    const isAlreadyInPool = asset.status === "AVAILABLE" && asset.holderType === "GA_POOL";

    return (
        <div className="max-w-3xl mx-auto flex flex-col gap-6">
            <div className="flex items-center gap-4">
                <Link
                    href={`/ga/assets/${id}`}
                    aria-label="Kembali ke halaman detail aset"
                    className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                >
                    <ArrowLeft size={18} />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Serah Terima Aset</h1>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                        {asset.assetCode} - {asset.name}
                    </p>
                </div>
            </div>

            {isLocked && (
                <FeedbackMessage variant="warning">
                    Aset sedang berstatus {getAssetStatusLabel(asset.status)} sehingga tidak dapat dilakukan serah terima saat ini.
                </FeedbackMessage>
            )}

            {mustReturnFirst && (
                <div className="rounded-xl border border-[var(--info-border)] bg-[var(--info-bg)] px-4 py-3 text-sm text-[var(--info)] flex items-start gap-2.5">
                    <Info size={18} className="shrink-0 mt-0.5" />
                    <span>
                        Aset ini sedang dipegang oleh <strong>{getHolderDisplayName(asset.holderType, asset.assignedEmployee?.name, asset.assignedToName)}</strong>. Kembalikan ke Stok GA terlebih dahulu sebelum diserahkan ke pihak lain.
                    </span>
                </div>
            )}

            {error && (
                <FeedbackMessage variant="error">
                    {error}
                </FeedbackMessage>
            )}

            <form onSubmit={handleSubmit} className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm">
                <div className="p-6 border-b border-[var(--border)] bg-[var(--secondary)] rounded-t-xl">
                    <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                        <RefreshCcw size={18} className="text-[var(--info)]" /> Mutasi Pemegang Aset
                    </h2>
                </div>
                <div className="p-6 flex flex-col gap-6">
                    <div>
                        <label htmlFor="assign-holder-type" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Tujuan Penyerahan
                        </label>
                        <select
                            id="assign-holder-type"
                            value={toHolderType}
                            disabled={isLocked}
                            onChange={e => {
                                setToHolderType(e.target.value);
                                setToName("");
                                setToEmployeeId("");
                                setError(null);
                            }}
                            className="form-select"
                        >
                            {!mustReturnFirst && <option value="EMPLOYEE">Karyawan Aktif</option>}
                            {!mustReturnFirst && <option value="TEAM">Tim / Divisi</option>}
                            {!isAlreadyInPool && <option value="GA_POOL">Kembalikan ke Stok GA</option>}
                            {!mustReturnFirst && <option value="FORMER_EMPLOYEE">Mantan Karyawan</option>}
                        </select>
                    </div>

                    {toHolderType === "EMPLOYEE" && (
                        <div>
                            <label htmlFor="assign-employee-btn" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                                Pilih Karyawan
                            </label>
                            <EmployeeCombobox
                                buttonId="assign-employee-btn"
                                employees={employees}
                                value={toEmployeeId}
                                disabled={isLocked}
                                onChange={handleEmployeeChange}
                            />
                        </div>
                    )}

                    {(toHolderType === "TEAM" || toHolderType === "FORMER_EMPLOYEE") && (
                        <div>
                            <label htmlFor="assign-holder-name" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                                Nama Pemegang
                            </label>
                            <input
                                id="assign-holder-name"
                                type="text"
                                required
                                maxLength={191}
                                disabled={isLocked}
                                value={toName}
                                onChange={e => setToName(e.target.value)}
                                placeholder="Contoh: Tim Kreatif, Budi (Mantan Karyawan)"
                                className="form-input"
                            />
                        </div>
                    )}

                    <div>
                        <label htmlFor="assign-kondisi" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Kondisi Saat Serah Terima
                        </label>
                        <select id="assign-kondisi" value={kondisi} disabled={isLocked} onChange={e => setKondisi(e.target.value)} className="form-select">
                            <option value="BAIK">Baik</option>
                            <option value="KURANG_BAIK">Kurang Baik</option>
                            <option value="RUSAK">Rusak</option>
                        </select>
                    </div>

                    <div>
                        <label htmlFor="assign-notes" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
                            Catatan Penyerahan (Opsional)
                        </label>
                        <textarea
                            id="assign-notes"
                            rows={3}
                            maxLength={2000}
                            value={notes}
                            disabled={isLocked}
                            onChange={e => setNotes(e.target.value)}
                            placeholder="Contoh: Unit lengkap dengan pengisi daya dan tas..."
                            className="form-textarea"
                        />
                    </div>
                </div>

                <div className="p-6 border-t border-[var(--border)] bg-[var(--secondary)] flex justify-end gap-3 rounded-b-xl">
                    <Link
                        href={`/ga/assets/${id}`}
                        className="px-5 py-2.5 border border-[var(--border)] bg-[var(--card)] rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--muted)] transition-colors"
                    >
                        Batal
                    </Link>
                    <button
                        type="submit"
                        disabled={saving || isLocked}
                        className="px-5 py-2.5 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50 flex items-center gap-2 transition-colors"
                    >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <UserCheck size={16} />}
                        {saving ? "Menyimpan mutasi..." : toHolderType === "GA_POOL" ? "Kembalikan ke Stok GA" : "Simpan Serah Terima"}
                    </button>
                </div>
            </form>
        </div>
    );
}

function EmployeeCombobox({
    buttonId,
    employees,
    value,
    disabled = false,
    onChange,
}: {
    buttonId?: string;
    employees: { id: string; name: string }[];
    value: string;
    disabled?: boolean;
    onChange: (id: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const handleOutsideClick = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", handleOutsideClick);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleOutsideClick);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [open]);

    const filtered = employees.filter(e => e.name.toLowerCase().includes(search.trim().toLowerCase()));
    const selected = employees.find(e => e.id === value);

    return (
        <div ref={containerRef} className="relative">
            <button
                id={buttonId}
                type="button"
                disabled={disabled}
                aria-expanded={open}
                onClick={() => !disabled && setOpen(prev => !prev)}
                className="form-input flex justify-between items-center text-[var(--text-primary)] disabled:opacity-50"
            >
                <span className={selected ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]"}>
                    {selected ? selected.name : "Pilih karyawan penerima"}
                </span>
                <ChevronsUpDown size={14} className="text-[var(--text-muted)]" />
            </button>
            {open && !disabled && (
                <div className="absolute z-20 w-full mt-1 bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-[var(--border)] flex items-center gap-2 bg-[var(--secondary)]">
                        <Search size={14} className="text-[var(--text-muted)]" />
                        <input
                            type="text"
                            placeholder="Cari nama karyawan..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    if (filtered.length === 1) {
                                        onChange(filtered[0].id);
                                        setOpen(false);
                                        setSearch("");
                                    }
                                }
                            }}
                            className="w-full text-sm bg-transparent text-[var(--text-primary)] focus:outline-none"
                            autoFocus
                        />
                    </div>
                    <div className="max-h-48 overflow-y-auto w-full flex flex-col">
                        {filtered.length === 0 ? (
                            <div className="p-3 text-xs text-center text-[var(--text-secondary)]">Karyawan tidak ditemukan.</div>
                        ) : (
                            filtered.map(emp => (
                                <button
                                    key={emp.id}
                                    type="button"
                                    onClick={() => { onChange(emp.id); setOpen(false); setSearch(""); }}
                                    className="w-full text-left px-3 py-2.5 text-sm text-[var(--text-primary)] hover:bg-[var(--secondary)] flex items-center justify-between border-b border-[var(--border)] last:border-0"
                                >
                                    {emp.name}
                                    {value === emp.id && <Check size={14} className="text-[var(--accent-foreground)]" />}
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
