import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

/** Interface untuk mengakses data lastAutoTable yang diinjeksikan oleh plugin jspdf-autotable */
interface JsPDFWithAutoTable extends jsPDF {
    lastAutoTable: { finalY: number };
}

// ============== Excel Export ==============
export function exportToExcel(
    data: Record<string, string | number>[],
    headers: { key: string; label: string }[],
    filename: string,
    sheetName = "Sheet1"
) {
    const rows = data.map((row) =>
        headers.reduce((obj, h) => ({ ...obj, [h.label]: row[h.key] ?? "" }), {} as Record<string, string | number>)
    );
    const ws = XLSX.utils.json_to_sheet(rows);

    // Auto-size columns
    const colWidths = headers.map((h) => {
        const maxLen = Math.max(
            h.label.length,
            ...rows.map((r) => String(r[h.label] ?? "").length)
        );
        return { wch: Math.min(maxLen + 2, 40) };
    });
    ws["!cols"] = colWidths;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

// ============== PDF Table Export ==============
export interface ExportPdfTableOptions {
    orientation?: "l" | "p";
    columnStyles?: Record<
        number,
        {
            cellWidth?: number | "auto" | "wrap";
            halign?: "left" | "center" | "right";
        }
    >;
}

export function exportToPdfTable(
    data: (string | number)[][],
    headers: string[],
    title: string,
    filename: string,
    subtitle?: string,
    options?: ExportPdfTableOptions
) {
    const doc = new jsPDF(options?.orientation ?? "l", "mm", "a4");
    const pageWidth = doc.internal.pageSize.getWidth();

    // Header
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("PT Wijaya Inovasi Gemilang", pageWidth / 2, 15, { align: "center" });

    doc.setFontSize(11);
    doc.text(title, pageWidth / 2, 22, { align: "center" });

    if (subtitle) {
        doc.setFontSize(9);
        doc.setFont("helvetica", "normal");
        doc.text(subtitle, pageWidth / 2, 28, { align: "center" });
    }

    autoTable(doc, {
        head: [headers],
        body: data,
        startY: subtitle ? 33 : 28,
        margin: { left: 10, right: 10 },
        styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak", valign: "middle" },
        headStyles: {
            fillColor: [128, 0, 32], // maroon
            textColor: [255, 255, 255],
            fontStyle: "bold",
            fontSize: 8,
        },
        ...(options?.columnStyles ? { columnStyles: options.columnStyles } : {}),
        alternateRowStyles: { fillColor: [250, 245, 245] },
        theme: "grid",
    });

    // Footer
    const printedAt = new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
    });
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(7);
        doc.setFont("helvetica", "normal");
        const pageHeight = doc.internal.pageSize.getHeight();
        doc.text(
            `Dicetak: ${printedAt} WIB | Halaman ${i} / ${pageCount}`,
            pageWidth / 2,
            pageHeight - 8,
            { align: "center" }
        );
    }

    doc.save(`${filename}.pdf`);
}

// ============== Payslip PDF (Format Resmi PT Wijaya Inovasi Gemilang) ==============
export {
    exportPayslipPdf,
    exportBatchPayslipsPdf,
    buildPayslipPdfDocument,
    type PayslipPdfData,
    type PayslipPdfLogoAsset,
} from "@/lib/exportPayslipPdf";

// ============== PDF Matrix Export ==============
export function exportToPdfMatrix(
    data: (string | number)[][],
    headers: string[],
    title: string,
    filename: string,
    subtitle?: string
) {
    const doc = new jsPDF("l", "mm", "a4");
    const pageWidth = doc.internal.pageSize.getWidth();

    // Header
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(128, 0, 32); // Maroon
    doc.text("PT Wijaya Inovasi Gemilang", 15, 15);

    doc.setFontSize(11);
    doc.setTextColor(60, 60, 60);
    doc.text(title, 15, 21);

    if (subtitle) {
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(100, 100, 100);
        doc.text(subtitle, 15, 26);
    }

    autoTable(doc, {
        head: [headers],
        body: data,
        startY: 32,
        styles: {
            fontSize: 5.5,
            cellPadding: 1,
            halign: "center",
            valign: "middle",
            lineColor: [220, 220, 220],
            lineWidth: 0.1,
            overflow: "linebreak",
            font: "helvetica"
        },
        columnStyles: {
            0: { cellWidth: 35, halign: "left", fontStyle: "bold" }, // Nama
            1: { cellWidth: 8, halign: "center" }, // No
            2: { cellWidth: 25, halign: "left" }, // Dept
            // Days columns (3-33) will be auto-sized
        },
        headStyles: {
            fillColor: [128, 0, 32], // Maroon
            textColor: [255, 255, 255],
            fontStyle: "bold",
            fontSize: 6.5,
            halign: "center"
        },
        alternateRowStyles: {
            fillColor: [252, 252, 252]
        },
        theme: "grid",
        margin: { left: 10, right: 10 },
        didParseCell: (data) => {
            // Highlight Sunday or specific headers if needed
            const cellText = data.cell.text?.[0] || "";
            if (data.section === "head" && (/^\d{2}-\d{2}$/.test(cellText) || !isNaN(Number(cellText)))) {
                data.cell.styles.fillColor = [160, 30, 60]; // Slightly lighter maroon for dates
            }
        }
    });

    const finalY = (doc as JsPDFWithAutoTable).lastAutoTable.finalY + 10;

    // Legend / Footer
    doc.setFontSize(7);
    doc.setFont("helvetica", "italic");
    doc.setTextColor(120, 120, 120);
    doc.text("* Format data di dalam kotak: Baris Atas = Jam Masuk (IN), Baris Bawah = Jam Pulang (OUT)", 15, finalY);

    doc.setFontSize(6);
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.text(`Dicetak: ${new Date().toLocaleString("id-ID")} | Halaman ${i}/${pageCount}`, pageWidth - 15, doc.internal.pageSize.getHeight() - 10, { align: "right" });
    }

    doc.save(`${filename}.pdf`);
}
