import { addCalendarDays, toWIBDateString } from "@/lib/timezone";
import type { TicketStatus, TicketType } from "@/features/ga/lib/assetLabels";

export interface TicketAttachmentItem {
    id: string;
    mimeType: string;
    size: number;
    createdAt: string;
}

export interface TicketSubmissionItem {
    id: string;
    employeeId: string;
    note: string | null;
    attemptNo: number;
    verdict: string;
    createdAt: string;
    attachments: TicketAttachmentItem[];
}

export interface TicketActiveTaskSummary {
    id: string;
    title: string;
    isCancelled: boolean;
    cancelReason: string | null;
    assigneeEmployeeId: string | null;
    assigneeName: string | null;
    assigneeStatus: string | null;
    completedAt: string | null;
    deadlineDate: string | null;
    deadlineAt: string | null;
    extensionsCount: number;
    canExtendDeadline: boolean;
    isOverdue: boolean;
    submissions: TicketSubmissionItem[];
}

export interface GaTicketItem {
    id: string;
    ticketCode: string;
    employeeId: string | null;
    employee: {
        employeeId: string;
        name: string;
        department: string | null;
    } | null;
    createdBy: {
        id: string;
        username: string;
        displayName: string;
    } | null;
    type: TicketType;
    assetId: string | null;
    asset: {
        id: string;
        name: string;
        assetCode: string;
        serialNumber: string | null;
        status: string;
        kondisi: string;
        holderType: string;
    } | null;
    simCardId: string | null;
    simCard: {
        id: string;
        phoneNumber: string;
        provider: string;
        expiredDate: string | null;
    } | null;
    title: string;
    description: string;
    status: TicketStatus;
    gaResponse: string | null;
    delegatedToEmployeeId: string | null;
    delegatedTo: {
        employeeId: string;
        name: string;
        department: string | null;
        position: string | null;
    } | null;
    delegatedAt: string | null;
    delegationNote: string | null;
    activeTaskId: string | null;
    activeTask: TicketActiveTaskSummary | null;
    resolvedBy: {
        id: string;
        username: string;
        displayName: string;
    } | null;
    resolvedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface TicketRecipientOption {
    employeeId: string;
    name: string;
    department: string;
    division: string;
    position: string;
}

export interface EmployeeAssetTaskItem {
    ticketId: string;
    ticketCode: string;
    type: TicketType;
    title: string;
    description: string;
    ticketStatus: TicketStatus;
    gaResponse: string | null;
    delegationNote: string | null;
    delegatedAt: string | null;
    createdAt: string;
    resolvedAt: string | null;
    requester: {
        employeeId: string;
        name: string;
        department: string | null;
    } | null;
    asset: {
        id: string;
        assetCode: string;
        name: string;
        serialNumber: string | null;
        manufacturer: string | null;
        modelName: string | null;
        kondisi: string;
        status: string;
        categoryName: string;
        categoryPrefix: string;
        keterangan: string | null;
        recentMaintenances?: Array<{
            id: string;
            startDate: string;
            notes: string | null;
            status: string;
        }>;
        recentInspections?: Array<{
            id: string;
            inspectedAt: string;
            kondisi: string;
            notes: string | null;
        }>;
    } | null;
    simCard: {
        id: string;
        phoneNumber: string;
        provider: string;
        expiredDate: string | null;
        notes: string | null;
        assignedToName: string | null;
    } | null;
    taskId: string;
    taskStatus: string;
    taskCancelled: boolean;
    cancelReason: string | null;
    deadlineDate: string | null;
    deadlineAt: string | null;
    isOverdue: boolean;
    completedAt: string | null;
    submissions: TicketSubmissionItem[];
}

export interface DeadlinePreset {
    label: string;
    dueDate: string;
    dueTime: string;
}

/** Preset cepat tenggat WIB untuk form delegasi WIG002. */
export function getWibDeadlinePresets(now: Date = new Date()): DeadlinePreset[] {
    const today = toWIBDateString(now);
    return [
        { label: "Hari Ini 17:00", dueDate: today, dueTime: "17:00" },
        { label: "Besok 17:00", dueDate: addCalendarDays(today, 1), dueTime: "17:00" },
        { label: "+3 Hari 17:00", dueDate: addCalendarDays(today, 3), dueTime: "17:00" },
    ];
}

export function getDelegationTaskStatusLabel(status: string | null | undefined, cancelled?: boolean): string {
    if (cancelled || status === "DIBATALKAN") return "Dibatalkan";
    if (status === "SELESAI") return "Selesai";
    if (status === "OPEN" || status === "BELUM_DIKERJAKAN") return "Sedang Dikerjakan";
    if (status === "ON_PROGRESS") return "Dalam Proses";
    return status || "Aktif";
}
