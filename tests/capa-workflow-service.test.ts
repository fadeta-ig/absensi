import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SessionPayload } from "@/lib/auth";

const mockPrisma = vi.hoisted(() => ({
    employee: { findMany: vi.fn(), findUnique: vi.fn() },
    capaSequence: { update: vi.fn() },
    capaDocument: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
    },
    capaItem: {
        update: vi.fn(),
        updateMany: vi.fn(),
        deleteMany: vi.fn(),
        count: vi.fn(),
    },
    capaHistory: { create: vi.fn() },
    capaReminderLog: { create: vi.fn() },
    meetingTask: {
        create: vi.fn(),
        update: vi.fn(),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
    },
    meetingTaskAssignee: {
        findUnique: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn(),
    },
    meetingTaskSubmission: {
        count: vi.fn(),
        create: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    meetingTaskRevision: {
        count: vi.fn(),
        create: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    appSetting: { findUnique: vi.fn(), upsert: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
}));

const sendPushMock = vi.fn().mockResolvedValue(undefined);
const collectUsersMock = vi.fn().mockResolvedValue(["u-target"]);
const saveSigMock = vi.fn().mockResolvedValue("capa-1/quality-head-test.png");
const readSigMock = vi.fn().mockResolvedValue("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==");
const getHolidaysMock = vi.fn().mockResolvedValue({ data: [], source: "vendored" });

let qaOfficerSet = new Set<string>(["EMP-QA"]);
let qualityHeadSet = new Set<string>(["EMP-QH"]);

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/services/holidayService", () => ({ getGlobalHolidays: (...args: unknown[]) => getHolidaysMock(...args) }));
vi.mock("@/lib/services/appointmentNotify", () => ({
    sendAppointmentPush: (...args: unknown[]) => sendPushMock(...args),
    collectUserIdsForEmployees: (...args: unknown[]) => collectUsersMock(...args),
    collectMeetingTaskUserIds: vi.fn().mockResolvedValue(["u-pic"]),
}));
vi.mock("@/lib/services/appSettingsService", () => ({
    isMeetingTopViewer: vi.fn().mockResolvedValue(false),
    getUploadLimit: vi.fn().mockResolvedValue(5),
}));
vi.mock("@/lib/services/capa/settings", () => ({
    isCapaQaOfficer: vi.fn(async (s: SessionPayload) => Boolean(s.employeeId && qaOfficerSet.has(s.employeeId))),
    isCapaQualityHead: vi.fn(async (s: SessionPayload) => Boolean(s.employeeId && qualityHeadSet.has(s.employeeId))),
    isCapaSettingsAdmin: vi.fn((s: SessionPayload) => s.username === "WIG001" || s.username === "WIG002"),
    getCapaQaOfficerIds: vi.fn(async () => [...qaOfficerSet]),
    getCapaQualityHeadIds: vi.fn(async () => [...qualityHeadSet]),
}));
vi.mock("@/lib/services/capa/signatures", () => ({
    saveCapaQualitySignature: (...args: unknown[]) => saveSigMock(...args),
    readCapaQualitySignatureAsDataUrl: (...args: unknown[]) => readSigMock(...args),
    resolveCapaSignaturePath: vi.fn().mockReturnValue(null),
}));

function makeSession(employeeId: string, username = employeeId): SessionPayload {
    return {
        userId: `user-${employeeId}`,
        username,
        employeeId,
        employeeRecordId: `rec-${employeeId}`,
        name: `Nama ${employeeId}`,
        email: `${employeeId.toLowerCase()}@example.test`,
        departmentId: "dept-1",
        divisionId: "div-1",
        role: "employee",
        roles: ["EMPLOYEE_USER"],
        permissions: ["employee.self"],
        primaryRole: "EMPLOYEE_USER",
        sessionVersion: 1,
        hasSubordinates: false,
    };
}

function makeActor(employeeId: string) {
    return { userId: `user-${employeeId}`, username: employeeId, name: `Nama ${employeeId}` };
}

function baseDocRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "capa-1",
        kind: "INTERNAL",
        companyCode: "MKI",
        docDepartmentCode: "QA",
        docCategoryCode: "R",
        sequenceNumber: BigInt(1),
        capaCode: "MKI/QA/R/20261215/00001",
        formDocNumber: "MKI/QA/R/011",
        formRevision: "00",
        formEffectiveDate: "02/01/25",
        purpose: "Audit Internal CPKB",
        auditDate: new Date("2026-12-15T00:00:00.000Z"),
        auditDateWib: "2026-12-15",
        status: "PENDING_QA_RELEASE",
        makerEmployeeId: "EMP-AUDITOR",
        auditorEmployeeId: "EMP-AUDITOR",
        auditeeEmployeeId: "EMP-AUDITEE",
        knownByEmployeeId: null,
        maker: { employeeId: "EMP-AUDITOR", name: "Dinda", departmentRel: { name: "QA" }, positionRel: { name: "Auditor" } },
        auditor: { employeeId: "EMP-AUDITOR", name: "Dinda", departmentRel: { name: "QA" }, positionRel: { name: "Auditor" } },
        auditee: { employeeId: "EMP-AUDITEE", name: "Feri", departmentRel: { name: "Export" }, positionRel: { name: "Staff" } },
        knownBy: null,
        qaReleasedByEmployeeId: null,
        qaReleasedByName: null,
        qaReleasedAt: null,
        qaReleaseNote: null,
        releasedDateWib: null,
        dueDateWib: null,
        dueAt: null,
        qaReturnNote: null,
        matrixSubmittedAt: null,
        matrixReviewedAt: null,
        matrixReviewNote: null,
        auditorCompletedAt: null,
        finalVerifiedByEmployeeId: null,
        finalVerifiedByName: null,
        finalVerifiedAt: null,
        finalVerifyNote: null,
        finalSignaturePath: null,
        reissuedFromId: null,
        reissuedFrom: null,
        reissuedChild: null,
        reissueCount: 0,
        reissueReason: null,
        closedAt: null,
        cancelReason: null,
        createdAt: new Date("2026-12-15T02:00:00.000Z"),
        updatedAt: new Date("2026-12-15T02:00:00.000Z"),
        items: [
            {
                id: "item-1",
                capaId: "capa-1",
                itemNo: 1,
                finding: "SOP Export belum diperbarui",
                category: "MINOR",
                requirement: "CPKB Bab 7",
                rootCauseAnalysis: null,
                correctiveAction: null,
                preventiveAction: null,
                picEmployeeId: null,
                pic: null,
                dueDateWib: null,
                dueAt: null,
                status: "PENDING_MATRIX",
                meetingTaskId: null,
                meetingTask: null,
                completedAt: null,
                verifiedByEmployeeId: null,
            },
        ],
        histories: [],
        ...overrides,
    };
}

describe("CAPA Internal 4-Stage Workflow Service", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        qaOfficerSet = new Set(["EMP-QA"]);
        qualityHeadSet = new Set(["EMP-QH"]);
        mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma));
        mockPrisma.$executeRaw.mockResolvedValue(1);
        mockPrisma.$queryRaw.mockResolvedValue([]);
        mockPrisma.auditLog.create.mockResolvedValue({});
        mockPrisma.employee.findMany.mockResolvedValue([
            { employeeId: "EMP-AUDITOR", isActive: true, userAccount: { isActive: true } },
            { employeeId: "EMP-AUDITEE", isActive: true, userAccount: { isActive: true } },
            { employeeId: "EMP-PIC", isActive: true, userAccount: { isActive: true } },
        ]);
    });

    it("Stage 1 -> 2: allocateGlobalCapaSequence menggunakan BIGINT tanpa reset dan serialization DTO mengonversi ke string", async () => {
        mockPrisma.capaSequence.update.mockResolvedValue({ lastValue: BigInt("100005") });
        const { allocateGlobalCapaSequence, createCapaInternal } = await import("@/lib/services/capa/service");

        const seq = await allocateGlobalCapaSequence(mockPrisma as never);
        expect(seq).toBe(BigInt("100005"));
        expect(mockPrisma.$executeRaw).toHaveBeenCalled();
        expect(mockPrisma.$queryRaw).toHaveBeenCalled();

        // Non-QA ditolak bila mencoba langsung rilis saat create
        await expect(
            createCapaInternal(
                makeSession("EMP-AUDITOR"),
                {
                    purpose: "Audit Export",
                    auditDateWib: "2026-12-15",
                    auditorEmployeeId: "EMP-AUDITOR",
                    auditeeEmployeeId: "EMP-AUDITEE",
                    releaseImmediately: true,
                    items: [{ finding: "Temuan SOP Export", category: "MINOR", requirement: "CPKB 7.1" }],
                },
                makeActor("EMP-AUDITOR")
            )
        ).rejects.toMatchObject({ statusCode: 403 });

        mockPrisma.capaDocument.create.mockResolvedValue({ id: "capa-1" });
        mockPrisma.capaDocument.findUnique.mockResolvedValue(
            baseDocRow({ sequenceNumber: null, capaCode: null })
        );
        const created = await createCapaInternal(
            makeSession("EMP-AUDITOR"),
            {
                purpose: "Audit Export",
                auditDateWib: "2026-12-15",
                auditorEmployeeId: "EMP-AUDITOR",
                auditeeEmployeeId: "EMP-AUDITEE",
                items: [{ finding: "Temuan SOP Export", category: "MINOR", requirement: "CPKB 7.1" }],
            },
            makeActor("EMP-AUDITOR")
        );
        expect(created.status).toBe("PENDING_QA_RELEASE");
        expect(created.sequenceNumber).toBeNull();
    });

    it("Validasi perusahaan hanya mengizinkan MKI dan WIG (menolak WITS) serta menerbitkan kode WIG/QA/R/... bila WIG dipilih", async () => {
        const { capaCompanyCodeSchema, createCapaInternalSchema } = await import("@/lib/validations/capaSchemas");
        expect(capaCompanyCodeSchema.safeParse("MKI").success).toBe(true);
        expect(capaCompanyCodeSchema.safeParse("WIG").success).toBe(true);
        expect(capaCompanyCodeSchema.safeParse("WITS").success).toBe(false);
        expect(
            createCapaInternalSchema.safeParse({
                purpose: "Audit WIG",
                auditDateWib: "2026-12-15",
                auditorEmployeeId: "EMP-AUDITOR",
                auditeeEmployeeId: "EMP-AUDITEE",
                items: [{ finding: "Temuan gudang", category: "MINOR", requirement: "CPKB Bab 7" }],
            }).success
        ).toBe(false);

        const { createCapaInternal } = await import("@/lib/services/capa/service");
        mockPrisma.capaSequence.update.mockResolvedValue({ lastValue: BigInt(7) });
        mockPrisma.capaDocument.create.mockResolvedValue({ id: "capa-wig" });
        mockPrisma.capaDocument.findUnique.mockResolvedValue(
            baseDocRow({
                id: "capa-wig",
                companyCode: "WIG",
                sequenceNumber: BigInt(7),
                capaCode: "WIG/QA/R/20261215/00007",
                formDocNumber: "WIG/QA/R/011",
                status: "AWAITING_MATRIX",
                releasedDateWib: "2026-12-15",
                dueDateWib: "2027-01-22",
            })
        );

        qaOfficerSet = new Set(["EMP-QA", "EMP-AUDITOR"]);
        const createdWig = await createCapaInternal(
            makeSession("EMP-AUDITOR"),
            {
                companyCode: "WIG",
                purpose: "Audit Internal Gudang WIG",
                auditDateWib: "2026-12-15",
                auditorEmployeeId: "EMP-AUDITOR",
                auditeeEmployeeId: "EMP-AUDITEE",
                releaseImmediately: true,
                items: [{ finding: "Suhu ruang penyimpanan belum dicatat rutin", category: "MINOR", requirement: "CPKB Bab 6" }],
            },
            makeActor("EMP-AUDITOR")
        );

        expect(mockPrisma.capaDocument.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    companyCode: "WIG",
                    formDocNumber: "WIG/QA/R/011",
                    capaCode: expect.stringMatching(/^WIG\/QA\/R\/\d{8}\/00007$/),
                }),
            })
        );
        expect(createdWig.companyCode).toBe("WIG");
        expect(createdWig.capaCode).toBe("WIG/QA/R/20261215/00007");
    });

    it("Stage 2 -> 3a -> 3b: QA rilis nomor, Auditee isi matriks (PIC != Auditor, due <= 30 HK), Auditor terbitkan tugas OPEN", async () => {
        // Stage 2: QA Release
        mockPrisma.capaDocument.findUnique
            .mockResolvedValueOnce(baseDocRow({ sequenceNumber: null, capaCode: null, status: "PENDING_QA_RELEASE" }))
            .mockResolvedValueOnce({ status: "PENDING_QA_RELEASE" })
            .mockResolvedValueOnce(baseDocRow({ status: "AWAITING_MATRIX", releasedDateWib: "2026-12-15", dueDateWib: "2027-01-21" }));
        mockPrisma.capaSequence.update.mockResolvedValue({ lastValue: BigInt(1) });
        mockPrisma.capaDocument.update.mockResolvedValue({});
        mockPrisma.capaHistory.create.mockResolvedValue({});

        const { qaReviewCapaRequest, submitCapaMatrix, auditorReviewCapaMatrix } = await import("@/lib/services/capa/service");
        const released = await qaReviewCapaRequest(
            makeSession("EMP-QA"),
            "capa-1",
            { decision: "RELEASE", note: "Sesuai CPKB" },
            makeActor("EMP-QA")
        );
        expect(released.status).toBe("AWAITING_MATRIX");
        expect(released.sequenceNumber).toBe("1");

        // Stage 3a validation guards: PIC == Auditor ditolak
        mockPrisma.capaDocument.findUnique.mockResolvedValue(
            baseDocRow({ status: "AWAITING_MATRIX", releasedDateWib: "2026-12-15", dueDateWib: "2027-01-21" })
        );
        await expect(
            submitCapaMatrix(
                makeSession("EMP-AUDITEE"),
                "capa-1",
                {
                    items: [
                        {
                            itemId: "item-1",
                            rootCauseAnalysis: "Belum audiensi",
                            correctiveAction: "Revisi SOP",
                            preventiveAction: "Aktivasi e-SKA",
                            picEmployeeId: "EMP-AUDITOR",
                            dueDateWib: "2027-01-10",
                        },
                    ],
                },
                makeActor("EMP-AUDITEE")
            )
        ).rejects.toMatchObject({ statusCode: 422 });

        // dueDateWib > doc.dueDateWib ditolak
        await expect(
            submitCapaMatrix(
                makeSession("EMP-AUDITEE"),
                "capa-1",
                {
                    items: [
                        {
                            itemId: "item-1",
                            rootCauseAnalysis: "Belum audiensi",
                            correctiveAction: "Revisi SOP",
                            preventiveAction: "Aktivasi e-SKA",
                            picEmployeeId: "EMP-PIC",
                            dueDateWib: "2027-02-01",
                        },
                    ],
                },
                makeActor("EMP-AUDITEE")
            )
        ).rejects.toMatchObject({ statusCode: 422 });

        // Stage 3a->3b Approve spawns MeetingTask OPEN
        mockPrisma.capaDocument.findUnique
            .mockResolvedValueOnce(
                baseDocRow({
                    status: "MATRIX_UNDER_REVIEW",
                    releasedDateWib: "2026-12-15",
                    dueDateWib: "2027-01-21",
                    items: [
                        {
                            ...baseDocRow().items[0],
                            rootCauseAnalysis: "Belum audiensi",
                            correctiveAction: "Revisi SOP",
                            preventiveAction: "Aktivasi e-SKA",
                            picEmployeeId: "EMP-PIC",
                            dueDateWib: "2027-01-10",
                            dueAt: new Date("2027-01-10T16:59:59.000Z"),
                            status: "MATRIX_SUBMITTED",
                        },
                    ],
                })
            )
            .mockResolvedValueOnce({ status: "MATRIX_UNDER_REVIEW" })
            .mockResolvedValueOnce(baseDocRow({ status: "IN_PROGRESS" }));
        mockPrisma.meetingTask.create.mockResolvedValue({ id: "mt-1" });
        mockPrisma.capaItem.update.mockResolvedValue({});

        const inProgress = await auditorReviewCapaMatrix(
            makeSession("EMP-AUDITOR"),
            "capa-1",
            { decision: "APPROVE" },
            makeActor("EMP-AUDITOR")
        );
        expect(inProgress.status).toBe("IN_PROGRESS");
        expect(mockPrisma.meetingTask.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    appointmentId: null,
                    sourceType: "CAPA_INTERNAL",
                    sourceId: "capa-1",
                    assignerEmployeeId: "EMP-AUDITOR",
                    assignees: { create: [{ employeeId: "EMP-PIC", status: "OPEN" }] },
                }),
            })
        );
    });

    it("Stage 3b via meetingTaskService: submit CAPA_INTERNAL mengizinkan 0 lampiran dengan catatan >= 5 karakter & TERIMA memajukan ke AWAITING_QA_FINAL", async () => {
        const { submitTaskWork, verifyTaskSubmission } = await import("@/lib/services/meetingTaskService");

        mockPrisma.meetingTask.findUnique
            .mockResolvedValueOnce({
                id: "mt-1",
                isCancelled: false,
                assignerEmployeeId: "EMP-AUDITOR",
                appointmentId: null,
                sourceType: "CAPA_INTERNAL",
                sourceId: "capa-1",
            })
            .mockResolvedValueOnce({
                id: "mt-1",
                appointmentId: null,
                sourceType: "CAPA_INTERNAL",
                sourceId: "capa-1",
                title: "CAPA MKI/QA/R/20261215/00001: Temuan #1",
                detail: null,
                isCancelled: false,
                cancelReason: null,
                createdAt: new Date(),
                assigner: { employeeId: "EMP-AUDITOR", name: "Dinda" },
                createdBy: null,
                appointment: null,
                assignees: [{ employeeId: "EMP-PIC", status: "ON_PROGRESS", completedAt: null, deadlineTicketsUsed: 1, acceptanceRespondedAt: null, rejectionReason: null, employee: { employeeId: "EMP-PIC", name: "PIC" } }],
                deadlineHistory: [{ sequence: 1, deadlineDate: new Date("2027-01-10T16:59:59.000Z") }],
                submissions: [],
            });
        mockPrisma.meetingTask.findUniqueOrThrow.mockResolvedValue({
            id: "mt-1",
            appointmentId: null,
            sourceType: "CAPA_INTERNAL",
            sourceId: "capa-1",
            title: "CAPA MKI/QA/R/20261215/00001: Temuan #1",
            detail: null,
            isCancelled: false,
            cancelReason: null,
            createdAt: new Date(),
            assigner: { employeeId: "EMP-AUDITOR", name: "Dinda" },
            createdBy: null,
            appointment: null,
            assignees: [{ employeeId: "EMP-PIC", status: "ON_PROGRESS", completedAt: null, deadlineTicketsUsed: 1, acceptanceRespondedAt: null, rejectionReason: null, employee: { employeeId: "EMP-PIC", name: "PIC" } }],
            deadlineHistory: [{ sequence: 1, deadlineDate: new Date("2027-01-10T16:59:59.000Z") }],
            submissions: [],
        });
        mockPrisma.meetingTaskAssignee.findUnique.mockResolvedValue({ id: "mta-1", status: "OPEN" });
        mockPrisma.meetingTaskSubmission.count.mockResolvedValue(0);
        mockPrisma.meetingTaskSubmission.create.mockResolvedValue({ id: "sub-1", attemptNo: 1, attachments: [] });
        mockPrisma.meetingTaskRevision.count.mockResolvedValue(1);
        mockPrisma.capaItem.updateMany.mockResolvedValue({ count: 1 });

        // Note < 5 ditolak meski 0 file
        await expect(
            submitTaskWork(makeSession("EMP-PIC"), "mt-1", { note: "oke", files: [] }, makeActor("EMP-PIC"))
        ).rejects.toMatchObject({ statusCode: 400 });

        // Note >= 5 dan 0 file DITERIMA untuk CAPA_INTERNAL
        const submitted = await submitTaskWork(
            makeSession("EMP-PIC"),
            "mt-1",
            { note: "SOP Export sudah direvisi & disosialisasikan.", files: [] },
            makeActor("EMP-PIC")
        );
        expect(submitted.id).toBe("mt-1");
        expect(mockPrisma.capaItem.updateMany).toHaveBeenCalledWith({
            where: { meetingTaskId: "mt-1" },
            data: { status: "SUBMITTED" },
        });

        // Verifikasi TERIMA oleh Auditor -> semua temuan selesai -> CapaDocument maju ke AWAITING_QA_FINAL
        mockPrisma.meetingTaskSubmission.findUnique.mockResolvedValue({
            id: "sub-1",
            taskId: "mt-1",
            employeeId: "EMP-PIC",
            attemptNo: 1,
            verdict: "PENDING",
            task: {
                id: "mt-1",
                isCancelled: false,
                assignerEmployeeId: "EMP-AUDITOR",
                appointmentId: null,
                sourceType: "CAPA_INTERNAL",
                sourceId: "capa-1",
            },
        });
        mockPrisma.capaItem.count.mockResolvedValue(0);
        mockPrisma.capaDocument.updateMany.mockResolvedValue({ count: 1 });
        mockPrisma.capaHistory.create.mockResolvedValue({});

        await verifyTaskSubmission(
            makeSession("EMP-AUDITOR"),
            "sub-1",
            { decision: "TERIMA", note: "Bukti memadai" },
            makeActor("EMP-AUDITOR")
        );
        expect(mockPrisma.capaDocument.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "capa-1", status: "IN_PROGRESS" },
                data: expect.objectContaining({ status: "AWAITING_QA_FINAL" }),
            })
        );
    });

    it("Stage 4 & Overdue CAPA Ulang: pemisahan QA Officer vs Kepala Bagian Quality serta pembatalan task lama saat reissue", async () => {
        const { qualityHeadFinalVerify, reissueOverdueCapa } = await import("@/lib/services/capa/service");

        // Tim QA/APJ biasa yang BUKAN Kepala Bagian Quality tidak bisa memverifikasi akhir
        await expect(
            qualityHeadFinalVerify(
                makeSession("EMP-QA"),
                "capa-1",
                { decision: "APPROVE", signatureDataUrl: "data:image/png;base64,AAA" },
                makeActor("EMP-QA")
            )
        ).rejects.toMatchObject({ statusCode: 403 });

        // Kepala Bagian Quality sah menutup dokumen
        mockPrisma.capaDocument.findUnique
            .mockResolvedValueOnce(baseDocRow({ status: "AWAITING_QA_FINAL" }))
            .mockResolvedValueOnce({ status: "AWAITING_QA_FINAL" })
            .mockResolvedValueOnce(baseDocRow({ status: "CLOSED", finalSignaturePath: "capa-1/quality-head-test.png" }));
        const closed = await qualityHeadFinalVerify(
            makeSession("EMP-QH"),
            "capa-1",
            { decision: "APPROVE", signatureDataUrl: "data:image/png;base64,AAA", note: "Disahkan" },
            makeActor("EMP-QH")
        );
        expect(closed.status).toBe("CLOSED");
        expect(saveSigMock).toHaveBeenCalled();

        // CAPA Ulang ditolak jika belum overdue
        mockPrisma.capaDocument.findUnique.mockResolvedValueOnce(
            baseDocRow({ status: "IN_PROGRESS", dueDateWib: "2099-12-31" })
        );
        await expect(
            reissueOverdueCapa(makeSession("EMP-QA"), "capa-1", { reason: "Terlambat" }, makeActor("EMP-QA"))
        ).rejects.toMatchObject({ statusCode: 422 });

        // CAPA Ulang sah saat melewati dueDateWib: alokasi sequence baru & batalkan MeetingTask lama
        mockPrisma.capaDocument.findUnique
            .mockResolvedValueOnce(
                baseDocRow({
                    status: "IN_PROGRESS",
                    dueDateWib: "2020-01-10",
                    items: [{ ...baseDocRow().items[0], status: "IN_PROGRESS", meetingTaskId: "mt-old" }],
                })
            )
            .mockResolvedValueOnce({ status: "IN_PROGRESS" })
            .mockResolvedValueOnce(
                baseDocRow({
                    id: "capa-2",
                    sequenceNumber: BigInt(2),
                    capaCode: "MKI/QA/R/20261215/00002",
                    status: "AWAITING_MATRIX",
                    reissueCount: 1,
                })
            );
        mockPrisma.capaSequence.update.mockResolvedValue({ lastValue: BigInt(2) });
        mockPrisma.capaDocument.create.mockResolvedValue({ id: "capa-2" });

        const reissued = await reissueOverdueCapa(
            makeSession("EMP-QA"),
            "capa-1",
            { reason: "Melewati 30 HK tanpa penyelesaian" },
            makeActor("EMP-QA")
        );
        expect(reissued.reissueCount).toBe(1);
        expect(mockPrisma.meetingTask.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "mt-old" },
                data: expect.objectContaining({ isCancelled: true }),
            })
        );
    });

    it("getCapaCapabilities menghitung counts.myAction secara akurat sesuai peran dokumen", async () => {
        const { getCapaCapabilities } = await import("@/lib/services/capa/service");
        const sampleDocs = [
            {
                status: "PENDING_QA_RELEASE",
                dueDateWib: null,
                makerEmployeeId: "EMP-AUDITOR",
                auditorEmployeeId: "EMP-AUDITOR",
                auditeeEmployeeId: "EMP-AUDITEE",
                items: [],
            },
            {
                status: "AWAITING_MATRIX",
                dueDateWib: "2099-12-31",
                makerEmployeeId: "EMP-AUDITOR",
                auditorEmployeeId: "EMP-AUDITOR",
                auditeeEmployeeId: "EMP-AUDITEE",
                items: [],
            },
            {
                status: "IN_PROGRESS",
                dueDateWib: "2099-12-31",
                makerEmployeeId: "EMP-AUDITOR",
                auditorEmployeeId: "EMP-AUDITOR",
                auditeeEmployeeId: "EMP-AUDITEE",
                items: [{ picEmployeeId: "EMP-PIC", status: "IN_PROGRESS" }],
            },
        ];

        mockPrisma.capaDocument.findMany.mockResolvedValueOnce(sampleDocs);
        const qaCap = await getCapaCapabilities(makeSession("EMP-QA"));
        expect(qaCap.counts.pendingQaRelease).toBe(1);
        expect(qaCap.counts.myAction).toBe(1);

        mockPrisma.capaDocument.findMany.mockResolvedValueOnce([sampleDocs[1], sampleDocs[2]]);
        const auditeeCap = await getCapaCapabilities(makeSession("EMP-AUDITEE"));
        expect(auditeeCap.counts.myAction).toBe(1);

        mockPrisma.capaDocument.findMany.mockResolvedValueOnce([]);
        const otherCap = await getCapaCapabilities(makeSession("EMP-OTHER"));
        expect(otherCap.counts.myAction).toBe(0);
    });
});
