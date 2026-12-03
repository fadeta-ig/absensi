export const LEAVE_TYPES = ["annual", "sick", "personal", "maternity", "paternity"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_STATUSES = ["pending", "approved", "rejected"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export type LeaveBadgeTone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";

export type LeaveLedgerEntryTypeCode =
    | "OPENING_BALANCE"
    | "ENTITLEMENT_UPDATE"
    | "LEAVE_APPROVED"
    | "LEAVE_REJECTED"
    | "LEAVE_DELETED"
    | "LEAVE_ADJUSTED"
    | "ANNUAL_RESET"
    | "MANUAL_ADJUSTMENT";

/**
 * Hanya Cuti Tahunan (`annual`) yang memotong kuota cuti tahunan (`employees.usedLeave`).
 * Izin sakit, izin pribadi, cuti melahirkan, dan cuti ayah tidak pernah mengurangi kuota tahunan.
 */
export function isQuotaConsumingLeaveType(type: string): boolean {
    return type === "annual";
}

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
    annual: "Cuti Tahunan",
    sick: "Izin Sakit",
    personal: "Izin Pribadi",
    maternity: "Cuti Melahirkan",
    paternity: "Cuti Ayah",
};

export const LEAVE_TYPE_SHORT_LABELS: Record<LeaveType, string> = {
    annual: "Tahunan",
    sick: "Sakit",
    personal: "Pribadi",
    maternity: "Melahirkan",
    paternity: "Cuti Ayah",
};

export const LEAVE_TYPE_LOWER_LABELS: Record<LeaveType, string> = {
    annual: "cuti tahunan",
    sick: "izin sakit",
    personal: "izin pribadi",
    maternity: "cuti melahirkan",
    paternity: "cuti ayah",
};

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
    pending: "Menunggu",
    approved: "Disetujui",
    rejected: "Ditolak",
};

export const LEAVE_STATUS_TONES: Record<LeaveStatus, LeaveBadgeTone> = {
    pending: "warning",
    approved: "success",
    rejected: "danger",
};

export const LEAVE_LEDGER_ENTRY_LABELS: Record<LeaveLedgerEntryTypeCode, string> = {
    OPENING_BALANCE: "Saldo Awal",
    ENTITLEMENT_UPDATE: "Perubahan Kuota Tahunan",
    LEAVE_APPROVED: "Cuti Tahunan Disetujui",
    LEAVE_REJECTED: "Pengembalian Cuti Ditolak",
    LEAVE_DELETED: "Pengembalian Cuti Dihapus",
    LEAVE_ADJUSTED: "Penyesuaian Realisasi Cuti",
    ANNUAL_RESET: "Reset Kuota Tahunan",
    MANUAL_ADJUSTMENT: "Penyesuaian Manual HR",
};

export const LEAVE_TYPE_OPTIONS: ReadonlyArray<{ value: LeaveType; label: string }> = LEAVE_TYPES.map(
    (value) => ({ value, label: LEAVE_TYPE_LABELS[value] }),
);

export function getLeaveTypeLabel(
    type: string,
    variant: "full" | "short" | "lower" = "full",
): string {
    const map =
        variant === "short"
            ? LEAVE_TYPE_SHORT_LABELS
            : variant === "lower"
                ? LEAVE_TYPE_LOWER_LABELS
                : LEAVE_TYPE_LABELS;

    if (type in map) {
        return map[type as LeaveType];
    }
    return variant === "lower" ? "cuti" : "Cuti";
}

export function getLeaveStatusLabel(status: string): string {
    if (status in LEAVE_STATUS_LABELS) {
        return LEAVE_STATUS_LABELS[status as LeaveStatus];
    }
    return "Menunggu";
}

export function getLeaveStatusTone(status: string): LeaveBadgeTone {
    if (status in LEAVE_STATUS_TONES) {
        return LEAVE_STATUS_TONES[status as LeaveStatus];
    }
    return "warning";
}

export function getLeaveLedgerEntryLabel(entryType: string): string {
    if (entryType in LEAVE_LEDGER_ENTRY_LABELS) {
        return LEAVE_LEDGER_ENTRY_LABELS[entryType as LeaveLedgerEntryTypeCode];
    }
    return entryType;
}
