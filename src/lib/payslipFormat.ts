/**
 * Helper murni (client- & server-safe) untuk format Slip Gaji resmi
 * PT Wijaya Inovasi Gemilang.
 * Mereuse utilitas kalender & WIB dari `@/lib/timezone`.
 */

import {
    formatWIBDateTime,
    isValidCalendarDate,
    wibDateTimeToDate,
} from "@/lib/timezone";

export interface PayrollPeriodRange {
    periodStart: string; // YYYY-MM-DD
    periodEnd: string;   // YYYY-MM-DD
}

/**
 * Hitung rentang cut-off penggajian default dari periode `YYYY-MM`:
 * tanggal 29 bulan sebelumnya (clamped ke akhir bulan untuk Februari non-kabisat)
 * sampai dengan tanggal 28 bulan periode.
 *
 * Contoh:
 * - "2026-08" -> { periodStart: "2026-07-29", periodEnd: "2026-08-28" }
 * - "2026-01" -> { periodStart: "2025-12-29", periodEnd: "2026-01-28" }
 * - "2026-03" -> { periodStart: "2026-02-28", periodEnd: "2026-03-28" }
 */
export function getDefaultPayrollCutoffRange(period: string): PayrollPeriodRange {
    const match = /^(\d{4})-(\d{2})$/.exec(period.trim());
    if (!match) {
        return { periodStart: "", periodEnd: "" };
    }

    const year = Number(match[1]);
    const month = Number(match[2]); // 1..12
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
        return { periodStart: "", periodEnd: "" };
    }

    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const daysInPrevMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const startDay = Math.min(29, daysInPrevMonth);

    const periodStart = `${String(prevYear).padStart(4, "0")}-${String(prevMonth).padStart(2, "0")}-${String(startDay).padStart(2, "0")}`;
    const periodEnd = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-28`;
    return { periodStart, periodEnd };
}

/**
 * Format tanggal kalender `YYYY-MM-DD` menjadi `"29 Juli 2026"`
 * dengan mereuse `formatWIBDateTime` & `wibDateTimeToDate` dari `@/lib/timezone`.
 */
export function formatIndonesianCalendarDate(dateKey: string): string {
    const trimmed = dateKey.trim();
    if (!isValidCalendarDate(trimmed)) return dateKey;
    return formatWIBDateTime(
        wibDateTimeToDate(trimmed),
        { day: "numeric", month: "long", year: "numeric" },
        "id-ID"
    );
}

/**
 * Format baris "Periode Penggajian" pada PDF resmi, mis. `"29 Juli 2026 - 28 Agustus 2026"`.
 * Memakai `periodStart` & `periodEnd` jika tersedia; fallback ke cut-off default 29-28 dari `period`.
 */
export function formatPayrollPeriodRange(
    period: string,
    periodStart?: string | null,
    periodEnd?: string | null
): string {
    const fallback = getDefaultPayrollCutoffRange(period);
    const start = periodStart?.trim() || fallback.periodStart;
    const end = periodEnd?.trim() || fallback.periodEnd;

    if (start && end && isValidCalendarDate(start) && isValidCalendarDate(end)) {
        return `${formatIndonesianCalendarDate(start)} - ${formatIndonesianCalendarDate(end)}`;
    }
    return period;
}

/**
 * Hilangkan prefiks `ID-` pada employeeId untuk tampilan Nomor Induk Pegawai resmi.
 * Contoh: `"ID-25020044"` -> `"25020044"`.
 */
export function formatOfficialNip(employeeId: string): string {
    return employeeId.trim().replace(/^ID-/i, "");
}

/**
 * Format nominal akuntansi sesuai slip gaji resmi PT WIG:
 * pemisah ribuan koma (`2,825,000`), dan tanda `-` bila bernilai 0.
 */
export function formatAccountingAmount(amount: number): string {
    if (!Number.isFinite(amount)) return "-";
    const rounded = Math.round(amount);
    if (rounded === 0) return "-";
    return rounded.toLocaleString("en-US");
}

/** Item nominal sederhana pada slip gaji */
export interface PayslipLineItem {
    name: string;
    amount: number;
}

export interface OfficialPayslipCategorized {
    /** 8 baris standar PENDAPATAN (termasuk Gaji Pokok & Lembur) + tunjangan tambahan bila ada */
    incomeRows: PayslipLineItem[];
    /** 4 baris standar POTONGAN */
    standardDeductionRows: PayslipLineItem[];
    /** Potongan di luar 4 potongan standar yang masuk kelompok POTONGAN LAIN */
    otherDeductionRows: PayslipLineItem[];
    totalPendapatan: number;
    totalPotongan: number;
    totalPotonganLain: number;
}

const STANDARD_ALLOWANCE_SLOTS = [
    {
        label: "Tunjangan Jabatan",
        aliases: ["tunjangan jabatan"],
    },
    {
        label: "Tunjangan Kinerja",
        aliases: ["tunjangan kinerja"],
    },
    {
        label: "Tunjangan Pajak (PPh 21)",
        aliases: ["tunjangan pajak (pph 21)", "tunjangan pajak pph 21", "tunjangan pajak (pph21)", "tunjangan pph 21", "tunjangan pph21", "tunjangan pajak"],
    },
    {
        label: "Tunjangan BPJS TK",
        aliases: ["tunjangan bpjs tk", "tunjangan bpjs ketenagakerjaan"],
    },
    {
        label: "Tunjangan BPJS Kesehatan",
        aliases: ["tunjangan bpjs kesehatan", "tunjangan bpjs kes"],
    },
    {
        label: "Tunjangan Hari Raya",
        aliases: ["tunjangan hari raya", "thr"],
    },
] as const;

const STANDARD_DEDUCTION_SLOTS = [
    {
        label: "Potongan Kehadiran",
        aliases: ["potongan kehadiran", "potongan absensi"],
    },
    {
        label: "PPh 21",
        aliases: ["pph 21", "pph21", "potongan pph 21", "potongan pph21"],
    },
    {
        label: "Iuran BPJS Ketenagakerjaan",
        aliases: ["iuran bpjs ketenagakerjaan", "iuran bpjs tk", "bpjs ketenagakerjaan", "bpjs tk"],
    },
    {
        label: "Iuran BPJS Kesehatan",
        aliases: ["iuran bpjs kesehatan", "iuran bpjs kes", "bpjs kesehatan"],
    },
] as const;

function normalizeItemName(name: string): string {
    return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Memetakan komponen slip gaji ke urutan baris resmi PT Wijaya Inovasi Gemilang.
 * - 8 baris PENDAPATAN resmi selalu tampil (nilai 0 dicetak sebagai `Rp -`).
 * - Tunjangan non-standar tetap ditampilkan setelah `Tunjangan Hari Raya` agar tidak ada nominal hilang.
 * - 4 baris POTONGAN resmi selalu tampil (nilai 0 dicetak sebagai `Rp -`).
 * - Potongan di luar 4 item resmi otomatis masuk ke kelompok `POTONGAN LAIN`.
 */
export function categorizePayslipForOfficialPdf(input: {
    basicSalary: number;
    overtime: number;
    allowances: PayslipLineItem[];
    deductions: PayslipLineItem[];
}): OfficialPayslipCategorized {
    const allowanceTotals = new Map<string, number>();
    for (const slot of STANDARD_ALLOWANCE_SLOTS) {
        allowanceTotals.set(slot.label, 0);
    }
    const extraAllowances: PayslipLineItem[] = [];

    for (const item of input.allowances) {
        const norm = normalizeItemName(item.name);
        const amount = Number.isFinite(item.amount) ? item.amount : 0;
        const matched = STANDARD_ALLOWANCE_SLOTS.find((slot) =>
            (slot.aliases as readonly string[]).includes(norm)
        );
        if (matched) {
            allowanceTotals.set(matched.label, (allowanceTotals.get(matched.label) ?? 0) + amount);
        } else if (amount !== 0 || item.name.trim()) {
            extraAllowances.push({ name: item.name.trim(), amount });
        }
    }

    const incomeRows: PayslipLineItem[] = [
        { name: "Gaji Pokok", amount: input.basicSalary || 0 },
        { name: "Tunjangan Jabatan", amount: allowanceTotals.get("Tunjangan Jabatan") ?? 0 },
        { name: "Tunjangan Kinerja", amount: allowanceTotals.get("Tunjangan Kinerja") ?? 0 },
        { name: "Tunjangan Pajak (PPh 21)", amount: allowanceTotals.get("Tunjangan Pajak (PPh 21)") ?? 0 },
        { name: "Tunjangan BPJS TK", amount: allowanceTotals.get("Tunjangan BPJS TK") ?? 0 },
        { name: "Tunjangan BPJS Kesehatan", amount: allowanceTotals.get("Tunjangan BPJS Kesehatan") ?? 0 },
        { name: "Lembur", amount: input.overtime || 0 },
        { name: "Tunjangan Hari Raya", amount: allowanceTotals.get("Tunjangan Hari Raya") ?? 0 },
        ...extraAllowances,
    ];

    const deductionTotals = new Map<string, number>();
    for (const slot of STANDARD_DEDUCTION_SLOTS) {
        deductionTotals.set(slot.label, 0);
    }
    const otherDeductionRows: PayslipLineItem[] = [];

    for (const item of input.deductions) {
        const norm = normalizeItemName(item.name);
        const amount = Number.isFinite(item.amount) ? item.amount : 0;
        const matched = STANDARD_DEDUCTION_SLOTS.find((slot) =>
            (slot.aliases as readonly string[]).includes(norm)
        );
        if (matched) {
            deductionTotals.set(matched.label, (deductionTotals.get(matched.label) ?? 0) + amount);
        } else if (amount > 0) {
            otherDeductionRows.push({ name: item.name.trim(), amount });
        }
    }

    const standardDeductionRows: PayslipLineItem[] = STANDARD_DEDUCTION_SLOTS.map((slot) => ({
        name: slot.label,
        amount: deductionTotals.get(slot.label) ?? 0,
    }));

    const totalPendapatan = incomeRows.reduce((sum, r) => sum + r.amount, 0);
    const totalPotongan = standardDeductionRows.reduce((sum, r) => sum + r.amount, 0);
    const totalPotonganLain = otherDeductionRows.reduce((sum, r) => sum + r.amount, 0);

    return {
        incomeRows,
        standardDeductionRows,
        otherDeductionRows,
        totalPendapatan,
        totalPotongan,
        totalPotonganLain,
    };
}
