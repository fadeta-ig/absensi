import {
    AlertTriangle,
    Briefcase,
    CalendarClock,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    RotateCcw,
    ShieldCheck,
    type LucideIcon,
} from "lucide-react";
import type { StatusTone } from "@/components/ui/StatusBadge";
import type {
    PantauFocusCounts,
    PantauFocusFilter,
    PantauKinerjaRow,
    PantauSummary,
    PantauTaskItem,
    PantauTunggakanBulan,
} from "@/lib/services/meetingTaskService";

export type {
    PantauFocusCounts,
    PantauFocusFilter,
    PantauKinerjaRow,
    PantauSummary,
    PantauTaskItem,
    PantauTunggakanBulan,
};

export interface MonitorBadgeMeta {
    label: string;
    tone: StatusTone;
    icon: LucideIcon;
}

const WIB_TIMEZONE = "Asia/Jakarta";

/** Bulan berjalan dalam zona waktu WIB (YYYY-MM), bebas drift jam perangkat. */
export function getCurrentWibMonth(now: Date = new Date()): string {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: WIB_TIMEZONE,
        year: "numeric",
        month: "2-digit",
    }).formatToParts(now);
    const year = parts.find((p) => p.type === "year")?.value ?? String(now.getFullYear());
    const month = parts.find((p) => p.type === "month")?.value ?? String(now.getMonth() + 1).padStart(2, "0");
    return `${year}-${month}`;
}

/** Rentang tanggal awal–akhir bulan (YYYY-MM-DD) secara kalender UTC tanpa drift lokal. */
export function monthRange(monthValue: string): { from: string; to: string } {
    const [y, m] = monthValue.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, "0");
    return {
        from: `${y}-${mm}-01`,
        to: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`,
    };
}

export function formatWibDateShort(iso: string | null | undefined): string {
    if (!iso) return "-";
    try {
        return new Date(iso).toLocaleDateString("id-ID", {
            timeZone: WIB_TIMEZONE,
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
            timeZone: WIB_TIMEZONE,
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
        });
        return `${formatted} WIB`;
    } catch {
        return iso;
    }
}

export function formatSelisihHari(v: number | null): string {
    if (v === null) return "-";
    if (v > 0) return `H-${v}`;
    if (v < 0) return `H+${-v}`;
    return "Hari H";
}

/** Badge penilaian ketepatan resmi (Tepat Waktu / Overdue / Dalam Tenggat / Tunggakan). */
export function getTaskAssessmentMeta(task: Pick<PantauTaskItem, "status" | "masihBerjalan">): MonitorBadgeMeta {
    if (task.masihBerjalan) {
        return { label: "Dalam Tenggat", tone: "warning", icon: Clock };
    }
    if (task.status === "Tepat Waktu") {
        return { label: "Tepat Waktu", tone: "success", icon: CheckCircle2 };
    }
    if (task.status === "Overdue") {
        return { label: "Overdue", tone: "danger", icon: AlertTriangle };
    }
    return { label: "Tunggakan", tone: "warning", icon: Clock };
}

/** Badge tahap bottleneck saat ini (hanya bila memberi info krusial tambahan). */
export function getTaskWorkflowBadgeMeta(
    task: Pick<PantauTaskItem, "workflowStage" | "revisionCount">
): MonitorBadgeMeta | null {
    switch (task.workflowStage) {
        case "AWAITING_ACCEPTANCE":
            return { label: "Menunggu Persetujuan", tone: "warning", icon: Clock };
        case "NEEDS_REVISION":
            return {
                label: task.revisionCount > 1 ? `Perlu Revisi ke-${task.revisionCount}` : "Perlu Revisi",
                tone: "danger",
                icon: RotateCcw,
            };
        case "AWAITING_VERIFICATION":
            return { label: "Menunggu Verifikasi", tone: "info", icon: ClipboardCheck };
        default:
            return null;
    }
}

export function getTaskSourceMeta(sourceType: string | null | undefined): MonitorBadgeMeta {
    if (sourceType === "OPERASIONAL") {
        return { label: "Operasional", tone: "neutral", icon: Briefcase };
    }
    if (sourceType === "CAPA_INTERNAL") {
        return { label: "CAPA Internal", tone: "warning", icon: ShieldCheck };
    }
    return { label: "E-Meeting", tone: "info", icon: CalendarClock };
}

export function getAccuracyTextClass(rate: number | null): string {
    if (rate === null) return "text-[var(--text-muted)]";
    if (rate >= 80) return "text-[var(--success)]";
    if (rate >= 50) return "text-[var(--warning)]";
    return "text-[var(--destructive-text)]";
}

export function getAccuracyBarClass(rate: number | null): string {
    if (rate === null) return "bg-[var(--border)]";
    if (rate >= 80) return "bg-[var(--success)]";
    if (rate >= 50) return "bg-[var(--warning)]";
    return "bg-[var(--destructive)]";
}
