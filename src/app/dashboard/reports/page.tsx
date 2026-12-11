"use client";

import { useState, useEffect, useMemo } from "react";
import {
    FileDown, FileSpreadsheet, Calendar,
    ClipboardList, MapPinned, Clock4, CalendarOff,
    Loader2, AlertCircle, Eye, FileText
} from "lucide-react";
import { exportToPdfMatrix } from "@/lib/export";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";

type EmployeeStatusFilter = "active" | "inactive" | "all";

interface MasterDivision {
    id: string;
    name: string;
    isActive?: boolean;
}

interface MasterDepartment {
    id: string;
    name: string;
    divisionId: string;
    isActive?: boolean;
}

interface MasterEmployee {
    employeeId: string;
    name: string;
    departmentId: string;
    divisionId?: string | null;
    isActive?: boolean;
}

interface PreviewData {
    sheetName: string;
    period: string;
    totalRecords: number;
    data: Record<string, string | number | null>[];
    headers: string[];
}

const REPORT_TYPES = [
    { value: "attendance", label: "Laporan Presensi", icon: ClipboardList, description: "Data kehadiran karyawan per periode" },
    { value: "visits", label: "Laporan Kunjungan", icon: MapPinned, description: "Data kunjungan bisnis per periode" },
    { value: "overtime", label: "Laporan Lembur", icon: Clock4, description: "Data pengajuan lembur per periode" },
    { value: "leave", label: "Laporan Cuti", icon: CalendarOff, description: "Data pengajuan cuti karyawan per periode" },
];

function formatDisplayDate(dateStr: string): string {
    if (!dateStr) return "-";
    const parts = dateStr.split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
    const [y, m, d] = parts;
    const months = [
        "Januari", "Februari", "Maret", "April", "Mei", "Juni",
        "Juli", "Agustus", "September", "Oktober", "November", "Desember"
    ];
    const monthName = months[m - 1] || String(m);
    return `${d} ${monthName} ${y}`;
}

function getCurrentWibMonthRange(): { startDate: string; endDate: string } {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
    }).formatToParts(new Date());
    const year = Number(parts.find((p) => p.type === "year")?.value ?? new Date().getFullYear());
    const month = Number(parts.find((p) => p.type === "month")?.value ?? new Date().getMonth() + 1);
    const mm = String(month).padStart(2, "0");
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
        startDate: `${year}-${mm}-01`,
        endDate: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
    };
}

export default function ReportsPage() {
    const [type, setType] = useState("attendance");
    const [startDate, setStartDate] = useState(() => getCurrentWibMonthRange().startDate);
    const [endDate, setEndDate] = useState(() => getCurrentWibMonthRange().endDate);
    const [employeeStatus, setEmployeeStatus] = useState<EmployeeStatusFilter>("active");
    const [divisionId, setDivisionId] = useState("");
    const [departmentId, setDepartmentId] = useState("");
    const [employeeId, setEmployeeId] = useState("");

    const [divisions, setDivisions] = useState<MasterDivision[]>([]);
    const [departments, setDepartments] = useState<MasterDepartment[]>([]);
    // Integrasi penuh dengan master karyawan (aktif + nonaktif) agar HR dapat menarik laporan keduanya.
    const [employees, setEmployees] = useState<MasterEmployee[]>([]);

    useEffect(() => {
        const controller = new AbortController();
        const loadFilters = async () => {
            try {
                const [divisionsRes, departmentsRes, employeesRes] = await Promise.all([
                    fetch("/api/master/divisions", { signal: controller.signal }),
                    fetch("/api/master/departments", { signal: controller.signal }),
                    fetch("/api/employees?status=all", { signal: controller.signal })
                ]);

                if (!divisionsRes.ok) throw new Error(await getResponseErrorMessage(divisionsRes, "Gagal memuat divisi untuk filter laporan."));
                if (!departmentsRes.ok) throw new Error(await getResponseErrorMessage(departmentsRes, "Gagal memuat departemen untuk filter laporan."));
                if (!employeesRes.ok) throw new Error(await getResponseErrorMessage(employeesRes, "Gagal memuat karyawan untuk filter laporan."));

                const [divs, depts, emps] = await Promise.all([
                    divisionsRes.json(),
                    departmentsRes.json(),
                    employeesRes.json()
                ]);

                if (controller.signal.aborted) return;
                if (Array.isArray(divs)) setDivisions(divs);
                if (Array.isArray(depts)) setDepartments(depts);
                if (Array.isArray(emps)) setEmployees(emps);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                reportClientError("ReportsPage", "Gagal memuat pilihan filter laporan", err);
                setError(err instanceof Error ? err.message : "Gagal memuat pilihan filter laporan.");
            }
        };

        void loadFilters();
        return () => controller.abort();
    }, []);

    const sortedDivisions = useMemo(
        () => [...divisions].sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) || a.name.localeCompare(b.name)),
        [divisions]
    );

    const deptDivisionMap = useMemo(
        () => new Map(departments.map((d) => [d.id, d.divisionId])),
        [departments]
    );

    const filteredDepartments = useMemo(() => {
        const list = divisionId ? departments.filter((d) => d.divisionId === divisionId) : departments;
        return [...list].sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) || a.name.localeCompare(b.name));
    }, [departments, divisionId]);

    const employeeCounts = useMemo(() => {
        let active = 0;
        let inactive = 0;
        for (const e of employees) {
            if (e.isActive === false) inactive += 1;
            else active += 1;
        }
        return { active, inactive, all: employees.length };
    }, [employees]);

    const filteredEmployees = useMemo(() => {
        return employees.filter((e) => {
            const isEmpActive = e.isActive !== false;
            if (employeeStatus === "active" && !isEmpActive) return false;
            if (employeeStatus === "inactive" && isEmpActive) return false;
            if (departmentId && e.departmentId !== departmentId) return false;
            if (divisionId) {
                const effectiveDivisionId = e.divisionId || deptDivisionMap.get(e.departmentId) || "";
                if (effectiveDivisionId !== divisionId) return false;
            }
            return true;
        });
    }, [employees, employeeStatus, departmentId, divisionId, deptDivisionMap]);

    const [loading, setLoading] = useState(false);
    const [preview, setPreview] = useState<PreviewData | null>(null);
    const [error, setError] = useState("");
    const [isGrouped, setIsGrouped] = useState(false);
    const [isMatrix, setIsMatrix] = useState(true);

    const buildQuery = (format: string) => {
        const useAttendanceModes = type === "attendance";
        const query: Record<string, string> = {
            type, startDate, endDate, format,
            status: employeeStatus,
            grouped: String(useAttendanceModes && isGrouped && !isMatrix),
            mode: useAttendanceModes && isMatrix ? "matrix" : "",
        };
        if (divisionId) query.divisionId = divisionId;
        if (departmentId) query.departmentId = departmentId;
        if (employeeId) query.employeeId = employeeId;
        return new URLSearchParams(query);
    };

    const isMatrixValid = () => {
        if (!isMatrix || type !== "attendance") return true;
        const days = (new Date(endDate).getTime() - new Date(startDate).getTime()) / (1000 * 3600 * 24);
        if (days >= 31) {
            setError("Rentang tanggal untuk Mode Matriks maksimal 31 hari.");
            return false;
        }
        return true;
    };

    const handlePreview = async () => {
        setLoading(true);
        setError("");
        setPreview(null);
        try {
            if (!isMatrixValid()) {
                setLoading(false);
                return;
            }
            const query = buildQuery("json");
            const res = await fetch(`/api/export?${query.toString()}`);
            if (res.ok) {
                const data = await res.json();
                setPreview(data);
            } else {
                setError(await getResponseErrorMessage(res, "Gagal memuat data"));
            }
        } catch (error) {
            reportClientError("ReportsPage", "Preview laporan gagal dimuat", error, { type, startDate, endDate, employeeStatus, divisionId, departmentId, employeeId });
            setError("Laporan belum dapat dimuat karena koneksi bermasalah. Periksa internet lalu coba lagi.");
        }
        setLoading(false);
    };

    const handleDownload = async (format: "excel" | "pdf") => {
        setLoading(true);
        setError("");
        try {
            if (!isMatrixValid()) {
                setLoading(false);
                return;
            }

            if (format === "excel") {
                const query = buildQuery("excel");
                const res = await fetch(`/api/export?${query.toString()}`);
                if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal mengunduh laporan Excel."));
                const blob = await res.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                const modeSuffix = type === "attendance"
                    ? (isMatrix ? "matrix" : isGrouped ? "grouped" : "flat")
                    : "flat";
                a.download = `laporan_${type}_${startDate}_${endDate}_${modeSuffix}.xlsx`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            } else {
                // PDF: fetch JSON data then generate PDF client-side
                const query = buildQuery("json");
                const res = await fetch(`/api/export?${query.toString()}`);
                if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal mengambil data untuk PDF"));
                const result = await res.json();

                if (isMatrix && type === "attendance") {
                    // Matrix PDF
                    const headers = result.headers || Object.keys(result.data[0]);
                    const body = result.data.map((r: Record<string, string | number>) => headers.map((h: string) => r[h]));
                    exportToPdfMatrix(
                        body,
                        headers,
                        `REKAP PRESENSI KARYAWAN`,
                        `Rekap_Presensi_${startDate}_${endDate}`,
                        `Periode: ${formatDisplayDate(startDate)} s/d ${formatDisplayDate(endDate)} | H=Hadir, T=Terlambat, A=Alpa, C=Cuti`
                    );
                } else {
                    // Flat/Table PDF for all types
                    const headers = result.headers || Object.keys(result.data[0] || {});
                    const body = result.data.map((r: Record<string, string | number>) => headers.map((h: string) => r[h] ?? "-"));
                    const titleMap: Record<string, string> = {
                        attendance: "LAPORAN PRESENSI KARYAWAN",
                        visits:     "LAPORAN KUNJUNGAN BISNIS",
                        overtime:   "LAPORAN LEMBUR KARYAWAN",
                        leave:      "LAPORAN CUTI & IZIN KARYAWAN",
                    };
                    const { exportToPdfTable: expPdf } = await import("@/lib/export");
                    expPdf(
                        body,
                        headers,
                        titleMap[type] || "LAPORAN",
                        `Laporan_${type}_${startDate}_${endDate}`,
                        `Periode: ${formatDisplayDate(startDate)} s/d ${formatDisplayDate(endDate)} | Total: ${result.totalRecords} baris`
                    );
                }
            }
        } catch (err: unknown) {
            reportClientError("ReportsPage", "Download laporan gagal", err, { type, format, startDate, endDate, employeeStatus, divisionId, departmentId, employeeId });
            const message = err instanceof Error ? err.message : "Gagal mendownload file";
            setError(message);
        }
        setLoading(false);
    };

    const selectedType = REPORT_TYPES.find((t) => t.value === type);

    const toggleMatrix = () => {
        setIsMatrix(!isMatrix);
        if (!isMatrix) setIsGrouped(false);
    };

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <FileDown className="w-5 h-5 text-[var(--primary)]" />
                        Export Laporan
                    </h1>
                    <p className="text-sm text-[var(--text-muted)] mt-1">Download data WITS dalam format Excel & PDF</p>
                </div>
            </div>

            {/* Report Type Selection */}
            <div className="space-y-3">
                <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">Pilih Jenis Laporan</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {REPORT_TYPES.map((rt) => {
                        const Icon = rt.icon;
                        const isActive = type === rt.value;
                        return (
                            <button
                                key={rt.value}
                                onClick={() => { setType(rt.value); setPreview(null); setError(""); }}
                                className={`card p-4 text-left transition-all ${isActive ? "ring-2 ring-[var(--primary)] bg-[var(--primary)]/5" : "hover:shadow-md"}`}
                            >
                                <div className="flex items-center gap-3 mb-2">
                                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isActive ? "bg-[var(--primary)] text-white" : "bg-[var(--primary)]/10 text-[var(--primary)]"}`}>
                                        <Icon className="w-5 h-5" />
                                    </div>
                                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">{rt.label}</h3>
                                </div>
                                <p className="text-xs text-[var(--text-muted)]">{rt.description}</p>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Filters & Actions */}
            <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-5 shadow-[0_2px_10px_rgba(0,0,0,0.02)] space-y-5">
                {/* Parameter Organisasi & Status Karyawan (Integrasi Master Data) */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="report-employee-status" className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Status Karyawan</label>
                        <select
                            id="report-employee-status"
                            className="form-select h-10 w-full text-sm rounded-lg border-[var(--border)] bg-[var(--secondary)] focus:bg-[var(--card)] transition-colors"
                            value={employeeStatus}
                            onChange={(e) => { setEmployeeStatus(e.target.value as EmployeeStatusFilter); setEmployeeId(""); setPreview(null); setError(""); }}
                        >
                            <option value="active">Karyawan Aktif ({employeeCounts.active})</option>
                            <option value="inactive">Karyawan Nonaktif ({employeeCounts.inactive})</option>
                            <option value="all">Semua (Aktif &amp; Nonaktif) ({employeeCounts.all})</option>
                        </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="report-division" className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Divisi (Opsional)</label>
                        <select
                            id="report-division"
                            className="form-select h-10 w-full text-sm rounded-lg border-[var(--border)] bg-[var(--secondary)] focus:bg-[var(--card)] transition-colors"
                            value={divisionId}
                            onChange={(e) => { setDivisionId(e.target.value); setDepartmentId(""); setEmployeeId(""); setPreview(null); setError(""); }}
                        >
                            <option value="">-- Semua Divisi --</option>
                            {sortedDivisions.map(d => (
                                <option key={d.id} value={d.id}>
                                    {d.name}{d.isActive === false ? " (Nonaktif)" : ""}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="report-department" className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Departemen (Opsional)</label>
                        <select
                            id="report-department"
                            className="form-select h-10 w-full text-sm rounded-lg border-[var(--border)] bg-[var(--secondary)] focus:bg-[var(--card)] transition-colors disabled:opacity-50"
                            value={departmentId}
                            onChange={(e) => { setDepartmentId(e.target.value); setEmployeeId(""); setPreview(null); setError(""); }}
                            disabled={!!divisionId && filteredDepartments.length === 0}
                        >
                            <option value="">-- Semua Departemen --</option>
                            {filteredDepartments.map(d => (
                                <option key={d.id} value={d.id}>
                                    {d.name}{d.isActive === false ? " (Nonaktif)" : ""}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor="report-employee" className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Karyawan (Opsional)</label>
                        <select
                            id="report-employee"
                            className="form-select h-10 w-full text-sm rounded-lg border-[var(--border)] bg-[var(--secondary)] focus:bg-[var(--card)] transition-colors"
                            value={employeeId}
                            onChange={(e) => { setEmployeeId(e.target.value); setPreview(null); setError(""); }}
                        >
                            <option value="">-- Semua Karyawan --</option>
                            {filteredEmployees.map(e => (
                                <option key={e.employeeId} value={e.employeeId}>
                                    {e.name}{e.isActive === false ? " (Nonaktif)" : ""}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <hr className="border-[var(--border)]" />

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
                    {/* Left: Periode */}
                    <div className="flex flex-col gap-2">
                        <label className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5" /> Rentang Tanggal
                        </label>
                        <div className="flex items-center gap-2">
                            <input
                                type="date"
                                className="form-input h-11 w-full text-xs text-[var(--text-secondary)] bg-[var(--card)] border border-[var(--border)] rounded-xl focus:border-[#800020] focus:ring-[#800020]/20"
                                value={startDate}
                                onChange={(e) => { setStartDate(e.target.value); setPreview(null); setError(""); }}
                            />
                            <span className="text-[var(--text-muted)] text-xs font-medium">s/d</span>
                            <input
                                type="date"
                                className="form-input h-11 w-full text-xs text-[var(--text-secondary)] bg-[var(--card)] border border-[var(--border)] rounded-xl focus:border-[#800020] focus:ring-[#800020]/20"
                                value={endDate}
                                onChange={(e) => { setEndDate(e.target.value); setPreview(null); setError(""); }}
                            />
                        </div>
                    </div>

                    {/* Middle: Mode */}
                    {type === "attendance" ? (
                        <div className="flex flex-col gap-1.5 pt-0.5">
                            <label className="text-[11px] font-bold text-[var(--text-secondary)] uppercase cursor-pointer flex items-center gap-2 select-none" onClick={toggleMatrix}>
                                <div className={`w-10 h-6 rounded-full transition-colors relative ${isMatrix ? "bg-[#800020]" : "bg-gray-300"}`}>
                                    <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-[var(--card)] transition-transform ${isMatrix ? "translate-x-4 shadow-[0_1px_3px_rgba(0,0,0,0.2)]" : "shadow-[0_1px_3px_rgba(0,0,0,0.1)]"}`} />
                                </div>
                                Mode Matriks (Horizontal)
                            </label>
                            <p className="text-[10px] text-[var(--text-muted)] italic leading-tight pl-12 -mt-0.5">Baris: Karyawan, Kolom: Tanggal. Cocok untuk rekap bulanan.</p>

                            {!isMatrix && (
                                <div className="flex flex-col gap-1.5 mt-2 pt-2 border-t border-[var(--border)]">
                                    <label className="text-[11px] font-bold text-[var(--text-secondary)] uppercase cursor-pointer flex items-center gap-2 select-none" onClick={() => setIsGrouped(!isGrouped)}>
                                        <div className={`w-10 h-6 rounded-full transition-colors relative ${isGrouped ? "bg-[#800020]" : "bg-gray-300"}`}>
                                            <div className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-[var(--card)] transition-transform ${isGrouped ? "translate-x-4 shadow-[0_1px_3px_rgba(0,0,0,0.2)]" : "shadow-[0_1px_3px_rgba(0,0,0,0.1)]"}`} />
                                        </div>
                                        Rekap Per Karyawan
                                    </label>
                                    <p className="text-[10px] text-[var(--text-muted)] italic leading-tight pl-12 -mt-0.5">Tampilan vertikal dikelompokkan per nama.</p>
                                </div>
                            )}
                        </div>
                    ) : <div />}

                    {/* Right: Actions */}
                    <div className="flex flex-col gap-2 md:justify-self-end w-full md:w-[280px]">
                        <button onClick={handlePreview} className="flex items-center justify-center gap-2 w-full h-[42px] bg-[#FAF9F9] hover:bg-[var(--secondary)] border border-[var(--border)] text-[var(--text-secondary)] text-xs font-semibold rounded-[10px] transition-colors" disabled={loading}>
                            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                            Preview
                        </button>
                        <div className="flex items-center gap-2 w-full">
                            <button onClick={() => handleDownload("excel")} className="flex-1 flex items-center justify-center gap-2 h-[42px] bg-[#800020] hover:bg-[#600018] text-white text-[13px] font-semibold rounded-[10px] shadow-[0_2px_8px_rgba(128,0,32,0.25)] transition-colors" disabled={loading}>
                                <FileSpreadsheet className="w-4 h-4" /> Excel
                            </button>
                            <button onClick={() => handleDownload("pdf")} className="flex-1 flex items-center justify-center gap-2 h-[42px] bg-[#FFF5F5] hover:bg-[#FFEBEB] border border-[#FFE0E0] text-[#800020] text-[13px] font-semibold rounded-[10px] transition-colors" disabled={loading}>
                                    <FileText className="w-4 h-4" /> PDF
                                </button>
                        </div>
                    </div>
                </div>

                {/* Legend for Matrix */}
                {isMatrix && type === "attendance" && (
                    <div className="flex flex-wrap items-center gap-4 px-5 py-3 bg-[#FAFAFA] rounded-xl border border-[var(--border)]">
                        <div className="flex items-center gap-3">
                            <span className="text-[11px] font-bold text-[#800020] uppercase tracking-tight">Format Detail:</span>
                            <div className="flex flex-col border border-[var(--border)] rounded p-1 bg-[var(--card)] scale-[0.85] origin-left shadow-sm">
                                <span className="text-[9px] font-bold text-[#2563EB] leading-none">JAM MASUK</span>
                                <span className="text-[9px] font-bold text-[#EA580C] leading-none border-t border-[var(--border)] mt-0.5 pt-0.5">JAM PULANG</span>
                            </div>
                        </div>
                        <div className="hidden md:block w-px h-5 bg-gray-200 mx-1" />
                        <div className="flex flex-wrap gap-5">
                            <div className="flex items-center gap-2.5">
                                <span className="w-6 h-6 flex items-center justify-center bg-[#EFF6FF] text-[#2563EB] text-[10px] font-bold rounded-md">H</span>
                                <span className="text-[11px] text-[var(--text-secondary)]">Hadir</span>
                            </div>
                            <div className="flex items-center gap-2.5">
                                <span className="w-6 h-6 flex items-center justify-center bg-[#FFF7ED] text-[#EA580C] text-[10px] font-bold rounded-md">T</span>
                                <span className="text-[11px] text-[var(--text-secondary)]">Terlambat</span>
                            </div>
                            <div className="flex items-center gap-2.5">
                                <span className="w-6 h-6 flex items-center justify-center bg-[#FEF2F2] text-[#DC2626] text-[10px] font-bold rounded-md">A</span>
                                <span className="text-[11px] text-[var(--text-secondary)]">Alpa</span>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Info */}
            <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                <FileDown className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div>
                    <p className="text-xs font-bold text-blue-700">
                        {selectedType?.label}: {formatDisplayDate(startDate)} s/d {formatDisplayDate(endDate)}
                        {isGrouped && type === "attendance" && <span className="ml-2 px-1.5 py-0.5 bg-blue-600 text-white text-[9px] rounded-sm uppercase">Mode Grouped</span>}
                    </p>
                    <p className="text-[10px] text-blue-600 mt-0.5 font-medium">Format: .xlsx (Excel) atau .pdf. Pastikan periode sudah sesuai sebelum mendownload.</p>
                </div>
            </div>

            {/* Error */}
            {error && (
                <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {error}
                </div>
            )}

            {/* Data Preview */}
            {preview && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                            Preview Data ({preview.totalRecords} baris)
                        </h2>
                    </div>
                    <div className="card overflow-hidden border border-[var(--border)] shadow-sm">
                        <Table className="min-w-[max-content]">
                            <TableHeader>
                                <TableRow>
                                    {preview.headers.map((h) => {
                                        const isDateHeader = /^\d{2}-\d{2}$/.test(h) || !isNaN(Number(h));
                                        return (
                                            <TableHead key={h} className={`p-2.5 text-[10px] font-bold uppercase tracking-tight border-r border-[var(--border)] last:border-0 ${isDateHeader ? "text-center w-12" : ""}`}>
                                                {h}
                                            </TableHead>
                                        );
                                    })}
                                </TableRow>
                            </TableHeader>
                            <TableBody className="bg-[var(--card)] divide-y divide-gray-50 text-[11px]">
                                {preview.data.slice(0, 10).map((row, i) => (
                                    <TableRow key={i} className="hover:bg-blue-50/20 transition-colors">
                                        {preview.headers.map((h) => {
                                            const val = row[h];
                                            const isDateCol = /^\d{2}-\d{2}$/.test(h) || !isNaN(Number(h));

                                            if (isDateCol && typeof val === "string" && val.includes("\n")) {
                                                const [clockIn, clockOut, ...details] = val.split("\n");
                                                return (
                                                    <TableCell key={h} className="p-1 border-r border-[var(--border)] text-center last:border-0">
                                                        <div className="flex flex-col gap-0.5">
                                                            <span className={`px-1 py-0.5 rounded-sm font-bold text-[9px] ${clockIn === "-" ? "bg-[var(--secondary)] text-[var(--text-muted)]" : "bg-blue-50 text-blue-700"}`}>{clockIn}</span>
                                                            <span className={`px-1 py-0.5 rounded-sm font-bold text-[9px] ${clockOut === "-" ? "bg-[var(--secondary)] text-[var(--text-muted)]" : "bg-orange-50 text-orange-700"}`}>{clockOut}</span>
                                                            {details.map((detail, detailIndex) => (
                                                                <span key={`${detail}-${detailIndex}`} className="px-1 pt-0.5 text-left text-[9px] leading-tight whitespace-normal text-[var(--text-secondary)]">
                                                                    {detail}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </TableCell>
                                                );
                                            }

                                            return (
                                                <TableCell key={h} className={`p-2.5 border-r border-[var(--border)] last:border-0 ${h === "Nama" || h === "Nama Karyawan" ? "font-bold text-[var(--text-primary)]" : "text-[var(--text-secondary)]"} ${isDateCol || h === "Hadir" || h === "Lambat" || h === "Alpa" ? "text-center" : ""}`}>
                                                    {val || "-"}
                                                </TableCell>
                                            );
                                        })}
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                        {preview.totalRecords > 10 && (
                            <div className="p-2.5 text-center border-t border-[var(--border)] bg-[var(--secondary)]/50">
                                <p className="text-[10px] text-[var(--text-secondary)] italic">Menampilkan 10 dari {preview.totalRecords} baris. Download Excel/PDF untuk data lengkap.</p>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
