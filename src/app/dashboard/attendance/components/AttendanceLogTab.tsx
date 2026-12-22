"use client";

import { useMemo, useState } from "react";
import { Camera, CheckSquare, Download, Square, FileSpreadsheet, Loader2, Wifi, ShieldCheck, MapPin, CalendarClock } from "lucide-react";
import { AttendanceRecord, calculateAttendanceDuration } from "../types";
import { exportAttendanceLogs, type AttendanceExportFormat } from "../exportAttendance";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import DataTablePagination from "@/components/ui/DataTablePagination";
import BulkActionBar from "@/components/ui/BulkActionBar";
import { useToast } from "@/components/Toast";
import { reportClientError } from "@/lib/clientErrors";
import { toWIBDateString } from "@/lib/timezone";

interface Props {
    paginatedRecords: AttendanceRecord[];
    filteredRecords?: AttendanceRecord[];
    filteredLength: number;
    currentPage: number;
    itemsPerPage: number;
    totalPages: number;
    setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
    setItemsPerPage?: React.Dispatch<React.SetStateAction<number>>;
    getEmpInfo: (id: string) => { name: string; department: string; division: string };
    formatTime: (time?: string) => string;
    statusLabel: (status: string) => string;
    setPhotoPreview: (val: { url: string; label: string } | null) => void;
    startDate?: string;
    endDate?: string;
    authoritativeDate?: string;
}

export function AttendanceLogTab({
    paginatedRecords, filteredRecords = [], filteredLength, currentPage, itemsPerPage, totalPages,
    setCurrentPage, setItemsPerPage, getEmpInfo, formatTime, statusLabel, setPhotoPreview,
    startDate, endDate, authoritativeDate,
}: Props) {
    const toast = useToast();
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [exportingFormat, setExportingFormat] = useState<AttendanceExportFormat | null>(null);

    const selectableRecords = useMemo(
        () => (filteredRecords.length > 0 ? filteredRecords : paginatedRecords),
        [filteredRecords, paginatedRecords]
    );
    const selectedRecords = useMemo(
        () => selectableRecords.filter((r) => selectedIds.has(r.id)),
        [selectableRecords, selectedIds]
    );
    const activeSelectedCount = selectedRecords.length;

    const isAllCurrentPageSelected = paginatedRecords.length > 0 && paginatedRecords.every((r) => selectedIds.has(r.id));
    const isAllFilteredSelected = selectableRecords.length > 0 && activeSelectedCount === selectableRecords.length;

    const toggleSelectAllCurrentPage = () => {
        const next = new Set(selectedIds);
        if (isAllCurrentPageSelected) {
            paginatedRecords.forEach((r) => next.delete(r.id));
        } else {
            paginatedRecords.forEach((r) => next.add(r.id));
        }
        setSelectedIds(next);
    };

    const selectAllFiltered = () => {
        const next = new Set<string>();
        selectableRecords.forEach((r) => next.add(r.id));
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
        if (exportingFormat || selectedRecords.length === 0) return;
        setExportingFormat(format);
        try {
            const dateStamp = authoritativeDate || toWIBDateString(new Date());
            const periodLabel = startDate && endDate ? `Periode: ${startDate} s/d ${endDate} • ` : "";
            await exportAttendanceLogs(format, selectedRecords, {
                getEmpInfo,
                formatTime,
                statusLabel,
                title: "Laporan Presensi Karyawan (Data Terpilih)",
                filename: `Log_Presensi_Terpilih_${dateStamp}`,
                subtitle: `${periodLabel}Data Terpilih: ${selectedRecords.length} catatan presensi`,
            });
            toast(
                `${selectedRecords.length} data presensi berhasil diekspor ke ${format === "pdf" ? "PDF" : "Excel"}.`,
                "success"
            );
        } catch (err) {
            reportClientError("AttendanceLogTab", `Gagal ekspor ${format} presensi terpilih`, err);
            toast(`Gagal mengekspor data presensi ke ${format === "pdf" ? "PDF" : "Excel"}.`, "error");
        } finally {
            setExportingFormat(null);
        }
    };

    return (
        <div className="card overflow-hidden border border-[var(--border)] shadow-sm">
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
                        <TableHead className="w-32">ID Karyawan</TableHead>
                        <TableHead>Nama</TableHead>
                        <TableHead className="hidden lg:table-cell">Departemen</TableHead>
                        <TableHead className="w-32">Tanggal Shift</TableHead>
                        <TableHead className="w-24">Clock In (WIB)</TableHead>
                        <TableHead className="w-24">Clock Out (WIB)</TableHead>
                        <TableHead className="w-28 text-center">Verifikasi</TableHead>
                        <TableHead className="w-20 text-center hidden md:table-cell">Foto</TableHead>
                        <TableHead className="w-32 text-center">Status</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[var(--border)]">
                        {paginatedRecords.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={10} className="text-center py-12 text-[var(--text-muted)] italic">
                                    Tidak ada data presensi ditemukan untuk kriteria ini.
                                </TableCell>
                            </TableRow>
                        ) : (
                            paginatedRecords.map((r) => {
                                const info = getEmpInfo(r.employeeId);
                                const isSelected = selectedIds.has(r.id);
                                const loc = (typeof r.clockInLocation === "object" ? r.clockInLocation : null) ||
                                            (typeof r.clockOutLocation === "object" ? r.clockOutLocation : null);
                                const duration = calculateAttendanceDuration(r.clockIn, r.clockOut);
                                const isCrossDay = Boolean(r.isOvernight);
                                return (
                                    <TableRow key={r.id} className={isSelected ? "bg-[var(--primary)]/5" : ""}>
                                        <TableCell className="text-center">
                                            <button
                                                type="button"
                                                onClick={() => toggleSelectOne(r.id)}
                                                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-0.5"
                                            >
                                                {isSelected ? (
                                                    <CheckSquare className="w-4 h-4 text-[var(--primary)]" />
                                                ) : (
                                                    <Square className="w-4 h-4" />
                                                )}
                                            </button>
                                        </TableCell>
                                        <td className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                                            {r.employeeId}
                                        </td>
                                        <td className="font-medium text-[var(--text-primary)]">
                                            {info.name}
                                        </td>
                                        <td className="hidden lg:table-cell text-xs text-[var(--text-secondary)]">
                                            {info.department}
                                        </td>
                                        <td className="text-sm text-[var(--text-secondary)]">
                                            <div className="flex flex-col gap-1 items-start">
                                                <span>{r.shiftDate ?? r.date}</span>
                                                {r.shiftName && !r.isOffDay && (
                                                    <span
                                                        className="inline-flex items-center gap-1 rounded-full bg-[var(--secondary)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] border border-[var(--border)]"
                                                        title={r.shiftStartTime && r.shiftEndTime ? `${r.shiftName} (${r.shiftStartTime}–${r.shiftEndTime} WIB)` : r.shiftName}
                                                    >
                                                        {r.shiftName}
                                                    </span>
                                                )}
                                                {r.isOffDay && (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800"
                                                        title={r.offDayReason ? `Alasan: ${r.offDayReason}` : "Presensi Hari Libur"}
                                                    >
                                                        <CalendarClock className="w-3 h-3 shrink-0 text-purple-600 dark:text-purple-400" />
                                                        Hari Libur
                                                    </span>
                                                )}
                                                {r.isOffDay && r.offDayReason && (
                                                    <span className="max-w-[180px] whitespace-normal break-words text-[10px] italic text-[var(--text-muted)]">
                                                        {r.offDayReason}
                                                    </span>
                                                )}
                                                {isCrossDay && (
                                                    <span
                                                        className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                                                        title={r.shiftName && r.shiftStartTime && r.shiftEndTime ? `${r.shiftName}: ${r.shiftStartTime}-${r.shiftEndTime}` : "Shift lintas hari"}
                                                    >
                                                        Lintas Hari H+1
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="text-sm font-medium text-blue-600">
                                            {formatTime(r.clockIn)}
                                        </td>
                                        <td className="text-sm font-medium text-orange-600">
                                            {formatTime(r.clockOut)}
                                            {duration && <span className="block text-[10px] font-normal text-[var(--text-muted)]">Durasi {duration}</span>}
                                        </td>
                                        <td className="text-center">
                                            {loc?.isOfficeWifi ? (
                                                <span
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
                                                    title={`Terverifikasi Wi-Fi Kantor WIG (IP: ${loc.clientIp || "192.168.20.1"})`}
                                                >
                                                    <Wifi className="w-3 h-3 shrink-0" />
                                                    Wi-Fi WIG
                                                </span>
                                            ) : loc?.networkName === "Bypass Khusus" ? (
                                                <span
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                                                    title="Bypass Lokasi / Jaringan Khusus"
                                                >
                                                    <ShieldCheck className="w-3 h-3 shrink-0" />
                                                    Bypass
                                                </span>
                                            ) : loc?.lat ? (
                                                <span
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                                                    title={`Koordinat GPS: ${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`}
                                                >
                                                    <MapPin className="w-3 h-3 shrink-0" />
                                                    GPS
                                                </span>
                                            ) : (
                                                <span className="text-xs text-[var(--text-muted)]">-</span>
                                            )}
                                        </td>
                                        <td className="hidden md:table-cell">
                                            <div className="flex items-center justify-center gap-1">
                                                {r.hasClockInPhoto || r.clockInPhoto ? (
                                                    <button
                                                        onClick={() => setPhotoPreview({ url: r.clockInPhoto || `/api/attendance/photos/${r.id}?phase=clockIn`, label: `Clock In — ${info.name} (${r.date})` })}
                                                        className="w-8 h-8 rounded-md overflow-hidden border border-blue-200 hover:border-blue-400 transition-colors cursor-pointer"
                                                        title="Lihat foto masuk"
                                                    >
                                                        <img src={r.clockInPhoto || `/api/attendance/photos/${r.id}?phase=clockIn`} alt="In" className="w-full h-full object-cover" />
                                                    </button>
                                                ) : (
                                                    <div className="w-8 h-8 rounded-md bg-[var(--secondary)] flex items-center justify-center">
                                                        <Camera className="w-3 h-3 text-gray-300" />
                                                    </div>
                                                )}
                                                {r.hasClockOutPhoto || r.clockOutPhoto ? (
                                                    <button
                                                        onClick={() => setPhotoPreview({ url: r.clockOutPhoto || `/api/attendance/photos/${r.id}?phase=clockOut`, label: `Clock Out — ${info.name} (${r.date})` })}
                                                        className="w-8 h-8 rounded-md overflow-hidden border border-orange-200 hover:border-orange-400 transition-colors cursor-pointer"
                                                        title="Lihat foto pulang"
                                                    >
                                                        <img src={r.clockOutPhoto || `/api/attendance/photos/${r.id}?phase=clockOut`} alt="Out" className="w-full h-full object-cover" />
                                                    </button>
                                                ) : (
                                                    <div className="w-8 h-8 rounded-md bg-[var(--secondary)] flex items-center justify-center">
                                                        <Camera className="w-3 h-3 text-gray-300" />
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                        <TableCell className="text-center">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${r.status === "present" ? "bg-green-100 text-green-700" :
                                                r.status === "late" ? "bg-orange-100 text-orange-700" :
                                                    r.status === "absent" ? "bg-red-100 text-red-700" :
                                                        "bg-blue-100 text-blue-700"
                                                }`}>
                                                {statusLabel(r.status)}
                                            </span>
                                        </TableCell>
                                    </TableRow>
                                );
                            })
                        )}
                    </TableBody>
            </Table>

            {/* Reusable Pagination Controls */}
            <DataTablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={filteredLength}
                pageSize={itemsPerPage}
                onPageChange={setCurrentPage}
                onPageSizeChange={setItemsPerPage}
                itemLabel="catatan presensi"
            />

            {/* Bulk Action Bar */}
            <BulkActionBar
                selectedCount={activeSelectedCount}
                totalCount={filteredLength}
                allSelected={isAllFilteredSelected}
                onSelectAll={selectAllFiltered}
                onClearSelection={clearSelection}
                itemLabel="presensi"
            >
                <button
                    type="button"
                    onClick={() => void handleBulkExport("pdf")}
                    disabled={exportingFormat !== null}
                    className="btn btn-primary btn-sm flex items-center gap-1.5 disabled:opacity-60"
                >
                    {exportingFormat === "pdf" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                        <Download className="w-3.5 h-3.5" />
                    )}
                    Ekspor PDF ({activeSelectedCount})
                </button>
                <button
                    type="button"
                    onClick={() => void handleBulkExport("excel")}
                    disabled={exportingFormat !== null}
                    className="btn btn-secondary btn-sm flex items-center gap-1.5 border border-[var(--border)] disabled:opacity-60"
                >
                    {exportingFormat === "excel" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                    )}
                    Ekspor Excel ({activeSelectedCount})
                </button>
            </BulkActionBar>
        </div>
    );
}
