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

export interface LeaveWorkflowStepItem {
    label: string;
    state: "done" | "active" | "todo" | "failed";
}

export interface LeaveWorkflowSummaryInput {
    status: string;
    assignedManagerId?: string | null;
    hrAcknowledgedAt?: string | null;
}

/**
 * Label ringkas status pengajuan dengan konteks peninjau (Atasan Langsung vs HR).
 */
export function getLeaveApprovalStatusLabel(leave: LeaveWorkflowSummaryInput): string {
    if (leave.status === "pending") {
        return leave.assignedManagerId ? "Menunggu Atasan" : "Menunggu HR";
    }
    if (leave.status === "approved") return "Disetujui";
    if (leave.status === "rejected") return "Ditolak";
    return "Menunggu";
}

/**
 * Label status "Diketahui HR" untuk pengajuan yang ditangani atasan langsung.
 */
export function getLeaveHrAcknowledgeLabel(leave: LeaveWorkflowSummaryInput): string {
    if (!leave.assignedManagerId) return "Ditangani HR";
    if (leave.status === "pending") return "Menunggu Atasan";
    return leave.hrAcknowledgedAt ? "Diketahui HR" : "Belum Diketahui HR";
}

/**
 * Stepper 3 tahap seragam (reuse bersama `<StepperTimeline />`) di portal karyawan, atasan, dan HR.
 */
export function buildLeaveStepperSteps(leave: LeaveWorkflowSummaryInput): LeaveWorkflowStepItem[] {
    const hasManager = Boolean(leave.assignedManagerId);
    const isApproved = leave.status === "approved";
    const isRejected = leave.status === "rejected";
    const isDecided = isApproved || isRejected;

    if (hasManager) {
        return [
            { label: "Diajukan", state: "done" },
            {
                label: "Persetujuan Atasan",
                state: isApproved ? "done" : isRejected ? "failed" : "active",
            },
            {
                label: "Diketahui HR",
                state: !isDecided
                    ? "todo"
                    : leave.hrAcknowledgedAt
                        ? "done"
                        : "active",
            },
        ];
    }

    return [
        { label: "Diajukan", state: "done" },
        {
            label: "Persetujuan HR",
            state: isApproved ? "done" : isRejected ? "failed" : "active",
        },
        {
            label: "Selesai",
            state: !isDecided ? "todo" : isApproved ? "done" : "failed",
        },
    ];
}

export interface LeaveTypeCalendarStyle {
    dotVar: string;
    textVar: string;
    bgVar: string;
    borderVar: string;
    label: string;
    shortLabel: string;
}

/**
 * Palet warna jenis cuti/izin yang mengikuti token tema WITS (terang & gelap).
 * Warna Izin Sakit memakai `--category-6` (rose) agar tetap kontras terhadap
 * Tanggal Merah / Libur Nasional (`--destructive-text`).
 */
export const LEAVE_TYPE_CALENDAR_STYLES: Record<LeaveType, LeaveTypeCalendarStyle> = {
    annual: {
        dotVar: "var(--info)",
        textVar: "var(--info)",
        bgVar: "var(--info-bg)",
        borderVar: "var(--info-border)",
        label: LEAVE_TYPE_LABELS.annual,
        shortLabel: LEAVE_TYPE_SHORT_LABELS.annual,
    },
    sick: {
        dotVar: "var(--category-6)",
        textVar: "var(--category-6)",
        bgVar: "var(--category-6-bg)",
        borderVar: "color-mix(in srgb, var(--category-6) 30%, transparent)",
        label: LEAVE_TYPE_LABELS.sick,
        shortLabel: LEAVE_TYPE_SHORT_LABELS.sick,
    },
    personal: {
        dotVar: "var(--warning)",
        textVar: "var(--warning)",
        bgVar: "var(--warning-bg)",
        borderVar: "var(--warning-border)",
        label: LEAVE_TYPE_LABELS.personal,
        shortLabel: LEAVE_TYPE_SHORT_LABELS.personal,
    },
    maternity: {
        dotVar: "var(--category-5)",
        textVar: "var(--category-5)",
        bgVar: "var(--category-5-bg)",
        borderVar: "color-mix(in srgb, var(--category-5) 30%, transparent)",
        label: LEAVE_TYPE_LABELS.maternity,
        shortLabel: LEAVE_TYPE_SHORT_LABELS.maternity,
    },
    paternity: {
        dotVar: "var(--success)",
        textVar: "var(--success)",
        bgVar: "var(--success-bg)",
        borderVar: "var(--success-border)",
        label: LEAVE_TYPE_LABELS.paternity,
        shortLabel: LEAVE_TYPE_SHORT_LABELS.paternity,
    },
};

export function getLeaveTypeCalendarStyle(type: string): LeaveTypeCalendarStyle {
    if (type in LEAVE_TYPE_CALENDAR_STYLES) {
        return LEAVE_TYPE_CALENDAR_STYLES[type as LeaveType];
    }
    return {
        dotVar: "var(--neutral)",
        textVar: "var(--neutral)",
        bgVar: "var(--neutral-bg)",
        borderVar: "var(--neutral-border)",
        label: "Cuti",
        shortLabel: "Cuti",
    };
}
