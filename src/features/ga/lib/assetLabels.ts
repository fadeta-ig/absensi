import type { AssetCondition, AssetStatus, HolderType } from "@/lib/types/asset";
import { toWIBDateString } from "@/lib/timezone";

export type SemanticToneStyle = {
    label: string;
    color: string;
    bg: string;
    border?: string;
};

// ─── Asset Status & Condition ───────────────────────────────────

export const ASSET_STATUS_META: Record<AssetStatus, SemanticToneStyle> = {
    AVAILABLE: {
        label: "Tersedia",
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    IN_USE: {
        label: "Digunakan",
        color: "var(--info)",
        bg: "var(--info-bg)",
        border: "var(--info-border)",
    },
    MAINTENANCE: {
        label: "Perbaikan",
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    RETIRED: {
        label: "Nonaktif",
        color: "var(--neutral)",
        bg: "var(--neutral-bg)",
        border: "var(--border)",
    },
    COMPANY_OWNED: {
        label: "Milik Perusahaan",
        color: "var(--status-company)",
        bg: "var(--status-company-bg)",
        border: "var(--border)",
    },
};

export const ASSET_KONDISI_META: Record<AssetCondition, SemanticToneStyle> = {
    BAIK: {
        label: "Baik",
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    KURANG_BAIK: {
        label: "Kurang Baik",
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    RUSAK: {
        label: "Rusak",
        color: "var(--destructive-text)",
        bg: "var(--destructive-bg)",
        border: "var(--destructive-border)",
    },
};

export const HOLDER_TYPE_LABELS: Record<HolderType, string> = {
    GA_POOL: "Stok GA",
    EMPLOYEE: "Karyawan Aktif",
    TEAM: "Tim / Divisi",
    FORMER_EMPLOYEE: "Mantan Karyawan",
    COMPANY_OWNED: "Milik Perusahaan",
};

export function getAssetStatusMeta(status: string): SemanticToneStyle {
    return (
        ASSET_STATUS_META[status as AssetStatus] ?? {
            label: "Tidak Diketahui",
            color: "var(--neutral)",
            bg: "var(--neutral-bg)",
            border: "var(--border)",
        }
    );
}

export function getAssetStatusLabel(status: string): string {
    return getAssetStatusMeta(status).label;
}

export function getAssetKondisiMeta(kondisi: string): SemanticToneStyle {
    return (
        ASSET_KONDISI_META[kondisi as AssetCondition] ?? {
            label: "Tidak Diketahui",
            color: "var(--neutral)",
            bg: "var(--neutral-bg)",
            border: "var(--border)",
        }
    );
}

export function getAssetKondisiLabel(kondisi: string): string {
    return getAssetKondisiMeta(kondisi).label;
}

export function getHolderTypeLabel(holderType: string): string {
    return HOLDER_TYPE_LABELS[holderType as HolderType] ?? "Lainnya";
}

export function getHolderDisplayName(
    holderType: string,
    assignedEmployeeName?: string | null,
    assignedToName?: string | null,
    options?: { detailedPool?: boolean }
): string {
    if (holderType === "GA_POOL") {
        return options?.detailedPool ? "Stok GA (Tersedia)" : "Stok GA";
    }
    if (holderType === "COMPANY_OWNED") {
        return options?.detailedPool ? "Milik Perusahaan (Disimpan)" : "Milik Perusahaan";
    }
    return assignedEmployeeName || assignedToName || getHolderTypeLabel(holderType);
}

// ─── Asset History Actions ──────────────────────────────────────

export const HISTORY_ACTION_LABELS: Record<string, string> = {
    assigned: "Diserahkan",
    returned: "Dikembalikan",
    retired: "Dinonaktifkan",
    sent_to_maintenance: "Dikirim ke Perbaikan",
    kondisi_changed: "Kondisi Diperbarui",
};

export function getHistoryActionLabel(action: string): string {
    return HISTORY_ACTION_LABELS[action] ?? "Perubahan Data";
}

// ─── Maintenance Status ─────────────────────────────────────────

export type MaintenanceStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export const MAINTENANCE_STATUS_META: Record<MaintenanceStatus, SemanticToneStyle> = {
    IN_PROGRESS: {
        label: "Sedang Diservis",
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    COMPLETED: {
        label: "Selesai",
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    CANCELLED: {
        label: "Dibatalkan",
        color: "var(--neutral)",
        bg: "var(--neutral-bg)",
        border: "var(--border)",
    },
};

export function getMaintenanceStatusMeta(status: string): SemanticToneStyle {
    return (
        MAINTENANCE_STATUS_META[status as MaintenanceStatus] ?? {
            label: "Tidak Diketahui",
            color: "var(--neutral)",
            bg: "var(--neutral-bg)",
            border: "var(--border)",
        }
    );
}

export function getMaintenanceStatusLabel(status: string): string {
    return getMaintenanceStatusMeta(status).label;
}

// ─── GA Tickets ─────────────────────────────────────────────────

export type TicketStatus = "PENDING" | "IN_PROGRESS" | "APPROVED" | "REJECTED" | "RESOLVED";
export type TicketType = "NEW_REQUEST" | "DAMAGE_REPORT";

export const TICKET_STATUS_META: Record<TicketStatus, SemanticToneStyle & { optionDescription: string }> = {
    PENDING: {
        label: "Menunggu",
        optionDescription: "Menunggu antrean peninjauan",
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    IN_PROGRESS: {
        label: "Diproses",
        optionDescription: "Sedang ditangani tim GA",
        color: "var(--info)",
        bg: "var(--info-bg)",
        border: "var(--info-border)",
    },
    APPROVED: {
        label: "Disetujui",
        optionDescription: "Disetujui untuk pengadaan atau tindak lanjut",
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    RESOLVED: {
        label: "Selesai",
        optionDescription: "Penanganan tuntas",
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    REJECTED: {
        label: "Ditolak",
        optionDescription: "Permintaan tidak dapat disetujui",
        color: "var(--destructive-text)",
        bg: "var(--destructive-bg)",
        border: "var(--destructive-border)",
    },
};

export const TICKET_FILTER_ORDER: Array<"ALL" | TicketStatus> = [
    "ALL",
    "PENDING",
    "IN_PROGRESS",
    "APPROVED",
    "RESOLVED",
    "REJECTED",
];

export function getTicketStatusMeta(status: string): SemanticToneStyle {
    return (
        TICKET_STATUS_META[status as TicketStatus] ?? {
            label: "Tidak Diketahui",
            color: "var(--neutral)",
            bg: "var(--neutral-bg)",
            border: "var(--border)",
        }
    );
}

export function getTicketStatusLabel(status: string): string {
    if (status === "ALL") return "Semua";
    return getTicketStatusMeta(status).label;
}

export const TICKET_TYPE_META: Record<TicketType, SemanticToneStyle> = {
    NEW_REQUEST: {
        label: "Permintaan Baru",
        color: "var(--info)",
        bg: "var(--info-bg)",
        border: "var(--info-border)",
    },
    DAMAGE_REPORT: {
        label: "Laporan Kerusakan",
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
};

export function getTicketTypeMeta(type: string): SemanticToneStyle {
    return (
        TICKET_TYPE_META[type as TicketType] ?? {
            label: "Lainnya",
            color: "var(--neutral)",
            bg: "var(--neutral-bg)",
            border: "var(--border)",
        }
    );
}

// ─── Inspection Checklist Config & Humanizer ────────────────────

export type ChecklistTemplateItem = { key: string; label: string };

export const INSPECTION_CHECKLIST_CONFIG: Record<"HANDPHONE" | "LAPTOP" | "DEFAULT", ChecklistTemplateItem[]> = {
    HANDPHONE: [
        { key: "layar", label: "Layar normal" },
        { key: "body", label: "Bodi mulus" },
        { key: "charging", label: "Pengisian daya normal" },
        { key: "speaker", label: "Suara normal" },
        { key: "kamera", label: "Kamera normal" },
        { key: "baterai", label: "Baterai normal" },
    ],
    LAPTOP: [
        { key: "layar", label: "Layar normal" },
        { key: "keyboard", label: "Papan ketik normal" },
        { key: "charging", label: "Pengisi daya normal" },
        { key: "port", label: "Port USB normal" },
        { key: "baterai", label: "Daya tahan baterai baik" },
        { key: "body", label: "Fisik bodi mulus" },
    ],
    DEFAULT: [
        { key: "fisik", label: "Kondisi fisik normal" },
        { key: "fungsi", label: "Fungsi utama normal" },
        { key: "kelengkapan", label: "Kelengkapan utuh" },
    ],
};

const CHECKLIST_KEY_LABELS: Record<string, string> = {
    layar: "Layar normal",
    body: "Bodi mulus",
    charging: "Pengisian daya normal",
    speaker: "Suara normal",
    kamera: "Kamera normal",
    baterai: "Baterai normal",
    keyboard: "Papan ketik normal",
    port: "Port USB normal",
    fisik: "Kondisi fisik normal",
    fungsi: "Fungsi utama normal",
    kelengkapan: "Kelengkapan utuh",
    "fisik & body": "Kondisi fisik",
    "fungsi/sistem": "Fungsi dan sistem",
};

export function getChecklistForCategory(categoryName: string | null | undefined): ChecklistTemplateItem[] {
    const normalized = (categoryName ?? "").toUpperCase();
    if (normalized.includes("LAPTOP") || normalized === "LP" || normalized === "LT") {
        return INSPECTION_CHECKLIST_CONFIG.LAPTOP;
    }
    if (
        normalized.includes("HANDPHONE") ||
        normalized.includes("HP") ||
        normalized.includes("PHONE") ||
        normalized.includes("TABLET") ||
        normalized.includes("MOBILE")
    ) {
        return INSPECTION_CHECKLIST_CONFIG.HANDPHONE;
    }
    return INSPECTION_CHECKLIST_CONFIG.DEFAULT;
}

export function getChecklistItemLabel(rawKey: string): string {
    const trimmed = rawKey.trim();
    const mapped = CHECKLIST_KEY_LABELS[trimmed.toLowerCase()];
    if (mapped) return mapped;
    return trimmed.replace(/[_-]+/g, " ");
}

// ─── Category Visual Classification ─────────────────────────────

export type CategoryVisualKind = "laptop" | "phone" | "tablet" | "computer" | "sim" | "accessory" | "other";

export function getCategoryVisualKind(prefix?: string | null, name?: string | null): CategoryVisualKind {
    const p = (prefix ?? "").trim().toUpperCase();
    const n = (name ?? "").trim().toUpperCase();

    if (p === "LP" || p === "LT" || p === "LAP" || n.includes("LAPTOP") || n.includes("MACBOOK")) {
        return "laptop";
    }
    if (p === "TB" || p === "TAB" || n.includes("TABLET") || n.includes("IPAD")) {
        return "tablet";
    }
    if (p === "HP" || n.includes("HANDPHONE") || n.includes("HP") || n.includes("MOBILE") || n.includes("PONSEL")) {
        return "phone";
    }
    if (p === "PC" || p === "APC" || n.includes("KOMPUTER") || n.includes("DESKTOP") || n.includes("MONITOR") || n.includes("SUPPORT PC")) {
        return "computer";
    }
    if (p === "NUM" || p === "SIM" || n.includes("NOMOR") || n.includes("SIM") || n.includes("IDN")) {
        return "sim";
    }
    if (p === "MS" || n.includes("MOUSE") || n.includes("KEYBOARD") || n.includes("AKSESORI")) {
        return "accessory";
    }
    return "other";
}

export function getCategoryPrintColor(prefix?: string | null, name?: string | null): string {
    const kind = getCategoryVisualKind(prefix, name);
    switch (kind) {
        case "phone":
            return "#6366f1";
        case "laptop":
            return "#0ea5e9";
        case "tablet":
            return "#8b5cf6";
        case "computer":
            return "#2563eb";
        case "sim":
            return "#10b981";
        case "accessory":
            return "#d97706";
        default:
            return "#64748b";
    }
}

export function formatCategoryBadgeName(name?: string | null): string {
    if (!name || !name.trim()) return "Aset";
    return name.replace(/_/g, " ").trim();
}

// ─── SIM Card Expiry Status (WIB Calendar-Aware) ────────────────

export type SimExpiryStatus = "ACTIVE" | "EXPIRING_SOON" | "EXPIRED";

export const SIM_STATUS_META: Record<SimExpiryStatus, SemanticToneStyle> = {
    ACTIVE: {
        label: "Aktif",
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    EXPIRING_SOON: {
        label: "Akan Kedaluwarsa",
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    EXPIRED: {
        label: "Kedaluwarsa",
        color: "var(--destructive-text)",
        bg: "var(--destructive-bg)",
        border: "var(--destructive-border)",
    },
};

export function getSimCardStatus(expiredDate: string | Date | null | undefined, now: Date = new Date()): SimExpiryStatus {
    if (!expiredDate) return "ACTIVE";
    const parsed = expiredDate instanceof Date ? expiredDate : new Date(expiredDate);
    if (Number.isNaN(parsed.getTime())) return "ACTIVE";

    const todayWib = toWIBDateString(now);
    const expiryWib = toWIBDateString(parsed);
    if (expiryWib < todayWib) return "EXPIRED";

    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const thresholdWib = toWIBDateString(in30Days);
    if (expiryWib <= thresholdWib) return "EXPIRING_SOON";

    return "ACTIVE";
}

export function formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
