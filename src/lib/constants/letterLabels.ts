export const LETTER_TYPES = [
    "SK_KERJA",
    "KET_PENGHASILAN",
    "KET_MASIH_BEKERJA",
    "BPJS",
] as const;
export type LetterType = (typeof LETTER_TYPES)[number];

export const LETTER_STATUSES = ["PENDING", "PROCESSING", "READY", "REJECTED"] as const;
export type LetterStatus = (typeof LETTER_STATUSES)[number];

export type LetterBadgeTone = "warning" | "info" | "success" | "danger";

export const LETTER_PURPOSE_MIN_LENGTH = 5;
export const LETTER_PURPOSE_MAX_LENGTH = 500;
export const LETTER_NOTES_MAX_LENGTH = 500;

export interface LetterTypeMeta {
    label: string;
    shortLabel: string;
    description: string;
}

export const LETTER_TYPE_META: Record<LetterType, LetterTypeMeta> = {
    SK_KERJA: {
        label: "Surat Keterangan Kerja",
        shortLabel: "SK Kerja",
        description: "Keperluan bank, visa, atau instansi lain",
    },
    KET_PENGHASILAN: {
        label: "Keterangan Penghasilan",
        shortLabel: "Ket. Penghasilan",
        description: "Rincian penghasilan untuk kredit atau pembiayaan",
    },
    KET_MASIH_BEKERJA: {
        label: "Masih Aktif Bekerja",
        shortLabel: "Masih Aktif Bekerja",
        description: "Bukti status karyawan aktif di perusahaan",
    },
    BPJS: {
        label: "Surat Keterangan BPJS",
        shortLabel: "Keterangan BPJS",
        description: "Keikutsertaan BPJS Kesehatan atau Ketenagakerjaan",
    },
};

export const LETTER_STATUS_META: Record<
    LetterStatus,
    { label: string; tone: LetterBadgeTone }
> = {
    PENDING: { label: "Menunggu", tone: "warning" },
    PROCESSING: { label: "Diproses", tone: "info" },
    READY: { label: "Siap Diambil", tone: "success" },
    REJECTED: { label: "Ditolak", tone: "danger" },
};

export function isLetterType(value: unknown): value is LetterType {
    return typeof value === "string" && value in LETTER_TYPE_META;
}

export function getLetterTypeLabel(
    type: string,
    variant: "full" | "short" = "full",
): string {
    if (type in LETTER_TYPE_META) {
        const meta = LETTER_TYPE_META[type as LetterType];
        return variant === "short" ? meta.shortLabel : meta.label;
    }
    return "Surat Keterangan";
}

export function getLetterStatusLabel(status: string): string {
    if (status in LETTER_STATUS_META) {
        return LETTER_STATUS_META[status as LetterStatus].label;
    }
    return "Menunggu";
}

export function getLetterStatusTone(status: string): LetterBadgeTone {
    if (status in LETTER_STATUS_META) {
        return LETTER_STATUS_META[status as LetterStatus].tone;
    }
    return "warning";
}

export interface LetterStepperItem {
    label: string;
    state: "done" | "active" | "todo" | "failed";
}

/**
 * Stepper 3 tahap untuk progres permintaan surat di portal karyawan.
 * Dipakai bersama oleh `<StepperTimeline />`.
 */
export function buildLetterStepperSteps(status: LetterStatus): LetterStepperItem[] {
    if (status === "REJECTED") {
        return [
            { label: "Diajukan", state: "done" },
            { label: "Diproses HR", state: "failed" },
            { label: "Siap", state: "todo" },
        ];
    }
    if (status === "READY") {
        return [
            { label: "Diajukan", state: "done" },
            { label: "Diproses HR", state: "done" },
            { label: "Siap", state: "done" },
        ];
    }
    if (status === "PROCESSING") {
        return [
            { label: "Diajukan", state: "done" },
            { label: "Diproses HR", state: "active" },
            { label: "Siap", state: "todo" },
        ];
    }
    return [
        { label: "Diajukan", state: "done" },
        { label: "Diproses HR", state: "todo" },
        { label: "Siap", state: "todo" },
    ];
}
