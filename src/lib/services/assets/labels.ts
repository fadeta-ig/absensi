import type { AssetCondition, AssetStatus, HolderType } from "@/lib/types/asset";

export const VALID_ASSET_STATUSES: readonly AssetStatus[] = [
    "AVAILABLE",
    "IN_USE",
    "MAINTENANCE",
    "RETIRED",
    "COMPANY_OWNED",
] as const;

export const VALID_ASSET_CONDITIONS: readonly AssetCondition[] = [
    "BAIK",
    "KURANG_BAIK",
    "RUSAK",
] as const;

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
    AVAILABLE: "Tersedia",
    IN_USE: "Digunakan",
    MAINTENANCE: "Perbaikan",
    RETIRED: "Nonaktif",
    COMPANY_OWNED: "Milik Perusahaan",
};

export const ASSET_KONDISI_LABELS: Record<AssetCondition, string> = {
    BAIK: "Baik",
    KURANG_BAIK: "Kurang Baik",
    RUSAK: "Rusak",
};

export const HOLDER_TYPE_LABELS: Record<HolderType, string> = {
    EMPLOYEE: "Karyawan",
    FORMER_EMPLOYEE: "Eks Karyawan",
    TEAM: "Tim / Departemen",
    GA_POOL: "Stok GA",
    COMPANY_OWNED: "Milik Perusahaan",
};

export function getAssetStatusLabel(status: string | null | undefined): string {
    if (!status) return "Tidak Diketahui";
    return ASSET_STATUS_LABELS[status as AssetStatus] ?? "Tidak Diketahui";
}

export function getAssetKondisiLabel(kondisi: string | null | undefined): string {
    if (!kondisi) return "Tidak Diketahui";
    return ASSET_KONDISI_LABELS[kondisi as AssetCondition] ?? "Tidak Diketahui";
}

export function getHolderTypeLabel(holderType: string | null | undefined): string {
    if (!holderType) return "Stok GA";
    return HOLDER_TYPE_LABELS[holderType as HolderType] ?? "Stok GA";
}

export function getHolderDisplayName(
    holderType: string | null | undefined,
    assignedEmployeeName?: string | null,
    assignedToName?: string | null,
    options?: { detailedPool?: boolean }
): string {
    if (holderType === "COMPANY_OWNED") {
        return "Milik Perusahaan";
    }
    if (holderType === "GA_POOL" || !holderType) {
        return options?.detailedPool ? "Stok GA (Tersedia)" : "Stok GA";
    }
    return assignedEmployeeName || assignedToName || getHolderTypeLabel(holderType);
}

export type CategoryVisualKind =
    | "laptop"
    | "phone"
    | "computer"
    | "tablet"
    | "accessory"
    | "sim"
    | "other";

/**
 * Mengklasifikasikan kategori aset secara akurat sesuai master DB (`LP`, `HP`, `PC`, `TB`, `APC`, `MS`, `NUM`).
 * Memeriksa `sim` (`NUM`/`SIM`/`NOMOR`/`IDN`) sebelum `phone` agar `NOMOR_HP` tidak salah masuk kategori HP,
 * dan memeriksa batas kata `\bHP\b` agar `Printer HP` tidak salah masuk kategori Handphone.
 */
export function getCategoryVisualKind(
    prefix?: string | null,
    name?: string | null
): CategoryVisualKind {
    const p = (prefix ?? "").trim().toUpperCase();
    const n = (name ?? "").trim().toUpperCase();

    if (p === "NUM" || p === "SIM" || n.includes("NOMOR") || /\bSIM\b/.test(n) || n.includes("IDN")) {
        return "sim";
    }
    if (p === "LP" || p === "LT" || p === "LAP" || n.includes("LAPTOP") || n.includes("NOTEBOOK") || n.includes("MACBOOK")) {
        return "laptop";
    }
    if (p === "TB" || p === "TAB" || n.includes("TABLET") || n.includes("IPAD")) {
        return "tablet";
    }
    if (
        p === "PC" ||
        p === "APC" ||
        p === "KOMP" ||
        n.includes("KOMPUTER") ||
        n.includes("DESKTOP") ||
        n.includes("MONITOR") ||
        /\bPC\b/.test(n)
    ) {
        return "computer";
    }
    if (
        p === "MS" ||
        p === "ACC" ||
        n.includes("MOUSE") ||
        n.includes("KEYBOARD") ||
        n.includes("PRINTER") ||
        n.includes("AKSESORI")
    ) {
        return "accessory";
    }
    if (
        p === "HP" ||
        n.includes("HANDPHONE") ||
        n.includes("PONSEL") ||
        n.includes("SMARTPHONE") ||
        n.includes("MOBILE") ||
        /\bHP\b/.test(n)
    ) {
        return "phone";
    }
    return "other";
}

export function formatCategoryBadgeName(name?: string | null): string {
    if (!name) return "Tanpa Kategori";
    return name.replace(/_/g, " ").trim();
}

export const TICKET_STATUS_LABELS: Record<string, string> = {
    PENDING: "Menunggu",
    IN_PROGRESS: "Diproses",
    APPROVED: "Disetujui",
    RESOLVED: "Selesai",
    REJECTED: "Ditolak",
};

export function getTicketStatusLabelDomain(status: string | null | undefined): string {
    if (!status) return "Tidak Diketahui";
    return TICKET_STATUS_LABELS[status] ?? "Tidak Diketahui";
}

export const TICKET_TYPE_LABELS: Record<string, string> = {
    NEW_REQUEST: "Permintaan Baru",
    DAMAGE_REPORT: "Laporan Kerusakan",
    GA_TASK: "Tugas Internal GA",
};

export function getTicketTypeLabelDomain(type: string | null | undefined): string {
    if (!type) return "Lainnya";
    return TICKET_TYPE_LABELS[type] ?? "Lainnya";
}
