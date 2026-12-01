import type { AssetCondition, AssetStatus } from "@/lib/types/asset";
import { addCalendarDays, toWIBDateString } from "@/lib/timezone";
import {
    ASSET_KONDISI_LABELS,
    ASSET_STATUS_LABELS,
    formatCategoryBadgeName,
    getAssetKondisiLabel,
    getAssetStatusLabel,
    getCategoryVisualKind,
    getHolderDisplayName,
    getHolderTypeLabel,
    HOLDER_TYPE_LABELS,
    type CategoryVisualKind,
} from "@/lib/services/assets/labels";

export {
    ASSET_KONDISI_LABELS,
    ASSET_STATUS_LABELS,
    formatCategoryBadgeName,
    getAssetKondisiLabel,
    getAssetStatusLabel,
    getCategoryVisualKind,
    getHolderDisplayName,
    getHolderTypeLabel,
    HOLDER_TYPE_LABELS,
    type CategoryVisualKind,
};

export type SemanticToneStyle = {
    label: string;
    color: string;
    bg: string;
    border?: string;
};

// ─── Asset Status & Condition ───────────────────────────────────

export const ASSET_STATUS_META: Record<AssetStatus, SemanticToneStyle> = {
    AVAILABLE: {
        label: ASSET_STATUS_LABELS.AVAILABLE,
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    IN_USE: {
        label: ASSET_STATUS_LABELS.IN_USE,
        color: "var(--info)",
        bg: "var(--info-bg)",
        border: "var(--info-border)",
    },
    MAINTENANCE: {
        label: ASSET_STATUS_LABELS.MAINTENANCE,
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    RETIRED: {
        label: ASSET_STATUS_LABELS.RETIRED,
        color: "var(--neutral)",
        bg: "var(--neutral-bg)",
        border: "var(--border)",
    },
    COMPANY_OWNED: {
        label: ASSET_STATUS_LABELS.COMPANY_OWNED,
        color: "var(--status-company)",
        bg: "var(--status-company-bg)",
        border: "var(--border)",
    },
};

export const ASSET_KONDISI_META: Record<AssetCondition, SemanticToneStyle> = {
    BAIK: {
        label: ASSET_KONDISI_LABELS.BAIK,
        color: "var(--success)",
        bg: "var(--success-bg)",
        border: "var(--success-border)",
    },
    KURANG_BAIK: {
        label: ASSET_KONDISI_LABELS.KURANG_BAIK,
        color: "var(--warning)",
        bg: "var(--warning-bg)",
        border: "var(--warning-border)",
    },
    RUSAK: {
        label: ASSET_KONDISI_LABELS.RUSAK,
        color: "var(--destructive-text)",
        bg: "var(--destructive-bg)",
        border: "var(--destructive-border)",
    },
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

// ─── Asset History Actions ──────────────────────────────────────

export const HISTORY_ACTION_LABELS: Record<string, string> = {
    registered: "Terdaftar",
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
export type TicketType = "NEW_REQUEST" | "DAMAGE_REPORT" | "GA_TASK";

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
    GA_TASK: {
        label: "Tugas Internal GA",
        color: "var(--accent-foreground)",
        bg: "color-mix(in srgb, var(--accent) 18%, transparent)",
        border: "var(--border)",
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
        { key: "charging", label: "Pengisian daya normal" },
        { key: "port", label: "Port USB normal" },
        { key: "baterai", label: "Baterai normal" },
        { key: "body", label: "Bodi mulus" },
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
    "kondisi fisik": "Kondisi fisik normal",
    "fungsi dan sistem": "Fungsi utama normal",
    "fisik & body": "Kondisi fisik",
    "fungsi/sistem": "Fungsi dan sistem",
};

export function getChecklistForCategory(
    categoryName: string | null | undefined,
    categoryPrefix?: string | null
): ChecklistTemplateItem[] {
    const kind = getCategoryVisualKind(categoryPrefix, categoryName);
    if (kind === "laptop") return INSPECTION_CHECKLIST_CONFIG.LAPTOP;
    if (kind === "phone" || kind === "tablet") return INSPECTION_CHECKLIST_CONFIG.HANDPHONE;
    return INSPECTION_CHECKLIST_CONFIG.DEFAULT;
}

export function getChecklistItemLabel(rawKey: string): string {
    const trimmed = rawKey.trim();
    const mapped = CHECKLIST_KEY_LABELS[trimmed.toLowerCase()];
    if (mapped) return mapped;
    const cleaned = trimmed.replace(/[_-]+/g, " ").trim();
    if (!cleaned) return "Poin pemeriksaan";
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

// ─── Category Print Colors ──────────────────────────────────────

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

    const thresholdWib = addCalendarDays(todayWib, 30);
    if (expiryWib <= thresholdWib) return "EXPIRING_SOON";

    return "ACTIVE";
}

// ─── Formatting & Safety Helpers ────────────────────────────────

export function formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    const kb = Math.round(bytes / 1024);
    if (kb < 1024) return `${kb} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
    if (!raw) return false;
    const trimmed = raw.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
}
