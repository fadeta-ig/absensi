"use client";

import { useEffect, useMemo, useState } from "react";
import {
    Search, Wallet, Users, CheckCircle2, AlertCircle, Pencil, Plus, Trash2, X, Loader2, Check, Info, RotateCcw
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import DataTablePagination from "@/components/ui/DataTablePagination";
import { getPenaltyModeLabel, type AttendancePenaltyMode } from "@/lib/payrollPenalty";
import type { EmployeePayrollRow, PayrollComponentItem, PenaltyConfigState } from "../types";

interface Props {
    employees: EmployeePayrollRow[];
    components: PayrollComponentItem[];
    penaltyConfig: PenaltyConfigState;
    initialEmployeeId?: string | null;
    onConsumedInitialEmployee?: () => void;
    onEmployeeUpdated: (updated: EmployeePayrollRow) => void;
    onRefreshAll: () => Promise<void>;
    fmt: (n: number) => string;
}

interface EditableComponentRow {
    componentId: string;
    amount: number;
}

type PenaltyChoice = "global" | AttendancePenaltyMode;

export function EmployeePayrollTab({
    employees,
    components,
    penaltyConfig,
    initialEmployeeId,
    onConsumedInitialEmployee,
    onEmployeeUpdated,
    onRefreshAll,
    fmt,
}: Props) {
    const toast = useToast();

    const [search, setSearch] = useState("");
    const [filterDiv, setFilterDiv] = useState("");
    const [filterDept, setFilterDept] = useState("");
    const [filterStatus, setFilterStatus] = useState<"all" | "configured" | "unconfigured">("all");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    // Editor modal state
    const [editingEmployee, setEditingEmployee] = useState<EmployeePayrollRow | null>(null);
    const [basicSalary, setBasicSalary] = useState(0);
    const [compRows, setCompRows] = useState<EditableComponentRow[]>([]);
    const [penaltyChoice, setPenaltyChoice] = useState<PenaltyChoice>("global");
    const [penaltyFixedRate, setPenaltyFixedRate] = useState(0);
    const [saving, setSaving] = useState(false);
    const [modalError, setModalError] = useState("");

    const activeComponents = useMemo(() => components.filter((c) => c.isActive), [components]);

    const openEditor = (emp: EmployeePayrollRow) => {
        setEditingEmployee(emp);
        setBasicSalary(emp.basicSalary || 0);
        setCompRows(
            emp.payrollComponents.map((pc) => ({
                componentId: pc.componentId,
                amount: pc.amount,
            }))
        );
        if (emp.penaltyOverride) {
            setPenaltyChoice(emp.penaltyOverride.mode);
            setPenaltyFixedRate(emp.penaltyOverride.fixedAmountPerDay || 0);
        } else {
            setPenaltyChoice("global");
            setPenaltyFixedRate(penaltyConfig.fixedAmountPerDay || 0);
        }
        setModalError("");
    };

    // Jika dibuka dari tautan cepat di halaman Edit Karyawan (?tab=employees&employeeId=...)
    useEffect(() => {
        if (!initialEmployeeId || employees.length === 0) return;
        const target = employees.find((e) => e.employeeId === initialEmployeeId || e.id === initialEmployeeId);
        if (target) {
            openEditor(target);
            onConsumedInitialEmployee?.();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialEmployeeId, employees]);

    const divisions = useMemo(
        () => Array.from(new Set(employees.map((e) => e.division).filter((d) => d && d !== "-"))).sort(),
        [employees]
    );
    const departments = useMemo(
        () =>
            Array.from(
                new Set(
                    employees
                        .filter((e) => (!filterDiv ? true : e.division === filterDiv))
                        .map((e) => e.department)
                        .filter((d) => d && d !== "-")
                )
            ).sort(),
        [employees, filterDiv]
    );

    const isConfigured = (emp: EmployeePayrollRow) => emp.basicSalary > 0 || emp.payrollComponents.length > 0;

    const stats = useMemo(() => {
        let configuredCount = 0;
        let totalEstThp = 0;
        for (const emp of employees) {
            if (isConfigured(emp)) configuredCount++;
            const allow = emp.payrollComponents
                .filter((c) => c.component.type === "earning")
                .reduce((s, c) => s + c.amount, 0);
            const ded = emp.payrollComponents
                .filter((c) => c.component.type === "deduction")
                .reduce((s, c) => s + c.amount, 0);
            totalEstThp += Math.max(0, emp.basicSalary + allow - ded);
        }
        return {
            total: employees.length,
            configured: configuredCount,
            unconfigured: employees.length - configuredCount,
            totalEstThp,
        };
    }, [employees]);

    const filtered = useMemo(() => {
        return employees.filter((e) => {
            if (search) {
                const q = search.toLowerCase();
                if (
                    !e.name.toLowerCase().includes(q) &&
                    !e.employeeId.toLowerCase().includes(q) &&
                    !e.position.toLowerCase().includes(q)
                ) {
                    return false;
                }
            }
            if (filterDiv && e.division !== filterDiv) return false;
            if (filterDept && e.department !== filterDept) return false;
            if (filterStatus === "configured" && !isConfigured(e)) return false;
            if (filterStatus === "unconfigured" && isConfigured(e)) return false;
            return true;
        });
    }, [employees, search, filterDiv, filterDept, filterStatus]);

    useEffect(() => {
        setCurrentPage(1);
    }, [search, filterDiv, filterDept, filterStatus, pageSize]);

    const totalPages = Math.ceil(filtered.length / pageSize) || 1;
    const paginated = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filtered.slice(start, start + pageSize);
    }, [filtered, currentPage, pageSize]);

    // Editor helpers
    const addComponentRow = () => {
        const unused = activeComponents.find((c) => !compRows.some((r) => r.componentId === c.id));
        const fallback = unused || activeComponents[0] || components[0];
        if (!fallback) {
            toast("Belum ada komponen di tab Komponen Gaji. Tambahkan komponen terlebih dahulu.", "warning");
            return;
        }
        setCompRows((prev) => [...prev, { componentId: fallback.id, amount: fallback.defaultAmount || 0 }]);
    };

    const removeComponentRow = (idx: number) => {
        setCompRows((prev) => prev.filter((_, i) => i !== idx));
    };

    const updateComponentRow = (idx: number, field: "componentId" | "amount", value: string | number) => {
        setCompRows((prev) =>
            prev.map((row, i) => {
                if (i !== idx) return row;
                if (field === "componentId") {
                    const comp = components.find((c) => c.id === value);
                    return { componentId: String(value), amount: comp?.defaultAmount ?? 0 };
                }
                return { ...row, amount: Number(value) || 0 };
            })
        );
    };

    const editorSummary = useMemo(() => {
        let earnings = 0;
        let deductions = 0;
        for (const row of compRows) {
            const comp = components.find((c) => c.id === row.componentId);
            if (!comp) continue;
            if (comp.type === "earning") earnings += row.amount || 0;
            else deductions += row.amount || 0;
        }
        return {
            earnings,
            deductions,
            thp: Math.max(0, (basicSalary || 0) + earnings - deductions),
        };
    }, [basicSalary, compRows, components]);

    const hasAutoPenaltyConflict = useMemo(() => {
        const effectiveMode = penaltyChoice === "global" ? penaltyConfig.mode : penaltyChoice;
        if (effectiveMode === "disabled") return false;
        const targetNorm = penaltyConfig.componentName.trim().toLowerCase();
        return compRows.some((row) => {
            const comp = components.find((c) => c.id === row.componentId);
            return comp && comp.name.trim().toLowerCase() === targetNorm && row.amount > 0;
        });
    }, [compRows, components, penaltyChoice, penaltyConfig]);

    const handleSaveEditor = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingEmployee) return;
        setSaving(true);
        setModalError("");
        try {
            const penaltyOverride =
                penaltyChoice === "global"
                    ? null
                    : {
                          mode: penaltyChoice,
                          fixedAmountPerDay: penaltyChoice === "fixed" ? Math.max(0, Math.round(penaltyFixedRate || 0)) : 0,
                      };

            const res = await fetch("/api/master/employee-payroll", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    employeeId: editingEmployee.employeeId,
                    basicSalary: Math.max(0, Math.round(basicSalary || 0)),
                    payrollComponents: compRows.map((r) => ({
                        componentId: r.componentId,
                        amount: Math.max(0, Math.round(r.amount || 0)),
                    })),
                    penaltyOverride,
                }),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan pengaturan gaji karyawan."));
            }

            const updated = (await res.json()) as EmployeePayrollRow;
            onEmployeeUpdated(updated);
            await onRefreshAll();
            toast(`Pengaturan gaji ${editingEmployee.name} berhasil disimpan.`, "success");
            setEditingEmployee(null);
        } catch (err) {
            reportClientError("EmployeePayrollTab", "Gagal menyimpan gaji karyawan", err, {
                employeeId: editingEmployee.employeeId,
            });
            setModalError(err instanceof Error ? err.message : "Gagal menyimpan pengaturan gaji karyawan.");
        } finally {
            setSaving(false);
        }
    };

    const hasActiveFilter = Boolean(search || filterDiv || filterDept || filterStatus !== "all");

    return (
        <div className="space-y-5">
            {/* KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" />
                    </div>
                    <div>
                        <p className="text-lg font-bold">{stats.total}</p>
                        <p className="text-[10px] text-[var(--text-muted)] uppercase font-semibold">Karyawan Aktif</p>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-green-50 text-green-600 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div>
                        <p className="text-lg font-bold text-green-700">{stats.configured}</p>
                        <p className="text-[10px] text-[var(--text-muted)] uppercase font-semibold">Sudah Diatur</p>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <AlertCircle className="w-4 h-4" />
                    </div>
                    <div>
                        <p className="text-lg font-bold text-amber-700">{stats.unconfigured}</p>
                        <p className="text-[10px] text-[var(--text-muted)] uppercase font-semibold">Belum Diatur</p>
                    </div>
                </div>
                <div className="card p-4 flex items-center gap-3 bg-[var(--primary)]/5 border-[var(--primary)]/20">
                    <div className="w-9 h-9 rounded-full bg-[var(--primary)] text-white flex items-center justify-center shrink-0">
                        <Wallet className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-base font-bold truncate">{fmt(stats.totalEstThp)}</p>
                        <p className="text-[10px] text-[var(--text-muted)] uppercase font-semibold">Est. THP Tetap / Bln</p>
                    </div>
                </div>
            </div>

            {/* Filters */}
            <div className="card p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                    <div className="relative sm:col-span-2 lg:col-span-4">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                        <input
                            type="text"
                            className="form-input pl-10 w-full"
                            placeholder="Cari nama, NIP, atau jabatan..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <div className="lg:col-span-3">
                        <select
                            className="form-select w-full"
                            value={filterDiv}
                            onChange={(e) => {
                                setFilterDiv(e.target.value);
                                setFilterDept("");
                            }}
                        >
                            <option value="">Semua Divisi</option>
                            {divisions.map((d) => (
                                <option key={d} value={d}>{d}</option>
                            ))}
                        </select>
                    </div>
                    <div className="lg:col-span-3">
                        <select
                            className="form-select w-full"
                            value={filterDept}
                            onChange={(e) => setFilterDept(e.target.value)}
                        >
                            <option value="">Semua Departemen</option>
                            {departments.map((d) => (
                                <option key={d} value={d}>{d}</option>
                            ))}
                        </select>
                    </div>
                    <div className="lg:col-span-2">
                        <select
                            className="form-select w-full"
                            value={filterStatus}
                            onChange={(e) => setFilterStatus(e.target.value as "all" | "configured" | "unconfigured")}
                        >
                            <option value="all">Semua Status</option>
                            <option value="configured">Sudah Diatur</option>
                            <option value="unconfigured">Belum Diatur</option>
                        </select>
                    </div>
                </div>
                {hasActiveFilter && (
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={() => {
                                setSearch("");
                                setFilterDiv("");
                                setFilterDept("");
                                setFilterStatus("all");
                            }}
                            className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--primary)] inline-flex items-center gap-1"
                        >
                            <RotateCcw className="w-3.5 h-3.5" /> Reset Filter
                        </button>
                    </div>
                )}
            </div>

            {/* Table */}
            <div className="card overflow-hidden">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Karyawan</TableHead>
                            <TableHead className="hidden md:table-cell">Shift</TableHead>
                            <TableHead>Gaji Pokok</TableHead>
                            <TableHead className="hidden lg:table-cell">Tunjangan</TableHead>
                            <TableHead className="hidden lg:table-cell">Potongan Tetap</TableHead>
                            <TableHead className="hidden xl:table-cell">Penalti Alpa</TableHead>
                            <TableHead>Est. THP</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="text-right">Aksi</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {paginated.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={9} className="text-center py-10 text-sm text-[var(--text-muted)]">
                                    Tidak ada karyawan yang sesuai filter.
                                </TableCell>
                            </TableRow>
                        ) : (
                            paginated.map((emp) => {
                                const configured = isConfigured(emp);
                                const allow = emp.payrollComponents
                                    .filter((c) => c.component.type === "earning")
                                    .reduce((s, c) => s + c.amount, 0);
                                const ded = emp.payrollComponents
                                    .filter((c) => c.component.type === "deduction")
                                    .reduce((s, c) => s + c.amount, 0);
                                const thp = Math.max(0, emp.basicSalary + allow - ded);

                                return (
                                    <TableRow key={emp.id}>
                                        <TableCell>
                                            <div className="font-semibold text-xs text-[var(--text-primary)]">{emp.name}</div>
                                            <div className="text-[10px] text-[var(--text-muted)]">
                                                <span className="font-mono">{emp.employeeId}</span> • {emp.position}
                                            </div>
                                        </TableCell>
                                        <TableCell className="hidden md:table-cell text-xs text-[var(--text-secondary)]">
                                            {emp.shiftName}
                                        </TableCell>
                                        <TableCell className="text-xs font-medium">{fmt(emp.basicSalary)}</TableCell>
                                        <TableCell className="hidden lg:table-cell text-xs font-medium text-green-600">
                                            {allow > 0 ? `+${fmt(allow)}` : "-"}
                                        </TableCell>
                                        <TableCell className="hidden lg:table-cell text-xs font-medium text-red-600">
                                            {ded > 0 ? `-${fmt(ded)}` : "-"}
                                        </TableCell>
                                        <TableCell className="hidden xl:table-cell text-xs">
                                            {emp.penaltyOverride ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                                    Custom:{" "}
                                                    {emp.penaltyOverride.mode === "fixed"
                                                        ? `${fmt(emp.penaltyOverride.fixedAmountPerDay)}/hr`
                                                        : getPenaltyModeLabel(emp.penaltyOverride.mode)}
                                                </span>
                                            ) : (
                                                <span className="text-[11px] text-[var(--text-muted)]">Global</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-xs font-bold text-[var(--text-primary)]">{fmt(thp)}</TableCell>
                                        <TableCell>
                                            <span className={`badge ${configured ? "badge-success" : "badge-warning"}`}>
                                                {configured ? "Sudah Diatur" : "Belum Diatur"}
                                            </span>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <button
                                                type="button"
                                                onClick={() => openEditor(emp)}
                                                className="btn btn-primary btn-sm"
                                            >
                                                <Pencil className="w-3.5 h-3.5" /> Atur Gaji
                                            </button>
                                        </TableCell>
                                    </TableRow>
                                );
                            })
                        )}
                    </TableBody>
                </Table>

                <DataTablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={filtered.length}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                    itemLabel="karyawan"
                />
            </div>

            {/* Modal Editor Gaji Karyawan */}
            {editingEmployee && (
                <div className="modal-overlay" onClick={() => !saving && setEditingEmployee(null)}>
                    <div className="modal-content max-w-xl max-h-[90dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <div>
                                <h2 className="modal-title">Pengaturan Gaji Karyawan</h2>
                                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                                    {editingEmployee.name} ({editingEmployee.employeeId}) • {editingEmployee.position}
                                </p>
                            </div>
                            <button className="modal-close" onClick={() => setEditingEmployee(null)} disabled={saving}>
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEditor} className="space-y-5">
                            {modalError && (
                                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    <span>{modalError}</span>
                                </div>
                            )}

                            {/* Gaji Pokok */}
                            <div className="form-group !mb-0">
                                <label className="form-label font-semibold">Gaji Pokok (Rp)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--text-muted)]">Rp</span>
                                    <input
                                        type="number"
                                        min={0}
                                        className="form-input pl-9"
                                        value={basicSalary || ""}
                                        onChange={(e) => setBasicSalary(Number(e.target.value) || 0)}
                                        placeholder="0"
                                    />
                                </div>
                            </div>

                            {/* Komponen Tunjangan & Potongan Tetap */}
                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                        Tunjangan & Potongan Tetap
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={addComponentRow}
                                        className="text-xs font-semibold text-[var(--primary)] inline-flex items-center gap-1 hover:underline"
                                    >
                                        <Plus className="w-3.5 h-3.5" /> Tambah Komponen
                                    </button>
                                </div>

                                {compRows.length === 0 ? (
                                    <div className="text-center py-5 border-2 border-dashed border-[var(--border)] rounded-xl text-xs text-[var(--text-muted)]">
                                        Belum ada tunjangan/potongan tetap untuk karyawan ini.
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {compRows.map((row, idx) => (
                                            <div key={idx} className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--secondary)]/30">
                                                <select
                                                    className="form-select text-xs flex-1"
                                                    value={row.componentId}
                                                    onChange={(e) => updateComponentRow(idx, "componentId", e.target.value)}
                                                >
                                                    {components.map((c) => (
                                                        <option key={c.id} value={c.id}>
                                                            {c.name} ({c.type === "earning" ? "+" : "-"}{!c.isActive ? " · Non-aktif" : ""})
                                                        </option>
                                                    ))}
                                                </select>
                                                <div className="relative w-36 shrink-0">
                                                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-[var(--text-muted)]">Rp</span>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        className="form-input text-xs pl-7 w-full"
                                                        value={row.amount || ""}
                                                        onChange={(e) => updateComponentRow(idx, "amount", e.target.value)}
                                                        placeholder="0"
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => removeComponentRow(idx)}
                                                    className="p-1.5 text-red-500 hover:bg-red-50 rounded"
                                                    title="Hapus baris"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {hasAutoPenaltyConflict && (
                                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                                        <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                                        <span>
                                            Aturan <b>{penaltyConfig.componentName}</b> otomatis sedang aktif. Saat slip gaji diterbitkan, nilai potongan kehadiran akan dihitung otomatis dari absensi agar tidak terhitung ganda.
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Override Penalti Ketidakhadiran Khusus Karyawan */}
                            <div className="space-y-3 p-3.5 rounded-xl border border-[var(--border)] bg-[var(--secondary)]/30">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                    Aturan Potongan Tidak Masuk (Alpa)
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="form-group !mb-0">
                                        <label className="form-label text-xs">Mode Penalti Karyawan Ini</label>
                                        <select
                                            className="form-select text-xs"
                                            value={penaltyChoice}
                                            onChange={(e) => setPenaltyChoice(e.target.value as PenaltyChoice)}
                                        >
                                            <option value="global">
                                                Ikuti Aturan Global ({getPenaltyModeLabel(penaltyConfig.mode)}
                                                {penaltyConfig.mode === "fixed" ? ` · ${fmt(penaltyConfig.fixedAmountPerDay)}/hr` : ""})
                                            </option>
                                            <option value="fixed">Custom: Nominal Tetap (Rp/hari)</option>
                                            <option value="prorata">Custom: Prorata Gaji Pokok</option>
                                            <option value="disabled">Custom: Bebas Potongan / Manual</option>
                                        </select>
                                    </div>
                                    {penaltyChoice === "fixed" && (
                                        <div className="form-group !mb-0">
                                            <label className="form-label text-xs">Tarif Potongan per Hari (Rp)</label>
                                            <input
                                                type="number"
                                                min={0}
                                                className="form-input text-xs"
                                                value={penaltyFixedRate || ""}
                                                onChange={(e) => setPenaltyFixedRate(Number(e.target.value) || 0)}
                                                placeholder="Contoh: 150000"
                                            />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Live Summary */}
                            <div className="rounded-xl p-4 bg-[var(--primary)]/5 border border-[var(--primary)]/20 space-y-1.5 text-xs">
                                <div className="flex justify-between">
                                    <span className="text-[var(--text-secondary)]">Gaji Pokok</span>
                                    <span className="font-semibold">{fmt(basicSalary)}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-[var(--text-secondary)]">Total Tunjangan Tetap</span>
                                    <span className="font-semibold text-green-600">+{fmt(editorSummary.earnings)}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-[var(--text-secondary)]">Total Potongan Tetap</span>
                                    <span className="font-semibold text-red-600">-{fmt(editorSummary.deductions)}</span>
                                </div>
                                <div className="flex justify-between pt-2 mt-1 border-t border-[var(--primary)]/20 text-sm font-bold">
                                    <span>Estimasi THP Tetap</span>
                                    <span className="text-[var(--primary)]">{fmt(editorSummary.thp)}</span>
                                </div>
                            </div>

                            <div className="pt-3 flex items-center justify-end gap-3 border-t border-[var(--border)]">
                                <button type="button" onClick={() => setEditingEmployee(null)} className="btn btn-secondary" disabled={saving}>
                                    Batal
                                </button>
                                <button type="submit" className="btn btn-primary" disabled={saving}>
                                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                                    Simpan Gaji Karyawan
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
