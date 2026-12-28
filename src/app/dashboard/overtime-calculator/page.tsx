"use client";

import { useState, useMemo } from "react";
import {
    Calculator,
    Clock4,
    CalendarCheck,
    DollarSign,
    Info,
    ArrowRight,
} from "lucide-react";
import { Table, TableHeader, TableBody, TableRow, TableHead } from "@/components/ui/table";
import { NoticeBox } from "@/components/ui/NoticeBox";
import {
    calculateOvertimePay,
    getHolidayTierLabels,
    PP35_MAX_WORKDAY_HOURS_PER_DAY,
    PP35_MAX_WORKDAY_HOURS_PER_WEEK,
    resolveOvertimeBaseMonthlyWage,
    type OvertimeWageBasisMode,
    type WorkDaySystem,
} from "@/lib/services/overtimeCalcService";

const fmt = (n: number) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(n);

const fmtDecimal = (n: number) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

export default function OvertimeCalculatorPage() {
    const [wageMode, setWageMode] = useState<OvertimeWageBasisMode>("monthly");
    const [basicAndFixedSalary, setBasicAndFixedSalary] = useState(5_190_000);
    const [variableAllowance, setVariableAllowance] = useState(0);
    const [dailyWage, setDailyWage] = useState(200_000);
    const [pieceRateAverage, setPieceRateAverage] = useState(4_000_000);
    const [minimumWage, setMinimumWage] = useState(2_500_000);

    const [hours, setHours] = useState(3);
    const [isHoliday, setIsHoliday] = useState(false);
    const [workDaySystem, setWorkDaySystem] = useState<WorkDaySystem>(5);
    const [isShortestWorkday, setIsShortestWorkday] = useState(false);

    const wageBasis = useMemo(
        () =>
            resolveOvertimeBaseMonthlyWage({
                mode: wageMode,
                basicSalary: basicAndFixedSalary,
                variableAllowances: variableAllowance,
                dailyWage,
                workDaySystem,
                pieceRateMonthlyAverage: pieceRateAverage,
                minimumWage,
            }),
        [wageMode, basicAndFixedSalary, variableAllowance, dailyWage, workDaySystem, pieceRateAverage, minimumWage],
    );

    const effectiveShortest = isHoliday && workDaySystem === 6 && isShortestWorkday;

    const result = useMemo(
        () =>
            calculateOvertimePay({
                monthlySalary: wageBasis.baseMonthlyWage,
                hours,
                isHoliday,
                workDaySystem,
                isShortestWorkday: effectiveShortest,
            }),
        [wageBasis.baseMonthlyWage, hours, isHoliday, workDaySystem, effectiveShortest],
    );

    const holidayTierLabels = useMemo(
        () => getHolidayTierLabels(workDaySystem, effectiveShortest),
        [workDaySystem, effectiveShortest],
    );

    const exceedsWorkdayDailyLimit = !isHoliday && hours > PP35_MAX_WORKDAY_HOURS_PER_DAY;

    return (
        <div className="space-y-6 animate-[fadeIn_0.5s_ease]">
            <div>
                <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
                    <Calculator className="w-5 h-5 text-[var(--primary)]" />
                    Kalkulator Lembur
                </h1>
                <p className="text-sm text-[var(--text-muted)] mt-1">
                    Simulasi perhitungan upah kerja lembur sesuai PP No. 35 Tahun 2021 (Pasal 26 – Pasal 33)
                </p>
            </div>

            {/* Info Card */}
            <div className="card p-4 bg-blue-50 border-blue-200 flex items-start gap-3">
                <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div className="text-xs text-blue-800 space-y-1">
                    <p>
                        <strong>Upah Sejam</strong> = 1/173 × Dasar Upah Bulanan (100% Upah Pokok + Tunjangan Tetap; atau
                        minimal 75% total upah bila ada tunjangan tidak tetap dan porsi tetap &lt; 75%).
                    </p>
                    <p>
                        <strong>Hari Kerja (5/6 hari):</strong> Jam ke-1 = 1,5×, Jam ke-2+ = 2× (batas Pasal 26: maks{" "}
                        {PP35_MAX_WORKDAY_HOURS_PER_DAY} jam/hari &amp; {PP35_MAX_WORKDAY_HOURS_PER_WEEK} jam/minggu).
                    </p>
                    <p>
                        <strong>Hari Libur (5 hari kerja):</strong> Jam 1–8 = 2×, Jam 9 = 3×, Jam 10–12 = 4×.
                    </p>
                    <p>
                        <strong>Hari Libur (6 hari kerja):</strong> Jam 1–7 = 2×, Jam 8 = 3×, Jam 9–11 = 4× ·{" "}
                        <strong>Hari Kerja Terpendek (mis. Sabtu):</strong> Jam 1–5 = 2×, Jam 6 = 3×, Jam 7–9 = 4×.
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Input */}
                <div className="card p-6 space-y-5">
                    <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <Clock4 className="w-4 h-4 text-[var(--primary)]" /> Input Simulasi
                    </h2>

                    {/* Mode Dasar Upah (Pasal 32 - 33) */}
                    <div className="form-group !mb-0">
                        <label className="form-label">Jenis Pengupahan (Pasal 32 – 33)</label>
                        <div className="grid grid-cols-3 gap-2">
                            {(
                                [
                                    { key: "monthly", label: "Bulanan" },
                                    { key: "daily", label: "Harian" },
                                    { key: "piece_rate", label: "Satuan Hasil" },
                                ] as const
                            ).map((m) => (
                                <button
                                    key={m.key}
                                    type="button"
                                    onClick={() => setWageMode(m.key)}
                                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-all ${
                                        wageMode === m.key
                                            ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                                            : "bg-[var(--card)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--primary)]"
                                    }`}
                                >
                                    {m.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {wageMode === "monthly" && (
                        <div className="space-y-4">
                            <div className="form-group !mb-0">
                                <label className="form-label">Upah Pokok + Tunjangan Tetap (per bulan)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] font-semibold">
                                        Rp
                                    </span>
                                    <input
                                        type="number"
                                        className="form-input pl-10"
                                        value={basicAndFixedSalary}
                                        onChange={(e) => setBasicAndFixedSalary(Math.max(0, Number(e.target.value)))}
                                        min={0}
                                    />
                                </div>
                            </div>

                            <div className="form-group !mb-0">
                                <label className="form-label">Tunjangan Tidak Tetap (opsional)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] font-semibold">
                                        Rp
                                    </span>
                                    <input
                                        type="number"
                                        className="form-input pl-10"
                                        value={variableAllowance}
                                        onChange={(e) => setVariableAllowance(Math.max(0, Number(e.target.value)))}
                                        min={0}
                                    />
                                </div>
                                {wageBasis.appliedRule === "floor_75_percent" && (
                                    <p className="text-[11px] text-amber-700 mt-1 font-medium">
                                        Pasal 32(4): Porsi tetap ({Math.round(wageBasis.fixedRatio * 100)}%) &lt; 75% total
                                        upah → dasar perhitungan otomatis menggunakan 75% total upah (
                                        {fmt(wageBasis.baseMonthlyWage)}).
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {wageMode === "daily" && (
                        <div className="form-group !mb-0">
                            <label className="form-label">Upah Harian</label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] font-semibold">
                                    Rp
                                </span>
                                <input
                                    type="number"
                                    className="form-input pl-10"
                                    value={dailyWage}
                                    onChange={(e) => setDailyWage(Math.max(0, Number(e.target.value)))}
                                    min={0}
                                />
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                Pasal 33(1): Konversi upah sebulan = Upah harian × {workDaySystem === 6 ? 25 : 21} (
                                {workDaySystem} hari kerja) = <strong>{fmt(wageBasis.baseMonthlyWage)}</strong>
                            </p>
                        </div>
                    )}

                    {wageMode === "piece_rate" && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="form-group !mb-0">
                                <label className="form-label">Rata-rata 12 Bulan Terakhir</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] font-semibold">
                                        Rp
                                    </span>
                                    <input
                                        type="number"
                                        className="form-input pl-10"
                                        value={pieceRateAverage}
                                        onChange={(e) => setPieceRateAverage(Math.max(0, Number(e.target.value)))}
                                        min={0}
                                    />
                                </div>
                            </div>
                            <div className="form-group !mb-0">
                                <label className="form-label">Upah Minimum (UMK/UMP)</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] font-semibold">
                                        Rp
                                    </span>
                                    <input
                                        type="number"
                                        className="form-input pl-10"
                                        value={minimumWage}
                                        onChange={(e) => setMinimumWage(Math.max(0, Number(e.target.value)))}
                                        min={0}
                                    />
                                </div>
                            </div>
                            {wageBasis.appliedRule === "piece_rate_min_wage" && (
                                <p className="sm:col-span-2 text-[11px] text-amber-700 font-medium">
                                    Pasal 33(3): Rata-rata 12 bulan di bawah upah minimum → menggunakan UMK/UMP (
                                    {fmt(wageBasis.baseMonthlyWage)}).
                                </p>
                            )}
                        </div>
                    )}

                    <div className="p-3 rounded-lg bg-[var(--secondary)]/60 flex items-center justify-between text-xs">
                        <div>
                            <p className="text-[var(--text-muted)]">Dasar Upah Bulanan</p>
                            <p className="font-bold text-[var(--text-primary)]">{fmt(wageBasis.baseMonthlyWage)}</p>
                        </div>
                        <div className="text-right">
                            <p className="text-[var(--text-muted)]">Upah Sejam (1/173)</p>
                            <p className="font-bold text-[var(--primary)]">{fmtDecimal(result.hourlyRateExact)}</p>
                        </div>
                    </div>

                    <div className="form-group !mb-0">
                        <label className="form-label">Sistem Hari Kerja</label>
                        <div className="flex gap-2">
                            {([5, 6] as const).map((sys) => (
                                <button
                                    key={sys}
                                    type="button"
                                    onClick={() => {
                                        setWorkDaySystem(sys);
                                        if (sys === 5) setIsShortestWorkday(false);
                                    }}
                                    className={`flex-1 px-4 py-2.5 rounded-lg text-xs font-semibold border transition-all ${
                                        workDaySystem === sys
                                            ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                                            : "bg-[var(--card)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--primary)]"
                                    }`}
                                >
                                    {sys} Hari Kerja (40 jam/minggu)
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="form-group !mb-0">
                        <label className="form-label">Jumlah Jam Lembur</label>
                        <input
                            type="number"
                            className="form-input"
                            value={hours}
                            onChange={(e) => setHours(Math.max(0, Number(e.target.value)))}
                            min={0.5}
                            max={12}
                            step={0.5}
                        />
                        {exceedsWorkdayDailyLimit && (
                            <div className="mt-2">
                                <NoticeBox kind="warning">
                                    Durasi {hours} jam melebihi batas lembur hari kerja {PP35_MAX_WORKDAY_HOURS_PER_DAY} jam/hari
                                    (PP No. 35 Tahun 2021 Pasal 26). Perhitungan simulasi tetap ditampilkan.
                                </NoticeBox>
                            </div>
                        )}
                    </div>

                    <div className="form-group !mb-0">
                        <label className="form-label">Tipe Hari</label>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setIsHoliday(false)}
                                className={`flex-1 px-4 py-2.5 rounded-lg text-xs font-semibold border transition-all ${
                                    !isHoliday
                                        ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                                        : "bg-[var(--card)] text-[var(--text-secondary)] border-[var(--border)] hover:border-[var(--primary)]"
                                }`}
                            >
                                Hari Kerja Biasa
                            </button>
                            <button
                                type="button"
                                onClick={() => setIsHoliday(true)}
                                className={`flex-1 px-4 py-2.5 rounded-lg text-xs font-semibold border transition-all ${
                                    isHoliday
                                        ? "bg-orange-500 text-white border-orange-500"
                                        : "bg-[var(--card)] text-[var(--text-secondary)] border-[var(--border)] hover:border-orange-500"
                                }`}
                            >
                                Hari Libur / Istirahat
                            </button>
                        </div>
                    </div>

                    {isHoliday && workDaySystem === 6 && (
                        <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50/70 border border-amber-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={isShortestWorkday}
                                onChange={(e) => setIsShortestWorkday(e.target.checked)}
                                className="w-4 h-4 rounded accent-[var(--primary)] mt-0.5"
                            />
                            <span className="text-xs text-amber-900">
                                <strong>Hari libur resmi jatuh pada hari kerja terpendek</strong> (mis. Sabtu 5 jam) —
                                berlaku tarif Pasal 31(2)(b): Jam 1–5 (2×), Jam 6 (3×), Jam 7–9 (4×).
                            </span>
                        </label>
                    )}
                </div>

                {/* Result */}
                <div className="card p-6 space-y-5">
                    <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <DollarSign className="w-4 h-4 text-green-600" /> Hasil Perhitungan
                    </h2>

                    {result.breakdown.length === 0 ? (
                        <div className="p-8 text-center text-sm text-[var(--text-muted)]">
                            Masukkan dasar upah dan jumlah jam untuk melihat hasil perhitungan.
                        </div>
                    ) : (
                        <>
                            {/* Ringkasan Per Tier (seragam dengan kolom Export PDF) */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                                {!isHoliday ? (
                                    <>
                                        <div className="p-2.5 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">Jam ke-1 (1,5×)</p>
                                            <p className="font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {fmtDecimal(result.tiers.workdayFirstPayExact)}
                                            </p>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">Jam ke-2 dst (2×)</p>
                                            <p className="font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {fmtDecimal(result.tiers.workdayNextPayExact)}
                                            </p>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">Total Pengali</p>
                                            <p className="font-bold text-[var(--primary)] mt-0.5 tabular-nums">
                                                {result.tiers.totalMultiplierHours}× upah sejam
                                            </p>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="p-2.5 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                Jam {holidayTierLabels.tier1} (2×)
                                            </p>
                                            <p className="font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {fmtDecimal(result.tiers.holidayTier1PayExact)}
                                            </p>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                Jam {holidayTierLabels.tier2} (3×)
                                            </p>
                                            <p className="font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {fmtDecimal(result.tiers.holidayTier2PayExact)}
                                            </p>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-[var(--secondary)]/60 border border-[var(--border)]">
                                            <p className="text-[11px] text-[var(--text-muted)]">
                                                Jam {holidayTierLabels.tier3} (4×)
                                            </p>
                                            <p className="font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                                                {fmtDecimal(result.tiers.holidayTier3PayExact)}
                                            </p>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Breakdown Table */}
                            <div className="overflow-hidden rounded-lg border border-[var(--border)]">
                                <Table className="text-xs">
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="px-3 py-2 text-left font-bold text-[var(--text-primary)]">
                                                Jam
                                            </TableHead>
                                            <TableHead className="px-3 py-2 text-center font-bold text-[var(--text-primary)]">
                                                Pengali
                                            </TableHead>
                                            <TableHead className="px-3 py-2 text-left font-bold text-[var(--text-primary)]">
                                                Rumus
                                            </TableHead>
                                            <TableHead className="px-3 py-2 text-right font-bold text-[var(--text-primary)]">
                                                Upah
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {result.breakdown.map((row) => (
                                            <tr key={row.hourNumber} className="border-t border-[var(--border)]">
                                                <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                                                    <CalendarCheck className="w-3 h-3 inline mr-1.5 text-[var(--primary)]" />
                                                    Jam ke-{row.hourNumber}
                                                    {row.effectiveHours < 1 && (
                                                        <span className="text-[10px] text-[var(--text-muted)] ml-1">
                                                            ({Number(row.effectiveHours.toFixed(2))}j)
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    <span
                                                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            row.multiplier <= 2
                                                                ? "bg-green-100 text-green-700"
                                                                : row.multiplier === 3
                                                                    ? "bg-yellow-100 text-yellow-700"
                                                                    : "bg-red-100 text-red-700"
                                                        }`}
                                                    >
                                                        {row.multiplier}×
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 text-[var(--text-muted)]">
                                                    {row.effectiveHours < 1 ? `${Number(row.effectiveHours.toFixed(2))} × ` : ""}
                                                    {row.multiplier}× <ArrowRight className="w-2.5 h-2.5 inline" />{" "}
                                                    {fmtDecimal(result.hourlyRateExact)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-semibold text-[var(--text-primary)] tabular-nums">
                                                    {fmtDecimal(row.amountExact)}
                                                </td>
                                            </tr>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>

                            {/* Total */}
                            <div className="flex justify-between items-center py-4 px-4 bg-[var(--primary)]/5 rounded-xl border-2 border-[var(--primary)]/20">
                                <div>
                                    <p className="text-xs text-[var(--text-muted)]">Total Upah Lembur (PP 35/2021)</p>
                                    <p className="text-[10px] text-[var(--text-muted)]">
                                        {hours} jam ·{" "}
                                        {isHoliday
                                            ? effectiveShortest
                                                ? "Hari Libur (Hari Kerja Terpendek, 6 hari)"
                                                : `Hari Libur (${workDaySystem} hari kerja)`
                                            : "Hari Kerja Biasa"}{" "}
                                        · {result.tiers.totalMultiplierHours}× upah sejam
                                    </p>
                                </div>
                                <div className="text-right">
                                    <p className="text-xl font-extrabold text-[var(--primary)] tabular-nums">
                                        {fmt(Math.round(result.tiers.totalPayExact))}
                                    </p>
                                    <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                                        Exact: {fmtDecimal(result.tiers.totalPayExact)}
                                    </p>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
