"use client";

import { useEffect, useState, useCallback } from "react";
import { Plus, RefreshCw, Layers, Archive, Trash2, Edit2, X, Check, AlertCircle, Loader2 } from "lucide-react";
import { AssetCategory } from "@/lib/types/asset";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { formatCategoryBadgeName } from "@/features/ga/lib/assetLabels";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

export default function CategoriesPage() {
    const toast = useToast();
    const confirm = useConfirm();
    const [categories, setCategories] = useState<AssetCategory[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");

    // State tambah kategori
    const [name, setName] = useState("");
    const [prefix, setPrefix] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // State ubah inline
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState("");
    const [editPrefix, setEditPrefix] = useState("");
    const [savingEditId, setSavingEditId] = useState<string | null>(null);

    const fetchCategories = useCallback(async () => {
        try {
            setLoading(true);
            setLoadError("");
            const res = await fetch("/api/assets/categories");
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Daftar kategori aset belum dapat dimuat."));
            }
            const data = await res.json();
            setCategories(Array.isArray(data) ? data : []);
        } catch (err) {
            reportClientError("CategoriesPage", "Gagal mengambil data kategori", err);
            setLoadError(
                getFriendlyClientErrorMessage(
                    err,
                    "Daftar kategori aset gagal dimuat. Periksa koneksi lalu coba lagi."
                )
            );
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchCategories();
    }, [fetchCategories]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (saving) return;

        const trimmedName = name.trim();
        const normalizedPrefix = prefix.trim().toUpperCase();
        if (!trimmedName || !normalizedPrefix) {
            setError("Nama kategori dan kode awalan wajib diisi.");
            return;
        }

        setError(null);
        confirm({
            title: "Simpan kategori baru?",
            message: `Kategori "${trimmedName}" dengan kode awalan "${normalizedPrefix}" akan ditambahkan untuk penomoran aset (contoh: ${normalizedPrefix}-001).`,
            confirmLabel: "Simpan Kategori",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: async () => {
                setSaving(true);
                try {
                    const res = await fetch("/api/assets/categories", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ name: trimmedName, prefix: normalizedPrefix }),
                    });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Kategori belum berhasil disimpan."));
                    }

                    setName("");
                    setPrefix("");
                    await fetchCategories();
                    toast("Kategori berhasil ditambahkan.", "success");
                } catch (err: unknown) {
                    reportClientError("CategoriesPage", "Gagal menyimpan kategori", err);
                    setError(
                        getFriendlyClientErrorMessage(
                            err,
                            "Kategori belum tersimpan. Periksa koneksi atau data lalu coba lagi."
                        )
                    );
                } finally {
                    setSaving(false);
                }
            },
        });
    };

    const handleDelete = (cat: AssetCategory) => {
        const assetCount = cat._count?.assets ?? 0;
        const displayName = formatCategoryBadgeName(cat.name);
        if (assetCount > 0) {
            toast(
                `Kategori "${displayName}" masih terhubung dengan ${assetCount} aset. Pindahkan asetnya terlebih dahulu sebelum menghapus kategori.`,
                "warning"
            );
            return;
        }

        confirm({
            title: `Hapus kategori "${displayName}"?`,
            message: `Kategori "${displayName}" (${cat.prefix}) akan dihapus permanen dan tidak bisa dikembalikan.`,
            confirmLabel: "Hapus Kategori",
            cancelLabel: "Batal",
            variant: "danger",
            onConfirm: async () => {
                try {
                    const res = await fetch(`/api/assets/categories/${encodeURIComponent(cat.id)}`, { method: "DELETE" });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Kategori belum berhasil dihapus."));
                    }
                    await fetchCategories();
                    toast("Kategori berhasil dihapus.", "success");
                } catch (err: unknown) {
                    reportClientError("CategoriesPage", "Gagal menghapus kategori", err, { categoryId: cat.id });
                    toast(
                        getFriendlyClientErrorMessage(
                            err,
                            "Kategori belum terhapus. Periksa koneksi lalu coba lagi."
                        ),
                        "error"
                    );
                }
            },
        });
    };

    const startEdit = (cat: AssetCategory) => {
        setEditingId(cat.id);
        setEditName(cat.name);
        setEditPrefix(cat.prefix);
    };

    const cancelEdit = () => {
        setEditingId(null);
    };

    const handleSaveEdit = (cat: AssetCategory) => {
        if (savingEditId) return;
        const trimmedName = editName.trim();
        const normalizedPrefix = editPrefix.trim().toUpperCase();
        if (!trimmedName || !normalizedPrefix) {
            toast("Nama kategori dan kode awalan tidak boleh kosong.", "warning");
            return;
        }

        confirm({
            title: "Simpan perubahan kategori?",
            message: `Kategori "${formatCategoryBadgeName(cat.name)}" (${cat.prefix}) akan diperbarui menjadi "${trimmedName}" (${normalizedPrefix}).`,
            confirmLabel: "Simpan Perubahan",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: async () => {
                setSavingEditId(cat.id);
                try {
                    const res = await fetch(`/api/assets/categories/${encodeURIComponent(cat.id)}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ name: trimmedName, prefix: normalizedPrefix }),
                    });
                    if (!res.ok) {
                        throw new Error(await getResponseErrorMessage(res, "Perubahan kategori belum berhasil disimpan."));
                    }
                    setEditingId(null);
                    await fetchCategories();
                    toast("Kategori berhasil diperbarui.", "success");
                } catch (err: unknown) {
                    reportClientError("CategoriesPage", "Gagal memperbarui kategori", err, { categoryId: cat.id });
                    toast(
                        getFriendlyClientErrorMessage(
                            err,
                            "Perubahan kategori belum tersimpan. Periksa koneksi lalu coba lagi."
                        ),
                        "error"
                    );
                } finally {
                    setSavingEditId(null);
                }
            },
        });
    };

    const handleEditKeyDown = (e: React.KeyboardEvent, cat: AssetCategory) => {
        if (e.key === "Enter") {
            e.preventDefault();
            handleSaveEdit(cat);
        } else if (e.key === "Escape") {
            e.preventDefault();
            cancelEdit();
        }
    };

    return (
        <div className="max-w-5xl mx-auto flex flex-col gap-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Master Kategori Aset</h1>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                    Kelola jenis kategori aset dan kode awalan untuk penomoran otomatis.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
                {/* Formulir Tambah Kategori */}
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-5 shadow-sm md:col-span-1">
                    <div className="flex items-center gap-2 mb-4 text-[var(--text-primary)] font-semibold">
                        <Plus size={18} className="text-[var(--success)]" />
                        Tambah Kategori Baru
                    </div>

                    {error && (
                        <div
                            className="mb-4 p-3 bg-[var(--destructive-bg)] text-[var(--destructive-text)] rounded-lg text-sm border border-[var(--destructive-border)] flex items-start gap-2"
                            role="alert"
                        >
                            <AlertCircle size={16} className="shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                        <div>
                            <label htmlFor="category-name" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                                Nama Kategori
                            </label>
                            <input
                                id="category-name"
                                type="text"
                                value={name}
                                maxLength={191}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Contoh: Monitor, Tablet"
                                required
                                className="form-input transition-shadow"
                            />
                        </div>
                        <div>
                            <label htmlFor="category-prefix" className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                                Kode Awalan
                            </label>
                            <input
                                id="category-prefix"
                                type="text"
                                value={prefix}
                                onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                                placeholder="Contoh: MN, TB"
                                required
                                maxLength={5}
                                className="form-input uppercase font-mono transition-shadow"
                            />
                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                Maksimal 5 huruf atau angka kapital. Contoh hasil kode: {prefix || "MN"}-001
                            </p>
                        </div>

                        <button
                            type="submit"
                            disabled={saving}
                            className="w-full py-2.5 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50 mt-2"
                        >
                            {saving ? (
                                <span className="inline-flex items-center justify-center gap-2">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...
                                </span>
                            ) : (
                                "Simpan Kategori"
                            )}
                        </button>
                    </form>
                </div>

                {/* Daftar Kategori */}
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl overflow-hidden shadow-sm md:col-span-2">
                    <div className="px-5 py-4 border-b border-[var(--border)] flex justify-between items-center bg-[var(--secondary)]">
                        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                            <Layers size={18} className="text-[var(--info)]" />
                            Daftar Kategori ({categories.length})
                        </div>
                        <button
                            type="button"
                            onClick={() => void fetchCategories()}
                            className="p-1.5 hover:bg-[var(--muted)] rounded-lg text-[var(--text-secondary)] transition-colors"
                            title="Muat ulang daftar kategori"
                            aria-label="Muat ulang daftar kategori"
                        >
                            <RefreshCw size={16} className={loading && categories.length > 0 ? "animate-spin" : ""} />
                        </button>
                    </div>

                    {loadError && categories.length > 0 && (
                        <div
                            role="alert"
                            className="px-5 py-3 bg-[var(--destructive-bg)] border-b border-[var(--destructive-border)] text-xs text-[var(--destructive-text)] flex items-center justify-between gap-2"
                        >
                            <span>{loadError}</span>
                            <button
                                type="button"
                                onClick={() => void fetchCategories()}
                                className="px-2.5 py-1 rounded bg-[var(--card)] border border-[var(--destructive-border)] font-semibold shrink-0"
                            >
                                Coba Lagi
                            </button>
                        </div>
                    )}

                    <Table className="whitespace-nowrap">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kategori</TableHead>
                                <TableHead>Kode Awalan</TableHead>
                                <TableHead className="text-center">Total Aset</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading && categories.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="px-5 py-10 text-center text-[var(--text-muted)]">
                                        Memuat daftar kategori...
                                    </TableCell>
                                </TableRow>
                            ) : loadError && categories.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="px-5 py-10 text-center text-[var(--destructive-text)]">
                                        <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-70" />
                                        <p className="font-semibold mb-3">{loadError}</p>
                                        <button
                                            type="button"
                                            onClick={() => void fetchCategories()}
                                            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--secondary)]"
                                        >
                                            Coba Lagi
                                        </button>
                                    </TableCell>
                                </TableRow>
                            ) : categories.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="px-5 py-10 text-center text-[var(--text-muted)]">
                                        Belum ada kategori aset. Tambahkan kategori pertama melalui formulir tambah kategori.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                categories.map((cat) => {
                                    const assetCount = cat._count?.assets ?? 0;
                                    const displayName = formatCategoryBadgeName(cat.name);
                                    return (
                                        <TableRow key={cat.id} className="hover:bg-[var(--secondary)] transition-colors">
                                            <TableCell className="font-medium text-[var(--text-primary)]">
                                                <div className="flex items-center gap-2">
                                                    <Archive size={14} className="text-[var(--text-muted)] shrink-0" />
                                                    {editingId === cat.id ? (
                                                        <input
                                                            type="text"
                                                            value={editName}
                                                            maxLength={191}
                                                            onChange={e => setEditName(e.target.value)}
                                                            onKeyDown={e => handleEditKeyDown(e, cat)}
                                                            aria-label="Ubah nama kategori"
                                                            className="px-2.5 py-1 bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-lg focus:ring-2 focus:outline-none focus:ring-[var(--ring)] text-sm w-36"
                                                        />
                                                    ) : (
                                                        <span>{displayName}</span>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                {editingId === cat.id ? (
                                                    <input
                                                        type="text"
                                                        value={editPrefix}
                                                        maxLength={5}
                                                        onChange={e => setEditPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                                                        onKeyDown={e => handleEditKeyDown(e, cat)}
                                                        aria-label="Ubah kode awalan kategori"
                                                        className="px-2.5 py-1 bg-[var(--card)] text-[var(--text-primary)] border border-[var(--border)] rounded-lg focus:ring-2 focus:outline-none focus:ring-[var(--ring)] text-sm font-mono w-20 uppercase"
                                                    />
                                                ) : (
                                                    <span className="font-mono text-xs font-semibold text-[var(--category-1)] bg-[var(--category-1-bg)] px-2 rounded py-0.5">
                                                        {cat.prefix}
                                                    </span>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-[var(--text-secondary)] text-center">
                                                <span className="bg-[var(--secondary)] text-[var(--text-secondary)] font-semibold px-2.5 py-0.5 rounded-full text-xs">
                                                    {assetCount.toLocaleString("id-ID")} Aset
                                                </span>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                {editingId === cat.id ? (
                                                    <div className="flex justify-end gap-2">
                                                        <button
                                                            type="button"
                                                            disabled={savingEditId === cat.id}
                                                            onClick={cancelEdit}
                                                            title="Batal ubah (Esc)"
                                                            aria-label="Batal ubah kategori"
                                                            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--secondary)] rounded-lg transition-colors disabled:opacity-50"
                                                        >
                                                            <X size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={savingEditId === cat.id}
                                                            onClick={() => handleSaveEdit(cat)}
                                                            title="Simpan perubahan (Enter)"
                                                            aria-label="Simpan perubahan kategori"
                                                            className="p-1.5 text-[var(--success)] hover:bg-[var(--success-bg)] rounded-lg transition-colors disabled:opacity-50"
                                                        >
                                                            {savingEditId === cat.id ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="flex justify-end gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => startEdit(cat)}
                                                            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--info)] hover:bg-[var(--info-bg)] rounded-lg transition-colors"
                                                            title="Ubah kategori"
                                                            aria-label={`Ubah kategori ${displayName}`}
                                                        >
                                                            <Edit2 size={16} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDelete(cat)}
                                                            aria-disabled={assetCount > 0}
                                                            className={`p-1.5 rounded-lg transition-colors ${
                                                                assetCount > 0
                                                                    ? "text-[var(--text-muted)] opacity-40 hover:opacity-70"
                                                                    : "text-[var(--text-muted)] hover:text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)]"
                                                            }`}
                                                            title={
                                                                assetCount > 0
                                                                    ? `Tidak dapat dihapus karena masih terhubung dengan ${assetCount} aset`
                                                                    : "Hapus kategori"
                                                            }
                                                            aria-label={`Hapus kategori ${displayName}`}
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>
                </div>
            </div>
        </div>
    );
}
