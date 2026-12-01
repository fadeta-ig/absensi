"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, UploadCloud, FileSpreadsheet, CheckCircle, AlertCircle, Trash2, Send } from "lucide-react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { generateBulkImportTemplate } from "@/lib/utils/excelTemplateGenerator";
import { getFriendlyClientErrorMessage, getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { KondisiBadge } from "@/features/ga/components/badges/AssetBadges";
import { useConfirm } from "@/components/ConfirmModal";
import { useToast } from "@/components/Toast";

type ParsedRow = {
    [key: string]: string;
};

type BulkPayload = {
    categoryPrefix: string;
    name: string;
    kondisi: string;
    manufacturer: string;
    modelName: string;
    serialNumber: string;
    keterangan: string;
};

export default function BulkImportPage() {
    const router = useRouter();
    const confirm = useConfirm();
    const toast = useToast();
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [file, setFile] = useState<File | null>(null);
    const [parsedData, setParsedData] = useState<BulkPayload[]>([]);
    const [errors, setErrors] = useState<string[]>([]);

    const [isParsing, setIsParsing] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [successCount, setSuccessCount] = useState<number | null>(null);

    const [validPrefixes, setValidPrefixes] = useState<Set<string>>(new Set());
    const [categoryList, setCategoryList] = useState<{ prefix: string; name: string }[]>([]);
    const [categoryLoadError, setCategoryLoadError] = useState("");

    useEffect(() => {
        const loadCategories = async () => {
            try {
                const res = await fetch("/api/assets/categories");
                if (!res.ok) {
                    throw new Error(await getResponseErrorMessage(res, "Daftar kategori belum dapat dimuat."));
                }

                const data = (await res.json()) as { prefix: string; name: string }[];
                setCategoryList(data);
                setValidPrefixes(new Set(data.map(c => c.prefix.toUpperCase())));
                setCategoryLoadError("");
            } catch (err) {
                reportClientError("GaAssetImportPage", "Gagal memuat kategori impor aset", err);
                setCategoryList([]);
                setValidPrefixes(new Set());
                setCategoryLoadError(
                    getFriendlyClientErrorMessage(
                        err,
                        "Daftar kategori belum dapat dimuat. Muat ulang halaman sebelum mengunduh templat."
                    )
                );
            }
        };

        void loadCategories();
    }, []);

    const downloadTemplate = async () => {
        if (categoryLoadError) {
            setErrors([`${categoryLoadError} Muat ulang halaman lalu coba lagi.`]);
            return;
        }
        await generateBulkImportTemplate(categoryList);
        toast("Templat Excel berhasil diunduh.", "success");
    };

    const processFile = (f: File) => {
        const lower = f.name.toLowerCase();
        if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
            processXLSX(f);
        } else {
            processCSV(f);
        }
    };

    const processXLSX = (targetFile: File) => {
        setIsParsing(true);
        setErrors([]);
        setParsedData([]);

        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target!.result as ArrayBuffer);
                const wb = XLSX.read(data, { type: "array" });
                const wsName = wb.SheetNames[0];
                const ws = wb.Sheets[wsName];
                const rawRows = XLSX.utils.sheet_to_json<ParsedRow>(ws, { defval: "" });
                validateAndSetRows(rawRows, targetFile);
            } catch (err) {
                reportClientError("GaAssetImportPage", "Gagal membaca berkas Excel impor aset", err, { fileName: targetFile.name });
                setErrors(["Berkas Excel gagal dibaca. Pastikan berkas tidak rusak dan memakai templat resmi."]);
                setIsParsing(false);
            }
        };
        reader.readAsArrayBuffer(targetFile);
    };

    const processCSV = (targetFile: File) => {
        setIsParsing(true);
        setErrors([]);
        setParsedData([]);

        Papa.parse(targetFile, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                validateAndSetRows(results.data as ParsedRow[], targetFile);
            },
            error: () => {
                setErrors(["Berkas CSV gagal dibaca. Periksa format pemisah kolom lalu coba unggah lagi."]);
                setIsParsing(false);
            },
        });
    };

    const validateAndSetRows = (rows: ParsedRow[], f: File) => {
        const currentErrors: string[] = [];
        const payloads: BulkPayload[] = [];

        const firstRow = rows[0] || {};
        const keys = Object.keys(firstRow);
        const prefixKey =
            keys.find(k => k.toLowerCase().includes("prefix") || k.toLowerCase().includes("awalan")) || "Kode Awalan Kategori";
        const nameKey = keys.find(k => k.toLowerCase().includes("nama")) || "Nama Aset";
        const kondisiKey = keys.find(k => k.toLowerCase().includes("kondisi")) || "Kondisi";
        const mfgKey =
            keys.find(k => k.toLowerCase().includes("merek") || k.toLowerCase().includes("manufak") || k.toLowerCase().includes("brand")) ||
            "Merek";
        const modelKey = keys.find(k => k.toLowerCase().includes("model")) || "Model Spesifik";
        const snKey =
            keys.find(k => k.toLowerCase().includes("serial") || k.toLowerCase().includes("nomor seri") || k.toLowerCase().includes("s/n")) ||
            "Nomor Seri (S/N)";
        const noteKey = keys.find(k => k.toLowerCase().includes("keterangan") || k.toLowerCase().includes("catatan")) || "Keterangan";

        rows.forEach((row, index) => {
            const rowNum = index + 2;
            const prefix = String(row[prefixKey] || "").trim().toUpperCase();
            const name = String(row[nameKey] || "").trim();
            const kondisiRaw = String(row[kondisiKey] || "").trim().toUpperCase();

            if (!prefix && !name) return;

            if (!prefix) {
                currentErrors.push(`Baris ${rowNum}: Kode awalan kategori masih kosong.`);
            } else if (validPrefixes.size === 0) {
                currentErrors.push("Daftar kategori belum termuat. Muat ulang halaman lalu unggah lagi.");
            } else if (!validPrefixes.has(prefix)) {
                currentErrors.push(`Baris ${rowNum}: Kode awalan "${prefix}" tidak terdaftar. Lihat lembar Panduan & Referensi pada templat.`);
            }

            if (!name) {
                currentErrors.push(`Baris ${rowNum}: Nama aset masih kosong.`);
            }

            let kondisi = "BAIK";
            if (kondisiRaw.includes("KURANG")) kondisi = "KURANG_BAIK";
            if (kondisiRaw.includes("RUSAK")) kondisi = "RUSAK";

            payloads.push({
                categoryPrefix: prefix,
                name,
                kondisi,
                manufacturer: String(row[mfgKey] || "").trim(),
                modelName: String(row[modelKey] || "").trim(),
                serialNumber: String(row[snKey] || "").trim(),
                keterangan: String(row[noteKey] || "").trim(),
            });
        });

        if (payloads.length === 0 && currentErrors.length === 0) {
            currentErrors.push("Berkas belum berisi data aset. Isi minimal satu baris lalu unggah kembali.");
        }

        if (payloads.length > 300) {
            currentErrors.push("Jumlah baris melebihi batas 300 aset per satu kali impor. Bagi berkas menjadi beberapa bagian.");
        }

        setErrors(currentErrors);
        if (currentErrors.length === 0) setParsedData(payloads);
        setFile(f);
        setIsParsing(false);
    };

    const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        const lower = f?.name.toLowerCase() ?? "";
        const isValid = Boolean(f && (lower.endsWith(".csv") || lower.endsWith(".xlsx") || lower.endsWith(".xls")));
        if (isValid && f) {
            processFile(f);
        } else {
            setErrors(["Format berkas tidak didukung. Gunakan berkas Excel (.xlsx) atau CSV (.csv)."]);
        }
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (f) processFile(f);
    };

    const clearAll = () => {
        setFile(null);
        setParsedData([]);
        setErrors([]);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const confirmClearFile = () => {
        confirm({
            title: "Ganti berkas impor?",
            message: `${parsedData.length} baris pratinjau dari berkas "${file?.name || "-"}" akan dibersihkan.`,
            confirmLabel: "Ganti Berkas",
            cancelLabel: "Batal",
            variant: "warning",
            onConfirm: clearAll,
        });
    };

    const executeSubmit = async () => {
        if (parsedData.length === 0) return;
        setIsSubmitting(true);
        setErrors([]);

        try {
            const res = await fetch("/api/assets/bulk", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(parsedData),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Impor massal belum berhasil diproses."));
            }

            const data = await res.json();
            setSuccessCount(data.count);
            toast(`${data.count} aset berhasil diimpor ke Stok GA.`, "success");
        } catch (err: unknown) {
            reportClientError("GaAssetImportPage", "Gagal menjalankan impor massal aset", err, { rowCount: parsedData.length });
            setErrors([
                getFriendlyClientErrorMessage(
                    err,
                    "Impor aset belum berhasil. Periksa koneksi lalu coba unggah ulang berkas."
                ),
            ]);
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSubmit = () => {
        if (parsedData.length === 0 || isSubmitting) return;
        confirm({
            title: `Impor ${parsedData.length} aset ke Stok GA?`,
            message: `Sebanyak ${parsedData.length} aset dari berkas "${file?.name || "-"}" akan didaftarkan otomatis dengan kode baru dan status Tersedia di Stok GA.`,
            confirmLabel: "Impor Sekarang",
            cancelLabel: "Batal",
            variant: "info",
            onConfirm: executeSubmit,
        });
    };

    if (successCount !== null) {
        return (
            <div className="max-w-3xl mx-auto flex flex-col items-center justify-center min-h-[65vh] animate-in zoom-in-95 duration-300">
                <div className="w-20 h-20 bg-[var(--success-bg)] border-4 border-[var(--success-border)] rounded-full flex items-center justify-center mb-6">
                    <CheckCircle className="text-[var(--success)]" size={40} />
                </div>
                <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight text-center">Impor Massal Berhasil</h1>
                <p className="text-[var(--text-secondary)] mt-2 text-center text-base">
                    {successCount} aset baru sudah ditambahkan ke Stok GA dengan status Tersedia.
                </p>
                <div className="mt-8 flex gap-3">
                    <button
                        type="button"
                        onClick={() => router.push("/ga/assets")}
                        className="px-6 py-2.5 bg-[var(--primary)] text-white font-semibold rounded-xl shadow-sm hover:bg-[var(--primary-light)] transition-colors"
                    >
                        Lihat Daftar Aset
                    </button>
                    <button
                        type="button"
                        onClick={() => { setSuccessCount(null); clearAll(); }}
                        className="px-6 py-2.5 bg-[var(--card)] text-[var(--text-secondary)] font-semibold border border-[var(--border)] rounded-xl hover:bg-[var(--secondary)] transition-colors"
                    >
                        Impor Lagi
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-5xl mx-auto flex flex-col gap-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-4">
                    <button
                        type="button"
                        onClick={() => router.back()}
                        aria-label="Kembali ke halaman sebelumnya"
                        className="p-2 border border-[var(--border)] bg-[var(--card)] text-[var(--text-secondary)] rounded-lg hover:bg-[var(--secondary)] transition-colors"
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Impor Aset Massal</h1>
                        <p className="text-sm text-[var(--text-secondary)] mt-1">
                            Daftarkan banyak aset sekaligus ke Stok GA menggunakan berkas Excel (.xlsx) atau CSV.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => void downloadTemplate()}
                    className="flex items-center gap-2 bg-[var(--success-bg)] text-[var(--success)] border border-[var(--success-border)] px-4 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                    <FileSpreadsheet size={16} /> Unduh Templat (.xlsx)
                </button>
            </div>

            {categoryLoadError && (
                <div
                    role="alert"
                    className="bg-[var(--destructive-bg)] border border-[var(--destructive-border)] rounded-xl p-4 text-sm text-[var(--destructive-text)] flex items-start gap-2"
                >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{categoryLoadError}</span>
                </div>
            )}

            {/* Daftar Galat Validasi */}
            {errors.length > 0 && (
                <div
                    role="alert"
                    className="bg-[var(--destructive-bg)] border border-[var(--destructive-border)] rounded-xl p-5 shadow-sm"
                >
                    <div className="flex items-center gap-2 text-[var(--destructive-text)] font-bold mb-3">
                        <AlertCircle size={18} /> Periksa Kembali Isi Berkas
                    </div>
                    <ul className="list-disc pl-5 text-sm text-[var(--destructive-text)] space-y-1">
                        {errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                    <button
                        type="button"
                        onClick={clearAll}
                        className="mt-4 px-4 py-1.5 bg-[var(--card)] border border-[var(--destructive-border)] text-[var(--destructive-text)] rounded-lg text-xs font-semibold hover:opacity-90"
                    >
                        Unggah Berkas Lain
                    </button>
                </div>
            )}

            {/* Area Unggah */}
            {!file && errors.length === 0 && (
                <div
                    onDragOver={e => e.preventDefault()}
                    onDrop={handleFileDrop}
                    className="border-2 border-dashed border-[var(--border)] rounded-2xl bg-[var(--secondary)] flex flex-col items-center justify-center p-12 hover:border-[var(--primary)] transition-colors cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                >
                    <UploadCloud size={48} className="text-[var(--primary)] mb-4" />
                    <h3 className="text-lg font-bold text-[var(--text-primary)]">Tarik &amp; Lepas Berkas di Sini</h3>
                    <p className="text-sm text-[var(--text-secondary)] mt-2 mb-1">
                        Mendukung format <span className="font-semibold text-[var(--text-primary)]">.xlsx</span> (disarankan) atau <span className="font-semibold text-[var(--text-primary)]">.csv</span>
                    </p>
                    <p className="text-xs text-[var(--text-muted)] mb-6">Maksimal 300 baris aset dalam satu kali impor.</p>
                    <div className="px-6 py-2 bg-[var(--primary)] text-white text-sm font-semibold rounded-lg shadow-sm">
                        Pilih Berkas dari Komputer
                    </div>
                    <input type="file" accept=".csv,.xlsx,.xls" className="hidden" ref={fileInputRef} onChange={handleFileSelect} />
                </div>
            )}

            {/* Status Membaca Berkas */}
            {isParsing && (
                <div className="flex flex-col items-center py-12" role="status">
                    <div className="spinner mb-4" />
                    <p className="text-[var(--text-secondary)] font-medium">Membaca dan memeriksa isi berkas...</p>
                </div>
            )}

            {/* Pratinjau Tabel */}
            {!isParsing && parsedData.length > 0 && (
                <div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200">
                    <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm overflow-hidden flex flex-col">
                        <div className="px-5 py-4 border-b border-[var(--border)] flex justify-between items-center bg-[var(--secondary)]">
                            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                                Pratinjau Data Aset ({parsedData.length} Baris Siap Impor)
                            </h2>
                            <button
                                type="button"
                                onClick={confirmClearFile}
                                className="p-2 text-[var(--text-muted)] hover:text-[var(--destructive-text)] hover:bg-[var(--destructive-bg)] rounded-lg transition-colors"
                                title="Batalkan dan ganti berkas"
                                aria-label="Batalkan dan ganti berkas"
                            >
                                <Trash2 size={18} />
                            </button>
                        </div>
                        <div className="max-h-[500px] overflow-auto">
                            <Table className="whitespace-nowrap">
                                <TableHeader className="sticky top-0 z-10 shadow-sm">
                                    <TableRow>
                                        <TableHead>No.</TableHead>
                                        <TableHead>Kode Awalan</TableHead>
                                        <TableHead>Nama Aset</TableHead>
                                        <TableHead>Nomor Seri (S/N)</TableHead>
                                        <TableHead>Kondisi</TableHead>
                                        <TableHead>Status Awal</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {parsedData.map((row, idx) => (
                                        <TableRow key={idx}>
                                            <TableCell className="text-[var(--text-muted)] text-xs font-mono">{idx + 1}</TableCell>
                                            <TableCell>
                                                <span className="text-xs font-bold font-mono text-[var(--category-1)] bg-[var(--category-1-bg)] px-2 py-0.5 rounded">
                                                    {row.categoryPrefix}
                                                </span>
                                            </TableCell>
                                            <TableCell className="font-medium text-[var(--text-primary)]">{row.name}</TableCell>
                                            <TableCell className="text-xs font-mono text-[var(--text-secondary)]">
                                                {row.serialNumber || "-"}
                                            </TableCell>
                                            <TableCell>
                                                <KondisiBadge kondisi={row.kondisi} />
                                            </TableCell>
                                            <TableCell className="text-xs text-[var(--text-secondary)] font-medium">
                                                Stok GA (Tersedia)
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                        <div className="p-5 border-t border-[var(--border)] bg-[var(--secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="text-sm text-[var(--text-secondary)]">
                                Berkas: <span className="font-semibold text-[var(--text-primary)]">{file?.name}</span>
                            </div>
                            <button
                                type="button"
                                onClick={handleSubmit}
                                disabled={isSubmitting}
                                className="px-6 py-2.5 bg-[var(--primary)] text-white font-semibold rounded-lg shadow-sm hover:bg-[var(--primary-light)] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                                <Send size={16} />
                                {isSubmitting ? "Menyimpan data aset..." : `Impor ${parsedData.length} Aset`}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
