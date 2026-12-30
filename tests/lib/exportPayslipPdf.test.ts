import { describe, expect, it } from "vitest";
import {
    categorizePayslipForOfficialPdf,
    formatAccountingAmount,
    formatOfficialNip,
    formatPayrollPeriodRange,
    getDefaultPayrollCutoffRange,
} from "@/lib/payslipFormat";
import { buildPayslipPdfDocument, type PayslipPdfData } from "@/lib/exportPayslipPdf";

const DAFFA_SAMPLE: PayslipPdfData = {
    employeeId: "ID-25020044",
    employeeName: "Daffa Fakhuddin Arrozy",
    employeePosition: "IT Staff",
    period: "2026-08",
    periodStart: "2026-07-29",
    periodEnd: "2026-08-28",
    workingDays: 21,
    basicSalary: 2825000,
    overtime: 0,
    allowances: [
        { name: "Tunjangan Jabatan", amount: 525000 },
        { name: "Tunjangan Kinerja", amount: 350000 },
        { name: "Tunjangan BPJS TK", amount: 163800 },
        { name: "Tunjangan BPJS Kesehatan", amount: 105000 },
    ],
    deductions: [
        { name: "Iuran BPJS Ketenagakerjaan", amount: 163800 },
        { name: "Iuran BPJS Kesehatan", amount: 105000 },
    ],
    netSalary: 3700000,
    issuedDate: "2026-08-28",
    notes: null,
};

describe("payslipFormat helpers", () => {
    it("menghitung cut-off default 29 bulan sebelumnya s.d. 28 bulan periode termasuk rollover tahun & Februari", () => {
        expect(getDefaultPayrollCutoffRange("2026-08")).toEqual({
            periodStart: "2026-07-29",
            periodEnd: "2026-08-28",
        });
        expect(getDefaultPayrollCutoffRange("2026-01")).toEqual({
            periodStart: "2025-12-29",
            periodEnd: "2026-01-28",
        });
        // Non-leap year Feb hanya 28 hari -> clamped aman
        expect(getDefaultPayrollCutoffRange("2026-03")).toEqual({
            periodStart: "2026-02-28",
            periodEnd: "2026-03-28",
        });
        // Leap year Feb 29 hari
        expect(getDefaultPayrollCutoffRange("2024-03")).toEqual({
            periodStart: "2024-02-29",
            periodEnd: "2024-03-28",
        });
    });

    it("memformat Periode Penggajian dalam bahasa Indonesia via helper WIB", () => {
        expect(formatPayrollPeriodRange("2026-08", "2026-07-29", "2026-08-28")).toBe(
            "29 Juli 2026 - 28 Agustus 2026"
        );
        expect(formatPayrollPeriodRange("2026-12")).toBe("29 November 2026 - 28 Desember 2026");
        expect(formatPayrollPeriodRange("2026-08", "2026-08-01", "2026-08-31")).toBe(
            "1 Agustus 2026 - 31 Agustus 2026"
        );
    });

    it("menghilangkan prefiks ID- untuk Nomor Induk Pegawai resmi", () => {
        expect(formatOfficialNip("ID-25020044")).toBe("25020044");
        expect(formatOfficialNip("id-20100001")).toBe("20100001");
        expect(formatOfficialNip("25020044")).toBe("25020044");
    });

    it("memformat nominal akuntansi dengan pemisah koma dan strip untuk nol", () => {
        expect(formatAccountingAmount(0)).toBe("-");
        expect(formatAccountingAmount(2825000)).toBe("2,825,000");
        expect(formatAccountingAmount(3968800)).toBe("3,968,800");
        expect(formatAccountingAmount(163800)).toBe("163,800");
    });

    it("memetakan komponen standar PT WIG dan memisahkan potongan tambahan ke POTONGAN LAIN", () => {
        const res = categorizePayslipForOfficialPdf({
            basicSalary: DAFFA_SAMPLE.basicSalary,
            overtime: DAFFA_SAMPLE.overtime,
            allowances: DAFFA_SAMPLE.allowances,
            deductions: [
                ...DAFFA_SAMPLE.deductions,
                { name: "Potongan Koperasi", amount: 50000 },
            ],
        });

        expect(res.incomeRows).toHaveLength(8);
        expect(res.incomeRows.map((r) => r.name)).toEqual([
            "Gaji Pokok",
            "Tunjangan Jabatan",
            "Tunjangan Kinerja",
            "Tunjangan Pajak (PPh 21)",
            "Tunjangan BPJS TK",
            "Tunjangan BPJS Kesehatan",
            "Lembur",
            "Tunjangan Hari Raya",
        ]);
        expect(res.totalPendapatan).toBe(3968800);
        expect(res.standardDeductionRows).toHaveLength(4);
        expect(res.totalPotongan).toBe(268800);
        expect(res.otherDeductionRows).toEqual([{ name: "Potongan Koperasi", amount: 50000 }]);
        expect(res.totalPotonganLain).toBe(50000);
    });
});

describe("buildPayslipPdfDocument (Format Resmi PT WIG)", () => {
    it("menghasilkan PDF 1 halaman dengan seluruh elemen resmi dan tanpa blok tanda tangan lama", () => {
        const doc = buildPayslipPdfDocument([DAFFA_SAMPLE]);
        expect(doc.getNumberOfPages()).toBe(1);

        const rawPdf = doc.output();
        expect(rawPdf).toContain("PT WIJAYA INOVASI GEMILANG");
        expect(rawPdf).toContain("SLIP GAJI KARYAWAN");
        expect(rawPdf).toContain("29 Juli 2026 - 28 Agustus 2026");
        expect(rawPdf).toContain("Daffa Fakhuddin Arrozy");
        expect(rawPdf).toContain("25020044");
        expect(rawPdf).toContain("IT Staff");
        expect(rawPdf).toContain("PENDAPATAN");
        expect(rawPdf).toContain("3,968,800");
        expect(rawPdf).toContain("POTONGAN");
        expect(rawPdf).toContain("268,800");
        expect(rawPdf).toContain("POTONGAN LAIN");
        expect(rawPdf).toContain("GAJI BERSIH");
        expect(rawPdf).toContain("\\(TAKE HOME PAY\\)");
        expect(rawPdf).toContain("3,700,000");
        expect(rawPdf).toContain("21 Hari");
        expect(rawPdf).toContain("Catatan :");
        expect(rawPdf).toContain("bersifat rahasia");
        expect(rawPdf).not.toContain("Diterima oleh");
        expect(rawPdf).not.toContain("HR Manager");
    });

    it("mendukung ekspor kolektif (batch) 1 halaman per karyawan", () => {
        const second: PayslipPdfData = {
            ...DAFFA_SAMPLE,
            employeeId: "ID-24090023",
            employeeName: "Aris Sudarisman, S.T.",
            employeePosition: "Supervisor",
            workingDays: 25,
            overtime: 450000,
            deductions: [
                ...DAFFA_SAMPLE.deductions,
                { name: "Kasbon Karyawan", amount: 150000 },
            ],
            netSalary: 4000000,
        };
        const doc = buildPayslipPdfDocument([DAFFA_SAMPLE, second]);
        expect(doc.getNumberOfPages()).toBe(2);
        const rawPdf = doc.output();
        expect(rawPdf).toContain("24090023");
        expect(rawPdf).toContain("Kasbon Karyawan");
        expect(rawPdf).toContain("150,000");
        expect(rawPdf).toContain("4,000,000");
    });
});
