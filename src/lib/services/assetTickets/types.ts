import type { TicketStatus, TicketType } from "@prisma/client";

export const ASSET_TICKET_TASK_SOURCE = "ASSET_TICKET" as const;
export const ASSET_TICKET_AUTO_VERIFIER = "AUTO_ASSET_TICKET" as const;

export class AssetTicketError extends Error {
    constructor(
        message: string,
        public statusCode: number = 400
    ) {
        super(message);
        this.name = "AssetTicketError";
    }
}

export interface AssetTicketAttachmentDto {
    id: string;
    mimeType: string;
    size: number;
    createdAt: string;
}

export interface AssetTicketSubmissionDto {
    id: string;
    employeeId: string;
    note: string | null;
    attemptNo: number;
    verdict: string;
    createdAt: string;
    attachments: AssetTicketAttachmentDto[];
}

export interface AssetTicketTaskSummaryDto {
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
    submissions: AssetTicketSubmissionDto[];
}

export interface GaTicketDto {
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
    activeTask: AssetTicketTaskSummaryDto | null;
    resolvedBy: {
        id: string;
        username: string;
        displayName: string;
    } | null;
    resolvedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface AssetTicketRecipientOption {
    employeeId: string;
    name: string;
    department: string;
    division: string;
    position: string;
}

/**
 * Konteks aset yang aman ditampilkan ke karyawan penerima delegasi.
 * Tidak pernah memuat data finansial (purchasePrice/vendor) atau aset COMPANY_OWNED.
 */
export interface SanitizedAssetForDelegateDto {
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
}

export interface SanitizedSimCardForDelegateDto {
    id: string;
    phoneNumber: string;
    provider: string;
    expiredDate: string | null;
    notes: string | null;
    assignedToName: string | null;
}

export interface EmployeeAssetTaskDto {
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
    asset: SanitizedAssetForDelegateDto | null;
    simCard: SanitizedSimCardForDelegateDto | null;
    taskId: string;
    taskStatus: string;
    taskCancelled: boolean;
    cancelReason: string | null;
    deadlineDate: string | null;
    deadlineAt: string | null;
    isOverdue: boolean;
    completedAt: string | null;
    submissions: AssetTicketSubmissionDto[];
}

/** Ringkasan tiket aset yang disematkan pada DTO `My Task` (`/api/my-tasks/[id]`). */
export interface WorkTaskAssetTicketContext {
    ticketId: string;
    ticketCode: string;
    type: TicketType;
    ticketStatus: TicketStatus;
    delegationNote: string | null;
    requester: {
        employeeId: string;
        name: string;
        department: string | null;
    } | null;
    asset: SanitizedAssetForDelegateDto | null;
    simCard: SanitizedSimCardForDelegateDto | null;
}
