"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, ShieldCheck, Trash2, UserCheck } from "lucide-react";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { stripGelar } from "@/lib/utils/formatters";
import type { CapaEmployeeRoleInfo, CapaSettingsDto } from "@/lib/services/capa/types";

interface EmployeeOption {
    employeeId: string;
    name: string;
    department: string;
    position: string;
}

async function searchCapaCandidates(query: string, signal: AbortSignal): Promise<EmployeeOption[]> {
    const params = new URLSearchParams({ q: query, limit: "8" });
    const res = await fetch(`/api/capa/settings?${params.toString()}`, {
        credentials: "same-origin",
        signal,
    });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.data) ? (json.data as EmployeeOption[]) : [];
}

function RoleRosterSection({
    title,
    description,
    items,
    maxCount,
    busy,
    onAdd,
    onRemove,
}: {
    title: string;
    description: string;
    items: CapaEmployeeRoleInfo[];
    maxCount: number;
    busy: boolean;
    onAdd: (employeeId: string) => Promise<void>;
    onRemove: (employeeId: string) => Promise<void>;
}) {
    const [query, setQuery] = useState("");
    const fetcher = useCallback((q: string, signal: AbortSignal) => searchCapaCandidates(q, signal), []);
    const { results, searching } = useDebouncedSearch<EmployeeOption>(query, fetcher, 300, 2);
    const existingIds = new Set(items.map((i) => i.employeeId));

    return (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
            <div>
                <h4 className="text-sm font-bold text-[var(--text-primary)]">{title}</h4>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>
            </div>

            {items.length === 0 ? (
                <p className="text-xs text-[var(--warning)] bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-lg px-3 py-2">
                    Belum ada karyawan yang ditunjuk ({items.length}/{maxCount}).
                </p>
            ) : (
                <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                    {items.map((item) => (
                        <li key={item.employeeId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div className="min-w-0">
                                <p className="font-semibold text-[var(--text-primary)] truncate">
                                    {item.name ? stripGelar(item.name) : item.employeeId}{" "}
                                    <span className="font-mono text-[var(--text-muted)]">({item.employeeId})</span>
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)] truncate">
                                    {item.department} · {item.position}
                                    {!item.isActive && " · Nonaktif"}
                                </p>
                            </div>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onRemove(item.employeeId)}
                                className="btn btn-secondary btn-sm min-h-8 text-[var(--destructive-text)]"
                                aria-label={`Hapus ${item.employeeId}`}
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            <div className="space-y-2">
                <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    disabled={busy || items.length >= maxCount}
                    placeholder={
                        items.length >= maxCount
                            ? `Batas maksimal ${maxCount} orang tercapai`
                            : "Cari nama atau NIP karyawan..."
                    }
                    className="form-input text-xs"
                />
                {searching && (
                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Mencari karyawan...
                    </p>
                )}
                {results.length > 0 && (
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] divide-y divide-[var(--border)] max-h-48 overflow-y-auto">
                        {results.map((opt) => {
                            const already = existingIds.has(opt.employeeId);
                            return (
                                <div key={opt.employeeId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                                    <div className="min-w-0">
                                        <p className="font-medium text-[var(--text-primary)] truncate">
                                            {stripGelar(opt.name)} ({opt.employeeId})
                                        </p>
                                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                                            {opt.department} · {opt.position}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={busy || already}
                                        onClick={() => {
                                            void onAdd(opt.employeeId).then(() => setQuery(""));
                                        }}
                                        className="btn btn-primary btn-sm min-h-8 shrink-0"
                                    >
                                        <Plus className="w-3.5 h-3.5" /> {already ? "Terdaftar" : "Tambah"}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

/** Kartu pengaturan daftar Tim QA/APJ & Kepala Bagian Quality. */
export default function CapaSettingsCard({ hideHeader = false }: { hideHeader?: boolean } = {}) {
    const toast = useToast();
    const [settings, setSettings] = useState<CapaSettingsDto>({ qaOfficers: [], qualityHeads: [] });
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);

    const loadSettings = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch("/api/capa/settings", { credentials: "same-origin" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat pengaturan CAPA."));
            const json = await res.json();
            setSettings(json.data as CapaSettingsDto);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal memuat pengaturan CAPA.";
            toast(msg, "error");
            reportClientError("CapaSettingsCard", msg, err);
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        void loadSettings();
    }, [loadSettings]);

    async function patchRoster(patch: {
        qaOfficerEmployeeIds?: string[];
        qualityHeadEmployeeIds?: string[];
    }, successMessage: string) {
        setBusy(true);
        try {
            const res = await fetch("/api/capa/settings", {
                method: "PATCH",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(patch),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan pengaturan CAPA."));
            const json = await res.json();
            setSettings(json.data as CapaSettingsDto);
            toast(successMessage, "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyimpan pengaturan CAPA.";
            toast(msg, "error");
            reportClientError("CapaSettingsCard", msg, err);
        } finally {
            setBusy(false);
        }
    }

    if (loading) {
        return (
            <div className="emp-surface p-6 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" /> Memuat pengaturan peran CAPA Internal...
            </div>
        );
    }

    const qaIds = settings.qaOfficers.map((i) => i.employeeId);
    const qhIds = settings.qualityHeads.map((i) => i.employeeId);

    return (
        <div className="space-y-4">
            {!hideHeader && (
                <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-[var(--primary)] shrink-0 mt-0.5" />
                    <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                            Pengaturan Peran CAPA Internal
                        </h3>
                        <p className="text-xs text-[var(--text-muted)]">
                            Tentukan karyawan yang bertugas sebagai <strong>Tim QA / APJ</strong> (memeriksa pengajuan dan menerbitkan nomor CAPA) serta{" "}
                            <strong>Kepala Bagian Quality</strong> (mengesahkan dan menutup dokumen).
                        </p>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <RoleRosterSection
                    title="Tim QA / APJ"
                    description="Memeriksa kesesuaian temuan, menerbitkan nomor CAPA, memantau semua dokumen, dan menerbitkan CAPA ulang bila melewati 30 hari kerja."
                    items={settings.qaOfficers}
                    maxCount={20}
                    busy={busy}
                    onAdd={async (empId) => {
                        await patchRoster(
                            { qaOfficerEmployeeIds: [...qaIds, empId] },
                            "Anggota Tim QA/APJ berhasil ditambahkan."
                        );
                    }}
                    onRemove={async (empId) => {
                        await patchRoster(
                            { qaOfficerEmployeeIds: qaIds.filter((id) => id !== empId) },
                            "Anggota Tim QA/APJ dihapus."
                        );
                    }}
                />

                <RoleRosterSection
                    title="Kepala Bagian Quality"
                    description="Memberikan tanda tangan digital pengesahan akhir dan menutup dokumen CAPA setelah seluruh temuan disetujui Auditor."
                    items={settings.qualityHeads}
                    maxCount={10}
                    busy={busy}
                    onAdd={async (empId) => {
                        await patchRoster(
                            { qualityHeadEmployeeIds: [...qhIds, empId] },
                            "Kepala Bagian Quality berhasil ditambahkan."
                        );
                    }}
                    onRemove={async (empId) => {
                        await patchRoster(
                            { qualityHeadEmployeeIds: qhIds.filter((id) => id !== empId) },
                            "Kepala Bagian Quality dihapus."
                        );
                    }}
                />
            </div>

            <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" />
                Hanya karyawan internal aktif yang dapat ditambahkan. Perubahan langsung berlaku setelah disimpan.
            </p>
        </div>
    );
}
