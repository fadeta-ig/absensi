import {
    Briefcase,
    CheckCircle,
    Clock,
    DollarSign,
    Loader2,
    Shield,
    UserCheck,
    XCircle,
    type LucideIcon,
} from "lucide-react";
import {
    LETTER_STATUS_META,
    LETTER_TYPE_META,
    type LetterStatus,
    type LetterType,
} from "@/lib/constants/letterLabels";
import type { StatusTone } from "@/components/ui/StatusBadge";

export const LETTER_TYPE_ICONS: Record<LetterType, LucideIcon> = {
    SK_KERJA: Briefcase,
    KET_PENGHASILAN: DollarSign,
    KET_MASIH_BEKERJA: UserCheck,
    BPJS: Shield,
};

export const LETTER_STATUS_ICONS: Record<LetterStatus, LucideIcon> = {
    PENDING: Clock,
    PROCESSING: Loader2,
    READY: CheckCircle,
    REJECTED: XCircle,
};

export function getLetterTypeUi(type: LetterType): {
    label: string;
    description: string;
    icon: LucideIcon;
} {
    const meta = LETTER_TYPE_META[type] ?? LETTER_TYPE_META.SK_KERJA;
    const icon = LETTER_TYPE_ICONS[type] ?? Briefcase;
    return {
        label: meta.label,
        description: meta.description,
        icon,
    };
}

export function getLetterStatusUi(status: LetterStatus): {
    label: string;
    tone: StatusTone;
    icon: LucideIcon;
} {
    const meta = LETTER_STATUS_META[status] ?? LETTER_STATUS_META.PENDING;
    const icon = LETTER_STATUS_ICONS[status] ?? Clock;
    return {
        label: meta.label,
        tone: meta.tone,
        icon,
    };
}
