import { LucideIcon, Briefcase, DollarSign, UserCheck, Shield, Clock, Loader2, CheckCircle, XCircle } from "lucide-react";
import {
    LETTER_STATUS_META,
    LETTER_TYPE_META,
    type LetterStatus,
    type LetterType,
} from "@/lib/constants/letterLabels";
import type { LetterRequestDTO } from "@/lib/services/letterRequestService";

export type { LetterType, LetterStatus };
export type LetterRequest = LetterRequestDTO;

export const TYPE_CONFIG: Record<LetterType, { label: string; icon: LucideIcon; color: string; bg: string }> = {
    SK_KERJA:          { label: LETTER_TYPE_META.SK_KERJA.shortLabel,          icon: Briefcase,  color: "text-blue-600",   bg: "bg-blue-50" },
    KET_PENGHASILAN:   { label: LETTER_TYPE_META.KET_PENGHASILAN.shortLabel,   icon: DollarSign, color: "text-green-600",  bg: "bg-green-50" },
    KET_MASIH_BEKERJA: { label: LETTER_TYPE_META.KET_MASIH_BEKERJA.shortLabel, icon: UserCheck,  color: "text-purple-600", bg: "bg-purple-50" },
    BPJS:              { label: LETTER_TYPE_META.BPJS.shortLabel,              icon: Shield,     color: "text-rose-600",   bg: "bg-rose-50" },
};

export const STATUS_CONFIG: Record<LetterStatus, { label: string; badge: string; icon: LucideIcon }> = {
    PENDING:    { label: LETTER_STATUS_META.PENDING.label,    badge: "badge-warning", icon: Clock },
    PROCESSING: { label: LETTER_STATUS_META.PROCESSING.label, badge: "badge-info",    icon: Loader2 },
    READY:      { label: LETTER_STATUS_META.READY.label,      badge: "badge-success", icon: CheckCircle },
    REJECTED:   { label: LETTER_STATUS_META.REJECTED.label,   badge: "badge-error",   icon: XCircle },
};
