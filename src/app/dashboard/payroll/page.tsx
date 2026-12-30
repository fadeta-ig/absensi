"use client";

import { useState, useEffect } from "react";
import { AlertCircle, FileSpreadsheet, FileText, Loader2, Plus, Wallet } from "lucide-react";
import { exportToExcel, exportPayslipPdf } from "@/lib/export";
import { getDefaultPayrollCutoffRange } from "@/lib/payslipFormat";
import {
    mergeAttendancePenaltyDeduction,
    type AttendancePenaltyConfig,
    type EmployeeAttendancePayrollSummary,
} from "@/lib/payrollPenalty";
import { toWIBDateString } from "@/lib/timezone";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

import { Employee, Division, Department, AllowanceItem, MasterComponent, PayslipItem, Payslip, Tab } from "./types";
import { PayrollFilters } from "./components/PayrollFilters";
import { PayrollRecapTab } from "./components/PayrollRecapTab";
import { PayrollCreateTab, type PayrollCreateFormState } from "./components/PayrollCreateTab";
import { PayrollHistoryTab } from "./components/PayrollHistoryTab";
import { PayrollBulkModal, PayrollPayslipModal } from "./components/PayrollModals";

function isDateInRange(dateStr: string, start: string, end: string, periodFallback: string): boolean {
    const key = dateStr.slice(0, 10);
    if (start && end) {
        return key >= start && key <= end;
    }
    return periodFallback ? dateStr.startsWith(periodFallback) : false;
}

export default function PayrollPage() {
    const toast = useToast();
    const initialPeriod = toWIBDateString().slice(0, 7);
    const initialRange = getDefaultPayrollCutoffRange(initialPeriod);

    const [tab, setTab] = useState<Tab>("recap");
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [payslips, setPayslips] = useState<Payslip[]>([]);
    const [masterComponents, setMasterComponents] = useState<MasterComponent[]>([]);
    const [masterDepts, setMasterDepts] = useState<Department[]>([]);
    const [masterDivisions, setMasterDivisions] = useState<Division[]>([]);

    const [selected, setSelected] = useState<Payslip | null>(null);
    const [selectedPeriod, setSelectedPeriod] = useState(initialPeriod);

    // Attendance & penalty summaries
    const [penaltyConfig, setPenaltyConfig] = useState<AttendancePenaltyConfig | null>(null);
    const [recapAttendanceSummaries, setRecapAttendanceSummaries] = useState<Record<string, EmployeeAttendancePayrollSummary>>({});
    const [createAttendanceSummary, setCreateAttendanceSummary] = useState<EmployeeAttendancePayrollSummary | null>(null);

    // Filter states
    const [search, setSearch] = useState("");
    const [filterDept, setFilterDept] = useState("");
    const [filterDiv, setFilterDiv] = useState("");

    const [form, setForm] = useState<PayrollCreateFormState>({
        employeeId: "",
        period: initialPeriod,
        periodStart: initialRange.periodStart,
        periodEnd: initialRange.periodEnd,
        workingDays: "",
        basicSalary: 0,
        overtime: 0,
        notes: "",
    });
    const [workingDaysLoading, setWorkingDaysLoading] = useState(false);
    const [allowances, setAllowances] = useState<AllowanceItem[]>([]);
    const [deductions, setDeductions] = useState<AllowanceItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState("");
    const [error, setError] = useState("");
    const [initialLoading, setInitialLoading] = useState(true);
    const [initialError, setInitialError] = useState("");

    const [overtimeRequests, setOvertimeRequests] = useState<{ employeeId: string; date: string; overtimePay: number; status: string }[]>([]);

    // Bulk payslip state
    const [showBulkModal, setShowBulkModal] = useState(false);
    const [bulkLoading, setBulkLoading] = useState(false);
    const [bulkResult, setBulkResult] = useState<{ created: number; skipped: number; message: string } | null>(null);
    const [bulkTargetEmployeeIds, setBulkTargetEmployeeIds] = useState<string[] | null>(null);
    const [bulkPeriodStart, setBulkPeriodStart] = useState(initialRange.periodStart);
    const [bulkPeriodEnd, setBulkPeriodEnd] = useState(initialRange.periodEnd);
    const [bulkWorkingDaysOverride, setBulkWorkingDaysOverride] = useState("");

    useEffect(() => {
        const loadInitialData = async () => {
            setInitialLoading(true);
            setInitialError("");
            try {
                const [empRes, payslipRes, componentRes, deptRes, divisionRes, overtimeRes] = await Promise.all([
                    fetch("/api/employees"),
                    fetch("/api/payslips"),
                    fetch("/api/master/payroll-components"),
                    fetch("/api/master/departments"),
                    fetch("/api/master/divisions"),
                    fetch("/api/overtime"),
                ]);

                const failedResponse = [empRes, payslipRes, componentRes, deptRes, divisionRes, overtimeRes].find((res) => !res.ok);
                if (failedResponse) {
                    throw new Error(await getResponseErrorMessage(failedResponse, "Gagal memuat data payroll."));
                }

                const [empData, payslipData, componentData, deptData, divisionData, overtimeData] = await Promise.all([
                    empRes.json(),
                    payslipRes.json(),
                    componentRes.json(),
                    deptRes.json(),
                    divisionRes.json(),
                    overtimeRes.json(),
                ]);

                if (Array.isArray(empData)) setEmployees(empData);
                if (Array.isArray(payslipData)) setPayslips(payslipData);
                if (Array.isArray(componentData)) setMasterComponents(componentData);
                if (Array.isArray(deptData)) setMasterDepts(deptData);
                if (Array.isArray(divisionData)) setMasterDivisions(divisionData);
                if (Array.isArray(overtimeData)) setOvertimeRequests(overtimeData);
            } catch (loadError) {
                reportClientError("PayrollPage", "Gagal memuat data payroll", loadError);
                const message = loadError instanceof Error ? loadError.message : "Gagal memuat data payroll.";
                setInitialError(message);
                toast(message, "error");
            } finally {
                setInitialLoading(false);
            }
        };

        void loadInitialData();
    }, [toast]);

    // Muat ringkasan kehadiran & potongan batch untuk Tab Rekap saat periode terpilih berubah
    useEffect(() => {
        const range = getDefaultPayrollCutoffRange(selectedPeriod);
        if (!range.periodStart || !range.periodEnd) return;

        const controller = new AbortController();
        const params = new URLSearchParams({
            periodStart: range.periodStart,
            periodEnd: range.periodEnd,
        });

        fetch(`/api/payslips/attendance-summary?${params.toString()}`, {
            signal: controller.signal,
            cache: "no-store",
        })
            .then(async (res) => {
                if (!res.ok) return null;
                return (await res.json()) as {
                    config?: AttendancePenaltyConfig;
                    summaries?: Record<string, EmployeeAttendancePayrollSummary>;
                };
            })
            .then((data) => {
                if (!data) return;
                if (data.config) setPenaltyConfig(data.config);
                if (data.summaries) setRecapAttendanceSummaries(data.summaries);
            })
            .catch((err) => {
                if ((err as { name?: string })?.name !== "AbortError") {
                    reportClientError("PayrollPage", "Gagal memuat ringkasan potongan kehadiran rekap", err);
                }
            });

        return () => controller.abort();
    }, [selectedPeriod]);

    // Helper ambil daftar komponen awal karyawan
    const getBaseComponentsForEmployee = (emp: Employee) => {
        if (emp.payrollComponents && emp.payrollComponents.length > 0) {
            return {
                allowances: emp.payrollComponents
                    .filter((pc) => pc.component.type === "earning")
                    .map((pc) => ({ name: pc.component.name, amount: pc.amount })),
                deductions: emp.payrollComponents
                    .filter((pc) => pc.component.type === "deduction")
                    .map((pc) => ({ name: pc.component.name, amount: pc.amount })),
            };
        }
        const active = masterComponents.filter((c) => c.isActive);
        return {
            allowances: active.filter((c) => c.type === "earning").map((c) => ({ name: c.name, amount: c.defaultAmount })),
            deductions: active.filter((c) => c.type === "deduction").map((c) => ({ name: c.name, amount: c.defaultAmount })),
        };
    };

    // Auto-populate gaji pokok, komponen, & lembur saat karyawan atau rentang periode berubah di Create Tab
    useEffect(() => {
        if (!form.employeeId) {
            setForm((f) => ({ ...f, basicSalary: 0, overtime: 0, workingDays: "" }));
            setAllowances([]);
            setDeductions([]);
            setCreateAttendanceSummary(null);
            return;
        }

        const emp = employees.find((e) => e.employeeId === form.employeeId);
        if (emp) {
            const empOvertime = overtimeRequests
                .filter((o) =>
                    o.employeeId === form.employeeId &&
                    o.status === "approved" &&
                    isDateInRange(o.date, form.periodStart, form.periodEnd, form.period)
                )
                .reduce((sum, o) => sum + (o.overtimePay || 0), 0);

            setForm((f) => ({ ...f, basicSalary: emp.basicSalary || 0, overtime: empOvertime }));

            const base = getBaseComponentsForEmployee(emp);
            setAllowances(base.allowances);
            setDeductions(base.deductions);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form.employeeId, form.period, form.periodStart, form.periodEnd, employees, masterComponents, overtimeRequests]);

    // Auto-hitung Jumlah Hari Kerja & Potongan Kehadiran dari shift/presensi saat karyawan/rentang berubah (tetap editable manual)
    useEffect(() => {
        if (!form.employeeId || !form.periodStart || !form.periodEnd || form.periodEnd < form.periodStart) {
            setCreateAttendanceSummary(null);
            return;
        }

        const controller = new AbortController();
        setWorkingDaysLoading(true);
        const params = new URLSearchParams({
            employeeId: form.employeeId,
            periodStart: form.periodStart,
            periodEnd: form.periodEnd,
        });

        fetch(`/api/payslips/attendance-summary?${params.toString()}`, {
            signal: controller.signal,
            cache: "no-store",
        })
            .then(async (res) => {
                if (!res.ok) return null;
                return (await res.json()) as {
                    config?: AttendancePenaltyConfig;
                    summary?: EmployeeAttendancePayrollSummary | null;
                };
            })
            .then((data) => {
                if (!data) return;
                if (data.config) setPenaltyConfig(data.config);
                const summary = data.summary ?? null;
                setCreateAttendanceSummary(summary);
                if (summary) {
                    setForm((prev) => ({ ...prev, workingDays: String(summary.effectiveWorkingDays) }));
                    // Sinkronkan potongan kehadiran secara otomatis tanpa duplikasi
                    setDeductions((prev) => mergeAttendancePenaltyDeduction(prev, summary));
                }
            })
            .catch((err) => {
                if ((err as { name?: string })?.name !== "AbortError") {
                    reportClientError("PayrollPage", "Gagal menghitung ringkasan kehadiran karyawan", err);
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setWorkingDaysLoading(false);
                }
            });

        return () => controller.abort();
    }, [form.employeeId, form.periodStart, form.periodEnd]);

    const getEmpName = (empId: string) => employees.find((e) => e.employeeId === empId)?.name || empId;
    const getEmpPosition = (empId: string) => employees.find((e) => e.employeeId === empId)?.position || "-";

    const totalAllowances = allowances.reduce((s, a) => s + a.amount, 0);
    const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);
    const netSalary = Math.max(0, form.basicSalary + totalAllowances + form.overtime - totalDeductions);

    const getItemsAllowances = (items: PayslipItem[] | undefined) => (items ? items.filter((i) => i.type === "ALLOWANCE") : []);
    const getItemsDeductions = (items: PayslipItem[] | undefined) => (items ? items.filter((i) => i.type === "DEDUCTION") : []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (form.periodStart && form.periodEnd && form.periodEnd < form.periodStart) {
            const msg = "Tanggal selesai periode tidak boleh sebelum tanggal mulai.";
            setError(msg);
            toast(msg, "error");
            return;
        }

        setLoading(true);
        setSuccess("");
        setError("");
        const filteredAllowances = allowances.filter((a) => a.name && a.amount > 0);
        const filteredDeductions = deductions.filter((d) => d.name && d.amount > 0);
        const parsedWorkingDays = form.workingDays.trim() === "" ? null : Number(form.workingDays);

        try {
            const res = await fetch("/api/payslips", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    employeeId: form.employeeId,
                    period: form.period,
                    periodStart: form.periodStart || null,
                    periodEnd: form.periodEnd || null,
                    workingDays: parsedWorkingDays !== null && Number.isFinite(parsedWorkingDays) ? Math.round(parsedWorkingDays) : null,
                    basicSalary: form.basicSalary,
                    overtime: form.overtime,
                    notes: form.notes || null,
                    allowances: filteredAllowances,
                    deductions: filteredDeductions,
                    netSalary,
                    issuedDate: toWIBDateString(),
                }),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal membuat slip gaji."));
            }

            const newPayslip = await res.json();
            setSuccess("Slip gaji berhasil dibuat!");
            toast("Slip gaji berhasil dibuat.", "success");
            const resetRange = getDefaultPayrollCutoffRange(selectedPeriod);
            setForm({
                employeeId: "",
                period: selectedPeriod,
                periodStart: resetRange.periodStart,
                periodEnd: resetRange.periodEnd,
                workingDays: "",
                basicSalary: 0,
                overtime: 0,
                notes: "",
            });
            setCreateAttendanceSummary(null);
            setPayslips((prev) => [newPayslip, ...prev]);
        } catch (submitError) {
            reportClientError("PayrollPage", "Gagal membuat slip gaji", submitError, { employeeId: form.employeeId, period: form.period });
            const message = submitError instanceof Error ? submitError.message : "Gagal membuat slip gaji.";
            setError(message);
            toast(message, "error");
        } finally {
            setLoading(false);
        }
    };

    const handleProsesRecap = (emp: Employee) => {
        const range = getDefaultPayrollCutoffRange(selectedPeriod);
        const empOvertime = overtimeRequests
            .filter((o) =>
                o.employeeId === emp.employeeId &&
                o.status === "approved" &&
                isDateInRange(o.date, range.periodStart, range.periodEnd, selectedPeriod)
            )
            .reduce((sum, o) => sum + (o.overtimePay || 0), 0);

        setForm({
            employeeId: emp.employeeId,
            period: selectedPeriod,
            periodStart: range.periodStart,
            periodEnd: range.periodEnd,
            workingDays: "",
            basicSalary: emp.basicSalary || 0,
            overtime: empOvertime,
            notes: "",
        });

        const base = getBaseComponentsForEmployee(emp);
        const recapSummary = recapAttendanceSummaries[emp.employeeId] ?? null;
        setAllowances(base.allowances);
        setDeductions(mergeAttendancePenaltyDeduction(base.deductions, recapSummary));

        setTab("create");
        setSuccess("");
        setError("");
    };

    const fmt = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n);

    // Helper perhitungan estimasi potongan & THP pada Rekap (sudah mencakup Potongan Kehadiran otomatis)
    const getRecapFinancials = (e: Employee) => {
        const empAllowances = e.payrollComponents?.filter((pc) => pc.component.type === "earning").reduce((s, pc) => s + pc.amount, 0) || 0;
        const baseDeds = (e.payrollComponents?.filter((pc) => pc.component.type === "deduction") || []).map((pc) => ({
            name: pc.component.name,
            amount: pc.amount,
        }));
        const attSummary = recapAttendanceSummaries[e.employeeId] ?? null;
        const mergedDeds = mergeAttendancePenaltyDeduction(baseDeds, attSummary);
        const empDeductions = mergedDeds.reduce((s, d) => s + d.amount, 0);
        const empOvertime = overtimeRequests
            .filter((o) =>
                o.employeeId === e.employeeId &&
                o.status === "approved" &&
                isDateInRange(o.date, selectedCutoffRange.periodStart, selectedCutoffRange.periodEnd, selectedPeriod)
            )
            .reduce((sum, o) => sum + (o.overtimePay || 0), 0);
        const estNet = Math.max(0, e.basicSalary + empAllowances + empOvertime - empDeductions);
        return { empAllowances, empDeductions, empOvertime, estNet, attSummary };
    };

    // Filtered data for Recap
    const filteredRecapEmployees = employees.filter((e) => e.isActive).filter((e) => {
        if (search && !e.name.toLowerCase().includes(search.toLowerCase()) && !e.employeeId.toLowerCase().includes(search.toLowerCase())) return false;
        if (filterDept && e.department !== filterDept) return false;
        if (filterDiv && e.division !== filterDiv) return false;
        return true;
    });

    // Filtered data for History
    const filteredHistoryPayslips = payslips.filter((p) => {
        const emp = employees.find((e) => e.employeeId === p.employeeId);
        if (!emp) return true;
        if (search && !emp.name.toLowerCase().includes(search.toLowerCase()) && !emp.employeeId.toLowerCase().includes(search.toLowerCase())) return false;
        if (filterDept && emp.department !== filterDept) return false;
        if (filterDiv && emp.division !== filterDiv) return false;
        if (selectedPeriod && p.period !== selectedPeriod) return false;
        return true;
    });

    const selectedCutoffRange = getDefaultPayrollCutoffRange(selectedPeriod);

    const handleExportHistory = () => {
        const data = filteredHistoryPayslips.map((p) => ({
            employeeId: p.employeeId,
            name: p.employeeName || getEmpName(p.employeeId),
            period: p.period,
            basicSalary: p.basicSalary,
            allowances: getItemsAllowances(p.items).reduce((s: number, a: PayslipItem) => s + a.amount, 0),
            overtime: p.overtime,
            deductions: getItemsDeductions(p.items).reduce((s: number, d: PayslipItem) => s + d.amount, 0),
            netSalary: p.netSalary,
            issuedDate: p.issuedDate,
        }));
        exportToExcel(data, [
            { key: "employeeId", label: "ID Karyawan" },
            { key: "name", label: "Nama" },
            { key: "period", label: "Periode" },
            { key: "basicSalary", label: "Gaji Pokok" },
            { key: "allowances", label: "Total Tunjangan" },
            { key: "overtime", label: "Lembur" },
            { key: "deductions", label: "Total Potongan" },
            { key: "netSalary", label: "Gaji Bersih" },
            { key: "issuedDate", label: "Tanggal Terbit" },
        ], "History_Payroll", "History");
    };

    const handleExportRecapExcel = (targetEmployeeIds?: string[]) => {
        const baseEmployees = targetEmployeeIds && targetEmployeeIds.length > 0
            ? filteredRecapEmployees.filter((e) => targetEmployeeIds.includes(e.employeeId))
            : filteredRecapEmployees;

        const data = baseEmployees.map((e) => {
            const hasPayslip = payslips.some((p) => p.employeeId === e.employeeId && p.period === selectedPeriod);
            const { empAllowances, empDeductions, empOvertime, estNet } = getRecapFinancials(e);

            return {
                employeeId: e.employeeId,
                name: e.name,
                dept: e.department,
                div: e.division || "-",
                period: selectedPeriod,
                basicSalary: e.basicSalary,
                allowances: empAllowances,
                overtime: empOvertime,
                deductions: empDeductions,
                netSalary: estNet,
                status: hasPayslip ? "Sudah Terbit" : "Belum Terbit",
            };
        });

        exportToExcel(data, [
            { key: "employeeId", label: "ID Karyawan" },
            { key: "name", label: "Nama" },
            { key: "dept", label: "Departemen" },
            { key: "div", label: "Divisi" },
            { key: "period", label: "Periode" },
            { key: "basicSalary", label: "Gaji Pokok" },
            { key: "allowances", label: "Total Tunjangan" },
            { key: "overtime", label: "Lembur" },
            { key: "deductions", label: "Total Potongan" },
            { key: "netSalary", label: "Estimasi Gaji Bersih" },
            { key: "status", label: "Status" },
        ], `Recap_Payroll_${selectedPeriod}`, "Recap");
    };

    const handleExportRecapPdf = () => {
        const tableData = filteredRecapEmployees.map((e, idx) => {
            const hasPayslip = payslips.some((p) => p.employeeId === e.employeeId && p.period === selectedPeriod);
            const { empAllowances, empDeductions, empOvertime, estNet } = getRecapFinancials(e);

            return [
                idx + 1,
                e.employeeId,
                e.name,
                e.department,
                e.division || "-",
                fmt(e.basicSalary),
                fmt(empAllowances),
                fmt(empOvertime),
                fmt(empDeductions),
                fmt(estNet),
                hasPayslip ? "Sudah Terbit" : "Belum Terbit"
            ];
        });

        const headers = ["No", "ID", "Nama", "Dept", "Divisi", "Gapok", "Tunj", "Lembur", "Pot", "Est. Bersih", "Stat"];
        import("@/lib/export").then((m) => {
            m.exportToPdfTable(
                tableData,
                headers,
                `REKAPITULASI PAYROLL - ${selectedPeriod}`,
                `Recap_Payroll_${selectedPeriod}`,
                `Filter: ${filterDept || "Semua Dept"}${filterDiv ? " / " + filterDiv : ""}`
            );
        });
    };

    const handleBulkGenerate = (targetEmployeeIds?: string[]) => {
        const range = getDefaultPayrollCutoffRange(selectedPeriod);
        setBulkTargetEmployeeIds(targetEmployeeIds && targetEmployeeIds.length > 0 ? targetEmployeeIds : null);
        setBulkPeriodStart(range.periodStart);
        setBulkPeriodEnd(range.periodEnd);
        setBulkWorkingDaysOverride("");
        setBulkResult(null);
        setShowBulkModal(true);
    };

    const confirmBulk = async () => {
        if (bulkLoading) return;
        if (bulkPeriodStart && bulkPeriodEnd && bulkPeriodEnd < bulkPeriodStart) {
            toast("Tanggal selesai periode tidak boleh sebelum tanggal mulai.", "error");
            return;
        }
        setBulkLoading(true);
        setBulkResult(null);
        try {
            const baseEmployees = bulkTargetEmployeeIds
                ? filteredRecapEmployees.filter((e) => bulkTargetEmployeeIds.includes(e.employeeId))
                : filteredRecapEmployees;

            const toGenerate = baseEmployees
                .filter((e) => !payslips.some((p) => p.employeeId === e.employeeId && p.period === selectedPeriod))
                .map((e) => e.employeeId);

            if (toGenerate.length === 0) {
                setBulkResult({ created: 0, skipped: baseEmployees.length, message: "Semua karyawan sudah memiliki slip gaji untuk periode ini." });
                setBulkLoading(false);
                return;
            }

            const parsedOverride = bulkWorkingDaysOverride.trim() === "" ? null : Number(bulkWorkingDaysOverride);
            const res = await fetch("/api/payslips/bulk", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    period: selectedPeriod,
                    periodStart: bulkPeriodStart || null,
                    periodEnd: bulkPeriodEnd || null,
                    workingDaysOverride: parsedOverride !== null && Number.isFinite(parsedOverride) ? Math.round(parsedOverride) : null,
                    employeeIds: toGenerate,
                }),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Generate massal payroll gagal."));
            }

            const data = (await res.json()) as { created: number; skipped: number; message: string };
            setBulkResult(data);

            if (res.ok && data.created > 0) {
                const freshPayslips = await fetch("/api/payslips").then((r) => r.json());
                if (Array.isArray(freshPayslips)) setPayslips(freshPayslips);
            }
        } catch (err) {
            reportClientError("PayrollPage", "Generate massal payroll gagal", err, { period: selectedPeriod, selectedCount: filteredRecapEmployees.length });
            setBulkResult({ created: 0, skipped: 0, message: "Generate massal payroll belum selesai karena koneksi bermasalah. Periksa internet lalu coba lagi." });
        } finally {
            setBulkLoading(false);
        }
    };

    const handlePayslipPdf = async (p: Payslip) => {
        try {
            await exportPayslipPdf({
                employeeId: p.employeeId,
                employeeName: p.employeeName || getEmpName(p.employeeId),
                employeePosition: p.employeePosition || getEmpPosition(p.employeeId),
                period: p.period,
                periodStart: p.periodStart,
                periodEnd: p.periodEnd,
                workingDays: p.workingDays,
                basicSalary: p.basicSalary,
                overtime: p.overtime,
                allowances: getItemsAllowances(p.items),
                deductions: getItemsDeductions(p.items),
                netSalary: p.netSalary,
                issuedDate: p.issuedDate,
                notes: p.notes,
            });
        } catch (err) {
            reportClientError("PayrollPage", "Gagal mengunduh PDF slip gaji", err, { payslipId: p.id });
            toast("Gagal memproses file PDF slip gaji.", "error");
        }
    };

    const selectedFilterDivision = masterDivisions.find((v) => v.name === filterDiv);
    const availableDepartments = masterDepts.filter((d) => (selectedFilterDivision ? d.divisionId === selectedFilterDivision.id : false));

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Wallet className="w-5 h-5 text-[var(--primary)]" />
                        Payroll
                    </h1>
                    <p className="text-sm text-[var(--text-muted)] mt-1">Kelola dan rekapitulasi gaji karyawan</p>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-[var(--border)]">
                <button onClick={() => setTab("recap")} className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${tab === "recap" ? "border-[var(--primary)] text-[var(--primary)]" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"}`}>
                    <FileSpreadsheet className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />Rekap Payroll
                </button>
                <button onClick={() => setTab("create")} className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${tab === "create" ? "border-[var(--primary)] text-[var(--primary)]" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"}`}>
                    <Plus className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />Buat Slip Gaji
                </button>
                <button onClick={() => setTab("history")} className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${tab === "history" ? "border-[var(--primary)] text-[var(--primary)]" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"}`}>
                    <FileText className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />Riwayat ({payslips.length})
                </button>
            </div>

            {/* Global Filters */}
            {(tab === "recap" || tab === "history") && (
                <PayrollFilters
                    search={search} setSearch={setSearch}
                    filterDiv={filterDiv} setFilterDiv={setFilterDiv}
                    filterDept={filterDept} setFilterDept={setFilterDept}
                    selectedPeriod={selectedPeriod} setSelectedPeriod={setSelectedPeriod}
                    masterDivisions={masterDivisions} availableDepartments={availableDepartments}
                    tab={tab}
                />
            )}

            {tab === "recap" && (
                initialLoading ? (
                    <div className="card p-12 text-center text-[var(--text-muted)]">
                        <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-[var(--primary)] opacity-50" />
                        <p className="text-sm font-medium">Memuat data payroll...</p>
                    </div>
                ) : (
                    <PayrollRecapTab
                        filteredRecapEmployees={filteredRecapEmployees}
                        payslips={payslips}
                        selectedPeriod={selectedPeriod}
                        overtimeRequests={overtimeRequests}
                        attendanceSummaries={recapAttendanceSummaries}
                        fmt={fmt}
                        handleBulkGenerate={handleBulkGenerate}
                        handleExportRecapExcel={handleExportRecapExcel}
                        handleExportRecapPdf={handleExportRecapPdf}
                        handleProsesRecap={handleProsesRecap}
                    />
                )
            )}

            {initialError && (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/30 bg-[var(--destructive)]/10 p-3 text-sm text-[var(--destructive)]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{initialError}</span>
                </div>
            )}

            {tab === "create" && (
                <PayrollCreateTab
                    success={success} error={error} setTab={setTab} handleSubmit={handleSubmit}
                    form={form} setForm={setForm} employees={employees}
                    workingDaysLoading={workingDaysLoading}
                    attendanceSummary={createAttendanceSummary}
                    allowances={allowances} setAllowances={setAllowances}
                    deductions={deductions} setDeductions={setDeductions}
                    totalAllowances={totalAllowances} totalDeductions={totalDeductions}
                    netSalary={netSalary} loading={loading} fmt={fmt}
                />
            )}

            {tab === "history" && (
                initialLoading ? (
                    <div className="card p-12 text-center text-[var(--text-muted)]">
                        <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-[var(--primary)] opacity-50" />
                        <p className="text-sm font-medium">Memuat riwayat payroll...</p>
                    </div>
                ) : (
                    <PayrollHistoryTab
                        filteredHistoryPayslips={filteredHistoryPayslips}
                        employees={employees}
                        setPayslips={setPayslips}
                        setSelected={setSelected}
                        handlePayslipPdf={handlePayslipPdf}
                        handleExportHistory={handleExportHistory}
                        fmt={fmt}
                    />
                )
            )}

            <PayrollBulkModal
                showBulkModal={showBulkModal} setShowBulkModal={setShowBulkModal}
                bulkLoading={bulkLoading} bulkResult={bulkResult}
                selectedPeriod={selectedPeriod}
                bulkPeriodStart={bulkPeriodStart} setBulkPeriodStart={setBulkPeriodStart}
                bulkPeriodEnd={bulkPeriodEnd} setBulkPeriodEnd={setBulkPeriodEnd}
                bulkWorkingDaysOverride={bulkWorkingDaysOverride} setBulkWorkingDaysOverride={setBulkWorkingDaysOverride}
                penaltyConfig={penaltyConfig}
                fmt={fmt}
                filteredRecapEmployees={
                    bulkTargetEmployeeIds
                        ? filteredRecapEmployees.filter((e) => bulkTargetEmployeeIds.includes(e.employeeId))
                        : filteredRecapEmployees
                }
                payslips={payslips} confirmBulk={confirmBulk} setTab={setTab}
            />

            <PayrollPayslipModal
                selected={selected} setSelected={setSelected}
                getEmpName={getEmpName} getEmpPosition={getEmpPosition} fmt={fmt}
                getItemsAllowances={getItemsAllowances} getItemsDeductions={getItemsDeductions}
                handlePayslipPdf={handlePayslipPdf}
            />
        </div>
    );
}
