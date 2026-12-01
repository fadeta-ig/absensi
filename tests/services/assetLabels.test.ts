import { describe, expect, it } from "vitest";
import {
    formatCategoryBadgeName,
    formatFileSize,
    getAssetKondisiLabel,
    getAssetStatusLabel,
    getCategoryPrintColor,
    getCategoryVisualKind,
    getChecklistForCategory,
    getChecklistItemLabel,
    getHistoryActionLabel,
    getHolderDisplayName,
    getHolderTypeLabel,
    getMaintenanceStatusLabel,
    getSimCardStatus,
    getTicketStatusLabel,
    getTicketTypeMeta,
    isSafeHttpUrl,
} from "@/features/ga/lib/assetLabels";

describe("WIG002 assetLabels - pemetaan Bahasa Indonesia dan nol kebocoran enum mentah", () => {
    it("memetakan status, kondisi, holder, riwayat, servis, dan tiket ke Bahasa Indonesia baku", () => {
        expect(getAssetStatusLabel("AVAILABLE")).toBe("Tersedia");
        expect(getAssetStatusLabel("IN_USE")).toBe("Digunakan");
        expect(getAssetStatusLabel("MAINTENANCE")).toBe("Perbaikan");
        expect(getAssetStatusLabel("RETIRED")).toBe("Nonaktif");
        expect(getAssetStatusLabel("COMPANY_OWNED")).toBe("Milik Perusahaan");
        expect(getAssetStatusLabel("UNKNOWN_CODE")).toBe("Tidak Diketahui");

        expect(getAssetKondisiLabel("BAIK")).toBe("Baik");
        expect(getAssetKondisiLabel("KURANG_BAIK")).toBe("Kurang Baik");
        expect(getAssetKondisiLabel("RUSAK")).toBe("Rusak");
        expect(getAssetKondisiLabel("RAW_VALUE")).toBe("Tidak Diketahui");

        expect(getHolderTypeLabel("GA_POOL")).toBe("Stok GA");
        expect(getHolderDisplayName("GA_POOL", null, null, { detailedPool: true })).toBe("Stok GA (Tersedia)");
        expect(getHolderDisplayName("EMPLOYEE", "Budi Santoso", null)).toBe("Budi Santoso");
        expect(getHolderDisplayName("COMPANY_OWNED", null, null)).toBe("Milik Perusahaan");

        expect(getHistoryActionLabel("registered")).toBe("Terdaftar");
        expect(getHistoryActionLabel("assigned")).toBe("Diserahkan");
        expect(getHistoryActionLabel("returned")).toBe("Dikembalikan");
        expect(getHistoryActionLabel("retired")).toBe("Dinonaktifkan");
        expect(getHistoryActionLabel("sent_to_maintenance")).toBe("Dikirim ke Perbaikan");
        expect(getHistoryActionLabel("unexpected_action")).toBe("Perubahan Data");

        expect(getMaintenanceStatusLabel("IN_PROGRESS")).toBe("Sedang Diservis");
        expect(getMaintenanceStatusLabel("COMPLETED")).toBe("Selesai");
        expect(getMaintenanceStatusLabel("CANCELLED")).toBe("Dibatalkan");

        expect(getTicketStatusLabel("ALL")).toBe("Semua");
        expect(getTicketStatusLabel("PENDING")).toBe("Menunggu");
        expect(getTicketStatusLabel("IN_PROGRESS")).toBe("Diproses");
        expect(getTicketStatusLabel("APPROVED")).toBe("Disetujui");
        expect(getTicketStatusLabel("RESOLVED")).toBe("Selesai");
        expect(getTicketStatusLabel("REJECTED")).toBe("Ditolak");
        expect(getTicketTypeMeta("NEW_REQUEST").label).toBe("Permintaan Baru");
        expect(getTicketTypeMeta("DAMAGE_REPORT").label).toBe("Laporan Kerusakan");
    });

    it("mengenali kategori aktual DB termasuk NOMOR_HP dan Printer HP tanpa salah klasifikasi", () => {
        expect(getCategoryVisualKind("LP", "Laptop")).toBe("laptop");
        expect(getCategoryVisualKind("HP", "Handphone")).toBe("phone");
        expect(getCategoryVisualKind("PC", "Komputer")).toBe("computer");
        expect(getCategoryVisualKind("APC", "SUPPORT PC")).toBe("computer");
        expect(getCategoryVisualKind("TB", "Tablet")).toBe("tablet");
        expect(getCategoryVisualKind("MS", "Mouse")).toBe("accessory");
        expect(getCategoryVisualKind("NUM", "NOMOR_HP")).toBe("sim");
        expect(getCategoryVisualKind(null, "NOMOR_HP")).toBe("sim");
        expect(getCategoryVisualKind(null, "Printer HP LaserJet")).toBe("accessory");

        expect(getCategoryPrintColor("LP", "Laptop")).toBe("#0ea5e9");
        expect(getCategoryPrintColor("HP", "Handphone")).toBe("#6366f1");
        expect(getCategoryPrintColor("NUM", "NOMOR_HP")).toBe("#10b981");
        expect(formatCategoryBadgeName("NOMOR_HP")).toBe("NOMOR HP");

        expect(getChecklistForCategory("Laptop")).toHaveLength(6);
        expect(getChecklistForCategory("Handphone")).toHaveLength(6);
        expect(getChecklistForCategory("Komputer")).toHaveLength(3);
        expect(getChecklistForCategory("NOMOR_HP")).toHaveLength(3);
        expect(getChecklistForCategory("Printer HP")).toHaveLength(3);
        expect(getChecklistItemLabel("charging")).toBe("Pengisian daya normal");
        expect(getChecklistItemLabel("Fisik & Body")).toBe("Kondisi fisik");
        expect(getChecklistItemLabel("kondisi_layar")).toBe("Kondisi layar");
    });

    it("menghitung status masa berlaku kartu SIM berdasarkan batas kalender WIB secara akurat", () => {
        const refNow = new Date("2026-12-01T02:00:00.000Z"); // 2026-12-01 09:00 WIB
        expect(getSimCardStatus(null, refNow)).toBe("ACTIVE");
        expect(getSimCardStatus("invalid-date", refNow)).toBe("ACTIVE");
        expect(getSimCardStatus("2026-11-30T00:00:00.000Z", refNow)).toBe("EXPIRED");
        // 2026-11-30 16:59 UTC = 2026-11-30 23:59 WIB (sudah kedaluwarsa di 1 Des WIB)
        expect(getSimCardStatus("2026-11-30T16:59:59.000Z", refNow)).toBe("EXPIRED");
        // 2026-11-30 17:00 UTC = 2026-12-01 00:00 WIB (jatuh tempo hari ini = EXPIRING_SOON)
        expect(getSimCardStatus("2026-11-30T17:00:00.000Z", refNow)).toBe("EXPIRING_SOON");
        // Tepat 30 hari dari 1 Des = 31 Des -> EXPIRING_SOON
        expect(getSimCardStatus("2026-12-31T00:00:00.000Z", refNow)).toBe("EXPIRING_SOON");
        // 31 hari dari 1 Des = 1 Jan -> ACTIVE
        expect(getSimCardStatus("2027-01-01T00:00:00.000Z", refNow)).toBe("ACTIVE");
        expect(getSimCardStatus(new Date("2027-06-19T00:00:00.000Z"), refNow)).toBe("ACTIVE");
    });

    it("memformat ukuran berkas dan memvalidasi URL http/https secara aman", () => {
        expect(formatFileSize(0)).toBe("0 B");
        expect(formatFileSize(-10)).toBe("0 B");
        expect(formatFileSize(Number.NaN)).toBe("0 B");
        expect(formatFileSize(512)).toBe("512 B");
        expect(formatFileSize(245760)).toBe("240 KB");
        expect(formatFileSize(1048575)).toBe("1,0 MB");
        expect(formatFileSize(1572864)).toBe("1,5 MB");

        expect(isSafeHttpUrl("https://drive.google.com/nota.pdf")).toBe(true);
        expect(isSafeHttpUrl("http://intranet.local/nota")).toBe(true);
        expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
        expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
        expect(isSafeHttpUrl("")).toBe(false);
    });
});
