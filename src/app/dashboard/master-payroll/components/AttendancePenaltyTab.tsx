"use client";

import { useEffect, useMemo, useState } from "react";
import {
    Calculator, Check, Loader2, ShieldAlert, Sliders, Info, RotateCcw, UserCog
} from "lucide-react";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { LEAVE_TYPE_OPTIONS, type LeaveType } from "@/lib/constants/leaveLabels";
import {
    computeAttendancePenaltyAmount,
    getPenaltyModeLabel,
    type AttendancePenaltyConfig,
    type AttendancePenaltyMode,
} from "@/lib/payrollPenalty";
import type { EmployeePayrollRow, PayrollComponentItem } from "../types";

interface Props {
    config: AttendancePenaltyConfig;
    components: PayrollComponentItem[];
    employees: EmployeePayrollRow[];
    onSaved: (saved: AttendancePenaltyConfig) => void;
    onOpenEmployeeOverride: (employeeId: string) => void;
    fmt: (n: number) => string;
}

export function AttendancePenaltyTab({
    config,
    components,
    employees,
    onSaved,
    onOpenEmployeeOverride,
    fmt,
}: Props) {
    const toast = useToast();
    const [mode, setMode] = useState<AttendancePenaltyMode>(config.mode);
    const [fixedAmountPerDay, setFixedAmountPerDay] = useState<number>(config.fixedAmountPerDay);
    const [excludeNationalHolidays, setExcludeNationalHolidays] = useState<boolean>(config.excludeNationalHolidays);
    const [exemptLeaveTypes, setExemptLeaveTypes] = useState<LeaveType[]>(config.exemptLeaveTypes);
    const [componentName, setComponentName] = useState<string>(config.componentName);
    const [employeeOverrides, setEmployeeOverrides] = useState(config.employeeOverrides);
    const [saving, setSaving] = useState(false);

    // Live simulation inputs
    const [simBasic, setSimBasic] = useState(3450000);
    const [simWorkDays, setSimWorkDays] = useState(23);
    const [simAbsentDays, setSimAbsentDays] = useState(5);

    useEffect(() => {
        setMode(config.mode);
        setFixedAmountPerDay(config.fixedAmountPerDay);
        setExcludeNationalHolidays(config.excludeNationalHolidays);
        setExemptLeaveTypes(config.exemptLeaveTypes);
        setComponentName(config.componentName);
        setEmployeeOverrides(config.employeeOverrides);
    }, [config]);

    const attendanceComponents = useMemo(
        () =>
            components.filter(
                (c) => c.type === "deduction" && /kehadiran|absen/i.test(c.name)
            ),
        [components]
    );

    const resolvedComponentName = useMemo(() => {
        if (attendanceComponents.some((c) => c.name === componentName)) {
            return componentName;
        }
        return attendanceComponents[0]?.name || "Potongan Kehadiran";
    }, [attendanceComponents, componentName]);

    const toggleLeaveType = (lt: LeaveType) => {
        setExemptLeaveTypes((prev) =>
            prev.includes(lt) ? prev.filter((item) => item !== lt) : [...prev, lt]
        );
    };

    const removeEmployeeOverride = (empId: string) => {
        setEmployeeOverrides((prev) => {
            const next = { ...prev };
            delete next[empId];
            return next;
        });
    };

    const simulation = useMemo(() => {
        const calc = computeAttendancePenaltyAmount({
            rule: { mode, fixedAmountPerDay, isOverride: false },
            basicSalary: simBasic,
            scheduledWorkDays: simWorkDays,
            absentDays: simAbsentDays,
        });
        return {
            ...calc,
            effectiveWorkingDays: Math.max(0, simWorkDays - simAbsentDays),
        };
    }, [mode, fixedAmountPerDay, simBasic, simWorkDays, simAbsentDays]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await fetch("/api/master/payroll-settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    mode,
                    fixedAmountPerDay: Math.max(0, Math.round(fixedAmountPerDay || 0)),
                    excludeNationalHolidays,
                    exemptLeaveTypes,
                    componentName: resolvedComponentName,
                    employeeOverrides,
                }),
            });

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan aturan potongan kehadiran."));
            }

            const saved = (await res.json()) as AttendancePenaltyConfig;
            onSaved(saved);
            toast("Aturan potongan kehadiran berhasil disimpan.", "success");
        } catch (err) {
            reportClientError("AttendancePenaltyTab", "Gagal menyimpan aturan potongan kehadiran", err);
            toast(err instanceof Error ? err.message : "Gagal menyimpan aturan potongan kehadiran.", "error");
        } finally {
            setSaving(false);
        }
    };

    const overrideEntries = useMemo(() => {
        return Object.entries(employeeOverrides).map(([empId, rule]) => {
            const emp = employees.find((e) => e.employeeId === empId);
            return {
                employeeId: empId,
                name: emp?.name || empId,
                position: emp?.position || "-",
                rule,
            };
        });
    }, [employeeOverrides, employees]);

    return (
        <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Kolom Kiri: Pengaturan Aturan */}
                <div className="lg:col-span-7 space-y-5">
                    {/* 1. Pilihan Mode Perhitungan */}
                    <div className="card p-5 space-y-4">
                        <div className="flex items-center gap-2">
                            <Sliders className="w-4 h-4 text-[var(--primary)]" />
                            <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                                Mode Penalti Tidak Masuk (Alpa)
                            </h2>
                        </div>

                        <div className="grid grid-cols-1 gap-3">
                            {(
                                [
                                    {
                                        value: "fixed" as const,
                                        title: "Nominal Tetap per Hari (IDR / Hari)",
                                        desc: "HR menentukan tarif rupiah tetap untuk setiap hari kerja tidak masuk (alpa). Contoh: Rp 150.000 × 5 hari = Rp 750.000.",
                                    },
                                    {
                                        value: "prorata" as const,
                                        title: "Prorata Gaji Pokok (Otomatis)",
                                        desc: "Dihitung otomatis: (Gaji Pokok ÷ Jumlah Hari Kerja Jadwal Periode) × Jumlah Hari Tidak Masuk.",
                                    },
                                    {
                                        value: "disabled" as const,
                                        title: "Manual (Non-aktif)",
                                        desc: "Sistem tidak mengisi potongan kehadiran otomatis. HR mengetik nominal potongan sendiri saat membuat slip gaji.",
                                    },
                                ] as const
                            ).map((option) => {
                                const active = mode === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() => setMode(option.value)}
                                        className={`text-left p-3.5 rounded-xl border transition-all ${
                                            active
                                                ? "border-[var(--primary)] bg-[var(--primary)]/5 ring-1 ring-[var(--primary)]/30"
                                                : "border-[var(--border)] hover:bg-[var(--secondary)]/40"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-sm font-bold text-[var(--text-primary)]">{option.title}</span>
                                            <span className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                                active ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[var(--border)]"
                                            }`}>
                                                {active && <Check className="w-2.5 h-2.5" />}
                                            </span>
                                        </div>
                                        <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">{option.desc}</p>
                                    </button>
                                );
                            })}
                        </div>

                        {mode === "fixed" && (
                            <div className="form-group !mb-0 pt-2">
                                <label className="form-label font-semibold">Tarif Potongan per Hari Tidak Masuk (Rp)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--text-muted)]">Rp</span>
                                    <input
                                        type="number"
                                        min={0}
                                        className="form-input pl-9"
                                        value={fixedAmountPerDay || ""}
                                        onChange={(e) => setFixedAmountPerDay(Number(e.target.value) || 0)}
                                        placeholder="Contoh: 150000"
                                        required
                                    />
                                </div>
                                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                    Tarif global default ini dapat di-override khusus per karyawan di tab <b>Gaji Karyawan</b>.
                                </p>
                            </div>
                        )}
                    </div>

                    {/* 2. Komponen Tujuan & Pengecualian */}
                    <div className="card p-5 space-y-4">
                        <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                            Komponen Tujuan & Pengecualian
                        </h2>

                        <div className="form-group !mb-0">
                            <label className="form-label">Komponen Potongan di Slip Gaji</label>
                            {attendanceComponents.length > 1 ? (
                                <select
                                    className="form-select text-xs"
                                    value={resolvedComponentName}
                                    onChange={(e) => setComponentName(e.target.value)}
                                >
                                    {attendanceComponents.map((c) => (
                                        <option key={c.id} value={c.name}>{c.name}</option>
                                    ))}
                                </select>
                            ) : (
                                <div className="flex items-center justify-between px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--secondary)]/50 text-xs">
                                    <span className="font-semibold text-[var(--text-primary)]">{resolvedComponentName}</span>
                                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-red-50 text-red-600">
                                        Khusus Kehadiran
                                    </span>
                                </div>
                            )}
                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                Otomatis masuk ke baris <b>{resolvedComponentName}</b> pada slip gaji resmi (tidak memengaruhi PPh 21, BPJS, atau potongan lainnya).
                            </p>
                        </div>

                        <div className="pt-2 border-t border-[var(--border)] space-y-3">
                            <label className="flex items-start gap-2.5 cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 rounded border-[var(--border)]"
                                    checked={excludeNationalHolidays}
                                    onChange={(e) => setExcludeNationalHolidays(e.target.checked)}
                                />
                                <span className="text-xs">
                                    <strong className="text-[var(--text-primary)] block">Kecualikan Hari Libur Nasional & Cuti Bersama</strong>
                                    <span className="text-[var(--text-muted)]">
                                        Tanggal merah resmi dari kalender WITS tidak dihitung sebagai hari kerja maupun hari tidak masuk.
                                    </span>
                                </span>
                            </label>

                            <div className="space-y-2 pt-2">
                                <p className="text-xs font-semibold text-[var(--text-primary)]">
                                    Jenis Cuti / Izin Disetujui (Approved) yang Bebas Potongan:
                                </p>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                    {LEAVE_TYPE_OPTIONS.map((opt) => {
                                        const checked = exemptLeaveTypes.includes(opt.value);
                                        return (
                                            <label
                                                key={opt.value}
                                                className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                                    checked
                                                        ? "border-green-300 bg-green-50/70 text-green-900 font-medium"
                                                        : "border-[var(--border)] text-[var(--text-secondary)]"
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleLeaveType(opt.value)}
                                                />
                                                <span>{opt.label}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                    Jenis cuti yang tidak dicentang tetap akan dihitung sebagai hari potongan walau pengajuannya disetujui.
                                </p>
                            </div>
                        </div>

                        <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs text-blue-900 flex items-start gap-2">
                            <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
                            <span>
                                Hari libur mingguan sesuai <b>Master Shift / Roster</b> karyawan serta tanggal yang belum berlalu (masa depan) tidak pernah dihitung tidak masuk.
                            </span>
                        </div>
                    </div>
                </div>

                {/* Kolom Kanan: Simulasi & Override Karyawan */}
                <div className="lg:col-span-5 space-y-5">
                    {/* Simulasi Live */}
                    <div className="card p-5 space-y-4">
                        <div className="flex items-center gap-2">
                            <Calculator className="w-4 h-4 text-[var(--primary)]" />
                            <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                                Simulasi Perhitungan
                            </h2>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="form-group !mb-0">
                                <label className="form-label text-[11px]">Gaji Pokok (Rp)</label>
                                <input
                                    type="number"
                                    min={0}
                                    className="form-input text-xs"
                                    value={simBasic || ""}
                                    onChange={(e) => setSimBasic(Number(e.target.value) || 0)}
                                />
                            </div>
                            <div className="form-group !mb-0">
                                <label className="form-label text-[11px]">Hari Kerja Shift</label>
                                <input
                                    type="number"
                                    min={1}
                                    max={31}
                                    className="form-input text-xs"
                                    value={simWorkDays || ""}
                                    onChange={(e) => setSimWorkDays(Number(e.target.value) || 1)}
                                />
                            </div>
                            <div className="form-group !mb-0">
                                <label className="form-label text-[11px]">Hari Alpa</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={31}
                                    className="form-input text-xs"
                                    value={simAbsentDays}
                                    onChange={(e) => setSimAbsentDays(Number(e.target.value) || 0)}
                                />
                            </div>
                        </div>

                        <div className="rounded-xl p-4 bg-[var(--secondary)]/60 border border-[var(--border)] space-y-2 text-xs">
                            <div className="flex justify-between">
                                <span className="text-[var(--text-muted)]">Mode Aktif</span>
                                <span className="font-semibold text-[var(--text-primary)]">{getPenaltyModeLabel(mode)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-[var(--text-muted)]">Tarif per Hari Alpa</span>
                                <span className="font-semibold">{fmt(simulation.dailyRate)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-[var(--text-muted)]">Jumlah Hari Kerja di PDF</span>
                                <span className="font-semibold text-[var(--text-primary)]">{simulation.effectiveWorkingDays} Hari</span>
                            </div>
                            <div className="flex justify-between pt-2 border-t border-[var(--border)] text-sm font-bold">
                                <span>{resolvedComponentName}</span>
                                <span className="text-red-600">-{fmt(simulation.penaltyAmount)}</span>
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] pt-1">{simulation.formulaLabel}</p>
                        </div>
                    </div>

                    {/* Daftar Override Per Karyawan */}
                    <div className="card p-5 space-y-3">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <UserCog className="w-4 h-4 text-[var(--primary)]" />
                                <h2 className="text-sm font-bold text-[var(--text-primary)] uppercase tracking-wider">
                                    Override Khusus Karyawan ({overrideEntries.length})
                                </h2>
                            </div>
                        </div>

                        {overrideEntries.length === 0 ? (
                            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                                Seluruh karyawan saat ini mengikuti aturan global di atas. Untuk memberi tarif khusus pada karyawan tertentu, buka tab <b>Gaji Karyawan</b> → <b>Atur Gaji</b>.
                            </p>
                        ) : (
                            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                {overrideEntries.map((item) => (
                                    <div key={item.employeeId} className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[var(--border)] text-xs">
                                        <div className="min-w-0">
                                            <p className="font-semibold text-[var(--text-primary)] truncate">{item.name}</p>
                                            <p className="text-[10px] text-[var(--text-muted)]">
                                                {item.rule.mode === "fixed"
                                                    ? `Tetap: ${fmt(item.rule.fixedAmountPerDay)}/hari`
                                                    : getPenaltyModeLabel(item.rule.mode)}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => onOpenEmployeeOverride(item.employeeId)}
                                                className="btn btn-ghost btn-sm !px-2 text-[var(--primary)] text-[11px]"
                                            >
                                                Ubah
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => removeEmployeeOverride(item.employeeId)}
                                                className="btn btn-ghost btn-sm !p-1.5 text-red-500"
                                                title="Reset ke aturan global (simpan untuk menerapkan)"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                        <span>
                            Perubahan aturan berlaku pada perhitungan <b>Rekap Payroll</b>, <b>Buat Slip Gaji</b> (tetap bisa diedit manual), dan <b>Generate Massal</b> berikutnya. Arsip slip gaji yang sudah terbit tidak berubah.
                        </span>
                    </div>

                    <button type="submit" className="btn btn-primary w-full btn-lg" disabled={saving}>
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        Simpan Aturan Potongan Kehadiran
                    </button>
                </div>
            </div>
        </form>
    );
}
