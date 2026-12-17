"use client";

import { useState, useMemo } from "react";
import { AlertCircle, Loader2, CheckSquare, Square, Check, X, Eye, Download, FileSpreadsheet } from "lucide-react";
import { AttendanceCorrection, formatWibDateTime, formatWibTime } from "../types";
import { exportAttendanceCorrections, type AttendanceExportFormat } from "../exportAttendance";
import { Table, TableHeader, TableBody, TableRow, TableHead } from "@/components/ui/table";
import DataTablePagination from "@/components/ui/DataTablePagination";
import BulkActionBar from "@/components/ui/BulkActionBar";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { useTablePagination } from "@/hooks/useTablePagination";
import { reportClientError } from "@/lib/clientErrors";
import { AttendanceCorrectionDetailModal } from "./AttendanceCorrectionDetailModal";

interface Props {
    corrections: AttendanceCorrection[];
    loading: boolean;
    error: string;
    processingIds: Set<string>;
    getEmpInfo: (id: string) => { name: string; department: string; division: string };
    handleCorrectionAction: (id: string, s: "APPROVED" | "REJECTED", options?: { silent?: boolean }) => Promise<boolean>;
    exportDateWib?: string;
}

export function AttendanceCorrectionTab({
    corrections, loading, error, processingIds, getEmpInfo, handleCorrectionAction, exportDateWib
}: Props) {
    const toast = useToast();
    const confirm = useConfirm();
    const [selectedCorrection, setSelectedCorrection] = useState<AttendanceCorrection | null>(null);

    const {
        currentPage,
        pageSize,
        setPage: setCurrentPage,
        setPageSize,
    } = useTablePagination({
        storageKey: "attendance_corrections",
        totalItems: corrections.length,
    });

    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [bulkProcessing, setBulkProcessing] = useState(false);
    const [exportingFormat, setExportingFormat] = useState<AttendanceExportFormat | null>(null);

    const totalPages = Math.ceil(corrections.length / pageSize) || 1;
    const paginatedCorrections = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return corrections.slice(start, start + pageSize);
    }, [corrections, currentPage, pageSize]);

    const selectedCorrections = useMemo(
        () => corrections.filter(c => selectedIds.has(c.id)),
        [corrections, selectedIds]
    );
    const activeSelectedCount = selectedCorrections.length;

    const isAllCurrentPageSelected = paginatedCorrections.length > 0 && paginatedCorrections.every(c => selectedIds.has(c.id));
    const isAllFilteredSelected = corrections.length > 0 && activeSelectedCount === corrections.length;

    const selectedPendingCorrections = useMemo(
        () => selectedCorrections.filter(c => c.status === "PENDING"),
        [selectedCorrections]
    );

    const pendingCount = selectedPendingCorrections.length;
    const skippedCount = activeSelectedCount - pendingCount;

    const toggleSelectAllCurrentPage = () => {
        const next = new Set(selectedIds);
        if (isAllCurrentPageSelected) {
            paginatedCorrections.forEach(c => next.delete(c.id));
        } else {
            paginatedCorrections.forEach(c => next.add(c.id));
        }
        setSelectedIds(next);
    };

    const selectAllFiltered = () => {
        const next = new Set<string>();
        corrections.forEach(c => next.add(c.id));
        setSelectedIds(next);
    };

    const toggleSelectOne = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) {
            next.delete(id);
        } else {
            next.add(id);
        }
        setSelectedIds(next);
    };

    const clearSelection = () => setSelectedIds(new Set());

    const handleBulkExport = async (format: AttendanceExportFormat) => {
        if (bulkProcessing || exportingFormat || selectedCorrections.length === 0) return;
        setExportingFormat(format);
        try {
            await exportAttendanceCorrections(format, selectedCorrections, {
                getEmpInfo,
                onlySelected: true,
                exportDateWib,
            });
            toast(
                `${selectedCorrections.length} pengajuan koreksi berhasil diekspor ke ${format === "pdf" ? "PDF" : "Excel"}.`,
                "success"
            );
        } catch (err) {
            reportClientError("AttendanceCorrectionTab", `Gagal ekspor ${format} koreksi presensi`, err);
            toast(`Gagal mengekspor pengajuan koreksi ke ${format === "pdf" ? "PDF" : "Excel"}.`, "error");
        } finally {
            setExportingFormat(null);
        }
    };

    const handleBulkAction = async (status: "APPROVED" | "REJECTED") => {
        if (bulkProcessing || exportingFormat) return;
        if (selectedPendingCorrections.length === 0) {
            toast("Tidak ada pengajuan koreksi berstatus PENDING yang dipilih.", "warning");
            return;
        }

        const actionWord = status === "APPROVED" ? "disetujui" : "ditolak";
        const actionTitle = status === "APPROVED" ? "Setujui Koreksi Massal?" : "Tolak Koreksi Massal?";

        confirm({
            title: actionTitle,
            message: `Sebanyak ${pendingCount} pengajuan koreksi kehadiran akan ${actionWord}.${skippedCount > 0 ? ` (${skippedCount} pengajuan yang sudah diproses akan dilewati).` : ""}`,
            confirmLabel: status === "APPROVED" ? "Ya, Setujui Semua" : "Ya, Tolak Semua",
            variant: status === "APPROVED" ? "info" : "danger",
            onConfirm: async () => {
                setBulkProcessing(true);
                const succeededIds: string[] = [];
                let failedCount = 0;
                try {
                    for (const item of selectedPendingCorrections) {
                        const ok = await handleCorrectionAction(item.id, status, { silent: true });
                        if (ok) {
                            succeededIds.push(item.id);
                        } else {
                            failedCount++;
                        }
                    }
                    setSelectedIds(prev => {
                        const next = new Set(prev);
                        succeededIds.forEach(id => next.delete(id));
                        return next;
                    });
                    if (failedCount === 0) {
                        toast(`${succeededIds.length} koreksi presensi berhasil ${actionWord}.`, "success");
                    } else {
                        toast(`${succeededIds.length} koreksi berhasil ${actionWord}, ${failedCount} gagal diproses.`, "error");
                    }
                } catch {
                    toast("Sebagian proses koreksi massal gagal.", "error");
                } finally {
                    setBulkProcessing(false);
                }
            },
        });
    };

    return (
        <div className="card overflow-hidden shadow-sm">
            <div className="p-4 border-b bg-[var(--secondary)]/50 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                    Daftar Pengajuan Susulan Karyawan
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                    Total: <strong className="text-[var(--text-primary)]">{corrections.length}</strong> pengajuan
                </span>
            </div>
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-10 text-center">
                            <button
                                type="button"
                                onClick={toggleSelectAllCurrentPage}
                                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-0.5"
                                title={isAllCurrentPageSelected ? "Batalkan halaman ini" : "Pilih halaman ini"}
                            >
                                {isAllCurrentPageSelected ? (
                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                ) : (
                                    <Square className="w-4 h-4" />
                                )}
                            </button>
                        </TableHead>
                        <TableHead>Karyawan</TableHead>
                        <TableHead>Target Tanggal</TableHead>
                        <TableHead>Jam Usulan</TableHead>
                        <TableHead>Diajukan</TableHead>
                        <TableHead>Alasan</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                        {loading ? (
                            <tr>
                                <td colSpan={8} className="text-center py-10 text-[var(--text-muted)]">
                                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[var(--primary)] opacity-50" />
                                    Memuat pengajuan koreksi...
                                </td>
                            </tr>
                        ) : error ? (
                            <tr>
                                <td colSpan={8} className="py-10 text-center text-[var(--destructive)]">
                                    <div className="flex items-center justify-center gap-2">
                                        <AlertCircle className="w-4 h-4" />
                                        <span>{error}</span>
                                    </div>
                                </td>
                            </tr>
                        ) : corrections.length === 0 ? (
                            <tr><td colSpan={8} className="text-center py-10 text-[var(--text-muted)] italic">Tidak ada pengajuan koreksi masuk.</td></tr>
                        ) : (
                            paginatedCorrections.map(c => {
                                const ei = getEmpInfo(c.employeeId);
                                const isSelected = selectedIds.has(c.id);
                                return (
                                    <tr key={c.id} className={isSelected ? "bg-[var(--primary)]/5" : undefined}>
                                        <td className="text-center">
                                            <button
                                                type="button"
                                                onClick={() => toggleSelectOne(c.id)}
                                                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-0.5"
                                            >
                                                {isSelected ? (
                                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                ) : (
                                                    <Square className="w-4 h-4" />
                                                )}
                                            </button>
                                        </td>
                                        <td>
                                            <div className="font-semibold text-xs text-[var(--text-primary)]">{ei.name}</div>
                                            <div className="text-[10px] font-mono text-[var(--text-muted)]">{c.employeeId}</div>
                                        </td>
                                        <td className="font-medium text-xs text-[var(--text-secondary)]">{c.targetDate}</td>
                                        <td className="font-mono text-xs text-blue-600">
                                            {formatWibTime(c.proposedClockIn)}
                                            {" - "}
                                            {formatWibTime(c.proposedClockOut)}
                                        </td>
                                        <td className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">{formatWibDateTime(c.createdAt)}</td>
                                        <td className="text-xs max-w-[200px] truncate text-[var(--text-secondary)]" title={c.reason}>{c.reason}</td>
                                        <td>
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${c.status === "PENDING" ? "bg-orange-100 text-orange-700" : c.status === "APPROVED" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                                                {c.status}
                                            </span>
                                        </td>
                                        <td className="text-right">
                                            <div className="flex items-center justify-end gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedCorrection(c)}
                                                    className="btn btn-secondary btn-sm !py-1 !px-2 flex items-center gap-1 text-xs"
                                                    title="Lihat Detail Lengkap & Bukti Lampiran"
                                                >
                                                    <Eye className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                                    <span>Detail</span>
                                                </button>

                                                {c.status === "PENDING" ? (
                                                    <>
                                                        <button
                                                            onClick={() => handleCorrectionAction(c.id, "APPROVED")}
                                                            disabled={processingIds.has(c.id)}
                                                            className="btn btn-success btn-sm !py-1 !px-2 flex items-center gap-1 text-xs"
                                                            title="Terima Langsung"
                                                        >
                                                            {processingIds.has(c.id) ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                                            <span>Terima</span>
                                                        </button>
                                                        <button
                                                            onClick={() => handleCorrectionAction(c.id, "REJECTED")}
                                                            disabled={processingIds.has(c.id)}
                                                            className="btn btn-danger btn-sm !py-1 !px-2 flex items-center gap-1 text-xs"
                                                            title="Tolak Langsung"
                                                        >
                                                            {processingIds.has(c.id) ? <Loader2 className="w-3 h-3 animate-spin" /> : <X className="w-3 h-3" />}
                                                            <span>Tolak</span>
                                                        </button>
                                                    </>
                                                ) : (
                                                    <span className="text-[11px] text-[var(--text-muted)] italic px-1">
                                                        {c.status === "APPROVED" ? "Disetujui" : "Ditolak"}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </TableBody>
            </Table>

            <DataTablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={corrections.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                itemLabel="koreksi"
            />

            <BulkActionBar
                selectedCount={activeSelectedCount}
                totalCount={corrections.length}
                allSelected={isAllFilteredSelected}
                onSelectAll={selectAllFiltered}
                onClearSelection={clearSelection}
                itemLabel="koreksi"
                subtitle={
                    activeSelectedCount > 0
                        ? `${pendingCount} pending siap diproses${skippedCount > 0 ? `, ${skippedCount} sudah selesai` : ""}`
                        : undefined
                }
            >
                <button
                    type="button"
                    onClick={() => void handleBulkExport("pdf")}
                    disabled={bulkProcessing || exportingFormat !== null}
                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed"
                    title={`Ekspor ${activeSelectedCount} pengajuan koreksi terpilih ke PDF`}
                >
                    {exportingFormat === "pdf" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-red-500" />}
                    Ekspor PDF ({activeSelectedCount})
                </button>
                <button
                    type="button"
                    onClick={() => void handleBulkExport("excel")}
                    disabled={bulkProcessing || exportingFormat !== null}
                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)] disabled:opacity-50 disabled:cursor-not-allowed"
                    title={`Ekspor ${activeSelectedCount} pengajuan koreksi terpilih ke Excel`}
                >
                    {exportingFormat === "excel" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />}
                    Ekspor Excel ({activeSelectedCount})
                </button>
                <button
                    type="button"
                    onClick={() => handleBulkAction("APPROVED")}
                    disabled={bulkProcessing || exportingFormat !== null || pendingCount === 0}
                    className="btn btn-success btn-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    title={pendingCount === 0 ? "Pilih minimal 1 pengajuan berstatus PENDING" : `Setujui ${pendingCount} pengajuan pending`}
                >
                    {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Setujui {pendingCount > 0 ? `(${pendingCount} Pending)` : "Terpilih"}
                </button>
                <button
                    type="button"
                    onClick={() => handleBulkAction("REJECTED")}
                    disabled={bulkProcessing || exportingFormat !== null || pendingCount === 0}
                    className="btn btn-danger btn-sm flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    title={pendingCount === 0 ? "Pilih minimal 1 pengajuan berstatus PENDING" : `Tolak ${pendingCount} pengajuan pending`}
                >
                    {bulkProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                    Tolak {pendingCount > 0 ? `(${pendingCount} Pending)` : "Terpilih"}
                </button>
            </BulkActionBar>

            {/* Detail Modal */}
            {selectedCorrection && (
                <AttendanceCorrectionDetailModal
                    selectedCorrection={selectedCorrection}
                    onClose={() => setSelectedCorrection(null)}
                    empInfo={getEmpInfo(selectedCorrection.employeeId)}
                    processingId={processingIds.has(selectedCorrection.id) ? selectedCorrection.id : null}
                    onAction={handleCorrectionAction}
                />
            )}
        </div>
    );
}
