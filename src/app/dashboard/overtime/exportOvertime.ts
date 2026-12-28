import type jsPDF from "jspdf";
import type { RowInput } from "jspdf-autotable";
import type ExcelJS from "exceljs";
import { formatDisplayDate } from "@/lib/utils";
import { toWIBDateString } from "@/lib/timezone";
import { stripGelar } from "@/lib/utils/formatters";
import {
    calculateOvertimePay,
    getHolidayTierLabels,
    getHourlyRate,
    type WorkDaySystem,
} from "@/lib/services/overtimeCalcService";

export type OvertimeExportFormat = "excel" | "pdf";

export interface OvertimeExportItem {
    id: string;
    employeeId: string;
    source?: "manager_assigned" | "employee_request";
    assignedManagerId?: string | null;
    assignedManager?: { employeeId: string; name: string } | null;
    employee?: {
        name: string;
        department?: string;
        position?: string;
        positionRel?: { name: string } | null;
    };
    date: string;
    startTime: string;
    endTime: string;
    hours: number;
    approvedHours?: number | null;
    isHoliday: boolean;
    overtimePay: number;
    workDaySystem?: WorkDaySystem;
    isShortestWorkday?: boolean;
    /** Dasar upah bulanan lembur (gaji pokok + tunjangan tetap). Jika 0 / tidak tersedia, sel uang dikosongkan. */
    monthlySalaryBasis?: number;
    reason: string;
    status: "pending" | "approved" | "rejected";
    hrAcknowledgedAt?: string | null;
    createdAt: string;
}

export interface ExportOvertimeOptions {
    onlySelected?: boolean;
    startDate?: string;
    endDate?: string;
    scopeLabel?: string;
    statusLabel?: string;
    exportDateWib?: string;
}

export interface OvertimeEmployeeGroup {
    employeeId: string;
    employeeName: string;
    position: string;
    workDaySystem: WorkDaySystem;
    monthlySalaryBasis: number;
    hasShortestWorkdayHoliday: boolean;
    records: OvertimeExportItem[];
    totalHours: number;
    totalPayExact: number;
}

interface JsPDFWithAutoTable extends jsPDF {
    lastAutoTable?: { finalY: number };
}

const HARI_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jum'at", "Sabtu"] as const;
const BULAN_SHORT_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] as const;

const SHORTEST_WORKDAY_FOOTNOTE =
    "* Hari libur resmi jatuh pada hari kerja terpendek (PP No. 35 Tahun 2021 Pasal 31 ayat 2b): jam 1-5 = 2x, jam 6 = 3x, jam 7-dst = 4x upah sejam.";

const EXCEL_CURRENCY_FMT = '"Rp" #,##0.00';

function parseYmdParts(dateStr: string): { year: number; month: number; day: number } | null {
    const clean = dateStr.trim().slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
    if (!match) return null;
    return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
    };
}

function round2(val: number): number {
    return Math.round((val + Number.EPSILON) * 100) / 100;
}

/** Format Rupiah 2 desimal gaya tabel payroll (`Rp 3.750.000,00`). */
export function formatOvertimePdfRupiah(amount: number): string {
    if (!Number.isFinite(amount)) return "";
    const formatted = new Intl.NumberFormat("id-ID", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(round2(amount));
    return `Rp ${formatted}`;
}

/** Format tanggal ringkas bergaya tabel lembur (contoh: `17-Des` atau `17-Des-26` jika lintas tahun). */
export function formatOvertimeShortDate(dateStr: string, includeYear = false): string {
    const parts = parseYmdParts(dateStr);
    if (!parts || parts.month < 1 || parts.month > 12) return dateStr;
    const monthLabel = BULAN_SHORT_ID[parts.month - 1];
    if (includeYear) {
        return `${parts.day}-${monthLabel}-${String(parts.year).slice(-2)}`;
    }
    return `${parts.day}-${monthLabel}`;
}

/** Nama hari bahasa Indonesia bebas pergeseran zona waktu (menggunakan komponen UTC kalender YYYY-MM-DD). */
export function formatOvertimeDayName(dateStr: string): string {
    const parts = parseYmdParts(dateStr);
    if (!parts) return "-";
    const dayIndex = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
    return HARI_ID[dayIndex] ?? "-";
}

/** Format angka jam lembur bersih (mis. `4`, `3.5`, `23`). */
export function formatOvertimeHoursPlain(hours: number): string {
    if (!Number.isFinite(hours)) return "0";
    return String(Number(hours.toFixed(2)));
}

function computeRowRoundedTierAmounts(
    record: OvertimeExportItem,
    monthlySalaryBasis: number,
    fallbackWorkDaySystem: WorkDaySystem,
): {
    workDaySystem: WorkDaySystem;
    isShortestWorkday: boolean;
    workdayFirst: number;
    workdayNext: number;
    holidayTier1: number;
    holidayTier2: number;
    holidayTier3: number;
    rowTotal: number;
} {
    const workDaySystem: WorkDaySystem = record.workDaySystem === 6 ? 6 : record.workDaySystem === 5 ? 5 : fallbackWorkDaySystem;
    const isShortestWorkday = workDaySystem === 6 && Boolean(record.isShortestWorkday);
    const effHours = record.approvedHours ?? record.hours;

    if (monthlySalaryBasis <= 0 || effHours <= 0) {
        return {
            workDaySystem,
            isShortestWorkday,
            workdayFirst: 0,
            workdayNext: 0,
            holidayTier1: 0,
            holidayTier2: 0,
            holidayTier3: 0,
            rowTotal: 0,
        };
    }

    const { tiers } = calculateOvertimePay({
        monthlySalary: monthlySalaryBasis,
        hours: effHours,
        isHoliday: record.isHoliday,
        workDaySystem,
        isShortestWorkday,
    });

    const workdayFirst = tiers.workdayFirstPayExact > 0 ? round2(tiers.workdayFirstPayExact) : 0;
    const workdayNext = tiers.workdayNextPayExact > 0 ? round2(tiers.workdayNextPayExact) : 0;
    const holidayTier1 = tiers.holidayTier1PayExact > 0 ? round2(tiers.holidayTier1PayExact) : 0;
    const holidayTier2 = tiers.holidayTier2PayExact > 0 ? round2(tiers.holidayTier2PayExact) : 0;
    const holidayTier3 = tiers.holidayTier3PayExact > 0 ? round2(tiers.holidayTier3PayExact) : 0;
    const rowTotal = round2(workdayFirst + workdayNext + holidayTier1 + holidayTier2 + holidayTier3);

    return {
        workDaySystem,
        isShortestWorkday,
        workdayFirst,
        workdayNext,
        holidayTier1,
        holidayTier2,
        holidayTier3,
        rowTotal,
    };
}

/** Kelompokkan catatan lembur per karyawan (urut nama A-Z; baris dalam tiap karyawan urut kronologis menaik). */
export function groupOvertimeByEmployee(records: OvertimeExportItem[]): OvertimeEmployeeGroup[] {
    const map = new Map<string, OvertimeEmployeeGroup>();

    for (const record of records) {
        const key = record.employeeId;
        const existing = map.get(key);
        const effHours = record.approvedHours ?? record.hours;
        const wage = typeof record.monthlySalaryBasis === "number" && Number.isFinite(record.monthlySalaryBasis) && record.monthlySalaryBasis > 0
            ? record.monthlySalaryBasis
            : 0;

        if (existing) {
            existing.records.push(record);
            existing.totalHours = Number((existing.totalHours + effHours).toFixed(2));
            if (existing.position === "-") {
                const pos = record.employee?.position || record.employee?.positionRel?.name;
                if (pos) existing.position = pos;
            }
            if (existing.monthlySalaryBasis <= 0 && wage > 0) {
                existing.monthlySalaryBasis = wage;
            }
        } else {
            map.set(key, {
                employeeId: record.employeeId,
                employeeName: record.employee?.name || record.employeeId,
                position: record.employee?.position || record.employee?.positionRel?.name || "-",
                workDaySystem: record.workDaySystem === 6 ? 6 : 5,
                monthlySalaryBasis: wage,
                hasShortestWorkdayHoliday: false,
                records: [record],
                totalHours: Number(effHours.toFixed(2)),
                totalPayExact: 0,
            });
        }
    }

    const groups = Array.from(map.values());
    groups.sort((a, b) => a.employeeName.localeCompare(b.employeeName, "id"));

    for (const group of groups) {
        group.records.sort((a, b) => {
            const byDate = a.date.localeCompare(b.date);
            if (byDate !== 0) return byDate;
            const byStart = a.startTime.localeCompare(b.startTime);
            if (byStart !== 0) return byStart;
            return a.createdAt.localeCompare(b.createdAt);
        });

        // Tentukan skema hari kerja dominan (6 hari vs 5 hari) dari catatan karyawan
        const count6 = group.records.filter((r) => r.workDaySystem === 6).length;
        const count5 = group.records.filter((r) => r.workDaySystem === 5).length;
        if (count6 > 0 || count5 > 0) {
            group.workDaySystem = count6 >= count5 ? 6 : 5;
        }

        let totalPay = 0;
        let hasShortest = false;
        for (const r of group.records) {
            const calc = computeRowRoundedTierAmounts(r, group.monthlySalaryBasis, group.workDaySystem);
            if (r.isHoliday && calc.isShortestWorkday) {
                hasShortest = true;
            }
            totalPay = round2(totalPay + calc.rowTotal);
        }
        group.hasShortestWorkdayHoliday = hasShortest;
        group.totalPayExact = group.monthlySalaryBasis > 0 ? totalPay : 0;
    }

    return groups;
}

function buildPeriodLabel(startDate?: string, endDate?: string): string {
    if (startDate && endDate) {
        return `Periode: ${formatDisplayDate(startDate)} s/d ${formatDisplayDate(endDate)}`;
    }
    if (startDate) {
        return `Periode: Mulai ${formatDisplayDate(startDate)}`;
    }
    if (endDate) {
        return `Periode: Sampai ${formatDisplayDate(endDate)}`;
    }
    return "Periode: Semua Tanggal";
}

function buildRightHeaderLine(options: ExportOvertimeOptions): string {
    const periodLabel = buildPeriodLabel(options.startDate, options.endDate);
    const extraFilterParts: string[] = [];
    if (options.scopeLabel) extraFilterParts.push(options.scopeLabel);
    if (options.statusLabel) extraFilterParts.push(`Status: ${options.statusLabel}`);
    if (options.onlySelected) extraFilterParts.push("Data Terpilih");
    return extraFilterParts.length > 0
        ? `${periodLabel} | ${extraFilterParts.join(" | ")}`
        : periodLabel;
}

function slugifyNameForFilename(name: string): string {
    return stripGelar(name)
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40) || "Karyawan";
}

export function buildOvertimePdfFilename(
    groups: OvertimeEmployeeGroup[],
    options: ExportOvertimeOptions = {},
): string {
    const dateStamp = options.exportDateWib || toWIBDateString(new Date());
    const suffix = options.onlySelected ? "_Terpilih" : "";
    if (groups.length === 1) {
        const slug = slugifyNameForFilename(groups[0].employeeName);
        return `Laporan_Lembur_${slug}${suffix}_${dateStamp}`;
    }
    return `Laporan_Lembur_Per_Karyawan${suffix}_${dateStamp}`;
}

/**
 * Menghasilkan nama worksheet Excel yang valid (maks 31 karakter, bebas karakter terlarang
 * `\ / * ? : [ ] '`, serta dijamin unik case-insensitive dalam satu workbook).
 */
export function makeUniqueExcelSheetName(
    employeeName: string,
    employeeId: string,
    usedLowerNames: Set<string>,
): string {
    const raw = stripGelar(employeeName)
        .replace(/[\\/*?:[\]']/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const fallback = employeeId.replace(/[\\/*?:[\]']/g, "").trim() || "Karyawan";
    const base = (raw || fallback).slice(0, 31).trim();

    if (!usedLowerNames.has(base.toLowerCase())) {
        usedLowerNames.add(base.toLowerCase());
        return base;
    }

    // Coba tambah akhiran pendek dari NIP lalu nomor urut
    const idTag = fallback.slice(-4);
    const withId = `${base.slice(0, Math.max(1, 31 - idTag.length - 3)).trim()} (${idTag})`;
    if (!usedLowerNames.has(withId.toLowerCase())) {
        usedLowerNames.add(withId.toLowerCase());
        return withId;
    }

    let counter = 2;
    while (counter < 1000) {
        const suffix = ` (${counter})`;
        const candidate = `${base.slice(0, Math.max(1, 31 - suffix.length)).trim()}${suffix}`;
        if (!usedLowerNames.has(candidate.toLowerCase())) {
            usedLowerNames.add(candidate.toLowerCase());
            return candidate;
        }
        counter += 1;
    }

    const finalFallback = `Lembur_${usedLowerNames.size + 1}`;
    usedLowerNames.add(finalFallback.toLowerCase());
    return finalFallback;
}

/**
 * Membangun dokumen PDF Rekap Lembur Per Orang (A4 Landscape, 1 karyawan = 1 halaman):
 * - Menerapkan perhitungan PP No. 35 Tahun 2021 (Pasal 31–32):
 *   - Upah per Jam = 1/173 × Dasar Upah Bulanan (Gaji Pokok + Tunjangan Tetap).
 *   - Kolom Hari Libur adaptif per karyawan sesuai sistem shiftnya:
 *     - 6 Hari Kerja: `1-7` (2×) | `8` (3×) | `9-dst` (4×), dengan penanganan khusus hari kerja terpendek (`1-5` | `6` | `7-dst`).
 *     - 5 Hari Kerja: `1-8` (2×) | `9` (3×) | `10-dst` (4×).
 *   - Bila dasar upah karyawan > 0, seluruh kolom nominal & `TOTAL UPAH LEMBUR` dihitung otomatis.
 *   - Bila dasar upah karyawan = 0 di master data, seluruh sel nominal uang tetap dikosongkan.
 */
export async function buildOvertimePdfDocument(
    records: OvertimeExportItem[],
    options: ExportOvertimeOptions = {},
): Promise<{ doc: jsPDF; groups: OvertimeEmployeeGroup[]; filename: string }> {
    const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
    ]);

    const groups = groupOvertimeByEmployee(records);
    const filename = buildOvertimePdfFilename(groups, options);
    const doc = new JsPDF("l", "mm", "a4");
    const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
    const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
    const marginX = 10;
    const tableWidth = pageWidth - marginX * 2; // 277mm

    const rightHeaderLine = buildRightHeaderLine(options);

    groups.forEach((group, groupIdx) => {
        if (groupIdx > 0) {
            doc.addPage();
        }

        const hasWage = group.monthlySalaryBasis > 0;
        const holidayLabels = getHolidayTierLabels(group.workDaySystem, false);
        const monthlyWageDisplay = hasWage ? formatOvertimePdfRupiah(group.monthlySalaryBasis) : "";
        const hourlyWageDisplay = hasWage ? formatOvertimePdfRupiah(round2(getHourlyRate(group.monthlySalaryBasis))) : "";

        // Baris judul dokumen ringkas di atas blok tabel
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(26, 26, 46);
        doc.text("PT WIJAYA INOVASI GEMILANG — REKAPITULASI LEMBUR", marginX, 12);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(80, 80, 80);
        doc.text(rightHeaderLine, pageWidth - marginX, 12, { align: "right" });
        doc.setTextColor(20, 20, 20);

        // Blok Identitas Karyawan (Nama, Jabatan & Skema Kerja) menyatu tepat di atas header tabel
        autoTable(doc, {
            startY: 15,
            tableWidth,
            margin: { left: marginX, right: marginX },
            theme: "grid",
            styles: {
                font: "helvetica",
                fontSize: 8.5,
                fontStyle: "bold",
                textColor: [20, 20, 20],
                fillColor: [245, 245, 245],
                lineColor: [70, 70, 70],
                lineWidth: 0.25,
                cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 },
                valign: "middle",
            },
            columnStyles: {
                0: { cellWidth: 18, halign: "left" },
                1: { cellWidth: tableWidth - 18 - 70, halign: "left" },
                2: { cellWidth: 70, halign: "right" },
            },
            body: [
                [
                    "Nama :",
                    { content: `${group.employeeName} (${group.employeeId})`, colSpan: 2 },
                ],
                [
                    "Jabatan :",
                    group.position,
                    {
                        content: `Skema Kerja: ${group.workDaySystem} Hari Kerja (PP 35/2021)`,
                        styles: { fontStyle: "normal", fontSize: 7.5, textColor: [70, 70, 70] },
                    },
                ],
            ],
        });

        const identityBottomY = (doc as JsPDFWithAutoTable).lastAutoTable?.finalY ?? 28;

        // Deteksi apakah data karyawan ini melintasi lebih dari 1 tahun kalender
        const years = new Set(
            group.records
                .map((r) => parseYmdParts(r.date)?.year)
                .filter((y): y is number => typeof y === "number"),
        );
        const includeYear = years.size > 1;

        const bodyRows: RowInput[] = group.records.map((r, idx) => {
            const effHours = r.approvedHours ?? r.hours;
            const rowCalc = computeRowRoundedTierAmounts(r, group.monthlySalaryBasis, group.workDaySystem);
            const jenisLabel = r.isHoliday
                ? rowCalc.isShortestWorkday
                    ? "Lembur Hari Libur*"
                    : "Lembur Hari Libur"
                : "Lembur Hari Kerja";

            const cells: RowInput = [
                { content: formatOvertimeShortDate(r.date, includeYear), styles: { halign: "center" } },
                { content: formatOvertimeDayName(r.date), styles: { halign: "center" } },
                { content: jenisLabel, styles: { halign: "center" } },
            ];

            if (idx === 0) {
                cells.push(
                    {
                        content: monthlyWageDisplay,
                        rowSpan: group.records.length,
                        styles: {
                            halign: hasWage ? "right" : "center",
                            valign: "middle",
                            fontSize: 7.5,
                            fillColor: [250, 250, 250],
                        },
                    },
                    {
                        content: hourlyWageDisplay,
                        rowSpan: group.records.length,
                        styles: {
                            halign: hasWage ? "right" : "center",
                            valign: "middle",
                            fontSize: 7.5,
                            fillColor: [250, 250, 250],
                        },
                    },
                );
            }

            cells.push(
                { content: formatOvertimeHoursPlain(effHours), styles: { halign: "center" } },
                // Perhitungan Lembur Hari Kerja (1 | 2-dst)
                {
                    content: hasWage && rowCalc.workdayFirst > 0 ? formatOvertimePdfRupiah(rowCalc.workdayFirst) : "",
                    styles: { halign: "right", fontSize: 7.5 },
                },
                {
                    content: hasWage && rowCalc.workdayNext > 0 ? formatOvertimePdfRupiah(rowCalc.workdayNext) : "",
                    styles: { halign: "right", fontSize: 7.5 },
                },
                // Perhitungan Lembur Hari Libur (1-7/1-8 | 8/9 | 9-dst/10-dst)
                {
                    content: hasWage && rowCalc.holidayTier1 > 0 ? formatOvertimePdfRupiah(rowCalc.holidayTier1) : "",
                    styles: { halign: "right", fontSize: 7.5 },
                },
                {
                    content: hasWage && rowCalc.holidayTier2 > 0 ? formatOvertimePdfRupiah(rowCalc.holidayTier2) : "",
                    styles: { halign: "right", fontSize: 7.5 },
                },
                {
                    content: hasWage && rowCalc.holidayTier3 > 0 ? formatOvertimePdfRupiah(rowCalc.holidayTier3) : "",
                    styles: { halign: "right", fontSize: 7.5 },
                },
                // Jumlah
                {
                    content: hasWage && rowCalc.rowTotal > 0 ? formatOvertimePdfRupiah(rowCalc.rowTotal) : "",
                    styles: { halign: "right", fontSize: 7.5 },
                },
            );

            return cells;
        });

        // Baris total bawah tabel
        bodyRows.push([
            {
                content: "TOTAL JAM LEMBUR",
                colSpan: 5,
                styles: { halign: "right", fontStyle: "bold", fillColor: [232, 232, 232] },
            },
            {
                content: formatOvertimeHoursPlain(group.totalHours),
                styles: { halign: "center", fontStyle: "bold", fillColor: [232, 232, 232] },
            },
            {
                content: "TOTAL UPAH LEMBUR",
                colSpan: 5,
                styles: { halign: "right", fontStyle: "bold", fillColor: [232, 232, 232] },
            },
            {
                content: hasWage ? formatOvertimePdfRupiah(group.totalPayExact) : "",
                styles: { halign: "right", fontStyle: "bold", fontSize: 7.5, fillColor: [232, 232, 232] },
            },
        ]);

        // Tabel utama: tepat 12 kolom (lebar total 277mm)
        autoTable(doc, {
            startY: identityBottomY,
            tableWidth,
            margin: { left: marginX, right: marginX, bottom: 18 },
            theme: "grid",
            showHead: "everyPage",
            styles: {
                font: "helvetica",
                fontSize: 8,
                textColor: [20, 20, 20],
                lineColor: [70, 70, 70],
                lineWidth: 0.25,
                cellPadding: { top: 2, right: 1.8, bottom: 2, left: 1.8 },
                valign: "middle",
                overflow: "linebreak",
            },
            headStyles: {
                fillColor: [232, 232, 232],
                textColor: [20, 20, 20],
                fontStyle: "bold",
                fontSize: 7.8,
                halign: "center",
                valign: "middle",
                lineColor: [70, 70, 70],
                lineWidth: 0.25,
            },
            columnStyles: {
                0: { cellWidth: 18, halign: "center" }, // Tanggal
                1: { cellWidth: 16, halign: "center" }, // Hari
                2: { cellWidth: 31, halign: "center" }, // Jenis Lembur
                3: { cellWidth: 27, halign: "right" },  // Upah per Bulan (merged)
                4: { cellWidth: 23, halign: "right" },  // Upah per Jam (merged)
                5: { cellWidth: 16, halign: "center" }, // Total Lembur
                6: { cellWidth: 24, halign: "right" },  // Hari Kerja: 1
                7: { cellWidth: 24, halign: "right" },  // Hari Kerja: 2-dst
                8: { cellWidth: 24, halign: "right" },  // Hari Libur: 1-7 / 1-8
                9: { cellWidth: 23, halign: "right" },  // Hari Libur: 8 / 9
                10: { cellWidth: 24, halign: "right" }, // Hari Libur: 9-dst / 10-dst
                11: { cellWidth: 27, halign: "right" }, // Jumlah
            },
            head: [
                [
                    { content: "Tanggal", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Hari", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Jenis Lembur", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Upah per Bulan", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Upah per Jam", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Total Lembur", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Perhitungan Lembur Hari Kerja", colSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Perhitungan Lembur Hari Libur", colSpan: 3, styles: { halign: "center", valign: "middle" } },
                    { content: "Jumlah", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                ],
                [
                    { content: "1", styles: { halign: "center", valign: "middle" } },
                    { content: "2-dst", styles: { halign: "center", valign: "middle" } },
                    { content: holidayLabels.tier1, styles: { halign: "center", valign: "middle" } },
                    { content: holidayLabels.tier2, styles: { halign: "center", valign: "middle" } },
                    { content: holidayLabels.tier3, styles: { halign: "center", valign: "middle" } },
                ],
            ],
            body: bodyRows,
        });

        // Catatan kaki bila terdapat hari libur resmi pada hari kerja terpendek (Pasal 31 ayat 2 huruf b)
        if (group.hasShortestWorkdayHoliday) {
            const tableEndY = (doc as JsPDFWithAutoTable).lastAutoTable?.finalY ?? pageHeight - 20;
            if (tableEndY < pageHeight - 14) {
                doc.setFont("helvetica", "italic");
                doc.setFontSize(7);
                doc.setTextColor(80, 80, 80);
                doc.text(SHORTEST_WORKDAY_FOOTNOTE, marginX, tableEndY + 4.5);
            }
        }
    });

    // Footer nomor halaman & tanggal cetak WIB di setiap halaman
    const printedAt = new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    });
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(110, 110, 110);
        doc.text(
            `Dicetak dari WITS: ${printedAt} WIB | Halaman ${i} / ${totalPages}`,
            pageWidth / 2,
            pageHeight - 7,
            { align: "center" },
        );
    }

    return { doc, groups, filename };
}

/**
 * Membangun Workbook Excel (.xlsx) Rekap Lembur Per Karyawan dengan tata letak dan struktur
 * 100% identik dengan PDF (1 karyawan = 1 worksheet A4 Landscape) serta dilengkapi rumus
 * aktif Excel PP No. 35 Tahun 2021 sehingga HR/Finance dapat mengedit `Upah per Bulan`,
 * `Total Lembur`, maupun `Jenis Lembur` secara manual dan hasil langsung terhitung otomatis.
 */
export async function buildOvertimeExcelWorkbook(
    records: OvertimeExportItem[],
    options: ExportOvertimeOptions = {},
): Promise<{ workbook: ExcelJS.Workbook; groups: OvertimeEmployeeGroup[]; filename: string }> {
    const excelModule = await import("exceljs");
    const ExcelJSClass = excelModule.default ?? (excelModule as unknown as typeof ExcelJS);
    const workbook = new ExcelJSClass.Workbook();
    workbook.creator = "WITS - PT Wijaya Inovasi Gemilang";
    workbook.created = new Date();

    const groups = groupOvertimeByEmployee(records);
    const filename = buildOvertimePdfFilename(groups, options);
    const rightHeaderLine = buildRightHeaderLine(options);
    const usedSheetNames = new Set<string>();

    const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: "thin", color: { argb: "FF464646" } },
        bottom: { style: "thin", color: { argb: "FF464646" } },
        left: { style: "thin", color: { argb: "FF464646" } },
        right: { style: "thin", color: { argb: "FF464646" } },
    };
    const identityFill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
    const headerFill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8E8E8" } };
    const wageFill: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };

    for (const group of groups) {
        const sheetName = makeUniqueExcelSheetName(group.employeeName, group.employeeId, usedSheetNames);
        const ws = workbook.addWorksheet(sheetName, {
            pageSetup: {
                paperSize: 9, // A4
                orientation: "landscape",
                fitToPage: true,
                fitToWidth: 1,
                fitToHeight: 0,
                margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
            },
            views: [{ showGridLines: true }],
        });

        // Proporsi lebar kolom menyerupai 12 kolom PDF (total ~192 karakter untuk A4 Landscape)
        ws.columns = [
            { width: 12 }, // A: Tanggal
            { width: 11 }, // B: Hari
            { width: 22 }, // C: Jenis Lembur
            { width: 19 }, // D: Upah per Bulan
            { width: 17 }, // E: Upah per Jam
            { width: 13 }, // F: Total Lembur
            { width: 17 }, // G: Hari Kerja 1
            { width: 17 }, // H: Hari Kerja 2-dst
            { width: 17 }, // I: Hari Libur 1-7 / 1-8
            { width: 16 }, // J: Hari Libur 8 / 9
            { width: 17 }, // K: Hari Libur 9-dst / 10-dst
            { width: 19 }, // L: Jumlah
        ];

        const hasWage = group.monthlySalaryBasis > 0;
        const hourlyExact = hasWage ? getHourlyRate(group.monthlySalaryBasis) : 0;
        const holidayLabels = getHolidayTierLabels(group.workDaySystem, false);
        const isSixDay = group.workDaySystem === 6;

        // ─── Row 1: Judul Perusahaan & Periode ───
        ws.mergeCells("A1:F1");
        ws.mergeCells("G1:L1");
        const r1 = ws.getRow(1);
        r1.height = 22;
        const titleCell = ws.getCell("A1");
        titleCell.value = "PT WIJAYA INOVASI GEMILANG — REKAPITULASI LEMBUR";
        titleCell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF1A1A2E" } };
        titleCell.alignment = { vertical: "middle", horizontal: "left" };

        const periodCell = ws.getCell("G1");
        periodCell.value = rightHeaderLine;
        periodCell.font = { name: "Arial", size: 8.5, color: { argb: "FF505050" } };
        periodCell.alignment = { vertical: "middle", horizontal: "right" };

        // ─── Row 2–3: Blok Identitas Karyawan (Nama, Jabatan, Skema Kerja) ───
        ws.mergeCells("B2:L2");
        ws.mergeCells("B3:I3");
        ws.mergeCells("J3:L3");

        const r2 = ws.getRow(2);
        r2.height = 20;
        ws.getCell("A2").value = "Nama :";
        ws.getCell("B2").value = `${group.employeeName} (${group.employeeId})`;

        const r3 = ws.getRow(3);
        r3.height = 20;
        ws.getCell("A3").value = "Jabatan :";
        ws.getCell("B3").value = group.position;
        ws.getCell("J3").value = `Skema Kerja: ${group.workDaySystem} Hari Kerja (PP 35/2021)`;

        for (const rowIdx of [2, 3]) {
            const row = ws.getRow(rowIdx);
            for (let col = 1; col <= 12; col++) {
                const cell = row.getCell(col);
                cell.fill = identityFill;
                cell.border = thinBorder;
                const isSchemeCell = rowIdx === 3 && col >= 10;
                cell.font = isSchemeCell
                    ? { name: "Arial", size: 8.5, bold: false, color: { argb: "FF464646" } }
                    : { name: "Arial", size: 9, bold: true, color: { argb: "FF141414" } };
                cell.alignment = {
                    vertical: "middle",
                    horizontal: isSchemeCell ? "right" : "left",
                };
            }
        }

        // ─── Row 4–5: Header 2 Baris (persis PDF) ───
        ws.mergeCells("A4:A5");
        ws.mergeCells("B4:B5");
        ws.mergeCells("C4:C5");
        ws.mergeCells("D4:D5");
        ws.mergeCells("E4:E5");
        ws.mergeCells("F4:F5");
        ws.mergeCells("G4:H4");
        ws.mergeCells("I4:K4");
        ws.mergeCells("L4:L5");

        ws.getRow(4).height = 20;
        ws.getRow(5).height = 19;

        ws.getCell("A4").value = "Tanggal";
        ws.getCell("B4").value = "Hari";
        ws.getCell("C4").value = "Jenis Lembur";
        ws.getCell("D4").value = "Upah per Bulan";
        ws.getCell("E4").value = "Upah per Jam";
        ws.getCell("F4").value = "Total Lembur";
        ws.getCell("G4").value = "Perhitungan Lembur Hari Kerja";
        ws.getCell("I4").value = "Perhitungan Lembur Hari Libur";
        ws.getCell("L4").value = "Jumlah";

        ws.getCell("G5").value = "1";
        ws.getCell("H5").value = "2-dst";
        ws.getCell("I5").value = holidayLabels.tier1;
        ws.getCell("J5").value = holidayLabels.tier2;
        ws.getCell("K5").value = holidayLabels.tier3;

        for (const rowIdx of [4, 5]) {
            const row = ws.getRow(rowIdx);
            for (let col = 1; col <= 12; col++) {
                const cell = row.getCell(col);
                cell.fill = headerFill;
                cell.border = thinBorder;
                cell.font = { name: "Arial", size: 9, bold: true, color: { argb: "FF141414" } };
                cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
            }
        }

        // ─── Row 6..N: Data Baris Lembur dengan Live Formula PP 35/2021 ───
        const years = new Set(
            group.records
                .map((r) => parseYmdParts(r.date)?.year)
                .filter((y): y is number => typeof y === "number"),
        );
        const includeYear = years.size > 1;

        const firstDataRow = 6;
        const lastDataRow = firstDataRow + group.records.length - 1;

        group.records.forEach((r, idx) => {
            const rowNum = firstDataRow + idx;
            const row = ws.getRow(rowNum);
            row.height = 20;

            const effHours = r.approvedHours ?? r.hours;
            const rowCalc = computeRowRoundedTierAmounts(r, group.monthlySalaryBasis, group.workDaySystem);
            const jenisLabel = r.isHoliday
                ? rowCalc.isShortestWorkday
                    ? "Lembur Hari Libur*"
                    : "Lembur Hari Libur"
                : "Lembur Hari Kerja";

            row.getCell(1).value = formatOvertimeShortDate(r.date, includeYear);
            row.getCell(2).value = formatOvertimeDayName(r.date);
            row.getCell(3).value = jenisLabel;
            row.getCell(6).value = Number(effHours.toFixed(2));

            // Kolom G (Hari Kerja Jam 1: 1.5x)
            row.getCell(7).value = {
                formula: `IF(OR($E$${firstDataRow}="",F${rowNum}<=0,C${rowNum}<>"Lembur Hari Kerja"),"",MIN(F${rowNum},1)*1.5*$E$${firstDataRow})`,
                result: hasWage && rowCalc.workdayFirst > 0 ? rowCalc.workdayFirst : "",
            };
            // Kolom H (Hari Kerja Jam 2-dst: 2x)
            row.getCell(8).value = {
                formula: `IF(OR($E$${firstDataRow}="",F${rowNum}<=1,C${rowNum}<>"Lembur Hari Kerja"),"",(F${rowNum}-1)*2*$E$${firstDataRow})`,
                result: hasWage && rowCalc.workdayNext > 0 ? rowCalc.workdayNext : "",
            };

            if (isSixDay) {
                // Kolom I (Hari Libur 6 hari: 1-7 [atau 1-5 jika terpendek] = 2x)
                row.getCell(9).value = {
                    formula: `IF(OR($E$${firstDataRow}="",F${rowNum}<=0,LEFT(C${rowNum},17)<>"Lembur Hari Libur"),"",MIN(F${rowNum},IF(C${rowNum}="Lembur Hari Libur*",5,7))*2*$E$${firstDataRow})`,
                    result: hasWage && rowCalc.holidayTier1 > 0 ? rowCalc.holidayTier1 : "",
                };
                // Kolom J (Hari Libur 6 hari: jam 8 [atau 6 jika terpendek] = 3x)
                row.getCell(10).value = {
                    formula: `IF(OR($E$${firstDataRow}="",LEFT(C${rowNum},17)<>"Lembur Hari Libur",F${rowNum}<=IF(C${rowNum}="Lembur Hari Libur*",5,7)),"",MIN(F${rowNum}-IF(C${rowNum}="Lembur Hari Libur*",5,7),1)*3*$E$${firstDataRow})`,
                    result: hasWage && rowCalc.holidayTier2 > 0 ? rowCalc.holidayTier2 : "",
                };
                // Kolom K (Hari Libur 6 hari: jam 9-dst [atau 7-dst jika terpendek] = 4x)
                row.getCell(11).value = {
                    formula: `IF(OR($E$${firstDataRow}="",LEFT(C${rowNum},17)<>"Lembur Hari Libur",F${rowNum}<=IF(C${rowNum}="Lembur Hari Libur*",6,8)),"",(F${rowNum}-IF(C${rowNum}="Lembur Hari Libur*",6,8))*4*$E$${firstDataRow})`,
                    result: hasWage && rowCalc.holidayTier3 > 0 ? rowCalc.holidayTier3 : "",
                };
            } else {
                // Kolom I (Hari Libur 5 hari: jam 1-8 = 2x)
                row.getCell(9).value = {
                    formula: `IF(OR($E$${firstDataRow}="",F${rowNum}<=0,LEFT(C${rowNum},17)<>"Lembur Hari Libur"),"",MIN(F${rowNum},8)*2*$E$${firstDataRow})`,
                    result: hasWage && rowCalc.holidayTier1 > 0 ? rowCalc.holidayTier1 : "",
                };
                // Kolom J (Hari Libur 5 hari: jam 9 = 3x)
                row.getCell(10).value = {
                    formula: `IF(OR($E$${firstDataRow}="",LEFT(C${rowNum},17)<>"Lembur Hari Libur",F${rowNum}<=8),"",MIN(F${rowNum}-8,1)*3*$E$${firstDataRow})`,
                    result: hasWage && rowCalc.holidayTier2 > 0 ? rowCalc.holidayTier2 : "",
                };
                // Kolom K (Hari Libur 5 hari: jam 10-dst = 4x)
                row.getCell(11).value = {
                    formula: `IF(OR($E$${firstDataRow}="",LEFT(C${rowNum},17)<>"Lembur Hari Libur",F${rowNum}<=9),"",(F${rowNum}-9)*4*$E$${firstDataRow})`,
                    result: hasWage && rowCalc.holidayTier3 > 0 ? rowCalc.holidayTier3 : "",
                };
            }

            // Kolom L (Jumlah baris)
            row.getCell(12).value = {
                formula: `IF($E$${firstDataRow}="","",SUM(G${rowNum}:K${rowNum}))`,
                result: hasWage && rowCalc.rowTotal > 0 ? rowCalc.rowTotal : "",
            };

            for (let col = 1; col <= 12; col++) {
                const cell = row.getCell(col);
                cell.border = thinBorder;
                cell.font = { name: "Arial", size: 9, color: { argb: "FF141414" } };
                if (col <= 3 || col === 6) {
                    cell.alignment = { vertical: "middle", horizontal: "center" };
                } else {
                    cell.alignment = { vertical: "middle", horizontal: "right" };
                    cell.numFmt = EXCEL_CURRENCY_FMT;
                }
                if (col === 4 || col === 5) {
                    cell.fill = wageFill;
                }
            }
        });

        // Merge vertikal Upah per Bulan (D) & Upah per Jam (E) sepanjang baris data karyawan
        if (lastDataRow > firstDataRow) {
            ws.mergeCells(`D${firstDataRow}:D${lastDataRow}`);
            ws.mergeCells(`E${firstDataRow}:E${lastDataRow}`);
        }

        const monthlyWageCell = ws.getCell(`D${firstDataRow}`);
        monthlyWageCell.value = hasWage ? group.monthlySalaryBasis : null;
        monthlyWageCell.numFmt = EXCEL_CURRENCY_FMT;
        monthlyWageCell.alignment = { vertical: "middle", horizontal: "right" };
        monthlyWageCell.fill = wageFill;

        const hourlyWageCell = ws.getCell(`E${firstDataRow}`);
        hourlyWageCell.value = {
            formula: `IF(ISNUMBER(D${firstDataRow}),IF(D${firstDataRow}>0,D${firstDataRow}/173,""),"")`,
            result: hasWage ? round2(hourlyExact) : "",
        };
        hourlyWageCell.numFmt = EXCEL_CURRENCY_FMT;
        hourlyWageCell.alignment = { vertical: "middle", horizontal: "right" };
        hourlyWageCell.fill = wageFill;

        // ─── Baris Total Bawah Tabel ───
        const totalRowNum = lastDataRow + 1;
        ws.mergeCells(`A${totalRowNum}:E${totalRowNum}`);
        ws.mergeCells(`G${totalRowNum}:K${totalRowNum}`);

        const totalRow = ws.getRow(totalRowNum);
        totalRow.height = 22;

        ws.getCell(`A${totalRowNum}`).value = "TOTAL JAM LEMBUR";
        ws.getCell(`F${totalRowNum}`).value = {
            formula: `SUM(F${firstDataRow}:F${lastDataRow})`,
            result: group.totalHours,
        };
        ws.getCell(`G${totalRowNum}`).value = "TOTAL UPAH LEMBUR";
        ws.getCell(`L${totalRowNum}`).value = {
            formula: `IF($E$${firstDataRow}="","",SUM(L${firstDataRow}:L${lastDataRow}))`,
            result: hasWage ? group.totalPayExact : "",
        };

        for (let col = 1; col <= 12; col++) {
            const cell = totalRow.getCell(col);
            cell.fill = headerFill;
            cell.border = thinBorder;
            cell.font = { name: "Arial", size: 9, bold: true, color: { argb: "FF141414" } };
            cell.alignment = {
                vertical: "middle",
                horizontal: col === 6 ? "center" : "right",
            };
            if (col === 12) {
                cell.numFmt = EXCEL_CURRENCY_FMT;
            }
        }

        // ─── Catatan Kaki (Hari Kerja Terpendek) ───
        if (group.hasShortestWorkdayHoliday) {
            const noteRowNum = totalRowNum + 1;
            ws.mergeCells(`A${noteRowNum}:L${noteRowNum}`);
            const noteRow = ws.getRow(noteRowNum);
            noteRow.height = 17;
            const noteCell = ws.getCell(`A${noteRowNum}`);
            noteCell.value = SHORTEST_WORKDAY_FOOTNOTE;
            noteCell.font = { name: "Arial", size: 8, italic: true, color: { argb: "FF505050" } };
            noteCell.alignment = { vertical: "middle", horizontal: "left" };
        }
    }

    return { workbook, groups, filename };
}

/**
 * Ekspor data lembur HR (`/dashboard/overtime`) ke Excel atau PDF per karyawan.
 * Keduanya menghasilkan format tabel identik (1 karyawan = 1 halaman PDF / 1 worksheet Excel)
 * dengan rumus PP No. 35 Tahun 2021 aktif di Excel sehingga siap diedit manual oleh HR/Finance.
 * Menggunakan dynamic import agar `exceljs`, `jspdf`, & `jspdf-autotable` tidak membebani bundle awal.
 */
export async function exportOvertimeRecords(
    format: OvertimeExportFormat,
    records: OvertimeExportItem[],
    options: ExportOvertimeOptions = {},
): Promise<void> {
    if (records.length === 0) return;

    if (format === "excel") {
        const { workbook, filename } = await buildOvertimeExcelWorkbook(records, options);
        const buffer = await workbook.xlsx.writeBuffer();
        const blob = new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${filename}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        return;
    }

    const { doc, filename } = await buildOvertimePdfDocument(records, options);
    doc.save(`${filename}.pdf`);
}
