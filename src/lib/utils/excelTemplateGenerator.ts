import { toWIBDateString } from "@/lib/timezone";
import { formatCategoryBadgeName, getCategoryVisualKind } from "@/lib/services/assets/labels";

type CategoryInfo = { prefix: string; name: string };

/**
 * Membuat templat Excel (.xlsx) untuk impor aset massal dengan referensi kategori aktif.
 */
export async function generateBulkImportTemplate(categories: CategoryInfo[]) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "WITS";

    const usableCategories = categories.filter(
        c => getCategoryVisualKind(c.prefix, c.name) !== "sim"
    );
    const pool = usableCategories.length > 0 ? usableCategories : categories;

    const laptopCat = pool.find(c => getCategoryVisualKind(c.prefix, c.name) === "laptop");
    const phoneCat = pool.find(c => getCategoryVisualKind(c.prefix, c.name) === "phone");
    const laptopPrefix = laptopCat?.prefix ?? pool[0]?.prefix ?? "LP";
    const phonePrefix = phoneCat?.prefix ?? pool.find(c => c.prefix !== laptopPrefix)?.prefix ?? laptopPrefix;

    // ─── Sheet 1: DATA IMPOR ────────────────────────────────────────────
    const ws = wb.addWorksheet("Data Impor", {
        views: [{ state: "frozen", xSplit: 0, ySplit: 1 }],
    });

    const headers = [
        "Kode Awalan Kategori *",
        "Nama Aset *",
        "Kondisi *",
        "Merek",
        "Model Spesifik",
        "Nomor Seri (S/N)",
        "Keterangan",
    ];

    const headerRow = ws.addRow(headers);
    headerRow.height = 30;

    headerRow.eachCell((cell, colNumber) => {
        cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
        const isRequired = colNumber <= 3;
        cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isRequired ? "FF800020" : "FF1E293B" },
        };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        cell.border = {
            top: { style: "thin", color: { argb: "FF334155" } },
            bottom: { style: "medium", color: { argb: "FF9B1B30" } },
            left: { style: "thin", color: { argb: "FF334155" } },
            right: { style: "thin", color: { argb: "FF334155" } },
        };
    });

    const sampleRows = [
        [laptopPrefix, "MacBook Pro M2 13 Inci", "BAIK", "Apple", "MacBook Pro 13 M2", "C02XG123JKLM", "Pembelian Q2 2025"],
        [phonePrefix, "Samsung Galaxy S23 Ultra", "BAIK", "Samsung", "SM-S918B", "R9BT123456789", "Untuk Operasional Tim"],
        [laptopPrefix, "ThinkPad E14 Gen 4", "KURANG_BAIK", "Lenovo", "E14 Gen 4 AMD", "PF-0A12345", "Kapasitas baterai menurun"],
    ];

    sampleRows.forEach(rowData => {
        const row = ws.addRow(rowData);
        row.height = 22;
        row.eachCell(cell => {
            cell.font = { name: "Arial", size: 10, italic: true, color: { argb: "FF475569" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
            cell.alignment = { vertical: "middle" };
            cell.border = {
                top: { style: "thin", color: { argb: "FFE2E8F0" } },
                bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
                left: { style: "thin", color: { argb: "FFE2E8F0" } },
                right: { style: "thin", color: { argb: "FFE2E8F0" } },
            };
        });
    });

    ws.columns = [
        { width: 24 },
        { width: 38 },
        { width: 18 },
        { width: 22 },
        { width: 28 },
        { width: 26 },
        { width: 40 },
    ];

    // ─── Sheet 2: PANDUAN & REFERENSI ───────────────────────────────────
    const wsGuide = wb.addWorksheet("Panduan & Referensi");

    wsGuide.columns = [
        { width: 42 },
        { width: 52 },
        { width: 12 },
        { width: 12 },
    ];

    const addGuideRow = (
        data: (string | number)[],
        styleType: "title" | "section" | "labelValue" | "prefix" | "normal" | "empty"
    ) => {
        const row = wsGuide.addRow(data);
        if (styleType === "title") {
            wsGuide.mergeCells(`A${row.number}:D${row.number}`);
            row.height = 30;
            const cell = row.getCell(1);
            cell.font = { name: "Arial", bold: true, size: 14, color: { argb: "FF1E293B" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF1F3" } };
            cell.border = { bottom: { style: "medium", color: { argb: "FF800020" } } };
            cell.alignment = { vertical: "middle" };
        } else if (styleType === "section") {
            row.height = 24;
            const cell = row.getCell(1);
            cell.font = { name: "Arial", bold: true, size: 11, color: { argb: "FFFFFFFF" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF475569" } };
            cell.alignment = { vertical: "middle" };
        } else if (styleType === "labelValue") {
            row.height = 20;
            const cellLabel = row.getCell(1);
            cellLabel.font = { name: "Arial", bold: true, size: 10, color: { argb: "FF334155" } };
            cellLabel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
            cellLabel.border = { bottom: { style: "thin", color: { argb: "FFCBD5E1" } } };
            cellLabel.alignment = { vertical: "middle" };

            const cellValue = row.getCell(2);
            cellValue.font = { name: "Arial", size: 10, color: { argb: "FF475569" } };
            cellValue.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } } };
            cellValue.alignment = { vertical: "middle", wrapText: true };
        } else if (styleType === "prefix") {
            row.height = 20;
            const cellLabel = row.getCell(1);
            cellLabel.font = { name: "Arial", bold: true, size: 10, color: { argb: "FFFFFFFF" } };
            cellLabel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF800020" } };
            cellLabel.alignment = { vertical: "middle", horizontal: "center" };

            const cellValue = row.getCell(2);
            cellValue.font = { name: "Arial", bold: true, size: 10, color: { argb: "FF1E293B" } };
            cellValue.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } } };
            cellValue.alignment = { vertical: "middle" };
        } else if (styleType === "normal") {
            row.eachCell(cell => {
                cell.font = { name: "Arial", size: 10 };
            });
        }
    };

    addGuideRow(["PANDUAN PENGGUNAAN TEMPLAT IMPOR ASET - WITS", "", "", ""], "title");
    addGuideRow(["", "", "", ""], "empty");
    addGuideRow(["ATURAN PENGISIAN", "", "", ""], "section");
    addGuideRow(["Kolom Wajib", "Kode Awalan Kategori, Nama Aset, Kondisi", "", ""], "labelValue");
    addGuideRow(["Nilai Kondisi yang Diterima", "BAIK, KURANG_BAIK, atau RUSAK", "", ""], "labelValue");
    addGuideRow(["Batas Maksimum", "300 baris aset per satu kali impor", "", ""], "labelValue");
    addGuideRow(["Format Berkas Diterima", "Excel (.xlsx) atau CSV (.csv). Baris pertama dibaca sebagai judul kolom.", "", ""], "labelValue");
    addGuideRow(["Baris Contoh", "Baris berwarna abu-abu hanyalah contoh. Silakan hapus sebelum mengimpor.", "", ""], "labelValue");
    addGuideRow(["", "", "", ""], "empty");
    addGuideRow(["REFERENSI KODE AWALAN KATEGORI", "", "", ""], "section");
    addGuideRow(["Kode Awalan", "Nama Kategori", "", ""], "labelValue");

    if (pool.length === 0) {
        addGuideRow(["Belum ada kategori aktif", "", "", ""], "labelValue");
    } else {
        pool.forEach(c => {
            addGuideRow([c.prefix, formatCategoryBadgeName(c.name), "", ""], "prefix");
        });
    }

    addGuideRow(["", "", "", ""], "empty");
    addGuideRow(["TANDA BINTANG (*)", "", "", ""], "section");
    addGuideRow(["Kolom bertanda (*)", "Wajib diisi dan tidak boleh kosong.", "", ""], "labelValue");
    addGuideRow(["", "", "", ""], "empty");
    addGuideRow(["WITS - Portal GA", "", "", ""], "normal");

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Templat_Impor_Aset_WITS_${toWIBDateString()}.xlsx`;
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}
