import jsPDF from "jspdf";
import autoTable, { type RowInput } from "jspdf-autotable";
import {
    formatRupiahSpt,
    formatSptDateLong,
    type SptCompanyProfileConfig,
    type SptDocumentDetailDto,
} from "@/lib/services/spt/types";

interface JsPDFWithAutoTable extends jsPDF {
    lastAutoTable?: { finalY: number };
}

export interface SptPdfLogoAsset {
    dataUrl: string;
    aspectRatio?: number; // width / height
}

/**
 * Gambar kop surat resmi PT Wijaya Inovasi Gemilang / PT Mahakarya Kosmetika Indonesia
 * lengkap dengan logo kiri, alamat tengah, dan garis pemisah merah marun tebal.
 */
function drawSptKopHeader(
    pdf: jsPDF,
    profile: SptCompanyProfileConfig,
    logo?: SptPdfLogoAsset | null
) {
    const pageW = pdf.internal.pageSize.getWidth(); // 210mm A4 portrait
    const marginX = 15;
    const barW = pageW - marginX * 2; // 180mm

    // 1. Logo di kiri atas (menjaga rasio aspek asli)
    const logoBoxX = 18;
    const logoBoxY = 10.5;
    const maxLogoW = 28;
    const maxLogoH = 19;
    if (logo?.dataUrl && logo.dataUrl.startsWith("data:image/")) {
        try {
            const fmt = logo.dataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
            const ratio = logo.aspectRatio && logo.aspectRatio > 0 ? logo.aspectRatio : 1.35;
            let drawW = maxLogoW;
            let drawH = drawW / ratio;
            if (drawH > maxLogoH) {
                drawH = maxLogoH;
                drawW = drawH * ratio;
            }
            const drawX = logoBoxX + (maxLogoW - drawW) / 2;
            const drawY = logoBoxY + (maxLogoH - drawH) / 2;
            pdf.addImage(logo.dataUrl, fmt, drawX, drawY, drawW, drawH, undefined, "FAST");
        } catch {
            // Fallback diam bila gambar tidak valid di runtime non-browser
        }
    }

    // 2. Blok teks perusahaan di tengah-kanan logo
    const textCenterX = 117;
    pdf.setTextColor(25, 25, 25);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11.5);
    pdf.text(profile.companyName.toUpperCase(), textCenterX, 15.5, { align: "center" });

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.1);
    pdf.text(profile.addressLine1, textCenterX, 20.5, { align: "center" });
    if (profile.addressLine2) {
        pdf.text(profile.addressLine2, textCenterX, 24.8, { align: "center" });
    }
    if (profile.phone) {
        pdf.text(`TELP : ${profile.phone}`, textCenterX, 29.2, { align: "center" });
    }

    // 3. Garis pemisah horizontal merah marun tebal
    pdf.setFillColor(155, 42, 46);
    pdf.rect(marginX, 33.5, barW, 1.35, "F");
    pdf.setTextColor(0, 0, 0);
}

function drawUnderlinedText(
    pdf: jsPDF,
    text: string,
    x: number,
    y: number,
    align: "left" | "center" = "left"
) {
    pdf.text(text, x, y, { align });
    const textWidth = pdf.getTextWidth(text);
    const startX = align === "center" ? x - textWidth / 2 : x;
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.28);
    pdf.line(startX, y + 0.9, startX + textWidth, y + 0.9);
}

/**
 * Bangun instance jsPDF 2+ halaman presisi meniru format resmi:
 * - Halaman 1: Kop Surat, SURAT PERINTAH TUGAS, Menimbang, Penandatangan, MENUGASKAN,
 *   Kepada (1..N), Untuk, Penutup, Blok TTD manual kanan, Kotak Paraf manual kiri bawah.
 * - Halaman 2+ (jika `includeCostAttachment` aktif & ada rincian biaya): Kop Surat,
 *   Lampiran Surat Tugas, Tabel Rincian Biaya Harian (rowSpan tanggal + colSpan Uang Makan),
 *   baris Total & GRAND TOTAL auto-calculated, serta Tabel Rekapitulasi per Penerima.
 */
export function buildSptPdfDocument(
    doc: SptDocumentDetailDto,
    options?: { logo?: SptPdfLogoAsset | null }
): jsPDF {
    const pdf = new jsPDF("p", "mm", "a4") as JsPDFWithAutoTable;
    const pageW = pdf.internal.pageSize.getWidth(); // 210mm
    const pageH = pdf.internal.pageSize.getHeight(); // 297mm
    const leftX = 22;
    const colonX = 67;
    const valX = 71;
    const rightLimitX = 188;
    const valMaxW = rightLimitX - valX; // 117mm
    const fullMaxW = rightLimitX - leftX; // 166mm

    const letterNoLabel = doc.letterNumber ? `No. ${doc.letterNumber}` : "No. [DRAF — BELUM TERBIT]";

    // ─── HALAMAN 1: SURAT PERINTAH TUGAS ──────────────────────────
    drawSptKopHeader(pdf, doc.companyProfile, options?.logo);

    // Judul & Nomor Surat
    pdf.setFont("times", "bold");
    pdf.setFontSize(12);
    drawUnderlinedText(pdf, "SURAT PERINTAH TUGAS", pageW / 2, 46, "center");

    pdf.setFont("times", "normal");
    pdf.setFontSize(10.5);
    pdf.text(letterNoLabel, pageW / 2, 51.5, { align: "center" });

    let y = 63;

    // Menimbang
    pdf.setFont("times", "normal");
    pdf.setFontSize(10.5);
    pdf.text("Menimbang", leftX, y);
    pdf.text(":", colonX, y);
    const menimbangLines = pdf.splitTextToSize(doc.consideringText, valMaxW) as string[];
    pdf.text(menimbangLines, valX, y, { lineHeightFactor: 1.32 });
    y += Math.max(1, menimbangLines.length) * 5.1 + 8;

    // Yang bertanda tangan dibawah ini:
    pdf.text("Yang bertanda tangan dibawah ini:", leftX, y);
    y += 8.5;

    const signerRows: Array<[string, string]> = [
        ["Nama", doc.signerNameFull],
        ["NIP", doc.signerNip],
        ["Jabatan", doc.signerPosition],
    ];
    for (const [label, value] of signerRows) {
        pdf.text(label, leftX, y);
        pdf.text(":", colonX, y);
        const lines = pdf.splitTextToSize(value, valMaxW) as string[];
        pdf.text(lines, valX, y, { lineHeightFactor: 1.28 });
        y += Math.max(1, lines.length) * 5.0 + 0.8;
    }

    // Subjudul MENUGASKAN
    y += 7;
    pdf.setFont("times", "bold");
    pdf.setFontSize(11);
    pdf.text("MENUGASKAN", pageW / 2, y, { align: "center" });
    y += 8.5;

    // Kepada (daftar bernomor 1..N)
    pdf.setFont("times", "normal");
    pdf.setFontSize(10.5);
    pdf.text("Kepada", leftX, y);
    pdf.text(":", colonX, y);

    const numW = 6.5;
    for (let i = 0; i < doc.assignees.length; i++) {
        const assignee = doc.assignees[i];
        const numLabel = `${i + 1}.`;
        const nameLines = pdf.splitTextToSize(assignee.displayName, valMaxW - numW) as string[];
        // Jika daftar penerima sangat panjang hingga mendekati bawah halaman, pecah halaman rapi
        if (y + nameLines.length * 5.0 > pageH - 28) {
            pdf.addPage();
            drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
            pdf.setFont("times", "normal");
            pdf.setFontSize(10.5);
            y = 44;
        }
        pdf.text(numLabel, valX, y);
        pdf.text(nameLines, valX + numW, y, { lineHeightFactor: 1.28 });
        y += Math.max(1, nameLines.length) * 5.0 + 0.6;
    }

    // Untuk (bold)
    y += 5.5;
    pdf.setFont("times", "normal");
    pdf.text("Untuk", leftX, y);
    pdf.text(":", colonX, y);
    pdf.setFont("times", "bold");
    const purposeLines = pdf.splitTextToSize(doc.purposeDisplayText, valMaxW) as string[];
    if (y + purposeLines.length * 5.1 > pageH - 28) {
        pdf.addPage();
        drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
        pdf.setFont("times", "bold");
        pdf.setFontSize(10.5);
        y = 44;
    }
    pdf.text(purposeLines, valX, y, { lineHeightFactor: 1.32 });
    y += Math.max(1, purposeLines.length) * 5.1 + 10;

    // Penutup
    pdf.setFont("times", "normal");
    const closingText =
        "Demikian Surat Perintah Tugas ini dibuat untuk dapat dilaksanakan dengan sebaik-baiknya dan penuh rasa tanggung jawab.";
    const closingLines = pdf.splitTextToSize(closingText, fullMaxW) as string[];
    if (y + closingLines.length * 5.1 + 65 > pageH - 12) {
        pdf.addPage();
        drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
        pdf.setFont("times", "normal");
        pdf.setFontSize(10.5);
        y = 44;
    }
    pdf.text(closingLines, leftX, y, { lineHeightFactor: 1.32 });
    y += closingLines.length * 5.1 + 11;

    // Blok Tanda Tangan Manual (kanan)
    const sigX = 119;
    pdf.setFont("times", "normal");
    pdf.setFontSize(10.5);
    pdf.text(`${doc.issueCity}, ${formatSptDateLong(doc.issueDateWib, true)}`, sigX, y);

    // Ruang kosong untuk tanda tangan basah (22mm)
    const sigNameY = y + 24;
    pdf.setFont("times", "bold");
    drawUnderlinedText(pdf, doc.signerNameSignature, sigX, sigNameY, "left");
    pdf.setFont("times", "normal");
    pdf.text(doc.signerPosition, sigX, sigNameY + 5.2);

    // Kotak Paraf Manual (kiri bawah)
    if (doc.showParafBox && doc.parafRoles.length > 0) {
        const parafStartY = sigNameY + 12;
        const estimatedParafH = 8 + doc.parafRoles.length * 11;
        let actualParafY = parafStartY;
        if (parafStartY + estimatedParafH > pageH - 12) {
            pdf.addPage();
            drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
            actualParafY = 44;
        }

        autoTable(pdf, {
            startY: actualParafY,
            margin: { left: leftX, right: pageW - (leftX + 76) },
            tableWidth: 76,
            head: [["No", "Jabatan", "Paraf"]],
            body: doc.parafRoles.map((role, idx) => [String(idx + 1), role, ""]),
            theme: "grid",
            styles: {
                font: "times",
                fontSize: 9.2,
                textColor: [0, 0, 0],
                lineColor: [40, 40, 40],
                lineWidth: 0.22,
                cellPadding: { top: 2.2, right: 2.2, bottom: 2.2, left: 2.2 },
                valign: "top",
                overflow: "linebreak",
            },
            headStyles: {
                fillColor: [255, 255, 255],
                textColor: [0, 0, 0],
                fontStyle: "normal",
                halign: "center",
                valign: "middle",
                minCellHeight: 7,
            },
            bodyStyles: {
                minCellHeight: 11,
            },
            columnStyles: {
                0: { cellWidth: 9, halign: "center" },
                1: { cellWidth: 48, halign: "left" },
                2: { cellWidth: 19, halign: "center" },
            },
        });
    }

    // ─── HALAMAN 2+: LAMPIRAN BIAYA PERJALANAN DINAS ──────────────
    if (doc.includeCostAttachment && doc.dailyCosts.length > 0) {
        pdf.addPage();
        drawSptKopHeader(pdf, doc.companyProfile, options?.logo);

        const attachLeftX = 18;
        let ay = 42;
        pdf.setFont("times", "normal");
        pdf.setFontSize(10.2);
        pdf.text("Lampiran Surat Tugas", attachLeftX, ay);
        ay += 5;
        pdf.text(letterNoLabel, attachLeftX, ay);
        ay += 5.4;

        pdf.setFont("times", "bold");
        pdf.setFontSize(10.5);
        const titleLines = pdf.splitTextToSize(doc.attachmentTitle, 174) as string[];
        titleLines.forEach((line, idx) => {
            drawUnderlinedText(pdf, line, attachLeftX, ay + idx * 5, "left");
        });
        ay += titleLines.length * 5 + 3.5;

        // Kelompokkan dailyCosts berdasarkan tanggal
        const assigneeById = new Map(doc.assignees.map((a) => [a.id, a]));
        const assigneeByEmp = new Map(doc.assignees.map((a) => [a.employeeId, a]));

        const groupedByDate = new Map<string, typeof doc.dailyCosts>();
        for (const row of doc.dailyCosts) {
            const list = groupedByDate.get(row.costDateWib) ?? [];
            list.push(row);
            groupedByDate.set(row.costDateWib, list);
        }

        const dailyBody: RowInput[] = [];
        for (const [costDate, items] of groupedByDate.entries()) {
            const formattedDate = formatSptDateLong(costDate, false);
            items.forEach((item, idx) => {
                const assignee = assigneeById.get(item.assigneeId) ?? assigneeByEmp.get(item.employeeId);
                const compLabel = assignee
                    ? `${assignee.componentRoleLabel} – ${assignee.shortName}`
                    : item.employeeId;

                const cells: RowInput = [];
                if (idx === 0) {
                    cells.push({
                        content: formattedDate,
                        rowSpan: items.length,
                        styles: { halign: "center", valign: "middle" },
                    });
                }
                cells.push(
                    { content: compLabel, styles: { halign: "left", valign: "middle" } },
                    { content: formatRupiahSpt(item.incentive, true), styles: { halign: "right", valign: "middle" } },
                    { content: formatRupiahSpt(item.mealBreakfast, true), styles: { halign: "right", valign: "middle" } },
                    { content: formatRupiahSpt(item.mealLunch, true), styles: { halign: "right", valign: "middle" } },
                    { content: formatRupiahSpt(item.mealDinner, true), styles: { halign: "right", valign: "middle" } },
                    { content: formatRupiahSpt(item.rowTotal, false), styles: { halign: "right", valign: "middle" } }
                );
                dailyBody.push(cells);
            });
        }

        // Baris Total per kolom (auto-calculated 100% akurat)
        dailyBody.push([
            {
                content: "Total",
                colSpan: 2,
                styles: { fontStyle: "bold", halign: "left", fillColor: [232, 241, 224] },
            },
            {
                content: formatRupiahSpt(doc.columnTotals.incentive),
                styles: { fontStyle: "bold", halign: "right", fillColor: [232, 241, 224] },
            },
            {
                content: formatRupiahSpt(doc.columnTotals.mealBreakfast),
                styles: { fontStyle: "bold", halign: "right", fillColor: [232, 241, 224] },
            },
            {
                content: formatRupiahSpt(doc.columnTotals.mealLunch),
                styles: { fontStyle: "bold", halign: "right", fillColor: [232, 241, 224] },
            },
            {
                content: formatRupiahSpt(doc.columnTotals.mealDinner),
                styles: { fontStyle: "bold", halign: "right", fillColor: [232, 241, 224] },
            },
            {
                content: "",
                styles: { fillColor: [232, 241, 224] },
            },
        ]);

        // Baris GRAND TOTAL (highlight hijau lembut sesuai PDF fisik)
        dailyBody.push([
            {
                content: "GRAND TOTAL",
                colSpan: 6,
                styles: { fontStyle: "bold", halign: "left", fillColor: [198, 224, 180] },
            },
            {
                content: formatRupiahSpt(doc.grandTotal),
                styles: { fontStyle: "bold", halign: "right", fillColor: [198, 224, 180] },
            },
        ]);

        autoTable(pdf, {
            startY: ay,
            margin: { top: 40, left: 15, right: 15, bottom: 16 },
            tableWidth: 180,
            head: [
                [
                    { content: "Tanggal", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Komponen", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Insentif", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                    { content: "Uang Makan", colSpan: 3, styles: { halign: "center", valign: "middle" } },
                    { content: "Total", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
                ],
                [
                    { content: "Pagi", styles: { halign: "center", valign: "middle" } },
                    { content: "Siang", styles: { halign: "center", valign: "middle" } },
                    { content: "Malam", styles: { halign: "center", valign: "middle" } },
                ],
            ],
            body: dailyBody,
            theme: "grid",
            styles: {
                font: "times",
                fontSize: 8.8,
                textColor: [0, 0, 0],
                lineColor: [50, 50, 50],
                lineWidth: 0.22,
                cellPadding: { top: 2.0, right: 2.0, bottom: 2.0, left: 2.0 },
                overflow: "linebreak",
                valign: "middle",
            },
            headStyles: {
                fillColor: [255, 255, 255],
                textColor: [0, 0, 0],
                fontStyle: "bold",
                fontSize: 9,
            },
            columnStyles: {
                0: { cellWidth: 23 },
                1: { cellWidth: 35 },
                2: { cellWidth: 24 },
                3: { cellWidth: 24 },
                4: { cellWidth: 24 },
                5: { cellWidth: 24 },
                6: { cellWidth: 26 },
            },
            didDrawPage: (data) => {
                // Gambar kop ulang otomatis bila tabel harian melimpah ke halaman berikutnya
                if (data.pageNumber > 1) {
                    drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
                }
            },
        });

        // ─── TABEL 2: REKAPITULASI PER PENERIMA ───────────────────
        const afterDailyY = (pdf.lastAutoTable?.finalY ?? 180) + 8;
        const neededRecapH = 14 + (doc.assignees.length + 1) * 7.5;
        let recapStartY = afterDailyY;
        if (afterDailyY + neededRecapH > pageH - 14) {
            pdf.addPage();
            drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
            recapStartY = 42;
        }

        const recapBody: RowInput[] = doc.assignees.map((a, idx) => [
            { content: String(idx + 1), styles: { halign: "center" } },
            { content: a.displayName, styles: { halign: "left" } },
            { content: a.positionName, styles: { halign: "left" } },
            { content: formatRupiahSpt(a.subtotal), styles: { halign: "right" } },
        ]);

        recapBody.push([
            {
                content: "GRAND TOTAL",
                colSpan: 3,
                styles: { fontStyle: "bold", halign: "left", fillColor: [198, 224, 180] },
            },
            {
                content: formatRupiahSpt(doc.grandTotal),
                styles: { fontStyle: "bold", halign: "right", fillColor: [198, 224, 180] },
            },
        ]);

        autoTable(pdf, {
            startY: recapStartY,
            margin: { top: 40, left: 24, right: 24, bottom: 16 },
            tableWidth: 162,
            head: [
                [
                    { content: "No", styles: { halign: "center" } },
                    { content: "Nama", styles: { halign: "center" } },
                    { content: "Jabatan", styles: { halign: "center" } },
                    { content: "Subtotal", styles: { halign: "center" } },
                ],
            ],
            body: recapBody,
            theme: "grid",
            styles: {
                font: "times",
                fontSize: 9,
                textColor: [0, 0, 0],
                lineColor: [50, 50, 50],
                lineWidth: 0.22,
                cellPadding: { top: 2.0, right: 2.4, bottom: 2.0, left: 2.4 },
                overflow: "linebreak",
                valign: "middle",
            },
            headStyles: {
                fillColor: [255, 255, 255],
                textColor: [0, 0, 0],
                fontStyle: "bold",
                fontSize: 9.2,
            },
            columnStyles: {
                0: { cellWidth: 10 },
                1: { cellWidth: 64 },
                2: { cellWidth: 54 },
                3: { cellWidth: 34 },
            },
            didDrawPage: (data) => {
                if (data.pageNumber > 1) {
                    drawSptKopHeader(pdf, doc.companyProfile, options?.logo);
                }
            },
        });
    }

    return pdf;
}

const logoAssetCache = new Map<string, Promise<SptPdfLogoAsset | null>>();

function fetchLogoAsset(logoPath: string): Promise<SptPdfLogoAsset | null> {
    if (typeof window === "undefined") return Promise.resolve(null);
    const cached = logoAssetCache.get(logoPath);
    if (cached) return cached;

    const promise = (async (): Promise<SptPdfLogoAsset | null> => {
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
                    resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : undefined);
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

/** Unduh PDF resmi Surat Perintah Tugas (+ Lampiran Biaya) di browser. */
export async function exportSptPdf(doc: SptDocumentDetailDto): Promise<void> {
    const logo = await fetchLogoAsset(doc.companyProfile.logoPath);
    const pdf = buildSptPdfDocument(doc, { logo });
    const rawName = doc.letterNumber
        ? `SPT_${doc.letterNumber.replace(/[\\/:\s]+/g, "_")}`
        : `SPT_DRAFT_${doc.destination.replace(/[^\w]+/g, "_")}_${doc.startDateWib}`;
    pdf.save(`${rawName}.pdf`);
}
