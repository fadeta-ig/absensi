export const CAPA_INTERNAL_TASK_SOURCE = "CAPA_INTERNAL" as const;
export const CAPA_WORKING_DAYS_LIMIT = 30 as const;
export const CAPA_SEQUENCE_SCOPE = "CAPA_GLOBAL" as const;
export const CAPA_MAX_ITEMS_PER_DOC = 30 as const;

export type CapaKindValue = "INTERNAL" | "EXTERNAL";

export type CapaDocumentStatusValue =
    | "PENDING_QA_RELEASE"
    | "RETURNED_TO_MAKER"
    | "AWAITING_MATRIX"
    | "MATRIX_UNDER_REVIEW"
    | "MATRIX_REVISION"
    | "IN_PROGRESS"
    | "AWAITING_QA_FINAL"
    | "CLOSED"
    | "REISSUED"
    | "CANCELLED";

export type CapaFindingCategoryValue = "OBSERVASI" | "MINOR" | "MAJOR" | "KRITIKAL";

export type CapaItemStatusValue =
    | "PENDING_MATRIX"
    | "MATRIX_SUBMITTED"
    | "IN_PROGRESS"
    | "SUBMITTED"
    | "COMPLETED"
    | "CANCELLED";

export type CapaCompanyCode = "MKI" | "WIG";

export interface CapaCompanyProfile {
    code: CapaCompanyCode;
    companyName: string;
    displayName: string;
    unitName: string;
    documentTitle: string;
    logoPath: string;
    defaultDeptCode: string;
    defaultCategoryCode: string;
    formDocNumber: string;
    formRevision: string;
    formEffectiveDate: string;
}

export const CAPA_COMPANY_PROFILES: Record<CapaCompanyCode, CapaCompanyProfile> = {
    MKI: {
        code: "MKI",
        companyName: "PT. MAHAKARYA KOSMETIKA INDONESIA",
        displayName: "PT. Mahakarya Kosmetika Indonesia",
        unitName: "QUALITY ASSURANCE",
        documentTitle: "CORRECTIVE ACTION PREVENTIVE ACTION",
        logoPath: "/assets/logo_mki.png",
        defaultDeptCode: "QA",
        defaultCategoryCode: "R",
        formDocNumber: "MKI/QA/R/011",
        formRevision: "00",
        formEffectiveDate: "02/01/25",
    },
    WIG: {
        code: "WIG",
        companyName: "PT. WIJAYA INOVASI GEMILANG",
        displayName: "PT. Wijaya Inovasi Gemilang",
        unitName: "QUALITY ASSURANCE",
        documentTitle: "CORRECTIVE ACTION PREVENTIVE ACTION",
        logoPath: "/assets/logo_wig.png",
        defaultDeptCode: "QA",
        defaultCategoryCode: "R",
        formDocNumber: "WIG/QA/R/011",
        formRevision: "00",
        formEffectiveDate: "02/01/25",
    },
};

export const CAPA_COMPANY_OPTIONS: readonly CapaCompanyProfile[] = [
    CAPA_COMPANY_PROFILES.MKI,
    CAPA_COMPANY_PROFILES.WIG,
];

/** Ambil profil kop perusahaan berdasarkan kode; hanya MKI dan WIG yang didukung. */
export function getCapaCompanyProfile(code: string | null | undefined): CapaCompanyProfile {
    return code?.trim().toUpperCase() === "WIG"
        ? CAPA_COMPANY_PROFILES.WIG
        : CAPA_COMPANY_PROFILES.MKI;
}

export const CAPA_FINDING_CATEGORIES: readonly CapaFindingCategoryValue[] = [
    "OBSERVASI",
    "MINOR",
    "MAJOR",
    "KRITIKAL",
];

export const CAPA_CATEGORY_LABELS: Record<CapaFindingCategoryValue, string> = {
    OBSERVASI: "Observasi",
    MINOR: "Minor",
    MAJOR: "Major",
    KRITIKAL: "Kritikal",
};

export type CapaUiTone = "neutral" | "info" | "warning" | "success" | "danger";

export const CAPA_DOCUMENT_STATUS_META: Record<
    CapaDocumentStatusValue,
    { label: string; tone: CapaUiTone }
> = {
    PENDING_QA_RELEASE: { label: "Menunggu QA", tone: "warning" },
    RETURNED_TO_MAKER: { label: "Perlu Diperbaiki Pengaju", tone: "danger" },
    AWAITING_MATRIX: { label: "Menunggu Matriks Perbaikan", tone: "info" },
    MATRIX_UNDER_REVIEW: { label: "Ditinjau Auditor", tone: "warning" },
    MATRIX_REVISION: { label: "Revisi Matriks", tone: "danger" },
    IN_PROGRESS: { label: "Sedang Dikerjakan", tone: "info" },
    AWAITING_QA_FINAL: { label: "Menunggu Pengesahan", tone: "warning" },
    CLOSED: { label: "Selesai", tone: "success" },
    REISSUED: { label: "Diterbitkan Ulang", tone: "neutral" },
    CANCELLED: { label: "Dibatalkan", tone: "neutral" },
};

export const CAPA_ITEM_STATUS_META: Record<
    CapaItemStatusValue,
    { label: string; tone: CapaUiTone }
> = {
    PENDING_MATRIX: { label: "Menunggu Rencana", tone: "neutral" },
    MATRIX_SUBMITTED: { label: "Rencana Ditinjau", tone: "warning" },
    IN_PROGRESS: { label: "Sedang Dikerjakan", tone: "info" },
    SUBMITTED: { label: "Menunggu Verifikasi", tone: "warning" },
    COMPLETED: { label: "Selesai", tone: "success" },
    CANCELLED: { label: "Dibatalkan", tone: "neutral" },
};

export const CAPA_HISTORY_ACTION_LABELS: Record<string, string> = {
    CREATED: "Membuat pengajuan CAPA",
    MAKER_RESUBMITTED: "Mengajukan ulang perbaikan",
    QA_RELEASED: "Menerbitkan nomor CAPA",
    QA_RETURNED: "Mengembalikan pengajuan ke pengaju",
    MATRIX_SUBMITTED: "Mengirim matriks perbaikan",
    MATRIX_REVISION_REQUESTED: "Meminta revisi matriks",
    MATRIX_APPROVED: "Menyetujui matriks dan mengirim tugas ke PIC",
    ALL_ITEMS_VERIFIED: "Menyelesaikan verifikasi seluruh temuan",
    QUALITY_HEAD_CLOSED: "Mengesahkan dan menutup dokumen CAPA",
    QUALITY_HEAD_REJECTED: "Mengembalikan temuan untuk diperbaiki ulang",
    REISSUED_FROM_OLD: "Menerbitkan CAPA ulang",
    REISSUED_TO_NEW: "Menutup dokumen dan menerbitkan CAPA ulang",
    CANCELLED: "Membatalkan dokumen CAPA",
};

export const CAPA_SUBMISSION_VERDICT_LABELS: Record<string, string> = {
    PENDING: "Menunggu verifikasi",
    DITERIMA: "Disetujui",
    DIREVISI: "Perlu revisi",
};

export class CapaError extends Error {
    constructor(
        message: string,
        public statusCode: number = 400
    ) {
        super(message);
        this.name = "CapaError";
    }
}

export interface CapaActorSummary {
    employeeId: string;
    name: string;
    department: string;
    position: string;
}

export interface CapaLinkedSubmissionDto {
    id: string;
    attemptNo: number;
    verdict: string;
    note: string | null;
    createdAt: string;
    verifiedBy: string | null;
    verifiedAt: string | null;
    verifyNote: string | null;
    attachments: Array<{
        id: string;
        mimeType: string;
        size: number;
        createdAt: string;
    }>;
}

export interface CapaItemDto {
    id: string;
    itemNo: number;
    finding: string;
    category: CapaFindingCategoryValue;
    requirement: string;
    rootCauseAnalysis: string | null;
    correctiveAction: string | null;
    preventiveAction: string | null;
    picEmployeeId: string | null;
    pic: CapaActorSummary | null;
    dueDateWib: string | null;
    dueAt: string | null;
    status: CapaItemStatusValue;
    meetingTaskId: string | null;
    meetingTaskAssigneeStatus: string | null;
    completedAt: string | null;
    verifiedByEmployeeId: string | null;
    submissions: CapaLinkedSubmissionDto[];
}

export interface CapaHistoryDto {
    id: string;
    action: string;
    fromStatus: string | null;
    toStatus: string | null;
    actorEmployeeId: string | null;
    actorName: string;
    note: string | null;
    createdAt: string;
}

export interface CapaReissueRefDto {
    id: string;
    capaCode: string | null;
    status: CapaDocumentStatusValue;
    releasedDateWib: string | null;
}

export interface CapaDocumentListItemDto {
    id: string;
    kind: CapaKindValue;
    companyCode: string;
    capaCode: string | null;
    sequenceNumber: string | null;
    formDocNumber: string;
    purpose: string;
    auditDateWib: string;
    status: CapaDocumentStatusValue;
    maker: CapaActorSummary;
    auditor: CapaActorSummary;
    auditee: CapaActorSummary;
    knownBy: CapaActorSummary | null;
    releasedDateWib: string | null;
    dueDateWib: string | null;
    remainingWorkingDays: number | null;
    isOverdue: boolean;
    itemCount: number;
    completedItemCount: number;
    reissueCount: number;
    createdAt: string;
    updatedAt: string;
}

export interface CapaDocumentActionsDto {
    canResubmitRequest: boolean;
    canQaReview: boolean;
    canSubmitMatrix: boolean;
    canAuditorReviewMatrix: boolean;
    canQualityHeadFinalVerify: boolean;
    canReissue: boolean;
    canCancel: boolean;
    canExportPdf: boolean;
}

export interface CapaDocumentDto extends CapaDocumentListItemDto {
    docDepartmentCode: string;
    docCategoryCode: string;
    formRevision: string;
    formEffectiveDate: string;
    qaReleasedByEmployeeId: string | null;
    qaReleasedByName: string | null;
    qaReleasedAt: string | null;
    qaReleaseNote: string | null;
    qaReturnNote: string | null;
    matrixSubmittedAt: string | null;
    matrixReviewedAt: string | null;
    matrixReviewNote: string | null;
    auditorCompletedAt: string | null;
    finalVerifiedByEmployeeId: string | null;
    finalVerifiedByName: string | null;
    finalVerifiedAt: string | null;
    finalVerifyNote: string | null;
    finalSignaturePayload: string | null;
    reissueReason: string | null;
    reissuedFrom: CapaReissueRefDto | null;
    reissuedChild: CapaReissueRefDto | null;
    closedAt: string | null;
    cancelReason: string | null;
    items: CapaItemDto[];
    histories: CapaHistoryDto[];
    actions: CapaDocumentActionsDto;
}

export interface WorkTaskCapaContext {
    capaId: string;
    capaCode: string | null;
    purpose: string;
    companyCode: string;
    documentStatus: CapaDocumentStatusValue;
    docDueDateWib: string | null;
    itemId: string;
    itemNo: number;
    finding: string;
    category: CapaFindingCategoryValue;
    requirement: string;
    rootCauseAnalysis: string | null;
    correctiveAction: string | null;
    preventiveAction: string | null;
    auditorName: string;
    auditeeName: string;
}

export interface CapaEmployeeRoleInfo {
    employeeId: string;
    name: string | null;
    isActive: boolean;
    department: string;
    position: string;
}

export interface CapaSettingsDto {
    qaOfficers: CapaEmployeeRoleInfo[];
    qualityHeads: CapaEmployeeRoleInfo[];
}

export interface CapaCapabilitiesDto {
    enabled?: boolean;
    isQaOfficer: boolean;
    isQualityHead: boolean;
    isSettingsAdmin: boolean;
    canViewAll: boolean;
    counts: {
        myAction: number;
        pendingQaRelease: number;
        awaitingMatrix: number;
        matrixUnderReview: number;
        awaitingQaFinal: number;
        overdue: number;
    };
}
