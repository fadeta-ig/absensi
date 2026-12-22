import { toWIBDateString } from "@/lib/timezone";
import {
    SPT_STATUS_META,
    formatRupiahSpt,
    formatSptDateRange,
    type SptDocumentListItemDto,
} from "@/lib/services/spt/types";

export type SptRecapExportFormat = "excel" | "pdf";

/** Ekspor rekap daftar SPT ke Excel/PDF memakai lazy dynamic import `@/lib/export`. */
export async function exportSptRecap(
    format: SptRecapExportFormat,
    items: SptDocumentListItemDto[],
    options?: { onlySelected?: boolean; periodLabel?: string }
): Promise<void> {
    if (items.length === 0) return;

    const dateStamp = toWIBDateString(new Date());
    const suffix = options?.onlySelected ? "_Terpilih" : "";
    const filename = `Rekap_Surat_Perintah_Tugas${suffix}_${dateStamp}`;

    if (format === "excel") {
        const { exportToExcel } = await import("@/lib/export");
        const data = items.map((item) => ({
            letterNumber: item.letterNumber ?? "(Draf)",
            companyCode: item.companyCode,
            issueDateWib: item.issueDateWib,
            tripPeriod: formatSptDateRange(item.startDateWib, item.endDateWib),
            destination: item.destination,
            purpose: item.purpose,
            assignees: item.assigneeNames.join(", "),
            assigneeCount: item.assigneeCount,
            grandTotal: item.includeCostAttachment ? item.grandTotal : 0,
            status: SPT_STATUS_META[item.status]?.label ?? item.status,
            hasScan: item.hasSignedScan ? "Ada Scan" : "Belum Ada",
        }));

        exportToExcel(
            data,
            [
                { key: "letterNumber", label: "Nomor Surat" },
                { key: "companyCode", label: "Perusahaan" },
                { key: "issueDateWib", label: "Tanggal Surat" },
                { key: "tripPeriod", label: "Tanggal Dinas" },
                { key: "destination", label: "Tujuan" },
                { key: "purpose", label: "Keperluan" },
                { key: "assignees", label: "Karyawan Ditugaskan" },
                { key: "assigneeCount", label: "Jumlah Orang" },
                { key: "grandTotal", label: "Total Biaya (Rp)" },
                { key: "status", label: "Status" },
                { key: "hasScan", label: "Scan Bertanda Tangan" },
            ],
            filename,
            "Rekap SPT"
        );
        return;
    }

    const { exportToPdfTable } = await import("@/lib/export");
    const totalBudget = items.reduce(
        (acc, item) => acc + (item.status !== "CANCELLED" && item.includeCostAttachment ? item.grandTotal : 0),
        0
    );
    const rows = items.map((item, idx) => [
        String(idx + 1),
        item.letterNumber ?? "(Draf)",
        item.companyCode,
        formatSptDateRange(item.startDateWib, item.endDateWib),
        item.destination,
        item.assigneeNames.join(", "),
        item.includeCostAttachment ? formatRupiahSpt(item.grandTotal) : "-",
        SPT_STATUS_META[item.status]?.label ?? item.status,
    ]);

    exportToPdfTable(
        rows,
        ["No", "Nomor Surat", "PT", "Tanggal Dinas", "Tujuan", "Penerima", "Total Biaya", "Status"],
        "Rekapitulasi Surat Perintah Tugas (SPT)",
        filename,
        `${options?.periodLabel ? `${options.periodLabel} • ` : ""}${options?.onlySelected ? "Data Terpilih" : "Total"}: ${items.length} surat • Total Biaya Aktif: ${formatRupiahSpt(totalBudget)}`,
        {
            orientation: "l",
            columnStyles: {
                0: { cellWidth: 10, halign: "center" },
                1: { cellWidth: 42 },
                2: { cellWidth: 14, halign: "center" },
                3: { cellWidth: 36 },
                6: { cellWidth: 30, halign: "right" },
                7: { cellWidth: 26, halign: "center" },
            },
        }
    );
}
