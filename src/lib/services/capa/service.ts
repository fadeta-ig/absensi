import type { Prisma } from "@prisma/client";
import type { SessionPayload } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";
import { toWIBDateString, wibDateTimeToDate } from "@/lib/timezone";
import { isMeetingTopViewer } from "@/lib/services/appSettingsService";
import { sendAppointmentPush, collectUserIdsForEmployees } from "@/lib/services/appointmentNotify";
import { unlink } from "node:fs/promises";
import {
    CAPA_INTERNAL_TASK_SOURCE,
    CAPA_SEQUENCE_SCOPE,
    getCapaCompanyProfile,
    type CapaActorSummary,
    type CapaCapabilitiesDto,
    type CapaDocumentActionsDto,
    type CapaDocumentDto,
    type CapaDocumentListItemDto,
    type CapaDocumentStatusValue,
    type CapaFindingCategoryValue,
    type CapaItemDto,
    type CapaItemStatusValue,
    type WorkTaskCapaContext,
    CapaError,
} from "@/lib/services/capa/types";
import {
    computeCapa30HkDue,
    countRemainingCapaWorkingDays,
    formatCapaCode,
    isCapaPastDueDate,
    loadCapaHolidaySetForRange,
} from "@/lib/services/capa/workingDays";
import {
    getCapaQaOfficerIds,
    isCapaQaOfficer,
    isCapaQualityHead,
    isCapaSettingsAdmin,
} from "@/lib/services/capa/settings";
import {
    readCapaQualitySignatureAsDataUrl,
    resolveCapaSignaturePath,
    saveCapaQualitySignature,
} from "@/lib/services/capa/signatures";

type TxClient = Prisma.TransactionClient;

const actorSelect = {
    employeeId: true,
    name: true,
    isActive: true,
    departmentRel: { select: { name: true } },
    positionRel: { select: { name: true } },
} as const;

const capaDetailInclude = {
    maker: { select: actorSelect },
    auditor: { select: actorSelect },
    auditee: { select: actorSelect },
    knownBy: { select: actorSelect },
    reissuedFrom: { select: { id: true, capaCode: true, status: true, releasedDateWib: true } },
    reissuedChild: { select: { id: true, capaCode: true, status: true, releasedDateWib: true } },
    items: {
        orderBy: { itemNo: "asc" as const },
        include: {
            pic: { select: actorSelect },
            meetingTask: {
                select: {
                    id: true,
                    isCancelled: true,
                    assignees: { select: { employeeId: true, status: true } },
                    submissions: {
                        orderBy: { attemptNo: "asc" as const },
                        include: {
                            attachments: {
                                select: { id: true, mimeType: true, size: true, createdAt: true },
                                orderBy: { createdAt: "asc" as const },
                            },
                        },
                    },
                },
            },
        },
    },
    histories: {
        orderBy: { createdAt: "desc" as const },
        take: 100,
    },
} satisfies Prisma.CapaDocumentInclude;

const capaListInclude = {
    maker: { select: actorSelect },
    auditor: { select: actorSelect },
    auditee: { select: actorSelect },
    knownBy: { select: actorSelect },
    items: {
        orderBy: { itemNo: "asc" as const },
        select: { id: true, status: true, picEmployeeId: true },
    },
} satisfies Prisma.CapaDocumentInclude;

type CapaDetailRow = Prisma.CapaDocumentGetPayload<{ include: typeof capaDetailInclude }>;
type CapaListRow = Prisma.CapaDocumentGetPayload<{ include: typeof capaListInclude }>;

function toActorSummary(emp: {
    employeeId: string;
    name: string;
    departmentRel?: { name: string } | null;
    positionRel?: { name: string } | null;
}): CapaActorSummary {
    return {
        employeeId: emp.employeeId,
        name: emp.name,
        department: emp.departmentRel?.name ?? "-",
        position: emp.positionRel?.name ?? "-",
    };
}

function resolveCompanyProfile(code: string | undefined) {
    return getCapaCompanyProfile(code);
}

function formatWibDateId(wibDate: string | null | undefined): string {
    if (!wibDate || !/^\d{4}-\d{2}-\d{2}$/.test(wibDate)) return wibDate || "-";
    const [y, m, d] = wibDate.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    });
}

/** Alokasikan nomor urut CAPA global monotonic tanpa reset menggunakan BIGINT. */
export async function allocateGlobalCapaSequence(tx: TxClient): Promise<bigint> {
    await tx.$executeRaw`
        INSERT IGNORE INTO capa_sequences (scope, last_value, updated_at)
        VALUES (${CAPA_SEQUENCE_SCOPE}, 0, NOW())
    `;
    await tx.$queryRaw`
        SELECT last_value FROM capa_sequences WHERE scope = ${CAPA_SEQUENCE_SCOPE} FOR UPDATE
    `;
    const row = await tx.capaSequence.update({
        where: { scope: CAPA_SEQUENCE_SCOPE },
        data: { lastValue: { increment: 1 } },
        select: { lastValue: true },
    });
    return row.lastValue;
}

async function assertActiveEmployeesExist(employeeIds: string[], contextLabel: string): Promise<void> {
    const unique = [...new Set(employeeIds.map((id) => id.trim()).filter(Boolean))];
    if (unique.length === 0) return;
    const rows = await prisma.employee.findMany({
        where: { employeeId: { in: unique } },
        select: { employeeId: true, isActive: true, userAccount: { select: { isActive: true } } },
    });
    const valid = new Set(
        rows
            .filter((r) => r.isActive && r.userAccount && r.userAccount.isActive)
            .map((r) => r.employeeId)
    );
    const missing = unique.filter((id) => !valid.has(id));
    if (missing.length > 0) {
        throw new CapaError(`${contextLabel} (${missing.join(", ")}) harus karyawan internal yang aktif.`, 422);
    }
}

async function canReadAllCapa(session: SessionPayload): Promise<boolean> {
    if (isCapaSettingsAdmin(session)) return true;
    const [qa, qh, topViewer] = await Promise.all([
        isCapaQaOfficer(session),
        isCapaQualityHead(session),
        isMeetingTopViewer(session).catch(() => false),
    ]);
    return qa || qh || topViewer;
}

function isDocumentParticipant(
    doc: {
        makerEmployeeId: string;
        auditorEmployeeId: string;
        auditeeEmployeeId: string;
        knownByEmployeeId: string | null;
        items: Array<{ picEmployeeId: string | null }>;
    },
    employeeId: string | null | undefined
): boolean {
    if (!employeeId) return false;
    return (
        doc.makerEmployeeId === employeeId ||
        doc.auditorEmployeeId === employeeId ||
        doc.auditeeEmployeeId === employeeId ||
        doc.knownByEmployeeId === employeeId ||
        doc.items.some((item) => item.picEmployeeId === employeeId)
    );
}

const NON_OVERDUE_STATUSES = new Set<CapaDocumentStatusValue>([
    "PENDING_QA_RELEASE",
    "RETURNED_TO_MAKER",
    "AWAITING_QA_FINAL",
    "CLOSED",
    "REISSUED",
    "CANCELLED",
]);

function computeRemainingAndOverdue(
    doc: { status: CapaDocumentStatusValue; dueDateWib: string | null },
    todayWib: string,
    holidays: ReadonlySet<string>
): { remainingWorkingDays: number | null; isOverdue: boolean } {
    if (!doc.dueDateWib) return { remainingWorkingDays: null, isOverdue: false };
    const remainingWorkingDays = countRemainingCapaWorkingDays(todayWib, doc.dueDateWib, holidays);
    const isOverdue = !NON_OVERDUE_STATUSES.has(doc.status) && isCapaPastDueDate(todayWib, doc.dueDateWib);
    return { remainingWorkingDays, isOverdue };
}

function toListItemDto(
    row: CapaListRow,
    todayWib: string,
    holidays: ReadonlySet<string>
): CapaDocumentListItemDto {
    const { remainingWorkingDays, isOverdue } = computeRemainingAndOverdue(
        { status: row.status, dueDateWib: row.dueDateWib },
        todayWib,
        holidays
    );
    return {
        id: row.id,
        kind: row.kind,
        companyCode: row.companyCode,
        capaCode: row.capaCode,
        sequenceNumber: row.sequenceNumber !== null ? row.sequenceNumber.toString() : null,
        formDocNumber: row.formDocNumber,
        purpose: row.purpose,
        auditDateWib: row.auditDateWib,
        status: row.status,
        maker: toActorSummary(row.maker),
        auditor: toActorSummary(row.auditor),
        auditee: toActorSummary(row.auditee),
        knownBy: row.knownBy ? toActorSummary(row.knownBy) : null,
        releasedDateWib: row.releasedDateWib,
        dueDateWib: row.dueDateWib,
        remainingWorkingDays,
        isOverdue,
        itemCount: row.items.length,
        completedItemCount: row.items.filter((i) => i.status === "COMPLETED").length,
        reissueCount: row.reissueCount,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

async function computeViewerActions(
    session: SessionPayload,
    row: CapaDetailRow,
    isOverdue: boolean
): Promise<CapaDocumentActionsDto> {
    const empId = session.employeeId ?? null;
    const [qaOfficer, qualityHead] = await Promise.all([
        isCapaQaOfficer(session),
        isCapaQualityHead(session),
    ]);
    const isMaker = Boolean(empId && empId === row.makerEmployeeId);
    const isAuditor = Boolean(empId && empId === row.auditorEmployeeId);
    const isAuditee = Boolean(empId && empId === row.auditeeEmployeeId);

    const canReissueStatuses: CapaDocumentStatusValue[] = [
        "AWAITING_MATRIX",
        "MATRIX_UNDER_REVIEW",
        "MATRIX_REVISION",
        "IN_PROGRESS",
    ];

    return {
        canResubmitRequest: row.status === "RETURNED_TO_MAKER" && (isMaker || qaOfficer),
        canQaReview: row.status === "PENDING_QA_RELEASE" && qaOfficer,
        canSubmitMatrix: (row.status === "AWAITING_MATRIX" || row.status === "MATRIX_REVISION") && (isAuditee || qaOfficer),
        canAuditorReviewMatrix: row.status === "MATRIX_UNDER_REVIEW" && (isAuditor || qaOfficer),
        canQualityHeadFinalVerify: row.status === "AWAITING_QA_FINAL" && qualityHead,
        canReissue: qaOfficer && isOverdue && canReissueStatuses.includes(row.status),
        canCancel:
            (row.status === "PENDING_QA_RELEASE" || row.status === "RETURNED_TO_MAKER")
                ? (isMaker || qaOfficer)
                : (!["CLOSED", "REISSUED", "CANCELLED"].includes(row.status) && qaOfficer),
        canExportPdf: Boolean(row.capaCode) && row.status !== "PENDING_QA_RELEASE" && row.status !== "RETURNED_TO_MAKER",
    };
}

async function toDetailDto(
    session: SessionPayload,
    row: CapaDetailRow,
    todayWib: string,
    holidays: ReadonlySet<string>
): Promise<CapaDocumentDto> {
    const { remainingWorkingDays, isOverdue } = computeRemainingAndOverdue(
        { status: row.status, dueDateWib: row.dueDateWib },
        todayWib,
        holidays
    );
    const [actions, finalSignaturePayload] = await Promise.all([
        computeViewerActions(session, row, isOverdue),
        readCapaQualitySignatureAsDataUrl(row.finalSignaturePath),
    ]);

    const items: CapaItemDto[] = row.items.map((item) => ({
        id: item.id,
        itemNo: item.itemNo,
        finding: item.finding,
        category: item.category,
        requirement: item.requirement,
        rootCauseAnalysis: item.rootCauseAnalysis,
        correctiveAction: item.correctiveAction,
        preventiveAction: item.preventiveAction,
        picEmployeeId: item.picEmployeeId,
        pic: item.pic ? toActorSummary(item.pic) : null,
        dueDateWib: item.dueDateWib,
        dueAt: item.dueAt ? item.dueAt.toISOString() : null,
        status: item.status as CapaItemStatusValue,
        meetingTaskId: item.meetingTaskId,
        meetingTaskAssigneeStatus: item.meetingTask?.assignees[0]?.status ?? null,
        completedAt: item.completedAt ? item.completedAt.toISOString() : null,
        verifiedByEmployeeId: item.verifiedByEmployeeId,
        submissions: (item.meetingTask?.submissions ?? []).map((s) => ({
            id: s.id,
            attemptNo: s.attemptNo,
            verdict: s.verdict,
            note: s.note,
            createdAt: s.createdAt.toISOString(),
            verifiedBy: s.verifiedBy,
            verifiedAt: s.verifiedAt ? s.verifiedAt.toISOString() : null,
            verifyNote: s.verifyNote,
            attachments: s.attachments.map((a) => ({
                id: a.id,
                mimeType: a.mimeType,
                size: a.size,
                createdAt: a.createdAt.toISOString(),
            })),
        })),
    }));

    return {
        id: row.id,
        kind: row.kind,
        companyCode: row.companyCode,
        docDepartmentCode: row.docDepartmentCode,
        docCategoryCode: row.docCategoryCode,
        capaCode: row.capaCode,
        sequenceNumber: row.sequenceNumber !== null ? row.sequenceNumber.toString() : null,
        formDocNumber: row.formDocNumber,
        formRevision: row.formRevision,
        formEffectiveDate: row.formEffectiveDate,
        purpose: row.purpose,
        auditDateWib: row.auditDateWib,
        status: row.status,
        maker: toActorSummary(row.maker),
        auditor: toActorSummary(row.auditor),
        auditee: toActorSummary(row.auditee),
        knownBy: row.knownBy ? toActorSummary(row.knownBy) : null,
        releasedDateWib: row.releasedDateWib,
        dueDateWib: row.dueDateWib,
        remainingWorkingDays,
        isOverdue,
        itemCount: items.length,
        completedItemCount: items.filter((i) => i.status === "COMPLETED").length,
        reissueCount: row.reissueCount,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        qaReleasedByEmployeeId: row.qaReleasedByEmployeeId,
        qaReleasedByName: row.qaReleasedByName,
        qaReleasedAt: row.qaReleasedAt ? row.qaReleasedAt.toISOString() : null,
        qaReleaseNote: row.qaReleaseNote,
        qaReturnNote: row.qaReturnNote,
        matrixSubmittedAt: row.matrixSubmittedAt ? row.matrixSubmittedAt.toISOString() : null,
        matrixReviewedAt: row.matrixReviewedAt ? row.matrixReviewedAt.toISOString() : null,
        matrixReviewNote: row.matrixReviewNote,
        auditorCompletedAt: row.auditorCompletedAt ? row.auditorCompletedAt.toISOString() : null,
        finalVerifiedByEmployeeId: row.finalVerifiedByEmployeeId,
        finalVerifiedByName: row.finalVerifiedByName,
        finalVerifiedAt: row.finalVerifiedAt ? row.finalVerifiedAt.toISOString() : null,
        finalVerifyNote: row.finalVerifyNote,
        finalSignaturePayload,
        reissueReason: row.reissueReason,
        reissuedFrom: row.reissuedFrom
            ? {
                id: row.reissuedFrom.id,
                capaCode: row.reissuedFrom.capaCode,
                status: row.reissuedFrom.status,
                releasedDateWib: row.reissuedFrom.releasedDateWib,
            }
            : null,
        reissuedChild: row.reissuedChild
            ? {
                id: row.reissuedChild.id,
                capaCode: row.reissuedChild.capaCode,
                status: row.reissuedChild.status,
                releasedDateWib: row.reissuedChild.releasedDateWib,
            }
            : null,
        closedAt: row.closedAt ? row.closedAt.toISOString() : null,
        cancelReason: row.cancelReason,
        items,
        histories: row.histories.map((h) => ({
            id: h.id,
            action: h.action,
            fromStatus: h.fromStatus,
            toStatus: h.toStatus,
            actorEmployeeId: h.actorEmployeeId,
            actorName: h.actorName,
            note: h.note,
            createdAt: h.createdAt.toISOString(),
        })),
        actions,
    };
}

async function notifyEmployeesPush(
    employeeIds: Array<string | null | undefined>,
    payload: { title: string; body: string; tag: string; url: string }
): Promise<void> {
    const clean = [...new Set(employeeIds.map((v) => v?.trim() || "").filter(Boolean))];
    if (clean.length === 0) return;
    const userIds = await collectUserIdsForEmployees(clean).catch(() => [] as string[]);
    await sendAppointmentPush(userIds, payload);
}

// ─── Kapabilitas & Direktori ──────────────────────────────────────────

export async function getCapaCapabilities(session: SessionPayload): Promise<CapaCapabilitiesDto> {
    const [qaOfficer, qualityHead, canViewAll] = await Promise.all([
        isCapaQaOfficer(session),
        isCapaQualityHead(session),
        canReadAllCapa(session),
    ]);
    const isSettingsAdmin = isCapaSettingsAdmin(session);
    const empId = session.employeeId ?? "";

    const visibilityWhere: Prisma.CapaDocumentWhereInput = canViewAll
        ? { kind: "INTERNAL" }
        : {
            kind: "INTERNAL",
            OR: [
                { makerEmployeeId: empId },
                { auditorEmployeeId: empId },
                { auditeeEmployeeId: empId },
                { knownByEmployeeId: empId },
                { items: { some: { picEmployeeId: empId } } },
            ],
        };

    const rows = await prisma.capaDocument.findMany({
        where: {
            ...visibilityWhere,
            status: { in: ["PENDING_QA_RELEASE", "RETURNED_TO_MAKER", "AWAITING_MATRIX", "MATRIX_UNDER_REVIEW", "MATRIX_REVISION", "IN_PROGRESS", "AWAITING_QA_FINAL"] },
        },
        select: {
            status: true,
            dueDateWib: true,
            makerEmployeeId: true,
            auditorEmployeeId: true,
            auditeeEmployeeId: true,
            items: { select: { picEmployeeId: true, status: true } },
        },
    });

    const todayWib = toWIBDateString(new Date());
    let myAction = 0;
    let pendingQaRelease = 0;
    let awaitingMatrix = 0;
    let matrixUnderReview = 0;
    let awaitingQaFinal = 0;
    let overdue = 0;

    for (const r of rows) {
        if (r.status === "PENDING_QA_RELEASE") pendingQaRelease += 1;
        if (r.status === "AWAITING_MATRIX" || r.status === "MATRIX_REVISION") awaitingMatrix += 1;
        if (r.status === "MATRIX_UNDER_REVIEW") matrixUnderReview += 1;
        if (r.status === "AWAITING_QA_FINAL") awaitingQaFinal += 1;
        if (!NON_OVERDUE_STATUSES.has(r.status) && isCapaPastDueDate(todayWib, r.dueDateWib)) {
            overdue += 1;
        }
        const itemsList = Array.isArray(r.items) ? r.items : [];
        const needsMyAction =
            (r.status === "RETURNED_TO_MAKER" && Boolean(empId) && r.makerEmployeeId === empId) ||
            ((r.status === "AWAITING_MATRIX" || r.status === "MATRIX_REVISION") && Boolean(empId) && r.auditeeEmployeeId === empId) ||
            (r.status === "MATRIX_UNDER_REVIEW" && Boolean(empId) && r.auditorEmployeeId === empId) ||
            (r.status === "IN_PROGRESS" &&
                Boolean(empId) &&
                (itemsList.some((i) => i.picEmployeeId === empId && i.status === "IN_PROGRESS") ||
                    (r.auditorEmployeeId === empId && itemsList.some((i) => i.status === "SUBMITTED")))) ||
            (r.status === "PENDING_QA_RELEASE" && qaOfficer) ||
            (r.status === "AWAITING_QA_FINAL" && qualityHead);
        if (needsMyAction) myAction += 1;
    }

    return {
        isQaOfficer: qaOfficer,
        isQualityHead: qualityHead,
        isSettingsAdmin,
        canViewAll,
        counts: { myAction, pendingQaRelease, awaitingMatrix, matrixUnderReview, awaitingQaFinal, overdue },
    };
}

export async function listCapaDocuments(
    session: SessionPayload,
    filters: { tab?: string; status?: string; q?: string; overdueOnly?: boolean; page?: number; limit?: number }
): Promise<{ data: CapaDocumentListItemDto[]; total: number; page: number; limit: number; totalPages: number }> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses CAPA Internal ditolak.", 403);
    }

    const canViewAll = await canReadAllCapa(session);
    const empId = session.employeeId ?? "";
    const [qaOfficer, qualityHead] = await Promise.all([
        isCapaQaOfficer(session),
        isCapaQualityHead(session),
    ]);

    const baseWhere: Prisma.CapaDocumentWhereInput = canViewAll
        ? { kind: "INTERNAL" }
        : {
            kind: "INTERNAL",
            OR: [
                { makerEmployeeId: empId },
                { auditorEmployeeId: empId },
                { auditeeEmployeeId: empId },
                { knownByEmployeeId: empId },
                { items: { some: { picEmployeeId: empId } } },
            ],
        };

    const q = filters.q?.trim();
    const andClauses: Prisma.CapaDocumentWhereInput[] = [baseWhere];

    if (q) {
        andClauses.push({
            OR: [
                { capaCode: { contains: q } },
                { purpose: { contains: q } },
                { auditor: { is: { name: { contains: q } } } },
                { auditee: { is: { name: { contains: q } } } },
            ],
        });
    }

    if (filters.status) {
        andClauses.push({ status: filters.status as CapaDocumentStatusValue });
    } else if (filters.tab === "ACTIVE") {
        andClauses.push({
            status: { in: ["AWAITING_MATRIX", "MATRIX_UNDER_REVIEW", "MATRIX_REVISION", "IN_PROGRESS"] },
        });
    }

    if (filters.tab === "MINE" && empId) {
        const myActionOr: Prisma.CapaDocumentWhereInput[] = [
            { status: "RETURNED_TO_MAKER", makerEmployeeId: empId },
            { status: { in: ["AWAITING_MATRIX", "MATRIX_REVISION"] }, auditeeEmployeeId: empId },
            { status: "MATRIX_UNDER_REVIEW", auditorEmployeeId: empId },
            { status: "IN_PROGRESS", items: { some: { picEmployeeId: empId, status: "IN_PROGRESS" } } },
            { status: "IN_PROGRESS", auditorEmployeeId: empId, items: { some: { status: "SUBMITTED" } } },
        ];
        if (qaOfficer) myActionOr.push({ status: "PENDING_QA_RELEASE" });
        if (qualityHead) myActionOr.push({ status: "AWAITING_QA_FINAL" });
        andClauses.push({ OR: myActionOr });
    }

    const rows = await prisma.capaDocument.findMany({
        where: { AND: andClauses },
        include: capaListInclude,
        orderBy: [{ updatedAt: "desc" }],
        take: 500,
    });

    const todayWib = toWIBDateString(new Date());
    const year = Number(todayWib.slice(0, 4));
    const holidays = await loadCapaHolidaySetForRange(year - 1, year + 1);
    let mapped = rows.map((r) => toListItemDto(r, todayWib, holidays));

    if (filters.overdueOnly || filters.tab === "OVERDUE") {
        mapped = mapped.filter((m) => m.isOverdue);
    }

    const total = mapped.length;
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(Math.max(filters.page ?? 1, 1), totalPages);
    const data = mapped.slice((page - 1) * limit, page * limit);

    return { data, total, page, limit, totalPages };
}

export async function getCapaDocumentById(session: SessionPayload, capaId: string): Promise<CapaDocumentDto> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses dokumen CAPA ditolak.", 403);
    }
    const row = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        include: capaDetailInclude,
    });
    if (!row) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);

    const canViewAll = await canReadAllCapa(session);
    if (!canViewAll && !isDocumentParticipant(row, session.employeeId)) {
        throw new CapaError("Anda tidak memiliki akses ke dokumen CAPA ini.", 403);
    }

    const todayWib = toWIBDateString(new Date());
    const year = Number(todayWib.slice(0, 4));
    const holidays = await loadCapaHolidaySetForRange(year - 1, year + 1);
    return toDetailDto(session, row, todayWib, holidays);
}

// ─── Stage 1: Request Penerbitan (Maker) ──────────────────────────────

export interface CreateCapaInternalInput {
    companyCode?: string;
    docDepartmentCode?: string;
    docCategoryCode?: string;
    purpose: string;
    auditDateWib: string;
    auditorEmployeeId: string;
    auditeeEmployeeId: string;
    knownByEmployeeId?: string | null;
    releaseImmediately?: boolean;
    qaReleaseNote?: string | null;
    items: Array<{
        finding: string;
        category: CapaFindingCategoryValue;
        requirement: string;
    }>;
}

export async function createCapaInternal(
    session: SessionPayload,
    input: CreateCapaInternalInput,
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!session.employeeId) {
        throw new CapaError("Hanya karyawan internal yang dapat mengajukan CAPA Internal.", 403);
    }
    const makerEmployeeId = session.employeeId;
    const auditorEmployeeId = input.auditorEmployeeId.trim();
    const auditeeEmployeeId = input.auditeeEmployeeId.trim();
    const knownByEmployeeId = input.knownByEmployeeId?.trim() || null;

    if (auditorEmployeeId === auditeeEmployeeId) {
        throw new CapaError("Auditor dan Auditee harus orang yang berbeda.", 422);
    }
    await assertActiveEmployeesExist(
        [makerEmployeeId, auditorEmployeeId, auditeeEmployeeId, ...(knownByEmployeeId ? [knownByEmployeeId] : [])],
        "Pihak terkait CAPA"
    );

    const qaOfficer = await isCapaQaOfficer(session);
    if (input.releaseImmediately && !qaOfficer) {
        throw new CapaError("Hanya Tim QA/APJ yang dapat langsung merilis Nomor CAPA saat pembuatan.", 403);
    }

    const profile = resolveCompanyProfile(input.companyCode);
    const docDepartmentCode = (input.docDepartmentCode?.trim() || profile.defaultDeptCode).toUpperCase();
    const docCategoryCode = (input.docCategoryCode?.trim() || profile.defaultCategoryCode).toUpperCase();
    const auditDate = wibDateTimeToDate(input.auditDateWib, "00:00:00");
    const actorName = actor.name?.trim() || session.name || actor.username;

    let releasedDateWib: string | null = null;
    let dueDateWib: string | null = null;
    let dueAt: Date | null = null;
    const now = new Date();
    if (input.releaseImmediately) {
        releasedDateWib = toWIBDateString(now);
        const due = await computeCapa30HkDue(releasedDateWib);
        dueDateWib = due.dueDateWib;
        dueAt = due.dueAt;
    }

    const createdId = await prisma.$transaction(async (tx) => {
        let sequenceNumber: bigint | null = null;
        let capaCode: string | null = null;
        if (input.releaseImmediately && releasedDateWib) {
            sequenceNumber = await allocateGlobalCapaSequence(tx);
            capaCode = formatCapaCode({
                companyCode: profile.code,
                docDepartmentCode,
                docCategoryCode,
                docDateWib: releasedDateWib,
                sequenceNumber,
            });
        }

        const doc = await tx.capaDocument.create({
            data: {
                kind: "INTERNAL",
                companyCode: profile.code,
                docDepartmentCode,
                docCategoryCode,
                sequenceNumber,
                capaCode,
                formDocNumber: profile.formDocNumber,
                formRevision: profile.formRevision,
                formEffectiveDate: profile.formEffectiveDate,
                purpose: input.purpose.trim(),
                auditDate,
                auditDateWib: input.auditDateWib,
                status: input.releaseImmediately ? "AWAITING_MATRIX" : "PENDING_QA_RELEASE",
                makerEmployeeId,
                auditorEmployeeId,
                auditeeEmployeeId,
                knownByEmployeeId,
                ...(input.releaseImmediately
                    ? {
                        qaReleasedByEmployeeId: makerEmployeeId,
                        qaReleasedByName: actorName,
                        qaReleasedAt: now,
                        qaReleaseNote: input.qaReleaseNote?.trim() || null,
                        releasedDateWib,
                        dueDateWib,
                        dueAt,
                    }
                    : {}),
                createdByUserId: actor.userId ?? null,
                items: {
                    create: input.items.map((item, idx) => ({
                        itemNo: idx + 1,
                        finding: item.finding.trim(),
                        category: item.category,
                        requirement: item.requirement.trim(),
                        status: "PENDING_MATRIX",
                    })),
                },
                histories: {
                    create: [
                        {
                            action: "CREATED",
                            fromStatus: null,
                            toStatus: "PENDING_QA_RELEASE",
                            actorEmployeeId: makerEmployeeId,
                            actorName,
                            note: `Pengajuan CAPA Internal dibuat dengan ${input.items.length} temuan.`,
                        },
                        ...(input.releaseImmediately
                            ? [
                                {
                                    action: "QA_RELEASED",
                                    fromStatus: "PENDING_QA_RELEASE",
                                    toStatus: "AWAITING_MATRIX",
                                    actorEmployeeId: makerEmployeeId,
                                    actorName,
                                    note: `Nomor CAPA ${capaCode} langsung diterbitkan. Batas waktu: ${formatWibDateId(dueDateWib)}.`,
                                },
                            ]
                            : []),
                    ],
                },
            },
            select: { id: true },
        });

        await tx.auditLog.create({
            data: {
                action: input.releaseImmediately ? "CREATE_AND_RELEASE_CAPA_INTERNAL" : "CREATE_CAPA_INTERNAL",
                entity: "CAPA_DOCUMENT",
                entityId: doc.id,
                details: JSON.stringify({
                    companyCode: profile.code,
                    capaCode,
                    auditorEmployeeId,
                    auditeeEmployeeId,
                    itemCount: input.items.length,
                }),
                actorType: "USER",
                actorUserId: actor.userId ?? null,
                actorIdentifier: actor.username,
            },
        }).catch((err) => logger.error("CAPA audit CREATE gagal", { err }));

        return doc.id;
    });

    const dto = await getCapaDocumentById(session, createdId);
    if (input.releaseImmediately) {
        await notifyEmployeesPush([auditeeEmployeeId, knownByEmployeeId], {
            title: `Nomor CAPA Diterbitkan (${dto.capaCode})`,
            body: `${dto.purpose} — silakan lengkapi rencana perbaikan sebelum ${formatWibDateId(dto.dueDateWib)}.`,
            tag: `capa-${dto.id}-released`,
            url: `/employee/capa/${dto.id}`,
        });
    } else {
        const qaOfficers = await getCapaQaOfficerIds();
        await notifyEmployeesPush(qaOfficers, {
            title: "Pengajuan CAPA Internal Baru",
            body: `${dto.purpose} oleh ${actorName} menunggu pemeriksaan QA dan penerbitan nomor.`,
            tag: `capa-${dto.id}-pending-qa`,
            url: `/employee/capa/${dto.id}`,
        });
    }
    return dto;
}

export async function resubmitCapaRequest(
    session: SessionPayload,
    capaId: string,
    input: {
        companyCode?: string;
        purpose: string;
        auditDateWib: string;
        auditorEmployeeId: string;
        auditeeEmployeeId: string;
        knownByEmployeeId?: string | null;
        items: Array<{ finding: string; category: CapaFindingCategoryValue; requirement: string }>;
    },
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses ditolak.", 403);
    }
    const qaOfficer = await isCapaQaOfficer(session);
    const existing = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        select: { id: true, status: true, makerEmployeeId: true, companyCode: true },
    });
    if (!existing) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);
    if (existing.status !== "RETURNED_TO_MAKER") {
        throw new CapaError("Hanya dokumen yang dikembalikan ke pengaju yang dapat diajukan ulang.", 409);
    }
    if (existing.makerEmployeeId !== session.employeeId && !qaOfficer) {
        throw new CapaError("Hanya pengaju awal atau Tim QA / APJ yang dapat mengubah pengajuan CAPA ini.", 403);
    }

    const auditorEmployeeId = input.auditorEmployeeId.trim();
    const auditeeEmployeeId = input.auditeeEmployeeId.trim();
    const knownByEmployeeId = input.knownByEmployeeId?.trim() || null;
    if (auditorEmployeeId === auditeeEmployeeId) {
        throw new CapaError("Auditor dan Auditee harus orang yang berbeda.", 422);
    }
    await assertActiveEmployeesExist(
        [auditorEmployeeId, auditeeEmployeeId, ...(knownByEmployeeId ? [knownByEmployeeId] : [])],
        "Pihak terkait CAPA"
    );

    const profile = resolveCompanyProfile(input.companyCode ?? existing.companyCode);
    const actorName = actor.name?.trim() || session.name || actor.username;

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        await tx.capaItem.deleteMany({ where: { capaId } });
        await tx.capaDocument.update({
            where: { id: capaId },
            data: {
                companyCode: profile.code,
                formDocNumber: profile.formDocNumber,
                formRevision: profile.formRevision,
                formEffectiveDate: profile.formEffectiveDate,
                purpose: input.purpose.trim(),
                auditDate: wibDateTimeToDate(input.auditDateWib, "00:00:00"),
                auditDateWib: input.auditDateWib,
                auditorEmployeeId,
                auditeeEmployeeId,
                knownByEmployeeId,
                status: "PENDING_QA_RELEASE",
                qaReturnNote: null,
                items: {
                    create: input.items.map((item, idx) => ({
                        itemNo: idx + 1,
                        finding: item.finding.trim(),
                        category: item.category,
                        requirement: item.requirement.trim(),
                        status: "PENDING_MATRIX",
                    })),
                },
                histories: {
                    create: {
                        action: "MAKER_RESUBMITTED",
                        fromStatus: "RETURNED_TO_MAKER",
                        toStatus: "PENDING_QA_RELEASE",
                        actorEmployeeId: session.employeeId ?? null,
                        actorName,
                        note: `Pengaju memperbarui pengajuan (${input.items.length} temuan) dan mengirim ulang ke QA.`,
                    },
                },
            },
        });
    });

    const dto = await getCapaDocumentById(session, capaId);
    const qaOfficers = await getCapaQaOfficerIds();
    await notifyEmployeesPush(qaOfficers, {
        title: "Pengajuan Ulang CAPA Internal",
        body: `${dto.purpose} telah diperbaiki dan menunggu pemeriksaan QA.`,
        tag: `capa-${dto.id}-resubmitted`,
        url: `/employee/capa/${dto.id}`,
    });
    return dto;
}

// ─── Stage 2: Verifikasi Awal & Rilis Nomor CAPA (Tim QA/APJ) ─────────

export async function qaReviewCapaRequest(
    session: SessionPayload,
    capaId: string,
    input: { decision: "RELEASE" | "RETURN"; note?: string | null },
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!(await isCapaQaOfficer(session))) {
        throw new CapaError("Hanya Tim QA/APJ yang berwenang memverifikasi dan merilis Nomor CAPA.", 403);
    }

    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        select: {
            id: true,
            status: true,
            companyCode: true,
            docDepartmentCode: true,
            docCategoryCode: true,
            purpose: true,
            makerEmployeeId: true,
            auditorEmployeeId: true,
            auditeeEmployeeId: true,
            knownByEmployeeId: true,
        },
    });
    if (!doc) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);
    if (doc.status !== "PENDING_QA_RELEASE") {
        throw new CapaError("Dokumen ini tidak sedang menunggu penerbitan QA.", 409);
    }

    const actorName = actor.name?.trim() || session.name || actor.username;
    const note = input.note?.trim() || null;

    if (input.decision === "RETURN") {
        if (!note || note.length < 5) {
            throw new CapaError("Alasan pengembalian minimal 5 karakter.", 400);
        }
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
            await tx.capaDocument.update({
                where: { id: capaId },
                data: {
                    status: "RETURNED_TO_MAKER",
                    qaReturnNote: note,
                },
            });
            await tx.capaHistory.create({
                data: {
                    capaId,
                    action: "QA_RETURNED",
                    fromStatus: "PENDING_QA_RELEASE",
                    toStatus: "RETURNED_TO_MAKER",
                    actorEmployeeId: session.employeeId ?? null,
                    actorName,
                    note,
                },
            });
        });

        const dto = await getCapaDocumentById(session, capaId);
        await notifyEmployeesPush([doc.makerEmployeeId, doc.auditorEmployeeId], {
            title: "Permintaan CAPA Dikembalikan QA",
            body: `${doc.purpose} dikembalikan QA: ${note}`,
            tag: `capa-${capaId}-returned`,
            url: `/employee/capa/${capaId}`,
        });
        return dto;
    }

    const now = new Date();
    const releasedDateWib = toWIBDateString(now);
    const { dueDateWib, dueAt } = await computeCapa30HkDue(releasedDateWib);

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        const current = await tx.capaDocument.findUnique({ where: { id: capaId }, select: { status: true } });
        if (!current || current.status !== "PENDING_QA_RELEASE") {
            throw new CapaError("Status dokumen CAPA sudah berubah. Muat ulang halaman.", 409);
        }
        const sequenceNumber = await allocateGlobalCapaSequence(tx);
        const capaCode = formatCapaCode({
            companyCode: doc.companyCode,
            docDepartmentCode: doc.docDepartmentCode,
            docCategoryCode: doc.docCategoryCode,
            docDateWib: releasedDateWib,
            sequenceNumber,
        });

        await tx.capaDocument.update({
            where: { id: capaId },
            data: {
                sequenceNumber,
                capaCode,
                status: "AWAITING_MATRIX",
                qaReleasedByEmployeeId: session.employeeId ?? actor.username,
                qaReleasedByName: actorName,
                qaReleasedAt: now,
                qaReleaseNote: note,
                qaReturnNote: null,
                releasedDateWib,
                dueDateWib,
                dueAt,
            },
        });
        await tx.capaHistory.create({
            data: {
                capaId,
                action: "QA_RELEASED",
                fromStatus: "PENDING_QA_RELEASE",
                toStatus: "AWAITING_MATRIX",
                actorEmployeeId: session.employeeId ?? null,
                actorName,
                note: `Nomor CAPA ${capaCode} diterbitkan. Batas 30 hari kerja: ${formatWibDateId(dueDateWib)}.${note ? ` Catatan: ${note}` : ""}`,
            },
        });
        await tx.auditLog.create({
            data: {
                action: "RELEASE_CAPA_NUMBER",
                entity: "CAPA_DOCUMENT",
                entityId: capaId,
                details: JSON.stringify({ capaCode, sequenceNumber: sequenceNumber.toString(), dueDateWib }),
                actorType: "USER",
                actorUserId: actor.userId ?? null,
                actorIdentifier: actor.username,
            },
        }).catch((err) => logger.error("CAPA audit RELEASE gagal", { err }));
    });

    const dto = await getCapaDocumentById(session, capaId);
    await notifyEmployeesPush([doc.auditeeEmployeeId, doc.auditorEmployeeId, doc.knownByEmployeeId], {
        title: `Nomor CAPA Diterbitkan: ${dto.capaCode}`,
        body: `${dto.purpose} — batas penyelesaian 30 hari kerja sampai ${formatWibDateId(dto.dueDateWib)}. Auditee silakan lengkapi rencana perbaikan.`,
        tag: `capa-${capaId}-released`,
        url: `/employee/capa/${capaId}`,
    });
    return dto;
}

// ─── Stage 3a: Matriks CAPA (Auditee) ─────────────────────────────────

export async function submitCapaMatrix(
    session: SessionPayload,
    capaId: string,
    input: {
        items: Array<{
            itemId: string;
            rootCauseAnalysis: string;
            correctiveAction: string;
            preventiveAction: string;
            picEmployeeId: string;
            dueDateWib: string;
        }>;
    },
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses ditolak.", 403);
    }
    const qaOfficer = await isCapaQaOfficer(session);
    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        include: { items: { select: { id: true, itemNo: true, status: true } } },
    });
    if (!doc) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);
    if (doc.status !== "AWAITING_MATRIX" && doc.status !== "MATRIX_REVISION") {
        throw new CapaError("Matriks CAPA hanya dapat diisi saat menunggu matriks atau revisi matriks.", 409);
    }
    if (doc.auditeeEmployeeId !== session.employeeId && !qaOfficer) {
        throw new CapaError("Hanya Auditee atau Tim QA/APJ yang dapat mengisi matriks CAPA.", 403);
    }

    const activeItems = doc.items.filter((i) => i.status !== "CANCELLED");
    const byItemId = new Map(input.items.map((r) => [r.itemId, r]));
    if (input.items.length !== activeItems.length || activeItems.some((i) => !byItemId.has(i.id))) {
        throw new CapaError("Seluruh baris temuan CAPA wajib dilengkapi pada matriks.", 400);
    }

    const picIds: string[] = [];
    for (const row of input.items) {
        const pic = row.picEmployeeId.trim();
        if (pic === doc.auditorEmployeeId) {
            throw new CapaError("PIC pelaksana tidak boleh sama dengan Auditor yang akan memverifikasi hasil.", 422);
        }
        if (doc.dueDateWib && row.dueDateWib > doc.dueDateWib) {
            throw new CapaError(`Batas waktu temuan (${formatWibDateId(row.dueDateWib)}) tidak boleh melebihi batas 30 hari kerja (${formatWibDateId(doc.dueDateWib)}).`, 422);
        }
        if (doc.releasedDateWib && row.dueDateWib < doc.releasedDateWib) {
            throw new CapaError(`Batas waktu temuan (${formatWibDateId(row.dueDateWib)}) tidak boleh sebelum tanggal terbit CAPA (${formatWibDateId(doc.releasedDateWib)}).`, 422);
        }
        picIds.push(pic);
    }
    await assertActiveEmployeesExist(picIds, "PIC temuan");

    const now = new Date();
    const actorName = actor.name?.trim() || session.name || actor.username;
    const prevStatus = doc.status;

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        for (const itemInput of input.items) {
            await tx.capaItem.update({
                where: { id: itemInput.itemId },
                data: {
                    rootCauseAnalysis: itemInput.rootCauseAnalysis.trim(),
                    correctiveAction: itemInput.correctiveAction.trim(),
                    preventiveAction: itemInput.preventiveAction.trim(),
                    picEmployeeId: itemInput.picEmployeeId.trim(),
                    dueDateWib: itemInput.dueDateWib,
                    dueAt: wibDateTimeToDate(itemInput.dueDateWib, "23:59:59"),
                    status: "MATRIX_SUBMITTED",
                },
            });
        }
        await tx.capaDocument.update({
            where: { id: capaId },
            data: {
                status: "MATRIX_UNDER_REVIEW",
                matrixSubmittedAt: now,
            },
        });
        await tx.capaHistory.create({
            data: {
                capaId,
                action: "MATRIX_SUBMITTED",
                fromStatus: prevStatus,
                toStatus: "MATRIX_UNDER_REVIEW",
                actorEmployeeId: session.employeeId ?? null,
                actorName,
                note: `Matriks CAPA untuk ${activeItems.length} temuan dikirim ke Auditor untuk verifikasi.`,
            },
        });
    });

    const dto = await getCapaDocumentById(session, capaId);
    await notifyEmployeesPush([doc.auditorEmployeeId], {
        title: `Matriks CAPA Menunggu Verifikasi (${dto.capaCode})`,
        body: `${dto.purpose} telah dilengkapi Auditee. Silakan tinjau rencana perbaikan dan penunjukan PIC.`,
        tag: `capa-${capaId}-matrix-review`,
        url: `/employee/capa/${capaId}`,
    });
    return dto;
}

// ─── Stage 3a → 3b: Verifikasi Matriks (Auditor) & Terbit Tugas Saya ──

export async function auditorReviewCapaMatrix(
    session: SessionPayload,
    capaId: string,
    input: { decision: "APPROVE" | "REVISE"; note?: string | null },
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses ditolak.", 403);
    }
    const qaOfficer = await isCapaQaOfficer(session);
    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        include: {
            items: { orderBy: { itemNo: "asc" } },
        },
    });
    if (!doc) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);
    if (doc.status !== "MATRIX_UNDER_REVIEW") {
        throw new CapaError("Dokumen tidak berada pada tahap verifikasi matriks oleh Auditor.", 409);
    }
    if (doc.auditorEmployeeId !== session.employeeId && !qaOfficer) {
        throw new CapaError("Hanya Auditor dokumen ini atau Tim QA/APJ yang berwenang memverifikasi matriks.", 403);
    }

    const now = new Date();
    const actorName = actor.name?.trim() || session.name || actor.username;
    const note = input.note?.trim() || null;

    if (input.decision === "REVISE") {
        if (!note || note.length < 5) {
            throw new CapaError("Catatan revisi matriks minimal 5 karakter.", 400);
        }
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
            await tx.capaItem.updateMany({
                where: { capaId, status: { not: "CANCELLED" } },
                data: { status: "PENDING_MATRIX" },
            });
            await tx.capaDocument.update({
                where: { id: capaId },
                data: {
                    status: "MATRIX_REVISION",
                    matrixReviewedAt: now,
                    matrixReviewNote: note,
                },
            });
            await tx.capaHistory.create({
                data: {
                    capaId,
                    action: "MATRIX_REVISION_REQUESTED",
                    fromStatus: "MATRIX_UNDER_REVIEW",
                    toStatus: "MATRIX_REVISION",
                    actorEmployeeId: session.employeeId ?? null,
                    actorName,
                    note,
                },
            });
        });

        const dto = await getCapaDocumentById(session, capaId);
        await notifyEmployeesPush([doc.auditeeEmployeeId], {
            title: `Revisi Matriks CAPA (${dto.capaCode})`,
            body: `Auditor meminta perbaikan matriks: ${note}`,
            tag: `capa-${capaId}-matrix-revise`,
            url: `/employee/capa/${capaId}`,
        });
        return dto;
    }

    const activeItems = doc.items.filter((i) => i.status !== "CANCELLED");
    for (const item of activeItems) {
        if (!item.picEmployeeId || !item.dueAt || !item.rootCauseAnalysis || !item.correctiveAction || !item.preventiveAction) {
            throw new CapaError(`Temuan #${item.itemNo} belum memiliki matriks lengkap.`, 409);
        }
    }

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        const current = await tx.capaDocument.findUnique({ where: { id: capaId }, select: { status: true } });
        if (!current || current.status !== "MATRIX_UNDER_REVIEW") {
            throw new CapaError("Status matriks sudah berubah. Muat ulang halaman.", 409);
        }

        for (const item of activeItems) {
            const title = `CAPA ${doc.capaCode ?? ""} · Temuan ${item.itemNo}`.trim().slice(0, 200);
            const detail = `${doc.purpose} — ${item.finding}`.slice(0, 5000);

            const task = await tx.meetingTask.create({
                data: {
                    appointmentId: null,
                    sourceType: CAPA_INTERNAL_TASK_SOURCE,
                    sourceId: doc.id,
                    title,
                    detail,
                    assignerEmployeeId: doc.auditorEmployeeId,
                    createdByUserId: actor.userId ?? null,
                    assignees: {
                        create: [{ employeeId: item.picEmployeeId!, status: "OPEN" }],
                    },
                    deadlineHistory: {
                        create: [{ sequence: 1, deadlineDate: item.dueAt!, createdBy: actor.username }],
                    },
                    revisions: {
                        create: [
                            {
                                revisionNumber: 1,
                                changeReason: "Tugas perbaikan CAPA Internal diterbitkan setelah matriks disetujui Auditor.",
                                changedBy: actor.username,
                                previousData: {},
                            },
                        ],
                    },
                },
                select: { id: true },
            });

            await tx.capaItem.update({
                where: { id: item.id },
                data: {
                    status: "IN_PROGRESS",
                    meetingTaskId: task.id,
                },
            });
        }

        await tx.capaDocument.update({
            where: { id: capaId },
            data: {
                status: "IN_PROGRESS",
                matrixReviewedAt: now,
                matrixReviewNote: note,
            },
        });
        await tx.capaHistory.create({
            data: {
                capaId,
                action: "MATRIX_APPROVED",
                fromStatus: "MATRIX_UNDER_REVIEW",
                toStatus: "IN_PROGRESS",
                actorEmployeeId: session.employeeId ?? null,
                actorName,
                note: `Matriks disetujui dan ${activeItems.length} tugas perbaikan otomatis dikirim ke Tugas Saya masing-masing PIC.${note ? ` Catatan: ${note}` : ""}`,
            },
        });
        await tx.auditLog.create({
            data: {
                action: "APPROVE_CAPA_MATRIX",
                entity: "CAPA_DOCUMENT",
                entityId: capaId,
                details: JSON.stringify({ capaCode: doc.capaCode, itemCount: activeItems.length }),
                actorType: "USER",
                actorUserId: actor.userId ?? null,
                actorIdentifier: actor.username,
            },
        }).catch((err) => logger.error("CAPA audit MATRIX_APPROVE gagal", { err }));
    });

    const dto = await getCapaDocumentById(session, capaId);
    const picIds = activeItems.map((i) => i.picEmployeeId);
    await notifyEmployeesPush([...picIds, doc.auditeeEmployeeId], {
        title: `Tugas CAPA Internal Aktif (${dto.capaCode})`,
        body: `Matriks disetujui Auditor. PIC silakan kerjakan & unggah hasil perbaikan melalui Tugas Saya.`,
        tag: `capa-${capaId}-tasks-issued`,
        url: `/employee/my-tasks`,
    });
    return dto;
}

// ─── Stage 4: Verifikasi Dokumen Akhir (Kepala Bagian Quality) ────────

export async function qualityHeadFinalVerify(
    session: SessionPayload,
    capaId: string,
    input:
        | { decision: "APPROVE"; signatureDataUrl: string; note?: string | null }
        | { decision: "REJECT"; note: string; itemIds?: string[] },
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!(await isCapaQualityHead(session))) {
        throw new CapaError(
            "Hanya Kepala Bagian Quality yang terdaftar di Pengaturan CAPA yang dapat melakukan verifikasi akhir dokumen.",
            403
        );
    }

    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        include: { items: { select: { id: true, itemNo: true, status: true, meetingTaskId: true, picEmployeeId: true } } },
    });
    if (!doc) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);
    if (doc.status !== "AWAITING_QA_FINAL") {
        throw new CapaError("Dokumen belum siap untuk verifikasi akhir Kepala Bagian Quality.", 409);
    }

    const now = new Date();
    const actorName = actor.name?.trim() || session.name || actor.username;
    const note = input.note?.trim() || null;

    if (input.decision === "APPROVE") {
        const savedRelPath = await saveCapaQualitySignature(capaId, input.signatureDataUrl);
        try {
            await prisma.$transaction(async (tx) => {
                await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
                const current = await tx.capaDocument.findUnique({ where: { id: capaId }, select: { status: true } });
                if (!current || current.status !== "AWAITING_QA_FINAL") {
                    throw new CapaError("Status dokumen berubah bersamaan.", 409);
                }
                await tx.capaDocument.update({
                    where: { id: capaId },
                    data: {
                        status: "CLOSED",
                        closedAt: now,
                        finalVerifiedByEmployeeId: session.employeeId ?? actor.username,
                        finalVerifiedByName: actorName,
                        finalVerifiedAt: now,
                        finalVerifyNote: note,
                        finalSignaturePath: savedRelPath,
                    },
                });
                await tx.capaHistory.create({
                    data: {
                        capaId,
                        action: "QUALITY_HEAD_CLOSED",
                        fromStatus: "AWAITING_QA_FINAL",
                        toStatus: "CLOSED",
                        actorEmployeeId: session.employeeId ?? null,
                        actorName,
                        note: note ?? "Dokumen CAPA Internal disahkan dan ditutup oleh Kepala Bagian Quality.",
                    },
                });
                await tx.auditLog.create({
                    data: {
                        action: "CLOSE_CAPA_DOCUMENT",
                        entity: "CAPA_DOCUMENT",
                        entityId: capaId,
                        details: JSON.stringify({ capaCode: doc.capaCode }),
                        actorType: "USER",
                        actorUserId: actor.userId ?? null,
                        actorIdentifier: actor.username,
                    },
                }).catch((err) => logger.error("CAPA audit CLOSE gagal", { err }));
            });
        } catch (err) {
            const abs = resolveCapaSignaturePath(savedRelPath);
            if (abs) await unlink(abs).catch(() => undefined);
            throw err;
        }

        const dto = await getCapaDocumentById(session, capaId);
        await notifyEmployeesPush([doc.makerEmployeeId, doc.auditorEmployeeId, doc.auditeeEmployeeId, doc.knownByEmployeeId], {
            title: `CAPA Selesai & Ditutup (${dto.capaCode})`,
            body: `${dto.purpose} telah diverifikasi & disahkan oleh Kepala Bagian Quality (${actorName}).`,
            tag: `capa-${capaId}-closed`,
            url: `/employee/capa/${capaId}`,
        });
        return dto;
    }

    if (!note || note.length < 5) {
        throw new CapaError("Alasan pengembalian minimal 5 karakter.", 400);
    }

    const activeItems = doc.items.filter((i) => i.status !== "CANCELLED");
    const requestedIds = new Set((input.itemIds ?? []).map((id) => id.trim()).filter(Boolean));
    const targetItems =
        requestedIds.size > 0
            ? activeItems.filter((i) => requestedIds.has(i.id))
            : activeItems;
    if (targetItems.length === 0) {
        throw new CapaError("Pilih minimal satu temuan yang perlu diperbaiki ulang.", 400);
    }

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        for (const item of targetItems) {
            await tx.capaItem.update({
                where: { id: item.id },
                data: {
                    status: "IN_PROGRESS",
                    completedAt: null,
                    verifiedByEmployeeId: null,
                },
            });
            if (item.meetingTaskId) {
                await tx.meetingTaskAssignee.updateMany({
                    where: { taskId: item.meetingTaskId, status: "SELESAI" },
                    data: { status: "OPEN", completedAt: null },
                });
                const revCount = await tx.meetingTaskRevision.count({ where: { taskId: item.meetingTaskId } });
                await tx.meetingTaskRevision.create({
                    data: {
                        taskId: item.meetingTaskId,
                        revisionNumber: revCount + 1,
                        changeReason: `Dikembalikan Kepala Bagian Quality (${actorName}): ${note}`,
                        changedBy: actor.username,
                        previousData: {},
                    },
                });
            }
        }
        await tx.capaDocument.update({
            where: { id: capaId },
            data: {
                status: "IN_PROGRESS",
                auditorCompletedAt: null,
                finalVerifiedByEmployeeId: session.employeeId ?? actor.username,
                finalVerifiedByName: actorName,
                finalVerifiedAt: now,
                finalVerifyNote: note,
            },
        });
        await tx.capaHistory.create({
            data: {
                capaId,
                action: "QUALITY_HEAD_REJECTED",
                fromStatus: "AWAITING_QA_FINAL",
                toStatus: "IN_PROGRESS",
                actorEmployeeId: session.employeeId ?? null,
                actorName,
                note: `Dikembalikan untuk perbaikan (${targetItems.length} temuan): ${note}`,
            },
        });
    });

    const dto = await getCapaDocumentById(session, capaId);
    const affectedPics = targetItems.map((i) => i.picEmployeeId);
    await notifyEmployeesPush([doc.auditorEmployeeId, doc.auditeeEmployeeId, ...affectedPics], {
        title: `CAPA Dikembalikan Kepala Bagian Quality (${dto.capaCode})`,
        body: `Catatan: ${note}`,
        tag: `capa-${capaId}-qh-rejected`,
        url: `/employee/capa/${capaId}`,
    });
    return dto;
}

// ─── Overdue: Terbitkan CAPA Ulang (QA/APJ) ───────────────────────────

export async function reissueOverdueCapa(
    session: SessionPayload,
    capaId: string,
    input: { reason: string },
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!(await isCapaQaOfficer(session))) {
        throw new CapaError("Hanya Tim QA/APJ yang dapat menerbitkan CAPA Ulang.", 403);
    }

    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        include: { items: { orderBy: { itemNo: "asc" } } },
    });
    if (!doc) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);

    const eligibleStatuses: CapaDocumentStatusValue[] = [
        "AWAITING_MATRIX",
        "MATRIX_UNDER_REVIEW",
        "MATRIX_REVISION",
        "IN_PROGRESS",
    ];
    if (!eligibleStatuses.includes(doc.status)) {
        throw new CapaError("Hanya dokumen CAPA aktif yang telah dirilis yang dapat diterbitkan ulang.", 409);
    }

    const now = new Date();
    const todayWib = toWIBDateString(now);
    if (!isCapaPastDueDate(todayWib, doc.dueDateWib)) {
        throw new CapaError("CAPA Ulang hanya dapat diterbitkan setelah dokumen melewati batas 30 Hari Kerja.", 422);
    }

    const unfinishedItems = doc.items.filter((i) => i.status !== "COMPLETED" && i.status !== "CANCELLED");
    if (unfinishedItems.length === 0) {
        throw new CapaError("Seluruh temuan pada dokumen ini sudah selesai.", 409);
    }

    const { dueDateWib: newDueDateWib, dueAt: newDueAt } = await computeCapa30HkDue(todayWib);
    const actorName = actor.name?.trim() || session.name || actor.username;
    const reason = input.reason.trim();

    const newCapaId = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        const current = await tx.capaDocument.findUnique({ where: { id: capaId }, select: { status: true } });
        if (!current || !eligibleStatuses.includes(current.status)) {
            throw new CapaError("Status dokumen CAPA berubah. Muat ulang halaman.", 409);
        }

        const newSeq = await allocateGlobalCapaSequence(tx);
        const newCode = formatCapaCode({
            companyCode: doc.companyCode,
            docDepartmentCode: doc.docDepartmentCode,
            docCategoryCode: doc.docCategoryCode,
            docDateWib: todayWib,
            sequenceNumber: newSeq,
        });

        // Batalkan task terbuka pada dokumen lama agar PIC tidak memiliki task ganda.
        for (const item of unfinishedItems) {
            if (item.meetingTaskId) {
                await tx.meetingTask.update({
                    where: { id: item.meetingTaskId },
                    data: {
                        isCancelled: true,
                        cancelReason: `Diterbitkan CAPA Ulang (${newCode}): ${reason}`,
                        cancelledAt: now,
                    },
                });
                await tx.meetingTaskAssignee.updateMany({
                    where: { taskId: item.meetingTaskId, status: { in: ["OPEN", "BELUM_DIKERJAKAN", "ON_PROGRESS"] } },
                    data: { status: "DIBATALKAN" },
                });
            }
            await tx.capaItem.update({
                where: { id: item.id },
                data: { status: "CANCELLED" },
            });
        }

        await tx.capaDocument.update({
            where: { id: capaId },
            data: { status: "REISSUED" },
        });

        const child = await tx.capaDocument.create({
            data: {
                kind: doc.kind,
                companyCode: doc.companyCode,
                docDepartmentCode: doc.docDepartmentCode,
                docCategoryCode: doc.docCategoryCode,
                sequenceNumber: newSeq,
                capaCode: newCode,
                formDocNumber: doc.formDocNumber,
                formRevision: doc.formRevision,
                formEffectiveDate: doc.formEffectiveDate,
                purpose: doc.purpose,
                auditDate: now,
                auditDateWib: todayWib,
                status: "AWAITING_MATRIX",
                makerEmployeeId: session.employeeId ?? doc.makerEmployeeId,
                auditorEmployeeId: doc.auditorEmployeeId,
                auditeeEmployeeId: doc.auditeeEmployeeId,
                knownByEmployeeId: doc.knownByEmployeeId,
                qaReleasedByEmployeeId: session.employeeId ?? actor.username,
                qaReleasedByName: actorName,
                qaReleasedAt: now,
                qaReleaseNote: `Penerbitan ulang dari ${doc.capaCode ?? doc.id}.`,
                releasedDateWib: todayWib,
                dueDateWib: newDueDateWib,
                dueAt: newDueAt,
                reissuedFromId: doc.id,
                reissueCount: doc.reissueCount + 1,
                reissueReason: reason,
                createdByUserId: actor.userId ?? null,
                items: {
                    create: unfinishedItems.map((item, idx) => ({
                        itemNo: idx + 1,
                        finding: item.finding,
                        category: item.category,
                        requirement: item.requirement,
                        status: "PENDING_MATRIX",
                    })),
                },
                histories: {
                    create: {
                        action: "REISSUED_FROM_OLD",
                        fromStatus: null,
                        toStatus: "AWAITING_MATRIX",
                        actorEmployeeId: session.employeeId ?? null,
                        actorName,
                        note: `CAPA Ulang ${newCode} diterbitkan dari ${doc.capaCode ?? doc.id} (${unfinishedItems.length} temuan belum tuntas). Batas baru 30 hari kerja: ${formatWibDateId(newDueDateWib)}. Alasan: ${reason}`,
                    },
                },
            },
            select: { id: true },
        });

        await tx.capaHistory.create({
            data: {
                capaId: doc.id,
                action: "REISSUED_TO_NEW",
                fromStatus: doc.status,
                toStatus: "REISSUED",
                actorEmployeeId: session.employeeId ?? null,
                actorName,
                note: `Melewati batas 30 hari kerja — diterbitkan ulang menjadi ${newCode}. Alasan: ${reason}`,
            },
        });

        await tx.auditLog.create({
            data: {
                action: "REISSUE_OVERDUE_CAPA",
                entity: "CAPA_DOCUMENT",
                entityId: child.id,
                details: JSON.stringify({
                    fromCapaId: doc.id,
                    fromCapaCode: doc.capaCode,
                    newCapaCode: newCode,
                    carriedOverItems: unfinishedItems.length,
                }),
                actorType: "USER",
                actorUserId: actor.userId ?? null,
                actorIdentifier: actor.username,
            },
        }).catch((err) => logger.error("CAPA audit REISSUE gagal", { err }));

        return child.id;
    });

    const dto = await getCapaDocumentById(session, newCapaId);
    await notifyEmployeesPush([doc.auditeeEmployeeId, doc.auditorEmployeeId, doc.knownByEmployeeId], {
        title: `CAPA Ulang Diterbitkan: ${dto.capaCode}`,
        body: `Dokumen ${doc.capaCode} melewati batas 30 hari kerja. Silakan lengkapi rencana perbaikan baru (batas ${formatWibDateId(dto.dueDateWib)}).`,
        tag: `capa-${newCapaId}-reissued`,
        url: `/employee/capa/${newCapaId}`,
    });
    return dto;
}

// ─── Pembatalan Dokumen CAPA ──────────────────────────────────────────

export async function cancelCapaDocument(
    session: SessionPayload,
    capaId: string,
    reason: string,
    actor: { userId?: string | null; username: string; name?: string }
): Promise<CapaDocumentDto> {
    if (!session.employeeId && !isCapaSettingsAdmin(session)) {
        throw new CapaError("Akses ditolak.", 403);
    }
    const qaOfficer = await isCapaQaOfficer(session);
    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        include: { items: { select: { id: true, meetingTaskId: true, status: true } } },
    });
    if (!doc) throw new CapaError("Dokumen CAPA tidak ditemukan.", 404);
    if (doc.status === "CLOSED" || doc.status === "REISSUED" || doc.status === "CANCELLED") {
        throw new CapaError("Dokumen CAPA ini sudah final dan tidak dapat dibatalkan.", 409);
    }
    const isPreRelease = doc.status === "PENDING_QA_RELEASE" || doc.status === "RETURNED_TO_MAKER";
    const allowed = isPreRelease ? (doc.makerEmployeeId === session.employeeId || qaOfficer) : qaOfficer;
    if (!allowed) {
        throw new CapaError("Anda tidak berwenang membatalkan dokumen CAPA pada tahap ini.", 403);
    }

    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
        throw new CapaError("Alasan pembatalan minimal 5 karakter.", 400);
    }

    const now = new Date();
    const actorName = actor.name?.trim() || session.name || actor.username;

    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM capa_documents WHERE id = ${capaId} FOR UPDATE`;
        for (const item of doc.items) {
            if (item.meetingTaskId) {
                await tx.meetingTask.update({
                    where: { id: item.meetingTaskId },
                    data: { isCancelled: true, cancelReason: `CAPA dibatalkan: ${cleanReason}`, cancelledAt: now },
                });
                await tx.meetingTaskAssignee.updateMany({
                    where: { taskId: item.meetingTaskId, status: { in: ["OPEN", "BELUM_DIKERJAKAN", "ON_PROGRESS"] } },
                    data: { status: "DIBATALKAN" },
                });
            }
        }
        await tx.capaItem.updateMany({
            where: { capaId, status: { not: "COMPLETED" } },
            data: { status: "CANCELLED" },
        });
        await tx.capaDocument.update({
            where: { id: capaId },
            data: { status: "CANCELLED", cancelReason: cleanReason },
        });
        await tx.capaHistory.create({
            data: {
                capaId,
                action: "CANCELLED",
                fromStatus: doc.status,
                toStatus: "CANCELLED",
                actorEmployeeId: session.employeeId ?? null,
                actorName,
                note: cleanReason,
            },
        });
        await tx.auditLog.create({
            data: {
                action: "CANCEL_CAPA_DOCUMENT",
                entity: "CAPA_DOCUMENT",
                entityId: capaId,
                details: JSON.stringify({ capaCode: doc.capaCode, reason: cleanReason }),
                actorType: "USER",
                actorUserId: actor.userId ?? null,
                actorIdentifier: actor.username,
            },
        }).catch((err) => logger.error("CAPA audit CANCEL gagal", { err }));
    });

    return getCapaDocumentById(session, capaId);
}

// ─── Helper Integrasi ke Tugas Saya ───────────────────────────────────

export async function getSanitizedCapaContextForTask(
    capaId: string | null | undefined,
    taskId: string
): Promise<WorkTaskCapaContext | null> {
    if (!capaId) return null;
    const item = await prisma.capaItem.findFirst({
        where: { capaId, meetingTaskId: taskId },
        include: {
            capa: {
                select: {
                    id: true,
                    capaCode: true,
                    purpose: true,
                    companyCode: true,
                    status: true,
                    dueDateWib: true,
                    auditor: { select: { name: true } },
                    auditee: { select: { name: true } },
                },
            },
        },
    });
    if (!item) return null;
    return {
        capaId: item.capa.id,
        capaCode: item.capa.capaCode,
        purpose: item.capa.purpose,
        companyCode: item.capa.companyCode,
        documentStatus: item.capa.status,
        docDueDateWib: item.capa.dueDateWib,
        itemId: item.id,
        itemNo: item.itemNo,
        finding: item.finding,
        category: item.category,
        requirement: item.requirement,
        rootCauseAnalysis: item.rootCauseAnalysis,
        correctiveAction: item.correctiveAction,
        preventiveAction: item.preventiveAction,
        auditorName: item.capa.auditor.name,
        auditeeName: item.capa.auditee.name,
    };
}

export async function canAccessCapaAttachment(session: SessionPayload, capaId: string): Promise<boolean> {
    if (await canReadAllCapa(session)) return true;
    if (!session.employeeId) return false;
    const doc = await prisma.capaDocument.findUnique({
        where: { id: capaId },
        select: {
            makerEmployeeId: true,
            auditorEmployeeId: true,
            auditeeEmployeeId: true,
            knownByEmployeeId: true,
            items: { select: { picEmployeeId: true } },
        },
    });
    if (!doc) return false;
    return isDocumentParticipant(doc, session.employeeId);
}

// ─── Cron Harian 07:00 WIB: Reminder 30 HK CAPA Internal ──────────────

export async function runCapaDeadlineReminders(now: Date = new Date()): Promise<{
    notified: number;
    overdueDocs: number;
}> {
    const todayWib = toWIBDateString(now);
    const year = Number(todayWib.slice(0, 4));
    const holidays = await loadCapaHolidaySetForRange(year - 1, year + 1);

    const activeDocs = await prisma.capaDocument.findMany({
        where: {
            kind: "INTERNAL",
            dueDateWib: { not: null },
            status: { in: ["AWAITING_MATRIX", "MATRIX_UNDER_REVIEW", "MATRIX_REVISION", "IN_PROGRESS"] },
        },
        include: {
            items: {
                where: { status: { notIn: ["COMPLETED", "CANCELLED"] } },
                select: { picEmployeeId: true },
            },
        },
        take: 500,
    });

    if (activeDocs.length === 0) return { notified: 0, overdueDocs: 0 };

    const qaOfficers = await getCapaQaOfficerIds();
    let notified = 0;
    let overdueDocs = 0;

    for (const doc of activeDocs) {
        if (!doc.dueDateWib) continue;
        const overdue = isCapaPastDueDate(todayWib, doc.dueDateWib);
        const remaining = countRemainingCapaWorkingDays(todayWib, doc.dueDateWib, holidays);

        let milestone: string | null = null;
        if (overdue) {
            milestone = `OVERDUE-${todayWib}`;
            overdueDocs += 1;
        } else if (remaining === 0 || remaining === 1 || remaining === 3 || remaining === 7) {
            milestone = `H-${remaining}`;
        }
        if (!milestone) continue;

        const targetEmployees = new Set<string>([
            doc.auditeeEmployeeId,
            doc.auditorEmployeeId,
            ...doc.items.map((i) => i.picEmployeeId).filter((v): v is string => Boolean(v)),
            ...(overdue ? qaOfficers : []),
        ]);

        const toNotify: string[] = [];
        for (const empId of targetEmployees) {
            try {
                await prisma.capaReminderLog.create({
                    data: {
                        capaId: doc.id,
                        employeeId: empId,
                        milestone,
                    },
                });
                toNotify.push(empId);
            } catch {
                // Sudah dikirim pada milestone / hari yang sama (P2002)
            }
        }
        if (toNotify.length === 0) continue;

        const codeLabel = doc.capaCode ?? doc.purpose;
        const formattedDue = formatWibDateId(doc.dueDateWib);
        const title = overdue
            ? `CAPA Melewati Batas Waktu: ${codeLabel}`
            : `Pengingat CAPA (${remaining === 0 ? "Batas Waktu Hari Ini" : `Sisa ${remaining} Hari Kerja`}): ${codeLabel}`;
        const body = overdue
            ? `${doc.purpose} telah melewati batas 30 hari kerja (${formattedDue}). QA dapat menerbitkan CAPA ulang.`
            : `${doc.purpose} — sisa ${remaining} hari kerja (batas ${formattedDue}). Segera tuntaskan perbaikan.`;

        const userIds = await collectUserIdsForEmployees(toNotify).catch(() => [] as string[]);
        if (userIds.length > 0) {
            await sendAppointmentPush(userIds, {
                title,
                body,
                tag: `capa-${doc.id}-${milestone}`,
                url: `/employee/capa/${doc.id}`,
            });
            notified += toNotify.length;
        }
    }

    return { notified, overdueDocs };
}
