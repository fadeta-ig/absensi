import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    Loader2,
    PackagePlus,
    Wrench,
    XCircle,
    type LucideIcon,
} from "lucide-react";
import type { StatusTone } from "@/components/ui/StatusBadge";
import type { EmployeeTicketWithTimelineDto } from "@/lib/services/assetTickets/employeeTimeline";

export interface TicketStatusPresentation {
    label: string;
    tone: StatusTone;
    icon: LucideIcon;
    spinIcon?: boolean;
}

export function getEmployeeTicketStatusMeta(
    status: EmployeeTicketWithTimelineDto["status"]
): TicketStatusPresentation {
    switch (status) {
        case "PENDING":
            return { label: "Menunggu Tinjauan", tone: "warning", icon: Clock };
        case "IN_PROGRESS":
            return { label: "Sedang Diproses", tone: "info", icon: Loader2, spinIcon: true };
        case "APPROVED":
            return { label: "Disetujui", tone: "success", icon: CheckCircle2 };
        case "RESOLVED":
            return { label: "Selesai", tone: "success", icon: CheckCircle2 };
        case "REJECTED":
            return { label: "Ditolak", tone: "danger", icon: XCircle };
    }
}

export function getEmployeeTicketTypeMeta(
    type: EmployeeTicketWithTimelineDto["type"]
): { label: string; tone: StatusTone; icon: LucideIcon } {
    switch (type) {
        case "NEW_REQUEST":
            return { label: "Permintaan Aset", tone: "info", icon: PackagePlus };
        case "DAMAGE_REPORT":
            return { label: "Laporan Kerusakan", tone: "warning", icon: AlertTriangle };
        case "GA_TASK":
            return { label: "Penanganan GA", tone: "neutral", icon: Wrench };
    }
}

export function getAssetConditionMeta(kondisi: string): { label: string; tone: StatusTone } {
    switch (kondisi) {
        case "BAIK":
            return { label: "Kondisi Baik", tone: "success" };
        case "RUSAK":
            return { label: "Rusak", tone: "danger" };
        case "BELUM_DINILAI":
            return { label: "Belum Dinilai", tone: "neutral" };
        default:
            return { label: kondisi, tone: "neutral" };
    }
}

export function isTicketActiveStatus(status: EmployeeTicketWithTimelineDto["status"]): boolean {
    return status === "PENDING" || status === "IN_PROGRESS";
}

export function formatWibDateShort(iso: string | null | undefined): string {
    if (!iso) return "-";
    try {
        return new Date(iso).toLocaleDateString("id-ID", {
            timeZone: "Asia/Jakarta",
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    } catch {
        return iso;
    }
}

export function formatWibDateTimeShort(iso: string | null | undefined): string {
    if (!iso) return "-";
    try {
        const formatted = new Date(iso).toLocaleString("id-ID", {
            timeZone: "Asia/Jakarta",
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });
        return `${formatted} WIB`;
    } catch {
        return iso;
    }
}
