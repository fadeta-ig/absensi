"use client";

import { useMemo, useRef, useState } from "react";
import { Loader2, Pencil, Plus, Search, Trash2, Wallet } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import StatusBadge from "@/components/ui/StatusBadge";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import EmptyState from "@/components/ui/EmptyState";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    formatRupiahSpt,
    type SptAllowanceTierDto,
    type SptBootstrapDto,
} from "@/lib/services/spt/types";

interface SptTiersTabProps {
    bootstrap: SptBootstrapDto;
    onRefreshBootstrap: () => Promise<void>;
}

export default function SptTiersTab({ bootstrap, onRefreshBootstrap }: SptTiersTabProps) {
    const toast = useToast();
    const confirm = useConfirm();

    const [sheetOpen, setSheetOpen] = useState(false);
    const [editing, setEditing] = useState<SptAllowanceTierDto | null>(null);
    const [name, setName] = useState("");
    const [shortLabel, setShortLabel] = useState("");
    const [incentiveAmount, setIncentiveAmount] = useState(0);
    const [mealBreakfast, setMealBreakfast] = useState(0);
    const [mealLunch, setMealLunch] = useState(0);
    const [mealDinner, setMealDinner] = useState(0);
    const [sortOrder, setSortOrder] = useState(0);
    const [isActive, setIsActive] = useState(true);
    const [selectedPositionIds, setSelectedPositionIds] = useState<string[]>([]);
    const [posQuery, setPosQuery] = useState("");
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);

    const openCreate = () => {
        setEditing(null);
        setName("");
        setShortLabel("");
        setIncentiveAmount(100_000);
        setMealBreakfast(35_000);
        setMealLunch(35_000);
        setMealDinner(35_000);
        setSortOrder(bootstrap.tiers.length + 1);
        setIsActive(true);
        setSelectedPositionIds([]);
        setPosQuery("");
        setSheetOpen(true);
    };

    const openEdit = (tier: SptAllowanceTierDto) => {
        setEditing(tier);
        setName(tier.name);
        setShortLabel(tier.shortLabel);
        setIncentiveAmount(tier.incentiveAmount);
        setMealBreakfast(tier.mealBreakfast);
        setMealLunch(tier.mealLunch);
        setMealDinner(tier.mealDinner);
        setSortOrder(tier.sortOrder);
        setIsActive(tier.isActive);
        setSelectedPositionIds([...tier.positionIds]);
        setPosQuery("");
        setSheetOpen(true);
    };

    const filteredPositions = useMemo(() => {
        const q = posQuery.trim().toLowerCase();
        return bootstrap.positions.filter((p) => !q || p.name.toLowerCase().includes(q));
    }, [bootstrap.positions, posQuery]);

    const tierNameById = useMemo(
        () => new Map(bootstrap.tiers.map((t) => [t.id, t.name])),
        [bootstrap.tiers]
    );
    const selectedPositionSet = useMemo(
        () => new Set(selectedPositionIds),
        [selectedPositionIds]
    );

    const togglePosition = (posId: string) => {
        setSelectedPositionIds((prev) =>
            prev.includes(posId) ? prev.filter((id) => id !== posId) : [...prev, posId]
        );
    };

    const handleSave = async () => {
        if (savingRef.current) return;
        if (!name.trim() || !shortLabel.trim()) {
            toast("Isi nama golongan dan label jabatan di lampiran terlebih dahulu.", "warning");
            return;
        }
        savingRef.current = true;
        setSaving(true);
        try {
            const url = editing ? `/api/surat-tugas/tiers/${editing.id}` : "/api/surat-tugas/tiers";
            const method = editing ? "PATCH" : "POST";
            const res = await fetch(url, {
                method,
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: name.trim(),
                    shortLabel: shortLabel.trim(),
                    incentiveAmount,
                    mealBreakfast,
                    mealLunch,
                    mealDinner,
                    sortOrder,
                    isActive,
                    positionIds: selectedPositionIds,
                }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan golongan tarif."));
            toast(editing ? "Golongan tarif diperbarui." : "Golongan tarif baru ditambahkan.", "success");
            setSheetOpen(false);
            await onRefreshBootstrap();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyimpan golongan tarif.";
            toast(msg, "error");
            reportClientError("SptTiersTab", msg, err);
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };

    const handleDelete = (tier: SptAllowanceTierDto) => {
        confirm({
            title: `Hapus golongan "${tier.name}"?`,
            message: "Surat tugas yang sudah dibuat tidak berubah karena nominal sudah tersimpan di masing-masing surat.",
            confirmLabel: "Hapus Golongan",
            variant: "danger",
            onConfirm: async () => {
                try {
                    const res = await fetch(`/api/surat-tugas/tiers/${tier.id}`, {
                        method: "DELETE",
                        credentials: "same-origin",
                    });
                    if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menghapus golongan tarif."));
                    toast("Golongan tarif berhasil dihapus.", "success");
                    await onRefreshBootstrap();
                } catch (err) {
                    const msg = err instanceof Error ? err.message : "Gagal menghapus golongan tarif.";
                    toast(msg, "error");
                    reportClientError("SptTiersTab", msg, err);
                }
            },
        });
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">Daftar Tarif Perjalanan Dinas</h2>
                    <p className="text-xs text-[var(--text-muted)]">
                        Hubungkan jabatan ke golongan tarif agar insentif dan uang makan terisi otomatis saat membuat surat tugas.
                    </p>
                </div>
                <button type="button" onClick={openCreate} className="btn btn-primary btn-sm">
                    <Plus className="w-4 h-4" /> Tambah Golongan
                </button>
            </div>

            {bootstrap.tiers.length === 0 ? (
                <EmptyState
                    icon={Wallet}
                    title="Belum ada golongan tarif"
                    description="Tambahkan golongan tarif dinas agar biaya harian terisi otomatis saat membuat Surat Perintah Tugas."
                    action={
                        <button type="button" onClick={openCreate} className="btn btn-primary btn-sm">
                            Tambah Golongan
                        </button>
                    }
                />
            ) : (
                <div className="card overflow-hidden border border-[var(--border)]">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Golongan Tarif</TableHead>
                                <TableHead className="text-right">Insentif</TableHead>
                                <TableHead className="text-right">Makan (P/S/M)</TableHead>
                                <TableHead className="text-right">Total / Hari</TableHead>
                                <TableHead>Jabatan</TableHead>
                                <TableHead className="text-center">Status</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody className="divide-y divide-[var(--border)]">
                            {bootstrap.tiers.map((tier) => (
                                <TableRow key={tier.id}>
                                    <TableCell>
                                        <p className="font-semibold text-xs text-[var(--text-primary)]">{tier.name}</p>
                                        <p className="text-[11px] text-[var(--text-muted)]">Di lampiran: {tier.shortLabel}</p>
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs">
                                        {formatRupiahSpt(tier.incentiveAmount)}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs text-[var(--text-secondary)]">
                                        {formatRupiahSpt(tier.mealBreakfast)} / {formatRupiahSpt(tier.mealLunch)} / {formatRupiahSpt(tier.mealDinner)}
                                    </TableCell>
                                    <TableCell className="text-right font-mono text-xs font-bold text-[var(--primary)]">
                                        {formatRupiahSpt(tier.dailyTotal)}
                                    </TableCell>
                                    <TableCell>
                                        {tier.positions.length === 0 ? (
                                            <span className="text-[11px] text-[var(--text-muted)] italic">Belum dipetakan</span>
                                        ) : (
                                            <div className="flex flex-wrap gap-1 max-w-xs">
                                                {tier.positions.slice(0, 4).map((p) => (
                                                    <span
                                                        key={p.id}
                                                        className="px-2 py-0.5 rounded-full text-[10px] bg-[var(--secondary)] text-[var(--text-secondary)] border border-[var(--border)]"
                                                    >
                                                        {p.name}
                                                    </span>
                                                ))}
                                                {tier.positions.length > 4 && (
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-[var(--primary)]">
                                                        +{tier.positions.length - 4} jabatan
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </TableCell>
                                    <TableCell className="text-center">
                                        <StatusBadge tone={tier.isActive ? "success" : "neutral"}>
                                            {tier.isActive ? "Aktif" : "Nonaktif"}
                                        </StatusBadge>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="inline-flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => openEdit(tier)}
                                                className="btn btn-secondary btn-sm !py-1 !px-2 text-xs"
                                                title="Ubah golongan tarif"
                                                aria-label={`Ubah golongan ${tier.name}`}
                                            >
                                                <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(tier)}
                                                className="btn btn-secondary btn-sm !py-1 !px-2 text-xs text-[var(--destructive-text)]"
                                                title="Hapus golongan tarif"
                                                aria-label={`Hapus golongan ${tier.name}`}
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}

            <ResponsiveSheet
                isOpen={sheetOpen}
                onClose={() => setSheetOpen(false)}
                title={editing ? `Ubah Golongan: ${editing.name}` : "Tambah Golongan Tarif"}
                description="Atur nominal harian dan pilih jabatan yang menggunakan golongan tarif ini."
                size="xl"
                disableClose={saving}
                closeOnBackdrop={false}
                footer={
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold text-[var(--text-secondary)]">
                            Total harian:{" "}
                            <span className="font-mono font-bold text-[var(--primary)]">
                                {formatRupiahSpt(incentiveAmount + mealBreakfast + mealLunch + mealDinner)}
                            </span>
                        </p>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setSheetOpen(false)}
                                className="btn btn-secondary btn-sm"
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleSave()}
                                className="btn btn-primary btn-sm"
                            >
                                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                Simpan Golongan
                            </button>
                        </div>
                    </div>
                }
            >
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="form-label" htmlFor="tier-name">Nama Golongan *</label>
                            <input
                                id="tier-name"
                                className="form-input text-xs"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Contoh: Supervisor"
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="tier-short">Label Jabatan di Lampiran *</label>
                            <input
                                id="tier-short"
                                className="form-input text-xs"
                                value={shortLabel}
                                onChange={(e) => setShortLabel(e.target.value)}
                                placeholder="Contoh: Supervisor"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                            <label className="form-label" htmlFor="tier-inc">Insentif (Rp)</label>
                            <input
                                id="tier-inc"
                                type="number"
                                min={0}
                                step={5000}
                                className="form-input text-xs font-mono"
                                value={incentiveAmount}
                                onChange={(e) => setIncentiveAmount(Math.max(0, Number(e.target.value) || 0))}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="tier-b">Makan Pagi (Rp)</label>
                            <input
                                id="tier-b"
                                type="number"
                                min={0}
                                step={5000}
                                className="form-input text-xs font-mono"
                                value={mealBreakfast}
                                onChange={(e) => setMealBreakfast(Math.max(0, Number(e.target.value) || 0))}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="tier-l">Makan Siang (Rp)</label>
                            <input
                                id="tier-l"
                                type="number"
                                min={0}
                                step={5000}
                                className="form-input text-xs font-mono"
                                value={mealLunch}
                                onChange={(e) => setMealLunch(Math.max(0, Number(e.target.value) || 0))}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="tier-d">Makan Malam (Rp)</label>
                            <input
                                id="tier-d"
                                type="number"
                                min={0}
                                step={5000}
                                className="form-input text-xs font-mono"
                                value={mealDinner}
                                onChange={(e) => setMealDinner(Math.max(0, Number(e.target.value) || 0))}
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                        <div>
                            <label className="form-label" htmlFor="tier-order">Urutan Tampil</label>
                            <input
                                id="tier-order"
                                type="number"
                                min={0}
                                className="form-input text-xs w-24"
                                value={sortOrder}
                                onChange={(e) => setSortOrder(Math.max(0, Number(e.target.value) || 0))}
                            />
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer mt-4">
                            <input
                                type="checkbox"
                                checked={isActive}
                                onChange={(e) => setIsActive(e.target.checked)}
                            />
                            Golongan aktif
                        </label>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                        <div className="flex items-center justify-between gap-2">
                            <span className="form-label !mb-0">
                                Jabatan yang Menggunakan Tarif Ini ({selectedPositionIds.length} dipilih)
                            </span>
                        </div>
                        <div className="relative">
                            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                            <input
                                className="form-input pl-8 text-xs"
                                value={posQuery}
                                onChange={(e) => setPosQuery(e.target.value)}
                                placeholder="Cari jabatan..."
                            />
                        </div>
                        <div className="max-h-52 overflow-y-auto rounded-lg border border-[var(--border)] p-2 space-y-1">
                            {filteredPositions.map((pos) => {
                                const checked = selectedPositionSet.has(pos.id);
                                const otherTierName =
                                    pos.mappedTierId && pos.mappedTierId !== editing?.id
                                        ? tierNameById.get(pos.mappedTierId)
                                        : null;
                                return (
                                    <label
                                        key={pos.id}
                                        className="flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded hover:bg-[var(--secondary)] cursor-pointer"
                                    >
                                        <span className="flex items-center gap-2 min-w-0">
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => togglePosition(pos.id)}
                                            />
                                            <span className="text-[var(--text-primary)] truncate">{pos.name}</span>
                                        </span>
                                        {otherTierName && !checked && (
                                            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                                                Saat ini: {otherTierName}
                                            </span>
                                        )}
                                    </label>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </ResponsiveSheet>
        </div>
    );
}
