import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAction, type AuditActor } from "@/lib/services/auditService";
import { stripGelar } from "@/lib/utils/formatters";
import { toWIBDateString } from "@/lib/timezone";
import {
    SptError,
    buildDefaultAttachmentTitle,
    buildDefaultPurposeDisplayText,
    formatSptLetterNumber,
    formatSptNip,
    type SptBootstrapDto,
    type SptColumnTotalsDto,
    type SptCompanyCode,
    type SptCompanySettingsMap,
    type SptDocumentDetailDto,
    type SptDocumentListItemDto,
    type SptStatusValue,
} from "@/lib/services/spt/types";
import {
    ensureDefaultSptTiers,
    getSptCompanySettings,
    getSptSequenceStatuses,
    listSptTiers,
} from "@/lib/services/spt/settings";
import {
    deleteSptScanFile,
    readSptScanFile,
    saveSptScanFile,
} from "@/lib/services/spt/scanStorage";
import type { CreateSptInput, UpdateSptInput } from "@/lib/validations/sptSchemas";

type TxClient = Prisma.TransactionClient;

export interface SptActor {
    userId: string;
    username: string;
}

function toAuditActor(actor: SptActor): AuditActor {
    return {
        userId: actor.userId,
        identifier: actor.username,
        type: "USER",
    };
}

function parseParafRoles(raw: string): string[] {
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
        }
        return [];
    } catch {
        return [];
    }
}

export function computeSptColumnTotals(
    dailyCosts: Array<{
        incentive: number;
        mealBreakfast: number;
        mealLunch: number;
        mealDinner: number;
        rowTotal?: number;
    }>
): SptColumnTotalsDto {
    let incentive = 0;
    let mealBreakfast = 0;
    let mealLunch = 0;
    let mealDinner = 0;
    for (const row of dailyCosts) {
        incentive += row.incentive;
        mealBreakfast += row.mealBreakfast;
        mealLunch += row.mealLunch;
        mealDinner += row.mealDinner;
    }
    return {
        incentive,
        mealBreakfast,
        mealLunch,
        mealDinner,
        grandTotal: incentive + mealBreakfast + mealLunch + mealDinner,
    };
}

/** Alokasi nomor urut SPT tahunan per perusahaan secara atomik (row-level lock FOR UPDATE). */
export async function allocateSptSequence(
    tx: TxClient,
    companyCode: SptCompanyCode,
    year: number
): Promise<number> {
    const newId = randomUUID();
    await tx.$executeRaw`
        INSERT IGNORE INTO spt_sequences (id, company_code, year, last_value, updated_at)
        VALUES (${newId}, ${companyCode}, ${year}, 0, NOW(3))
    `;
    await tx.$queryRaw`
        SELECT last_value FROM spt_sequences
        WHERE company_code = ${companyCode} AND year = ${year}
        FOR UPDATE
    `;
    const updated = await tx.sptSequence.update({
        where: { companyCode_year: { companyCode, year } },
        data: { lastValue: { increment: 1 } },
        select: { lastValue: true },
    });
    return updated.lastValue;
}

async function allocateUniqueLetterNumber(
    tx: TxClient,
    companyCode: SptCompanyCode,
    issueDateWib: string
): Promise<{ sequenceNumber: number; letterNumber: string }> {
    const year = Number(issueDateWib.slice(0, 4));
    for (let attempt = 0; attempt < 20; attempt++) {
        const seq = await allocateSptSequence(tx, companyCode, year);
        const letterNumber = formatSptLetterNumber(seq, companyCode, issueDateWib);
        const clash = await tx.sptDocument.findUnique({
            where: { letterNumber },
            select: { id: true },
        });
        if (!clash) {
            return { sequenceNumber: seq, letterNumber };
        }
    }
    throw new SptError("Gagal mengalokasikan nomor surat unik. Periksa pengaturan nomor urut SPT.", 409);
}

const sptDetailInclude = {
    assignees: {
        orderBy: { sortOrder: "asc" as const },
    },
    dailyCosts: {
        orderBy: [{ costDateWib: "asc" as const }, { id: "asc" as const }],
        include: {
            assignee: { select: { employeeId: true, sortOrder: true } },
        },
    },
} satisfies Prisma.SptDocumentInclude;

type SptDetailRow = Prisma.SptDocumentGetPayload<{ include: typeof sptDetailInclude }>;

function toDetailDto(row: SptDetailRow, companySettings: SptCompanySettingsMap): SptDocumentDetailDto {
    const companyCode: SptCompanyCode = row.companyCode === "MKI" ? "MKI" : "WIG";
    const sortedCosts = [...row.dailyCosts].sort((a, b) => {
        if (a.costDateWib !== b.costDateWib) return a.costDateWib.localeCompare(b.costDateWib);
        return a.assignee.sortOrder - b.assignee.sortOrder;
    });
    const dailyCosts = sortedCosts.map((c) => ({
        id: c.id,
        assigneeId: c.assigneeId,
        employeeId: c.assignee.employeeId,
        costDateWib: c.costDateWib,
        incentive: c.incentive,
        mealBreakfast: c.mealBreakfast,
        mealLunch: c.mealLunch,
        mealDinner: c.mealDinner,
        rowTotal: c.rowTotal,
    }));
    const columnTotals = computeSptColumnTotals(dailyCosts);

    return {
        id: row.id,
        companyCode,
        companyProfile: companySettings[companyCode],
        sequenceNumber: row.sequenceNumber,
        letterNumber: row.letterNumber,
        isManualNumber: row.isManualNumber,
        status: row.status as SptStatusValue,
        issueCity: row.issueCity,
        issueDateWib: row.issueDateWib,
        consideringText: row.consideringText,
        purpose: row.purpose,
        destination: row.destination,
        startDateWib: row.startDateWib,
        endDateWib: row.endDateWib,
        purposeDisplayText:
            row.purposeDisplayText?.trim() ||
            buildDefaultPurposeDisplayText(row.purpose, row.startDateWib, row.endDateWib),
        signerEmployeeId: row.signerEmployeeId,
        signerNameFull: row.signerNameFull,
        signerNameSignature: row.signerNameSignature,
        signerNip: row.signerNip,
        signerPosition: row.signerPosition,
        showParafBox: row.showParafBox,
        parafRoles: parseParafRoles(row.parafRolesJson),
        includeCostAttachment: row.includeCostAttachment,
        attachmentTitle: row.attachmentTitle?.trim() || buildDefaultAttachmentTitle(row.destination),
        grandTotal: row.includeCostAttachment ? columnTotals.grandTotal : 0,
        columnTotals: row.includeCostAttachment
            ? columnTotals
            : { incentive: 0, mealBreakfast: 0, mealLunch: 0, mealDinner: 0, grandTotal: 0 },
        hasSignedScan: Boolean(row.signedScanPath),
        signedScanFileName: row.signedScanFileName,
        signedScanMimeType: row.signedScanMimeType,
        signedScanUploadedAt: row.signedScanUploadedAt?.toISOString() ?? null,
        issuedAt: row.issuedAt?.toISOString() ?? null,
        completedAt: row.completedAt?.toISOString() ?? null,
        cancelledAt: row.cancelledAt?.toISOString() ?? null,
        cancelReason: row.cancelReason,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        assignees: row.assignees.map((a) => ({
            id: a.id,
            sortOrder: a.sortOrder,
            employeeId: a.employeeId,
            displayName: a.displayName,
            shortName: a.shortName,
            positionName: a.positionName,
            componentRoleLabel: a.componentRoleLabel,
            tierId: a.tierId,
            tierNameSnapshot: a.tierNameSnapshot,
            subtotal: a.subtotal,
        })),
        dailyCosts,
    };
}

/** Muat seluruh master data & konfigurasi yang dibutuhkan halaman Surat Perintah Tugas dalam 1 request. */
export async function getSptBootstrap(): Promise<SptBootstrapDto> {
    await ensureDefaultSptTiers();
    const todayWib = toWIBDateString(new Date());

    const [employees, positions, tiers, companySettings, sequences] = await Promise.all([
        prisma.employee.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: {
                employeeId: true,
                name: true,
                positionId: true,
                positionRel: {
                    select: {
                        name: true,
                        sptTierMapping: { select: { tierId: true } },
                    },
                },
                departmentRel: { select: { name: true } },
            },
        }),
        prisma.position.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: {
                id: true,
                name: true,
                sptTierMapping: { select: { tierId: true } },
            },
        }),
        listSptTiers({ skipEnsure: true }),
        getSptCompanySettings(),
        getSptSequenceStatuses(),
    ]);

    return {
        todayWib,
        employees: employees.map((e) => ({
            employeeId: e.employeeId,
            name: e.name,
            shortName: stripGelar(e.name),
            nipDisplay: formatSptNip(e.employeeId),
            positionId: e.positionId,
            positionName: e.positionRel?.name ?? "-",
            departmentName: e.departmentRel?.name ?? "-",
            mappedTierId: e.positionRel?.sptTierMapping?.tierId ?? null,
        })),
        positions: positions.map((p) => ({
            id: p.id,
            name: p.name,
            mappedTierId: p.sptTierMapping?.tierId ?? null,
        })),
        tiers,
        companySettings,
        sequences,
    };
}

export interface ListSptFilters {
    q?: string;
    companyCode?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    limit?: number;
}

export async function listSptDocuments(filters: ListSptFilters = {}) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(Math.max(1, filters.limit ?? 20), 200);
    const where: Prisma.SptDocumentWhereInput = {};

    if (filters.companyCode === "WIG" || filters.companyCode === "MKI") {
        where.companyCode = filters.companyCode;
    }
    if (
        filters.status === "DRAFT" ||
        filters.status === "ISSUED" ||
        filters.status === "COMPLETED" ||
        filters.status === "CANCELLED"
    ) {
        where.status = filters.status;
    }
    if (filters.startDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate)) {
        where.endDateWib = { gte: filters.startDate };
    }
    if (filters.endDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate)) {
        where.startDateWib = { lte: filters.endDate };
    }
    if (filters.q && filters.q.trim()) {
        const q = filters.q.trim();
        where.OR = [
            { letterNumber: { contains: q } },
            { purpose: { contains: q } },
            { destination: { contains: q } },
            { assignees: { some: { displayName: { contains: q } } } },
            { assignees: { some: { employeeId: { contains: q } } } },
        ];
    }

    const [rows, statusAgg] = await Promise.all([
        prisma.sptDocument.findMany({
            where,
            orderBy: [{ issueDateWib: "desc" }, { createdAt: "desc" }],
            skip: (page - 1) * limit,
            take: limit,
            select: {
                id: true,
                companyCode: true,
                sequenceNumber: true,
                letterNumber: true,
                isManualNumber: true,
                status: true,
                issueCity: true,
                issueDateWib: true,
                purpose: true,
                destination: true,
                startDateWib: true,
                endDateWib: true,
                includeCostAttachment: true,
                grandTotal: true,
                signedScanPath: true,
                signedScanFileName: true,
                createdAt: true,
                updatedAt: true,
                assignees: {
                    orderBy: { sortOrder: "asc" },
                    select: { displayName: true, shortName: true },
                },
            },
        }),
        prisma.sptDocument.groupBy({
            by: ["status"],
            where,
            _count: { _all: true },
            _sum: { grandTotal: true },
        }),
    ]);

    const summary = {
        total: 0,
        draft: 0,
        issued: 0,
        completed: 0,
        cancelled: 0,
        totalActiveBudget: 0,
    };
    for (const g of statusAgg) {
        summary.total += g._count._all;
        if (g.status === "DRAFT") summary.draft = g._count._all;
        else if (g.status === "ISSUED") {
            summary.issued = g._count._all;
            summary.totalActiveBudget += g._sum.grandTotal ?? 0;
        } else if (g.status === "COMPLETED") {
            summary.completed = g._count._all;
            summary.totalActiveBudget += g._sum.grandTotal ?? 0;
        } else if (g.status === "CANCELLED") {
            summary.cancelled = g._count._all;
        }
    }

    const total = summary.total;

    const data: SptDocumentListItemDto[] = rows.map((row) => ({
        id: row.id,
        companyCode: row.companyCode === "MKI" ? "MKI" : "WIG",
        sequenceNumber: row.sequenceNumber,
        letterNumber: row.letterNumber,
        isManualNumber: row.isManualNumber,
        status: row.status as SptStatusValue,
        issueCity: row.issueCity,
        issueDateWib: row.issueDateWib,
        purpose: row.purpose,
        destination: row.destination,
        startDateWib: row.startDateWib,
        endDateWib: row.endDateWib,
        includeCostAttachment: row.includeCostAttachment,
        grandTotal: row.grandTotal,
        assigneeCount: row.assignees.length,
        assigneeNames: row.assignees.map((a) => a.shortName || a.displayName),
        hasSignedScan: Boolean(row.signedScanPath),
        signedScanFileName: row.signedScanFileName,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    }));

    return {
        data,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        summary,
    };
}

export async function getSptDocumentById(id: string): Promise<SptDocumentDetailDto> {
    const [row, companySettings] = await Promise.all([
        prisma.sptDocument.findUnique({ where: { id }, include: sptDetailInclude }),
        getSptCompanySettings(),
    ]);
    if (!row) throw new SptError("Surat Perintah Tugas tidak ditemukan.", 404);
    return toDetailDto(row, companySettings);
}

async function assertValidMasterEmployees(tx: TxClient, employeeIds: string[], signerEmployeeId?: string | null) {
    const uniqueIds = [...new Set([...employeeIds, ...(signerEmployeeId ? [signerEmployeeId] : [])])];
    if (uniqueIds.length === 0) return;
    const found = await tx.employee.findMany({
        where: { employeeId: { in: uniqueIds } },
        select: { employeeId: true },
    });
    const foundSet = new Set(found.map((e) => e.employeeId));
    for (const empId of uniqueIds) {
        if (!foundSet.has(empId)) {
            throw new SptError(`Data karyawan (${empId}) tidak ditemukan. Pilih ulang karyawan dari daftar.`, 400);
        }
    }
}

function normalizeAndComputeCosts(
    assignees: CreateSptInput["assignees"],
    dailyCosts: CreateSptInput["dailyCosts"],
    includeCostAttachment: boolean
) {
    const validEmpIds = new Set(assignees.map((a) => a.employeeId));
    const subtotalByEmp = new Map<string, number>();
    const normalizedCosts: Array<{
        employeeId: string;
        costDateWib: string;
        incentive: number;
        mealBreakfast: number;
        mealLunch: number;
        mealDinner: number;
        rowTotal: number;
    }> = [];

    if (includeCostAttachment) {
        const seenKey = new Set<string>();
        for (const c of dailyCosts) {
            if (!validEmpIds.has(c.employeeId)) {
                throw new SptError(
                    "Ada baris rincian biaya untuk karyawan yang tidak tercantum di daftar penerima. Muat ulang rincian biaya lalu coba lagi.",
                    400
                );
            }
            const key = `${c.employeeId}::${c.costDateWib}`;
            if (seenKey.has(key)) {
                throw new SptError(
                    `Rincian biaya pada tanggal ${c.costDateWib} tercatat ganda. Hapus salah satu baris lalu simpan ulang.`,
                    400
                );
            }
            seenKey.add(key);

            const rowTotal = c.incentive + c.mealBreakfast + c.mealLunch + c.mealDinner;
            normalizedCosts.push({
                employeeId: c.employeeId,
                costDateWib: c.costDateWib,
                incentive: c.incentive,
                mealBreakfast: c.mealBreakfast,
                mealLunch: c.mealLunch,
                mealDinner: c.mealDinner,
                rowTotal,
            });
            subtotalByEmp.set(c.employeeId, (subtotalByEmp.get(c.employeeId) ?? 0) + rowTotal);
        }
    }

    const grandTotal = normalizedCosts.reduce((acc, item) => acc + item.rowTotal, 0);
    return { normalizedCosts, subtotalByEmp, grandTotal };
}

export async function createSptDocument(
    input: CreateSptInput,
    actor: SptActor
): Promise<SptDocumentDetailDto> {
    const companySettings = await getSptCompanySettings();
    const { normalizedCosts, subtotalByEmp, grandTotal } = normalizeAndComputeCosts(
        input.assignees,
        input.dailyCosts,
        input.includeCostAttachment
    );

    let createdId: string;
    try {
        createdId = await prisma.$transaction(async (tx) => {
            await assertValidMasterEmployees(
                tx,
                input.assignees.map((a) => a.employeeId),
                input.signerEmployeeId
            );

            let sequenceNumber: number | null = null;
            let letterNumber: string | null = null;
            let isManualNumber = Boolean(input.isManualNumber);
            const status: SptStatusValue = input.publishImmediately ? "ISSUED" : "DRAFT";

            if (isManualNumber && input.letterNumber?.trim()) {
                const manual = input.letterNumber.trim();
                const dup = await tx.sptDocument.findUnique({ where: { letterNumber: manual }, select: { id: true } });
                if (dup) {
                    throw new SptError(`Nomor surat "${manual}" sudah pernah digunakan.`, 409, "DUPLICATE_LETTER_NUMBER");
                }
                letterNumber = manual;
            } else if (input.publishImmediately) {
                const allocated = await allocateUniqueLetterNumber(tx, input.companyCode, input.issueDateWib);
                sequenceNumber = allocated.sequenceNumber;
                letterNumber = allocated.letterNumber;
                isManualNumber = false;
            }

            const doc = await tx.sptDocument.create({
                data: {
                    companyCode: input.companyCode,
                    sequenceNumber,
                    letterNumber,
                    isManualNumber,
                    status,
                    issueCity: input.issueCity,
                    issueDateWib: input.issueDateWib,
                    consideringText: input.consideringText,
                    purpose: input.purpose,
                    destination: input.destination,
                    startDateWib: input.startDateWib,
                    endDateWib: input.endDateWib,
                    purposeDisplayText: input.purposeDisplayText?.trim() || null,
                    signerEmployeeId: input.signerEmployeeId?.trim() || null,
                    signerNameFull: input.signerNameFull,
                    signerNameSignature: input.signerNameSignature,
                    signerNip: input.signerNip,
                    signerPosition: input.signerPosition,
                    showParafBox: input.showParafBox,
                    parafRolesJson: JSON.stringify(input.parafRoles),
                    includeCostAttachment: input.includeCostAttachment,
                    attachmentTitle: input.attachmentTitle?.trim() || null,
                    grandTotal,
                    issuedAt: input.publishImmediately ? new Date() : null,
                    notes: input.notes?.trim() || null,
                    createdByUserId: actor.userId,
                },
                select: { id: true },
            });

            const assigneeIdByEmp = new Map<string, string>();
            const assigneeRows = input.assignees.map((a, idx) => {
                const assigneeId = randomUUID();
                assigneeIdByEmp.set(a.employeeId, assigneeId);
                return {
                    id: assigneeId,
                    sptId: doc.id,
                    sortOrder: idx,
                    employeeId: a.employeeId,
                    displayName: a.displayName,
                    shortName: a.shortName,
                    positionName: a.positionName,
                    componentRoleLabel: a.componentRoleLabel,
                    tierId: a.tierId || null,
                    tierNameSnapshot: a.tierNameSnapshot || null,
                    subtotal: subtotalByEmp.get(a.employeeId) ?? 0,
                };
            });

            if (assigneeRows.length > 0) {
                await tx.sptAssignee.createMany({ data: assigneeRows });
            }

            if (normalizedCosts.length > 0) {
                await tx.sptDailyCost.createMany({
                    data: normalizedCosts.map((c) => ({
                        sptId: doc.id,
                        assigneeId: assigneeIdByEmp.get(c.employeeId)!,
                        costDateWib: c.costDateWib,
                        incentive: c.incentive,
                        mealBreakfast: c.mealBreakfast,
                        mealLunch: c.mealLunch,
                        mealDinner: c.mealDinner,
                        rowTotal: c.rowTotal,
                    })),
                });
            }

            return doc.id;
        });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw new SptError(
                "Nomor surat sudah pernah digunakan oleh dokumen lain. Silakan coba lagi.",
                409,
                "DUPLICATE_LETTER_NUMBER"
            );
        }
        throw err;
    }

    const full = await prisma.sptDocument.findUniqueOrThrow({
        where: { id: createdId },
        include: sptDetailInclude,
    });

    await logAction(
        input.publishImmediately ? "ISSUE_SPT_DOCUMENT" : "CREATE_SPT_DRAFT",
        "SPT_DOCUMENT",
        toAuditActor(actor),
        createdId,
        {
            letterNumber: full.letterNumber,
            companyCode: full.companyCode,
            destination: full.destination,
            assigneeCount: full.assignees.length,
            grandTotal: full.grandTotal,
        }
    ).catch(() => undefined);

    return toDetailDto(full, companySettings);
}

export async function updateSptDocument(
    id: string,
    input: UpdateSptInput,
    actor: SptActor
): Promise<SptDocumentDetailDto> {
    const existing = await prisma.sptDocument.findUnique({
        where: { id },
        include: sptDetailInclude,
    });
    if (!existing) throw new SptError("Surat Perintah Tugas tidak ditemukan.", 404);
    if (existing.status === "CANCELLED") {
        throw new SptError("Surat yang sudah dibatalkan bersifat arsip dan tidak dapat diubah.", 409);
    }

    const companySettings = await getSptCompanySettings();

    if (input.action === "CANCEL") {
        const updated = await prisma.sptDocument.update({
            where: { id },
            data: {
                status: "CANCELLED",
                cancelledAt: new Date(),
                cancelReason: input.cancelReason!.trim(),
            },
            include: sptDetailInclude,
        });
        await logAction("CANCEL_SPT_DOCUMENT", "SPT_DOCUMENT", toAuditActor(actor), id, {
            letterNumber: updated.letterNumber,
            cancelReason: updated.cancelReason,
        }).catch(() => undefined);
        return toDetailDto(updated, companySettings);
    }

    const nextCompanyCode: SptCompanyCode =
        input.companyCode ?? (existing.companyCode === "MKI" ? "MKI" : "WIG");
    const nextIssueDateWib = input.issueDateWib ?? existing.issueDateWib;
    const nextStartDateWib = input.startDateWib ?? existing.startDateWib;
    const nextEndDateWib = input.endDateWib ?? existing.endDateWib;
    if (nextStartDateWib > nextEndDateWib) {
        throw new SptError("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.", 400);
    }

    const nextIncludeCost = input.includeCostAttachment ?? existing.includeCostAttachment;
    const nextAssignees = input.assignees ?? existing.assignees.map((a) => ({
        employeeId: a.employeeId,
        displayName: a.displayName,
        shortName: a.shortName,
        positionName: a.positionName,
        componentRoleLabel: a.componentRoleLabel,
        tierId: a.tierId,
        tierNameSnapshot: a.tierNameSnapshot,
    }));
    const nextDailyCosts = input.dailyCosts ?? existing.dailyCosts.map((c) => ({
        employeeId: c.assignee.employeeId,
        costDateWib: c.costDateWib,
        incentive: c.incentive,
        mealBreakfast: c.mealBreakfast,
        mealLunch: c.mealLunch,
        mealDinner: c.mealDinner,
    }));

    const { normalizedCosts, subtotalByEmp, grandTotal } = normalizeAndComputeCosts(
        nextAssignees,
        nextDailyCosts,
        nextIncludeCost
    );

    if (input.action === "ISSUE" && existing.status !== "DRAFT") {
        throw new SptError("Surat ini sudah diterbitkan sebelumnya.", 409, "ALREADY_ISSUED");
    }

    const isIssuingNow = input.action === "ISSUE" && existing.status === "DRAFT";
    const mustHaveLetterNumber = isIssuingNow || existing.status !== "DRAFT";

    try {
        await prisma.$transaction(async (tx) => {
            await assertValidMasterEmployees(
                tx,
                nextAssignees.map((a) => a.employeeId),
                input.signerEmployeeId !== undefined ? input.signerEmployeeId : existing.signerEmployeeId
            );

            let sequenceNumber = existing.sequenceNumber;
            let letterNumber = existing.letterNumber;
            let isManualNumber = existing.isManualNumber;

            if (input.isManualNumber && input.letterNumber !== undefined) {
                const trimmed = input.letterNumber?.trim() || null;
                if (mustHaveLetterNumber && !trimmed) {
                    throw new SptError("Nomor surat wajib diisi untuk surat yang diterbitkan.", 400);
                }
                if (trimmed && trimmed !== existing.letterNumber) {
                    const dup = await tx.sptDocument.findUnique({ where: { letterNumber: trimmed }, select: { id: true } });
                    if (dup && dup.id !== id) {
                        throw new SptError(`Nomor surat "${trimmed}" sudah pernah digunakan.`, 409, "DUPLICATE_LETTER_NUMBER");
                    }
                }
                letterNumber = trimmed;
                isManualNumber = true;
            } else if (input.isManualNumber === false) {
                if (isIssuingNow && !letterNumber) {
                    const allocated = await allocateUniqueLetterNumber(tx, nextCompanyCode, nextIssueDateWib);
                    sequenceNumber = allocated.sequenceNumber;
                    letterNumber = allocated.letterNumber;
                    isManualNumber = false;
                } else if (existing.status === "DRAFT") {
                    letterNumber = null;
                    sequenceNumber = null;
                    isManualNumber = false;
                }
                // Untuk surat yang sudah terbit (ISSUED/COMPLETED), pertahankan nomor dan flag eksisting
            } else if (isIssuingNow && !letterNumber) {
                const allocated = await allocateUniqueLetterNumber(tx, nextCompanyCode, nextIssueDateWib);
                sequenceNumber = allocated.sequenceNumber;
                letterNumber = allocated.letterNumber;
                isManualNumber = false;
            }

            await tx.sptDocument.update({
                where: { id },
                data: {
                    companyCode: nextCompanyCode,
                    sequenceNumber,
                    letterNumber,
                    isManualNumber,
                    status: isIssuingNow ? "ISSUED" : existing.status,
                    issuedAt: isIssuingNow ? new Date() : existing.issuedAt,
                    issueCity: input.issueCity ?? existing.issueCity,
                    issueDateWib: nextIssueDateWib,
                    consideringText: input.consideringText ?? existing.consideringText,
                    purpose: input.purpose ?? existing.purpose,
                    destination: input.destination ?? existing.destination,
                    startDateWib: nextStartDateWib,
                    endDateWib: nextEndDateWib,
                    purposeDisplayText:
                        input.purposeDisplayText !== undefined
                            ? input.purposeDisplayText?.trim() || null
                            : existing.purposeDisplayText,
                    signerEmployeeId:
                        input.signerEmployeeId !== undefined
                            ? input.signerEmployeeId?.trim() || null
                            : existing.signerEmployeeId,
                    signerNameFull: input.signerNameFull ?? existing.signerNameFull,
                    signerNameSignature: input.signerNameSignature ?? existing.signerNameSignature,
                    signerNip: input.signerNip ?? existing.signerNip,
                    signerPosition: input.signerPosition ?? existing.signerPosition,
                    showParafBox: input.showParafBox ?? existing.showParafBox,
                    parafRolesJson:
                        input.parafRoles !== undefined
                            ? JSON.stringify(input.parafRoles)
                            : existing.parafRolesJson,
                    includeCostAttachment: nextIncludeCost,
                    attachmentTitle:
                        input.attachmentTitle !== undefined
                            ? input.attachmentTitle?.trim() || null
                            : existing.attachmentTitle,
                    grandTotal,
                    notes: input.notes !== undefined ? input.notes?.trim() || null : existing.notes,
                },
            });

            if (input.assignees !== undefined || input.dailyCosts !== undefined || input.includeCostAttachment !== undefined) {
                await tx.sptDailyCost.deleteMany({ where: { sptId: id } });
                await tx.sptAssignee.deleteMany({ where: { sptId: id } });

                const assigneeIdByEmp = new Map<string, string>();
                const assigneeRows = nextAssignees.map((a, idx) => {
                    const assigneeId = randomUUID();
                    assigneeIdByEmp.set(a.employeeId, assigneeId);
                    return {
                        id: assigneeId,
                        sptId: id,
                        sortOrder: idx,
                        employeeId: a.employeeId,
                        displayName: a.displayName,
                        shortName: a.shortName,
                        positionName: a.positionName,
                        componentRoleLabel: a.componentRoleLabel,
                        tierId: a.tierId || null,
                        tierNameSnapshot: a.tierNameSnapshot || null,
                        subtotal: subtotalByEmp.get(a.employeeId) ?? 0,
                    };
                });

                if (assigneeRows.length > 0) {
                    await tx.sptAssignee.createMany({ data: assigneeRows });
                }

                if (normalizedCosts.length > 0) {
                    await tx.sptDailyCost.createMany({
                        data: normalizedCosts.map((c) => ({
                            sptId: id,
                            assigneeId: assigneeIdByEmp.get(c.employeeId)!,
                            costDateWib: c.costDateWib,
                            incentive: c.incentive,
                            mealBreakfast: c.mealBreakfast,
                            mealLunch: c.mealLunch,
                            mealDinner: c.mealDinner,
                            rowTotal: c.rowTotal,
                        })),
                    });
                }
            }
        });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw new SptError(
                "Nomor surat sudah pernah digunakan oleh dokumen lain.",
                409,
                "DUPLICATE_LETTER_NUMBER"
            );
        }
        throw err;
    }

    const refreshed = await prisma.sptDocument.findUniqueOrThrow({
        where: { id },
        include: sptDetailInclude,
    });

    await logAction(
        isIssuingNow ? "ISSUE_SPT_DOCUMENT" : "UPDATE_SPT_DOCUMENT",
        "SPT_DOCUMENT",
        toAuditActor(actor),
        id,
        {
            letterNumber: refreshed.letterNumber,
            status: refreshed.status,
            grandTotal: refreshed.grandTotal,
        }
    ).catch(() => undefined);

    return toDetailDto(refreshed, companySettings);
}

export async function deleteSptDraft(id: string, actor: SptActor): Promise<void> {
    const existing = await prisma.sptDocument.findUnique({
        where: { id },
        select: { id: true, status: true, letterNumber: true, signedScanPath: true },
    });
    if (!existing) throw new SptError("Surat Perintah Tugas tidak ditemukan.", 404);
    if (existing.status !== "DRAFT") {
        throw new SptError(
            "Hanya surat berstatus Draf yang bisa dihapus. Untuk surat yang sudah terbit, gunakan tombol Batalkan agar urutan nomor tetap tercatat.",
            409
        );
    }

    await prisma.sptDocument.delete({ where: { id } });
    if (existing.signedScanPath) {
        await deleteSptScanFile(existing.signedScanPath);
    }

    await logAction("DELETE_SPT_DRAFT", "SPT_DOCUMENT", toAuditActor(actor), id, {
        letterNumber: existing.letterNumber,
    }).catch(() => undefined);
}

export async function duplicateSptDocument(id: string, actor: SptActor): Promise<SptDocumentDetailDto> {
    const source = await prisma.sptDocument.findUnique({
        where: { id },
        include: sptDetailInclude,
    });
    if (!source) throw new SptError("Surat Perintah Tugas sumber tidak ditemukan.", 404);

    const todayWib = toWIBDateString(new Date());
    const companyCode: SptCompanyCode = source.companyCode === "MKI" ? "MKI" : "WIG";

    return createSptDocument(
        {
            companyCode,
            letterNumber: null,
            isManualNumber: false,
            issueCity: source.issueCity,
            issueDateWib: todayWib,
            consideringText: source.consideringText,
            purpose: source.purpose,
            destination: source.destination,
            startDateWib: source.startDateWib,
            endDateWib: source.endDateWib,
            purposeDisplayText: null,
            signerEmployeeId: source.signerEmployeeId,
            signerNameFull: source.signerNameFull,
            signerNameSignature: source.signerNameSignature,
            signerNip: source.signerNip,
            signerPosition: source.signerPosition,
            showParafBox: source.showParafBox,
            parafRoles: parseParafRoles(source.parafRolesJson),
            includeCostAttachment: source.includeCostAttachment,
            attachmentTitle: source.attachmentTitle,
            notes: source.notes,
            publishImmediately: false,
            assignees: source.assignees.map((a) => ({
                employeeId: a.employeeId,
                displayName: a.displayName,
                shortName: a.shortName,
                positionName: a.positionName,
                componentRoleLabel: a.componentRoleLabel,
                tierId: a.tierId,
                tierNameSnapshot: a.tierNameSnapshot,
            })),
            dailyCosts: source.dailyCosts.map((c) => ({
                employeeId: c.assignee.employeeId,
                costDateWib: c.costDateWib,
                incentive: c.incentive,
                mealBreakfast: c.mealBreakfast,
                mealLunch: c.mealLunch,
                mealDinner: c.mealDinner,
            })),
        },
        actor
    );
}

export async function uploadSptSignedScan(
    id: string,
    fileBuffer: Buffer,
    originalFileName: string,
    claimedMime: string,
    actor: SptActor
): Promise<SptDocumentDetailDto> {
    const existing = await prisma.sptDocument.findUnique({
        where: { id },
        select: { id: true, status: true, letterNumber: true, signedScanPath: true },
    });
    if (!existing) throw new SptError("Surat Perintah Tugas tidak ditemukan.", 404);
    if (existing.status === "DRAFT") {
        throw new SptError("Terbitkan surat terlebih dahulu sebelum mengunggah scan bertanda tangan.", 409);
    }
    if (existing.status === "CANCELLED") {
        throw new SptError("Surat yang sudah dibatalkan tidak bisa diunggah berkas scan.", 409);
    }

    const saved = await saveSptScanFile(id, fileBuffer, claimedMime);
    const safeFileName = originalFileName.replace(/[^\w.\-\s()]/g, "_").slice(0, 200) || `scan${saved.extension}`;
    const companySettings = await getSptCompanySettings();

    try {
        const updated = await prisma.sptDocument.update({
            where: { id },
            data: {
                signedScanPath: saved.relativePath,
                signedScanFileName: safeFileName,
                signedScanMimeType: saved.mimeType,
                signedScanUploadedAt: new Date(),
                status: "COMPLETED",
                completedAt: new Date(),
            },
            include: sptDetailInclude,
        });
        if (existing.signedScanPath && existing.signedScanPath !== saved.relativePath) {
            await deleteSptScanFile(existing.signedScanPath);
        }
        await logAction("UPLOAD_SPT_SIGNED_SCAN", "SPT_DOCUMENT", toAuditActor(actor), id, {
            letterNumber: updated.letterNumber,
            fileName: safeFileName,
        }).catch(() => undefined);
        return toDetailDto(updated, companySettings);
    } catch (error) {
        await deleteSptScanFile(saved.relativePath);
        throw error;
    }
}

export async function removeSptSignedScan(id: string, actor: SptActor): Promise<SptDocumentDetailDto> {
    const existing = await prisma.sptDocument.findUnique({
        where: { id },
        select: { id: true, status: true, letterNumber: true, signedScanPath: true },
    });
    if (!existing) throw new SptError("Surat Perintah Tugas tidak ditemukan.", 404);
    if (!existing.signedScanPath) {
        throw new SptError("Belum ada berkas scan yang tersimpan pada surat ini.", 404);
    }

    const companySettings = await getSptCompanySettings();
    const updated = await prisma.sptDocument.update({
        where: { id },
        data: {
            signedScanPath: null,
            signedScanFileName: null,
            signedScanMimeType: null,
            signedScanUploadedAt: null,
            status: existing.status === "COMPLETED" ? "ISSUED" : existing.status,
            completedAt: existing.status === "COMPLETED" ? null : undefined,
        },
        include: sptDetailInclude,
    });
    await deleteSptScanFile(existing.signedScanPath);

    await logAction("REMOVE_SPT_SIGNED_SCAN", "SPT_DOCUMENT", toAuditActor(actor), id, {
        letterNumber: updated.letterNumber,
    }).catch(() => undefined);

    return toDetailDto(updated, companySettings);
}

export async function getSptSignedScanBinary(id: string): Promise<{
    bytes: Buffer;
    mimeType: string;
    fileName: string;
}> {
    const doc = await prisma.sptDocument.findUnique({
        where: { id },
        select: { signedScanPath: true, signedScanMimeType: true, signedScanFileName: true },
    });
    if (!doc || !doc.signedScanPath) {
        throw new SptError("Berkas scan tanda tangan basah tidak ditemukan.", 404);
    }
    const bytes = await readSptScanFile(doc.signedScanPath);
    return {
        bytes,
        mimeType: doc.signedScanMimeType || "application/octet-stream",
        fileName: doc.signedScanFileName || "scan-spt.pdf",
    };
}
