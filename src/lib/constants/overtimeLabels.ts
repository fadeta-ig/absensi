export const OVERTIME_SOURCES = ["manager_assigned", "employee_request"] as const;
export type OvertimeSourceCode = (typeof OVERTIME_SOURCES)[number];

export const OVERTIME_STATUSES = ["pending", "approved", "rejected"] as const;
export type OvertimeStatusCode = (typeof OVERTIME_STATUSES)[number];

export type OvertimeBadgeTone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";

export const OVERTIME_MAX_CREATE_HOURS = 8;
export const OVERTIME_MAX_APPROVE_HOURS = 12;

const OVERTIME_CLOCK_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Menghitung durasi lembur dalam jam (pembulatan 2 desimal) dari format "HH:MM".
 * Mendukung rollover lewat tengah malam (jam selesai < jam mulai -> +24 jam).
 * Mengembalikan 0 bila format tidak valid atau jam selesai sama dengan jam mulai.
 */
export function calculateOvertimeDurationHours(startTime: string, endTime: string): number {
    const startMatch = OVERTIME_CLOCK_REGEX.exec(startTime.trim());
    const endMatch = OVERTIME_CLOCK_REGEX.exec(endTime.trim());
    if (!startMatch || !endMatch) return 0;

    const startMinutes = Number(startMatch[1]) * 60 + Number(startMatch[2]);
    let endMinutes = Number(endMatch[1]) * 60 + Number(endMatch[2]);
    if (endMinutes === startMinutes) return 0;
    if (endMinutes < startMinutes) {
        endMinutes += 24 * 60;
    }

    return Math.round(((endMinutes - startMinutes) / 60) * 100) / 100;
}

export function getOvertimeSourceLabel(source?: string | null): string {
    return source === "manager_assigned" ? "Perintah Atasan" : "Pengajuan Mandiri";
}

export function getOvertimeStatusLabel(status: string): string {
    if (status === "approved") return "Disetujui";
    if (status === "rejected") return "Ditolak";
    return "Menunggu";
}

export function getOvertimeStatusTone(status: string): OvertimeBadgeTone {
    if (status === "approved") return "success";
    if (status === "rejected") return "danger";
    return "warning";
}

export interface OvertimeWorkflowStepItem {
    label: string;
    state: "done" | "active" | "todo" | "failed";
}

export interface OvertimeWorkflowSummaryInput {
    status: string;
    source?: string | null;
    assignedManagerId?: string | null;
    hrAcknowledgedAt?: string | null;
}

/**
 * Label ringkas status pengajuan/perintah lembur dengan konteks peninjau (Atasan vs HR).
 */
export function getOvertimeApprovalStatusLabel(overtime: OvertimeWorkflowSummaryInput): string {
    if (overtime.status === "pending") {
        return overtime.assignedManagerId ? "Menunggu Atasan" : "Menunggu HR";
    }
    if (overtime.status === "approved") return "Disetujui";
    if (overtime.status === "rejected") return "Ditolak";
    return "Menunggu";
}

/**
 * Label status "Diketahui HR" untuk lembur yang ditangani atasan langsung.
 */
export function getOvertimeHrAcknowledgeLabel(overtime: OvertimeWorkflowSummaryInput): string {
    if (!overtime.assignedManagerId) return "Ditangani HR";
    if (overtime.status === "pending") return "Menunggu Atasan";
    return overtime.hrAcknowledgedAt ? "Diketahui HR" : "Belum Diketahui HR";
}

/**
 * Stepper 3 tahap seragam (reuse bersama `<StepperTimeline />`) di portal karyawan, atasan, dan HR.
 *
 * 1. Flow default (`source === "manager_assigned"`):
 *    Perintah Atasan (done) -> Diterima Karyawan (done) -> Diketahui HR (active/done)
 * 2. Flow pengajuan mandiri dengan atasan (`assignedManagerId != null`):
 *    Diajukan (done) -> Persetujuan Atasan (active/done/failed) -> Diketahui HR (todo/active/done)
 * 3. Fallback tanpa atasan (`assignedManagerId == null`):
 *    Diajukan (done) -> Persetujuan HR (active/done/failed) -> Selesai (todo/done/failed)
 */
export function buildOvertimeStepperSteps(overtime: OvertimeWorkflowSummaryInput): OvertimeWorkflowStepItem[] {
    const isManagerAssigned = overtime.source === "manager_assigned";
    const hasManager = Boolean(overtime.assignedManagerId);
    const isApproved = overtime.status === "approved";
    const isRejected = overtime.status === "rejected";
    const isDecided = isApproved || isRejected;

    if (isManagerAssigned) {
        return [
            { label: "Perintah Atasan", state: "done" },
            { label: "Diterima Karyawan", state: "done" },
            {
                label: "Diketahui HR",
                state: overtime.hrAcknowledgedAt ? "done" : "active",
            },
        ];
    }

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
                    : overtime.hrAcknowledgedAt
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
