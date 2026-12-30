import jsPDF from "jspdf";
import {
    categorizePayslipForOfficialPdf,
    formatAccountingAmount,
    formatOfficialNip,
    formatPayrollPeriodRange,
    type PayslipLineItem,
} from "@/lib/payslipFormat";
import { DEFAULT_SPT_COMPANY_SETTINGS } from "@/lib/services/spt/types";

export interface PayslipPdfData {
    employeeId: string;
    employeeName?: string;
    employeePosition?: string;
    period: string;
    periodStart?: string | null;
    periodEnd?: string | null;
    workingDays?: number | null;
    basicSalary: number;
    overtime: number;
    allowances: PayslipLineItem[];
    deductions: PayslipLineItem[];
    netSalary: number;
    issuedDate: string;
    notes?: string | null;
}

export interface PayslipPdfLogoAsset {
    dataUrl: string;
    aspectRatio?: number;
}

// ─── Konstanta Layout Resmi (satuan pt, A4 Portrait 595.32 × 841.92 pt) ──────
// Seluruh koordinat, proporsi, dan warna RGB diambil presisi dari template PDF resmi PT WIG.

const X_LEFT = 73.464;
const CONTENT_W = 435.7;
const X_RIGHT = X_LEFT + CONTENT_W; // 509.164

const COL_W = 196.73;
const LABEL_BOX_W = 112.94;
const LEFT_COL_X = X_LEFT; // 73.464
const RIGHT_COL_X = 312.31;

const LEFT_TEXT_X = 75.024;
const LEFT_COLON_X = 183.5;
const LEFT_VALUE_X = 190.5;
const LEFT_RP_X = 191.5;
const LEFT_AMOUNT_RIGHT_X = 266.2;

const RIGHT_TEXT_X = 313.87;
const RIGHT_COLON_X = 422.5;
const RIGHT_RP_X = 430.5;
const RIGHT_AMOUNT_RIGHT_X = 505.0;

const BODY_FONT_SIZE = 7.55;

const ROW_STEP = 15.36;
const BOX_H = 15.48;
const NET_BOX_H = 24.96;
const BORDER_W = 0.72;
const RULE_H = 1.32;

// Warna resmi perusahaan (RGB 0..255)
const COLOR_BANNER_BROWN: [number, number, number] = [131, 60, 12];
const COLOR_ORANGE_PRIMARY: [number, number, number] = [198, 89, 17];
const COLOR_PEACH_DEDUCTION: [number, number, number] = [244, 176, 132];
const COLOR_PEACH_OTHER: [number, number, number] = [248, 203, 173];
const COLOR_RED_CONFIDENTIAL: [number, number, number] = [255, 0, 0];

const WIG_COMPANY = DEFAULT_SPT_COMPANY_SETTINGS.WIG;
const COMPANY_NAME = WIG_COMPANY.companyName;
const COMPANY_ADDR_1 = WIG_COMPANY.addressLine1;
const COMPANY_ADDR_2 = WIG_COMPANY.addressLine2;
const LOGO_PATH = WIG_COMPANY.logoPath;

const CONFIDENTIAL_LINE_1 =
    "Informasi dalam slip gaji ini bersifat rahasia dan hanya diperuntukkan bagi karyawan yang bersangkutan.";
const CONFIDENTIAL_LINE_2 =
    "Segala bentuk pelanggaran terhadap kerahasiaan ini dapat dikenakan sanksi sesuai dengan peraturan perusahaan.";

function drawHeaderBox(
    doc: jsPDF,
    params: {
        x: number;
        yTop: number;
        height: number;
        fillRgb: [number, number, number];
        label: string;
        rpX: number;
        amountRightX: number;
        amountText: string;
    }
) {
    // Bagian kiri berwarna (label)
    doc.setFillColor(...params.fillRgb);
    doc.rect(params.x, params.yTop, LABEL_BOX_W, params.height, "F");

    // Bagian kanan putih (nominal)
    doc.setFillColor(255, 255, 255);
    doc.rect(params.x + LABEL_BOX_W, params.yTop, COL_W - LABEL_BOX_W, params.height, "F");

    // Border hitam penuh mengelilingi kotak
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(BORDER_W);
    doc.rect(params.x, params.yTop, COL_W, params.height, "S");

    // Teks label kiri (putih bold)
    const baselineY = params.yTop + 10.3;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.28);
    doc.setTextColor(255, 255, 255);
    doc.text(params.label, params.x + 1.68, baselineY);

    // Teks Rp & nominal kanan (hitam bold)
    doc.setTextColor(0, 0, 0);
    doc.text("Rp", params.rpX, baselineY);
    doc.text(params.amountText, params.amountRightX, baselineY, { align: "right" });
}

function drawAccountingRow(
    doc: jsPDF,
    params: {
        label: string;
        amount: number;
        labelX: number;
        colonX: number;
        rpX: number;
        amountRightX: number;
        baselineY: number;
        maxLabelWidth: number;
    }
) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(BODY_FONT_SIZE);
    doc.setTextColor(0, 0, 0);

    // Potong halus label bila sangat panjang agar tidak menabrak titik dua
    let labelText = params.label;
    while (labelText.length > 3 && doc.getTextWidth(labelText) > params.maxLabelWidth) {
        labelText = `${labelText.slice(0, -2).trimEnd()}…`;
    }

    doc.text(labelText, params.labelX, params.baselineY);
    doc.text(":", params.colonX, params.baselineY);
    doc.text("Rp", params.rpX, params.baselineY);
    doc.text(formatAccountingAmount(params.amount), params.amountRightX, params.baselineY, {
        align: "right",
    });
}

function drawSinglePayslipPage(
    doc: jsPDF,
    payslip: PayslipPdfData,
    logo?: PayslipPdfLogoAsset | null
) {
    const categorized = categorizePayslipForOfficialPdf({
        basicSalary: payslip.basicSalary,
        overtime: payslip.overtime,
        allowances: payslip.allowances || [],
        deductions: payslip.deductions || [],
    });

    // ─── 1. Kop Surat: Logo Kiri + Nama & Alamat Kanan ───────────────────────
    const logoBoxX = 75.113;
    const logoBoxY = 55.5;
    const logoBoxW = 67.515;
    const logoBoxH = 49.5;

    if (logo?.dataUrl && logo.dataUrl.startsWith("data:image/")) {
        try {
            const fmt = logo.dataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
            const ratio = logo.aspectRatio && logo.aspectRatio > 0 ? logo.aspectRatio : logoBoxW / logoBoxH;
            let drawW = logoBoxW;
            let drawH = drawW / ratio;
            if (drawH > logoBoxH) {
                drawH = logoBoxH;
                drawW = drawH * ratio;
            }
            const drawX = logoBoxX + (logoBoxW - drawW) / 2;
            const drawY = logoBoxY + (logoBoxH - drawH) / 2;
            doc.addImage(logo.dataUrl, fmt, drawX, drawY, drawW, drawH, undefined, "FAST");
        } catch {
            // Abaikan bila gambar tidak dapat dirender di lingkungan non-browser
        }
    }

    doc.setTextColor(0, 0, 0);
    doc.setFont("times", "bold");
    doc.setFontSize(8.28);
    doc.text(COMPANY_NAME, X_RIGHT, 72.26, { align: "right" });

    doc.setFontSize(6.96);
    doc.text(COMPANY_ADDR_1, X_RIGHT, 81.62, { align: "right" });
    doc.text(COMPANY_ADDR_2, X_RIGHT, 91.46, { align: "right" });

    // ─── 2. Banner Judul "SLIP GAJI KARYAWAN" ────────────────────────────────
    const bannerY = 113.54;
    const bannerH = 16.32;
    doc.setFillColor(...COLOR_BANNER_BROWN);
    doc.rect(X_LEFT, bannerY, CONTENT_W, bannerH, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.36);
    doc.setTextColor(255, 255, 255);
    doc.text("SLIP GAJI KARYAWAN", X_LEFT + CONTENT_W / 2, bannerY + 11.9, { align: "center" });

    // ─── 3. Garis Hitam Tebal #1 ─────────────────────────────────────────────
    doc.setFillColor(0, 0, 0);
    doc.rect(X_LEFT, 144.5, CONTENT_W, RULE_H, "F");

    // ─── 4. Identitas Karyawan & Periode Penggajian ──────────────────────────
    const periodText = formatPayrollPeriodRange(
        payslip.period,
        payslip.periodStart,
        payslip.periodEnd
    );
    const nipText = formatOfficialNip(payslip.employeeId);
    const employeeNameText = payslip.employeeName?.trim() || payslip.employeeId;
    const positionText = payslip.employeePosition?.trim() || "-";

    const identityRows: [string, string][] = [
        ["Periode Penggajian", periodText],
        ["Nama", employeeNameText],
        ["Nomor Induk Pegawai", nipText],
        ["Jabatan", positionText],
    ];

    doc.setFont("helvetica", "normal");
    doc.setFontSize(BODY_FONT_SIZE);
    doc.setTextColor(0, 0, 0);

    let y = 163.46;
    for (const [label, value] of identityRows) {
        doc.text(label, LEFT_TEXT_X, y);
        doc.text(":", LEFT_COLON_X, y);
        doc.text(value, LEFT_VALUE_X, y);
        y += ROW_STEP;
    }

    // ─── 5. Garis Hitam Tebal #2 ─────────────────────────────────────────────
    doc.setFillColor(0, 0, 0);
    doc.rect(X_LEFT, 221.78, CONTENT_W, RULE_H, "F");

    // ─── 6. Header 2 Kolom: PENDAPATAN (Kiri) & POTONGAN (Kanan) ─────────────
    const headerBoxY = 230.54;
    drawHeaderBox(doc, {
        x: LEFT_COL_X,
        yTop: headerBoxY,
        height: BOX_H,
        fillRgb: COLOR_ORANGE_PRIMARY,
        label: "PENDAPATAN",
        rpX: LEFT_RP_X,
        amountRightX: LEFT_AMOUNT_RIGHT_X,
        amountText: formatAccountingAmount(categorized.totalPendapatan),
    });

    drawHeaderBox(doc, {
        x: RIGHT_COL_X,
        yTop: headerBoxY,
        height: BOX_H,
        fillRgb: COLOR_PEACH_DEDUCTION,
        label: "POTONGAN",
        rpX: RIGHT_RP_X,
        amountRightX: RIGHT_AMOUNT_RIGHT_X,
        amountText: formatAccountingAmount(categorized.totalPotongan),
    });

    // ─── 7. Baris Rincian PENDAPATAN (Kolom Kiri) ────────────────────────────
    const itemsStartY = 271.73;
    let leftY = itemsStartY;
    for (const row of categorized.incomeRows) {
        drawAccountingRow(doc, {
            label: row.name,
            amount: row.amount,
            labelX: LEFT_TEXT_X,
            colonX: LEFT_COLON_X,
            rpX: LEFT_RP_X,
            amountRightX: LEFT_AMOUNT_RIGHT_X,
            baselineY: leftY,
            maxLabelWidth: LEFT_COLON_X - LEFT_TEXT_X - 4,
        });
        leftY += ROW_STEP;
    }

    // Baris "Jumlah Hari Kerja" tepat di bawah baris terakhir PENDAPATAN
    doc.setFont("helvetica", "normal");
    doc.setFontSize(BODY_FONT_SIZE);
    doc.setTextColor(0, 0, 0);
    doc.text("Jumlah Hari Kerja", LEFT_TEXT_X, leftY);
    doc.setFont("helvetica", "bold");
    doc.text(":", LEFT_COLON_X, leftY);
    doc.setFont("helvetica", "normal");
    const workingDaysLabel =
        typeof payslip.workingDays === "number" && Number.isFinite(payslip.workingDays)
            ? `${payslip.workingDays} Hari`
            : "-";
    doc.text(workingDaysLabel, LEFT_VALUE_X, leftY);

    // ─── 8. Baris Rincian POTONGAN (Kolom Kanan) ─────────────────────────────
    let rightY = itemsStartY;
    for (const row of categorized.standardDeductionRows) {
        drawAccountingRow(doc, {
            label: row.name,
            amount: row.amount,
            labelX: RIGHT_TEXT_X,
            colonX: RIGHT_COLON_X,
            rpX: RIGHT_RP_X,
            amountRightX: RIGHT_AMOUNT_RIGHT_X,
            baselineY: rightY,
            maxLabelWidth: RIGHT_COLON_X - RIGHT_TEXT_X - 4,
        });
        rightY += ROW_STEP;
    }

    // ─── 9. Kotak POTONGAN LAIN (Kolom Kanan) ────────────────────────────────
    // Posisi resmi sejajar dengan baris Tunjangan Hari Raya (368.81 pt),
    // namun tetap bergeser ke bawah bila rincian potongan standar lebih panjang.
    const otherDeductionBoxY = Math.max(368.81, rightY + 8);
    drawHeaderBox(doc, {
        x: RIGHT_COL_X,
        yTop: otherDeductionBoxY,
        height: BOX_H,
        fillRgb: COLOR_PEACH_OTHER,
        label: "POTONGAN LAIN",
        rpX: RIGHT_RP_X,
        amountRightX: RIGHT_AMOUNT_RIGHT_X,
        amountText: formatAccountingAmount(categorized.totalPotonganLain),
    });

    // Jika ada potongan di luar 4 item standar, tampilkan rinciannya di bawah POTONGAN LAIN
    let afterOtherY = otherDeductionBoxY + BOX_H;
    if (categorized.otherDeductionRows.length > 0) {
        let otherRowY = afterOtherY + 13.5;
        for (const row of categorized.otherDeductionRows) {
            drawAccountingRow(doc, {
                label: row.name,
                amount: row.amount,
                labelX: RIGHT_TEXT_X,
                colonX: RIGHT_COLON_X,
                rpX: RIGHT_RP_X,
                amountRightX: RIGHT_AMOUNT_RIGHT_X,
                baselineY: otherRowY,
                maxLabelWidth: RIGHT_COLON_X - RIGHT_TEXT_X - 4,
            });
            otherRowY += ROW_STEP;
        }
        afterOtherY = otherRowY - 3;
    }

    // ─── 10. Kotak GAJI BERSIH (TAKE HOME PAY) ───────────────────────────────
    const netBoxY = Math.max(410.21, afterOtherY + 18);

    // Bagian kiri oranye gelap
    doc.setFillColor(...COLOR_ORANGE_PRIMARY);
    doc.rect(RIGHT_COL_X, netBoxY, LABEL_BOX_W, NET_BOX_H, "F");

    // Bagian kanan putih
    doc.setFillColor(255, 255, 255);
    doc.rect(RIGHT_COL_X + LABEL_BOX_W, netBoxY, COL_W - LABEL_BOX_W, NET_BOX_H, "F");

    // Border hitam
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(BORDER_W);
    doc.rect(RIGHT_COL_X, netBoxY, COL_W, NET_BOX_H, "S");

    // Teks kiri 2 baris rata tengah
    const netLabelCenterX = RIGHT_COL_X + LABEL_BOX_W / 2;
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.6);
    doc.text("GAJI BERSIH", netLabelCenterX, netBoxY + 9.4, { align: "center" });

    doc.setFont("helvetica", "bolditalic");
    doc.setFontSize(9.6);
    doc.text("(TAKE HOME PAY)", netLabelCenterX, netBoxY + 21.6, { align: "center" });

    // Nominal Take Home Pay kanan (hitam bold 11.04 pt)
    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.04);
    const netValueBaselineY = netBoxY + 16.2;
    doc.text("Rp", 430.54, netValueBaselineY);
    doc.text(formatAccountingAmount(payslip.netSalary), RIGHT_AMOUNT_RIGHT_X, netValueBaselineY, {
        align: "right",
    });

    // ─── 11. Catatan & Kotak Kerahasiaan Merah + Garis Penutup Bawah ─────────
    const contentBottomY = Math.max(leftY + 12, netBoxY + NET_BOX_H + 16);
    const catatanY = Math.max(588.55, contentBottomY + 12);

    // Catatan tambahan HR (bila ada) ditampilkan rapi di atas kotak kerahasiaan
    const trimmedNotes = payslip.notes?.trim();
    if (trimmedNotes) {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(7.6);
        doc.setTextColor(60, 60, 60);
        const wrappedNotes = doc.splitTextToSize(`Keterangan: ${trimmedNotes}`, CONTENT_W - 4);
        const notesStartY = catatanY - 12 - (wrappedNotes.length - 1) * 9.5;
        doc.text(wrappedNotes, LEFT_TEXT_X, Math.max(contentBottomY, notesStartY));
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.28);
    doc.setTextColor(0, 0, 0);
    doc.text("Catatan :", LEFT_TEXT_X, catatanY);

    const redBoxY = catatanY + 4.91;
    const redBoxH = 21.24;
    doc.setFillColor(...COLOR_RED_CONFIDENTIAL);
    doc.rect(X_LEFT, redBoxY, CONTENT_W, redBoxH, "F");
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(BORDER_W);
    doc.rect(X_LEFT, redBoxY, CONTENT_W, redBoxH, "S");

    // Gunakan ukuran font yang pas agar 2 baris muat presisi di dalam lebar kotak merah
    doc.setFont("helvetica", "bolditalic");
    doc.setFontSize(7.65);
    doc.setTextColor(255, 255, 255);
    doc.text(CONFIDENTIAL_LINE_1, LEFT_TEXT_X + 0.4, redBoxY + 8.1);
    doc.text(CONFIDENTIAL_LINE_2, LEFT_TEXT_X + 0.4, redBoxY + 18.6);

    // Garis hitam tebal penutup bawah
    const bottomRuleY = redBoxY + redBoxH + 14.64;
    doc.setFillColor(0, 0, 0);
    doc.rect(X_LEFT, bottomRuleY, CONTENT_W, RULE_H, "F");
    doc.setTextColor(0, 0, 0);
}

/**
 * Bangun instance jsPDF untuk satu atau beberapa slip gaji dalam format resmi PT WIG.
 * Murni (tanpa I/O) agar mudah diuji dan digunakan ulang untuk single maupun batch.
 */
export function buildPayslipPdfDocument(
    payslips: PayslipPdfData[],
    options?: { logo?: PayslipPdfLogoAsset | null }
): jsPDF {
    const doc = new jsPDF({ orientation: "p", unit: "pt", format: "a4" });
    payslips.forEach((payslip, idx) => {
        if (idx > 0) doc.addPage();
        drawSinglePayslipPage(doc, payslip, options?.logo);
    });
    return doc;
}

// ─── Loader & Cache Logo Perusahaan (client-side) ────────────────────────────

const logoAssetCache = new Map<string, Promise<PayslipPdfLogoAsset | null>>();

function fetchPayslipLogoAsset(logoPath = LOGO_PATH): Promise<PayslipPdfLogoAsset | null> {
    if (typeof window === "undefined") return Promise.resolve(null);
    const cached = logoAssetCache.get(logoPath);
    if (cached) return cached;

    const promise = (async (): Promise<PayslipPdfLogoAsset | null> => {
        try {
            const res = await fetch(logoPath);
            if (!res.ok) return null;
            const blob = await res.blob();
            const dataUrl = await new Promise<string | null>((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(blob);
            });
            if (!dataUrl) return null;
            const aspectRatio = await new Promise<number | undefined>((resolve) => {
                const img = new window.Image();
                img.onload = () => {
                    resolve(
                        img.naturalWidth > 0 && img.naturalHeight > 0
                            ? img.naturalWidth / img.naturalHeight
                            : undefined
                    );
                };
                img.onerror = () => resolve(undefined);
                img.src = dataUrl;
            });
            return { dataUrl, aspectRatio };
        } catch {
            return null;
        }
    })();

    logoAssetCache.set(logoPath, promise);
    void promise.then((result) => {
        if (!result) logoAssetCache.delete(logoPath);
    });
    return promise;
}

/** Unduh 1 slip gaji PDF format resmi PT WIG. */
export async function exportPayslipPdf(payslip: PayslipPdfData): Promise<void> {
    const logo = await fetchPayslipLogoAsset();
    const doc = buildPayslipPdfDocument([payslip], { logo });
    doc.save(`Slip_Gaji_${formatOfficialNip(payslip.employeeId)}_${payslip.period}.pdf`);
}

/** Unduh gabungan beberapa slip gaji (1 halaman per karyawan) dalam 1 berkas PDF resmi PT WIG. */
export async function exportBatchPayslipsPdf(
    payslips: PayslipPdfData[],
    filename = "Slip_Gaji_Batch"
): Promise<void> {
    if (!payslips || payslips.length === 0) return;
    const logo = await fetchPayslipLogoAsset();
    const doc = buildPayslipPdfDocument(payslips, { logo });
    doc.save(`${filename}.pdf`);
}
