"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Settings, Layers, Users, Sliders, Loader2, AlertCircle } from "lucide-react";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { DEFAULT_ATTENDANCE_PENALTY_CONFIG, type AttendancePenaltyConfig } from "@/lib/payrollPenalty";
import type { EmployeePayrollRow, MasterPayrollTab, PayrollComponentItem } from "./types";
import { PayrollComponentsTab } from "./components/PayrollComponentsTab";
import { EmployeePayrollTab } from "./components/EmployeePayrollTab";
import { AttendancePenaltyTab } from "./components/AttendancePenaltyTab";

function MasterPayrollContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const toast = useToast();

    const queryTab = searchParams.get("tab");
    const queryEmployeeId = searchParams.get("employeeId");

    const [activeTab, setActiveTab] = useState<MasterPayrollTab>(
        queryTab === "employees" || queryTab === "penalty" || queryTab === "components"
            ? queryTab
            : "components"
    );
    const [pendingEmployeeId, setPendingEmployeeId] = useState<string | null>(queryEmployeeId);

    const [components, setComponents] = useState<PayrollComponentItem[]>([]);
    const [employees, setEmployees] = useState<EmployeePayrollRow[]>([]);
    const [penaltyConfig, setPenaltyConfig] = useState<AttendancePenaltyConfig>(DEFAULT_ATTENDANCE_PENALTY_CONFIG);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");

    useEffect(() => {
        if (queryTab === "employees" || queryTab === "penalty" || queryTab === "components") {
            setActiveTab(queryTab);
        }
        if (queryEmployeeId) {
            setPendingEmployeeId(queryEmployeeId);
        }
    }, [queryTab, queryEmployeeId]);

    const fetchAll = useCallback(async () => {
        setLoadError("");
        try {
            const res = await fetch("/api/master/employee-payroll", { cache: "no-store" });
            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal memuat data Master Payroll."));
            }
            const data = (await res.json()) as {
                employees?: EmployeePayrollRow[];
                components?: PayrollComponentItem[];
                penaltyConfig?: AttendancePenaltyConfig;
            };
            if (Array.isArray(data.employees)) setEmployees(data.employees);
            if (Array.isArray(data.components)) setComponents(data.components);
            if (data.penaltyConfig) setPenaltyConfig(data.penaltyConfig);
        } catch (err) {
            reportClientError("MasterPayrollPage", "Gagal memuat data Master Payroll", err);
            const message = err instanceof Error ? err.message : "Gagal memuat data Master Payroll.";
            setLoadError(message);
            toast(message, "error");
        } finally {
            setLoading(false);
        }
    }, [toast]);

    useEffect(() => {
        void fetchAll();
    }, [fetchAll]);

    const switchTab = (tab: MasterPayrollTab) => {
        setActiveTab(tab);
        router.replace(`/dashboard/master-payroll?tab=${tab}`, { scroll: false });
    };

    const handleOpenEmployeeOverride = (employeeId: string) => {
        setPendingEmployeeId(employeeId);
        setActiveTab("employees");
        router.replace(`/dashboard/master-payroll?tab=employees&employeeId=${encodeURIComponent(employeeId)}`, {
            scroll: false,
        });
    };

    const fmt = (n: number) =>
        new Intl.NumberFormat("id-ID", {
            style: "currency",
            currency: "IDR",
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
        }).format(n);

    const unconfiguredCount = employees.filter(
        (e) => e.basicSalary <= 0 && e.payrollComponents.length === 0
    ).length;

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Settings className="w-5 h-5 text-[var(--primary)]" />
                        Pengaturan Payroll
                    </h1>
                    <p className="text-sm text-[var(--text-muted)] mt-1">
                        Kelola komponen gaji, struktur gaji per karyawan, dan aturan potongan kehadiran dalam satu tempat
                    </p>
                </div>
            </div>

            {/* 3 Tabs */}
            <div className="flex border-b border-[var(--border)] overflow-x-auto">
                <button
                    type="button"
                    onClick={() => switchTab("components")}
                    className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                        activeTab === "components"
                            ? "border-[var(--primary)] text-[var(--primary)]"
                            : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    }`}
                >
                    <Layers className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
                    Komponen Gaji ({components.length})
                </button>
                <button
                    type="button"
                    onClick={() => switchTab("employees")}
                    className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                        activeTab === "employees"
                            ? "border-[var(--primary)] text-[var(--primary)]"
                            : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    }`}
                >
                    <Users className="w-3.5 h-3.5" />
                    Gaji Karyawan ({employees.length})
                    {unconfiguredCount > 0 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            {unconfiguredCount} belum
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => switchTab("penalty")}
                    className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                        activeTab === "penalty"
                            ? "border-[var(--primary)] text-[var(--primary)]"
                            : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    }`}
                >
                    <Sliders className="w-3.5 h-3.5" />
                    Potongan Kehadiran
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        penaltyConfig.mode === "disabled"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-green-100 text-green-700"
                    }`}>
                        {penaltyConfig.mode === "disabled" ? "Manual" : "Aktif"}
                    </span>
                </button>
            </div>

            {loadError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{loadError}</span>
                </div>
            )}

            {loading ? (
                <div className="flex justify-center py-14">
                    <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
                </div>
            ) : (
                <>
                    {activeTab === "components" && (
                        <PayrollComponentsTab
                            components={components}
                            onRefresh={fetchAll}
                            fmt={fmt}
                        />
                    )}

                    {activeTab === "employees" && (
                        <EmployeePayrollTab
                            employees={employees}
                            components={components}
                            penaltyConfig={penaltyConfig}
                            initialEmployeeId={pendingEmployeeId}
                            onConsumedInitialEmployee={() => setPendingEmployeeId(null)}
                            onEmployeeUpdated={(updated) =>
                                setEmployees((prev) =>
                                    prev.map((emp) => (emp.employeeId === updated.employeeId ? updated : emp))
                                )
                            }
                            onRefreshAll={fetchAll}
                            fmt={fmt}
                        />
                    )}

                    {activeTab === "penalty" && (
                        <AttendancePenaltyTab
                            config={penaltyConfig}
                            components={components}
                            employees={employees}
                            onSaved={(saved) => {
                                setPenaltyConfig(saved);
                                void fetchAll();
                            }}
                            onOpenEmployeeOverride={handleOpenEmployeeOverride}
                            fmt={fmt}
                        />
                    )}
                </>
            )}
        </div>
    );
}

export default function MasterPayrollPage() {
    return (
        <Suspense
            fallback={
                <div className="flex justify-center py-14">
                    <Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" />
                </div>
            }
        >
            <MasterPayrollContent />
        </Suspense>
    );
}
