import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { selectSignatureImageForPdf } from "@/lib/exportCleaningPdf";
import { stripGelar } from "@/lib/utils/formatters";
import {
    CAPA_CATEGORY_LABELS,
    CAPA_ITEM_STATUS_META,
    getCapaCompanyProfile,
    type CapaDocumentDto,
} from "@/lib/services/capa/types";

function formatDateId(wibDate: string | null | undefined): string {
    if (!wibDate) return "-";
    if (/^\d{4}-\d{2}-\d{2}$/.test(wibDate)) {
        const [y, m, d] = wibDate.split("-").map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
        return dt.toLocaleDateString("id-ID", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
        });
    }
    const parsed = new Date(wibDate);
    if (Number.isNaN(parsed.getTime())) return wibDate;
    return parsed.toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    });
}

function formatDateTimeWib(iso: string | null | undefined): string {
    if (!iso) return "-";
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return (
        parsed.toLocaleString("id-ID", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
            timeZone: "Asia/Jakarta",
        }) + " WIB"
    );
}

function drawCapaKopHeader(
    pdf: jsPDF,
    params: {
        companyCode: string;
        companyName: string;
        unitName: string;
        documentTitle: string;
        formDocNumber: string;
        formRevision: string;
        formEffectiveDate: string;
        pageNumber: number;
        totalPages: number;
        logoDataUrl?: string | null;
    }
) {
    const startX = 10;
    const startY = 10;
    const logoW = 44;
    const centerW = 173;
    const rightW = 60;
    const totalH = 26;

    pdf.setDrawColor(0, 0, 0);
    pdf.setTextColor(0, 0, 0);
    pdf.setLineWidth(0.25);

    // 1. Logo Box
    pdf.rect(startX, startY, logoW, totalH);
    if (params.logoDataUrl && params.logoDataUrl.startsWith("data:image/")) {
        try {
            const fmt = params.logoDataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
            pdf.addImage(params.logoDataUrl, fmt, startX + 4, startY + 3, logoW - 8, totalH - 6, undefined, "FAST");
        } catch {
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(11);
            pdf.text(params.companyCode, startX + logoW / 2, startY + totalH / 2 + 1.5, { align: "center" });
        }
    } else {
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(11);
        pdf.text(params.companyCode, startX + logoW / 2, startY + totalH / 2 + 1.5, { align: "center" });
    }

    // 2. Center 3 rows (Company, Unit, Document Title)
    const centerX = startX + logoW;
    pdf.rect(centerX, startY, centerW, 10);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10.5);
    pdf.text(params.companyName, centerX + centerW / 2, startY + 6.5, { align: "center" });

    pdf.rect(centerX, startY + 10, centerW, 8);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.text(params.unitName, centerX + centerW / 2, startY + 15.2, { align: "center" });

    pdf.rect(centerX, startY + 18, centerW, 8);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.text(params.documentTitle, centerX + centerW / 2, startY + 23.2, { align: "center" });

    // 3. Right Metadata Grid (4 rows)
    const rightX = centerX + centerW;
    const labelW = 24;
    const colonW = 3;
    const rowH = totalH / 4;
    const metaRows: Array<[string, string]> = [
        ["No. Dok", params.formDocNumber],
        ["Revisi", params.formRevision],
        ["Tanggal Efektif", params.formEffectiveDate],
        ["Halaman", `${params.pageNumber} dari ${params.totalPages}`],
    ];

    pdf.setFontSize(7.5);
    for (let i = 0; i < metaRows.length; i++) {
        const y = startY + i * rowH;
        pdf.rect(rightX, y, labelW + colonW, rowH);
        pdf.rect(rightX + labelW + colonW, y, rightW - labelW - colonW, rowH);

        pdf.setFont("helvetica", "normal");
        const [label, value] = metaRows[i];
        pdf.text(label, rightX + 1.5, y + rowH / 2 + 1);
        pdf.text(":", rightX + labelW + 0.5, y + rowH / 2 + 1);
        pdf.text(value, rightX + labelW + colonW + 1.5, y + rowH / 2 + 1);
    }
}

/** Bangun dokumen PDF CAPA Internal resmi (landscape A4, minimal 2 halaman sesuai kop MKI atau WIG). */
export function buildCapaPdfDocument(
    data: CapaDocumentDto,
    options?: { logoDataUrl?: string | null; generatedAtIso?: string }
): jsPDF {
    const profile = getCapaCompanyProfile(data.companyCode);
    const pdf = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4",
    });

    // Metadata header di Halaman 1
    const metaY = 40;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(0, 0, 0);

    const leftPairs: Array<[string, string]> = [
        ["No. CAPA", data.capaCode ?? "(Belum diterbitkan)"],
        ["Nama (internal / eksternal)", data.kind === "INTERNAL" ? "Internal" : "Eksternal"],
        ["Tujuan", data.purpose],
        ["Tanggal", formatDateId(data.auditDateWib)],
        ["Auditor", stripGelar(data.auditor.name)],
        ["Auditee", stripGelar(data.auditee.name)],
    ];

    const rightPairs: Array<[string, string]> = [
        ["Mengetahui", data.knownBy ? stripGelar(data.knownBy.name) : "-"],
        ["Tgl. Rilis QA", formatDateId(data.releasedDateWib)],
        ["Batas 30 Hari Kerja", formatDateId(data.dueDateWib)],
        ...(data.reissuedFrom?.capaCode ? ([["Ref. CAPA Lama", data.reissuedFrom.capaCode]] as Array<[string, string]>) : []),
    ];

    const lineStep = 4.6;
    for (let i = 0; i < leftPairs.length; i++) {
        const y = metaY + i * lineStep;
        pdf.setFont("helvetica", "normal");
        pdf.text(leftPairs[i][0], 14, y);
        pdf.text(":", 62, y);
        pdf.setFont("helvetica", leftPairs[i][0] === "No. CAPA" ? "bold" : "normal");
        pdf.text(leftPairs[i][1].slice(0, 80), 65, y);
    }

    for (let i = 0; i < rightPairs.length; i++) {
        const y = metaY + i * lineStep;
        pdf.setFont("helvetica", "normal");
        pdf.text(rightPairs[i][0], 178, y);
        pdf.text(":", 214, y);
        pdf.text(rightPairs[i][1].slice(0, 55), 217, y);
    }

    const tableRows = data.items.map((item) => {
        const totalFiles = item.submissions.reduce((sum, s) => sum + s.attachments.length, 0);
        const lastSub = item.submissions[item.submissions.length - 1] ?? null;
        const lampiranText = totalFiles > 0
            ? `${totalFiles} lampiran`
            : (lastSub ? "Catatan" : "-");
        const statusText = CAPA_ITEM_STATUS_META[item.status]?.label ?? item.status;
        return [
            String(item.itemNo),
            item.finding,
            CAPA_CATEGORY_LABELS[item.category] ?? item.category,
            item.requirement,
            item.rootCauseAnalysis ?? "-",
            item.correctiveAction ?? "-",
            item.preventiveAction ?? "-",
            formatDateId(item.dueDateWib),
            item.pic ? stripGelar(item.pic.name) : "-",
            statusText,
            lampiranText,
        ];
    });

    autoTable(pdf, {
        head: [
            [
                { content: "No", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "Temuan", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "Kategori\nTemuan", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "Persyaratan", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "Root Cause Analysis", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "CAPA", colSpan: 2, styles: { halign: "center", valign: "middle" } },
                { content: "Batas\nWaktu", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "PIC", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "Status", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
                { content: "Lampiran\n(bila perlu)", rowSpan: 2, styles: { valign: "middle", halign: "center" } },
            ],
            [
                { content: "Corrective Action", styles: { halign: "center", valign: "middle" } },
                { content: "Preventive Action", styles: { halign: "center", valign: "middle" } },
            ],
        ],
        body: tableRows,
        startY: metaY + leftPairs.length * lineStep + 3,
        margin: { top: 40, left: 10, right: 10, bottom: 14 },
        theme: "grid",
        styles: {
            font: "helvetica",
            fontSize: 7.2,
            cellPadding: 1.5,
            lineColor: [0, 0, 0],
            lineWidth: 0.2,
            textColor: [0, 0, 0],
            valign: "top",
            overflow: "linebreak",
        },
        headStyles: {
            fillColor: [242, 242, 242],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            lineColor: [0, 0, 0],
            lineWidth: 0.25,
            fontSize: 7.5,
        },
        alternateRowStyles: {
            fillColor: [255, 255, 255],
        },
        columnStyles: {
            0: { cellWidth: 9, halign: "center" },
            1: { cellWidth: 44 },
            2: { cellWidth: 18, halign: "center" },
            3: { cellWidth: 26 },
            4: { cellWidth: 38 },
            5: { cellWidth: 38 },
            6: { cellWidth: 38 },
            7: { cellWidth: 20, halign: "center" },
            8: { cellWidth: 20 },
            9: { cellWidth: 14, halign: "center" },
            10: { cellWidth: 12, halign: "center" },
        },
    });

    // Halaman Terakhir (Halaman 2 dari 2 / verifikasi akhir Kepala Bagian Quality)
    pdf.addPage();
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.setTextColor(0, 0, 0);

    const signStartY = 48;
    pdf.text("Diverifikasi oleh:", 24, signStartY);

    const sigImage = selectSignatureImageForPdf({ signaturePayload: data.finalSignaturePayload });
    if (sigImage) {
        try {
            pdf.addImage(sigImage, "PNG", 22, signStartY + 4, 56, 24, undefined, "FAST");
        } catch {
            // Biarkan area tanda tangan kosong jika payload gambar gagal dirender
        }
    }

    const lineY = signStartY + 32;
    pdf.setFont("helvetica", "bold");
    if (data.finalVerifiedByName) {
        pdf.text(`( ${stripGelar(data.finalVerifiedByName)} )`, 24, lineY);
    } else {
        pdf.setFont("helvetica", "normal");
        pdf.text("(_______________________)", 24, lineY);
    }

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.text("Kepala Bagian Quality", 24, lineY + 5.5);

    if (data.finalVerifiedAt) {
        pdf.setFontSize(8);
        pdf.text(`Tanggal Verifikasi: ${formatDateTimeWib(data.finalVerifiedAt)}`, 24, lineY + 12);
    }
    if (data.finalVerifyNote) {
        pdf.setFontSize(8);
        const wrapped = pdf.splitTextToSize(`Catatan Verifikasi: ${data.finalVerifyNote}`, 180) as string[];
        pdf.text(wrapped, 24, lineY + 18);
    }

    pdf.setFontSize(7);
    pdf.setTextColor(90, 90, 90);
    pdf.text(
        `Dicetak pada ${formatDateTimeWib(options?.generatedAtIso ?? new Date().toISOString())} | No. CAPA: ${data.capaCode ?? "-"}`,
        10,
        198
    );

    // Stamp Kop Resmi + "Halaman: X dari Y" ke seluruh halaman
    const totalPages = pdf.getNumberOfPages();
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
        pdf.setPage(pageNumber);
        drawCapaKopHeader(pdf, {
            companyCode: data.companyCode,
            companyName: profile.companyName,
            unitName: profile.unitName,
            documentTitle: profile.documentTitle,
            formDocNumber: data.formDocNumber || profile.formDocNumber,
            formRevision: data.formRevision || profile.formRevision,
            formEffectiveDate: data.formEffectiveDate || profile.formEffectiveDate,
            pageNumber,
            totalPages,
            logoDataUrl: options?.logoDataUrl,
        });
    }

    return pdf;
}

async function fetchImageAsDataUrl(src: string): Promise<string | null> {
    if (typeof window === "undefined" || typeof fetch !== "function") return null;
    try {
        const res = await fetch(src, { cache: "force-cache" });
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

export async function exportCapaPdf(data: CapaDocumentDto): Promise<void> {
    const profile = getCapaCompanyProfile(data.companyCode);
    const logoDataUrl = await fetchImageAsDataUrl(profile.logoPath);
    const pdf = buildCapaPdfDocument(data, { logoDataUrl });
    const safeCode = (data.capaCode ?? data.id).replace(/[^A-Za-z0-9_-]/g, "_");
    pdf.save(`CAPA_${safeCode}.pdf`);
}
