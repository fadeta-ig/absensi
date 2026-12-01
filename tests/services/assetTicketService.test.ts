import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionPayload } from "@/lib/auth";
import {
    employeeCreateTicketSchema,
    gaCreateInternalTicketSchema,
    gaDelegateTicketSchema,
    gaExtendTicketDeadlineSchema,
} from "@/lib/services/assetTickets/schemas";
import { getTicketTypeMeta } from "@/features/ga/lib/assetLabels";
import { getDelegationTaskStatusLabel, getWibDeadlinePresets } from "@/features/ga/lib/assetTicketTypes";

const mockTx = {
    assetTicket: {
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
    },
    meetingTask: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
    meetingTaskAssignee: {
        update: vi.fn(),
        updateMany: vi.fn(),
    },
    meetingTaskRevision: {
        count: vi.fn(),
        create: vi.fn(),
    },
    meetingTaskSubmission: {
        count: vi.fn(),
        create: vi.fn(),
    },
    $queryRaw: vi.fn(),
};

const mockPrisma = {
    employee: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
    },
    asset: {
        findUnique: vi.fn(),
    },
    simCard: {
        findUnique: vi.fn(),
    },
    assetTicket: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
    },
    meetingTask: {
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
    },
    meetingTaskAssignee: {
        findFirst: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
    },
    auditLog: {
        create: vi.fn().mockResolvedValue({ id: "audit-1" }),
    },
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
};

vi.mock("@/lib/prisma", () => ({
    prisma: mockPrisma,
}));

vi.mock("@/lib/services/auditService", () => ({
    actorFromSession: () => ({ type: "USER", identifier: "WIG002" }),
    logAction: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/services/appSettingsService", () => ({
    getUploadLimit: vi.fn().mockResolvedValue(5),
    DEFAULT_UPLOAD_LIMITS_MB: { "upload.taskSubmission.maxMb": 5 },
}));

vi.mock("@/lib/services/appointmentService", () => ({
    isWig002: (s: SessionPayload) => s.username === "WIG002",
    isMeetingMonitor: vi.fn().mockResolvedValue(false),
    isMeetingReceptionist: vi.fn().mockResolvedValue(false),
    isMeetingOrganizer: vi.fn().mockReturnValue(false),
    resolveLifecycleStatus: vi.fn().mockReturnValue("COMPLETED"),
}));

const baseSession = {
    email: "test@wig.co.id",
    employeeRecordId: null,
    departmentId: null,
    divisionId: null,
    positionId: null,
    primaryRole: "EMPLOYEE_USER",
    sessionVersion: 1,
    hasSubordinates: false,
};

const wig002Session: SessionPayload = {
    ...baseSession,
    userId: "user-wig002",
    username: "WIG002",
    employeeId: null,
    name: "Admin GA",
    role: "ga",
    primaryRole: "GA_ADMIN",
    roles: ["GA_ADMIN"],
    permissions: ["ga.manage", "employee.self", "asset.read"],
};

const hrSession: SessionPayload = {
    ...baseSession,
    userId: "user-wig001",
    username: "WIG001",
    employeeId: null,
    name: "Admin HR",
    role: "hr",
    primaryRole: "SUPER_ADMIN",
    roles: ["SUPER_ADMIN"],
    permissions: ["user.manage", "hr.manage", "ga.manage", "employee.self", "asset.read"],
};

const employeeSession: SessionPayload = {
    ...baseSession,
    userId: "user-emp-1",
    username: "daffa",
    employeeId: "ID-25020044",
    employeeRecordId: "emp-rec-1",
    name: "Daffa Fakhuddin",
    role: "employee",
    primaryRole: "EMPLOYEE_USER",
    roles: ["EMPLOYEE_USER"],
    permissions: ["employee.self"],
};

describe("Asset Ticket Delegation — schemas, labels & WIB presets", () => {
    it("memvalidasi skema tiket karyawan dan tiket internal GA termasuk syarat deadline saat delegasi langsung", () => {
        expect(
            employeeCreateTicketSchema.safeParse({
                type: "DAMAGE_REPORT",
                assetId: "asset-1",
                title: "Layar laptop berkedip",
                description: "Layar berkedip sejak pagi hari saat dipakai presentasi.",
            }).success
        ).toBe(true);

        expect(
            gaCreateInternalTicketSchema.safeParse({
                title: "Perpanjang SIM operasional",
                description: "Kartu SIM operasional akan kedaluwarsa minggu depan.",
                simCardId: "sim-1",
                delegateToEmployeeId: "ID-25020044",
            }).success
        ).toBe(false);

        expect(
            gaCreateInternalTicketSchema.safeParse({
                title: "Perpanjang SIM operasional",
                description: "Kartu SIM operasional akan kedaluwarsa minggu depan.",
                simCardId: "sim-1",
                delegateToEmployeeId: "ID-25020044",
                dueDate: "2026-12-03",
                dueTime: "17:00",
            }).success
        ).toBe(true);

        expect(
            gaDelegateTicketSchema.safeParse({
                assigneeEmployeeId: "ID-25020044",
                dueDate: "2026-12-03",
                dueTime: "17:00",
            }).success
        ).toBe(true);

        expect(
            gaExtendTicketDeadlineSchema.safeParse({
                proposedDate: "2026-12-05",
                reason: "Menunggu sparepart",
            }).success
        ).toBe(true);
    });

    it("menyediakan label tipe GA_TASK, preset tenggat WIB, dan status delegasi Bahasa Indonesia", () => {
        expect(getTicketTypeMeta("GA_TASK").label).toBe("Tugas Internal GA");
        expect(getDelegationTaskStatusLabel("OPEN", false)).toBe("Sedang Dikerjakan");
        expect(getDelegationTaskStatusLabel("SELESAI", false)).toBe("Selesai");
        expect(getDelegationTaskStatusLabel("OPEN", true)).toBe("Dibatalkan");

        const presets = getWibDeadlinePresets(new Date("2026-12-01T04:00:00.000Z"));
        expect(presets).toHaveLength(3);
        expect(presets[0]).toEqual({ label: "Hari Ini 17:00", dueDate: "2026-12-01", dueTime: "17:00" });
        expect(presets[1]).toEqual({ label: "Besok 17:00", dueDate: "2026-12-02", dueTime: "17:00" });
        expect(presets[2]).toEqual({ label: "+3 Hari 17:00", dueDate: "2026-12-04", dueTime: "17:00" });
    });
});

describe("Asset Ticket Delegation — service RBAC, isolasi COMPANY_OWNED, & sinkronisasi My Task", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockTx.meetingTaskRevision.count.mockResolvedValue(1);
    });

    it("menolak HR/SUPER_ADMIN dan karyawan biasa untuk membuat tiket internal atau mendelegasikan tiket", async () => {
        const { createInternalGaTicket, delegateTicketToEmployee } = await import(
            "@/lib/services/assetTicketService"
        );

        await expect(
            createInternalGaTicket(hrSession, {
                title: "Tes internal",
                description: "Deskripsi tugas internal.",
            })
        ).rejects.toMatchObject({ statusCode: 403 });

        await expect(
            delegateTicketToEmployee(employeeSession, "ticket-1", {
                assigneeEmployeeId: "ID-25020044",
                dueDate: "2026-12-03",
                dueTime: "17:00",
            })
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("memblokir delegasi tiket yang terhubung ke aset COMPANY_OWNED", async () => {
        const { delegateTicketToEmployee } = await import("@/lib/services/assetTicketService");
        mockPrisma.assetTicket.findUnique.mockResolvedValueOnce({
            id: "ticket-co",
            ticketCode: "TKT-20261201-001",
            title: "Cek aset rahasia",
            description: "Deskripsi",
            status: "PENDING",
            activeTaskId: null,
            asset: { status: "COMPANY_OWNED", holderType: "COMPANY_OWNED" },
        });

        await expect(
            delegateTicketToEmployee(wig002Session, "ticket-co", {
                assigneeEmployeeId: "ID-25020044",
                dueDate: "2026-12-03",
                dueTime: "17:00",
            })
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("mendelegasikan ulang tiket oleh WIG002: membatalkan task lama dan membuat MeetingTask baru berstatus OPEN dengan assignerEmployeeId = null", async () => {
        const { delegateTicketToEmployee } = await import("@/lib/services/assetTicketService");

        mockPrisma.assetTicket.findUnique.mockResolvedValueOnce({
            id: "ticket-1",
            ticketCode: "TKT-20261201-002",
            title: "Laptop tidak menyala",
            description: "Mati total sejak pagi",
            status: "IN_PROGRESS",
            activeTaskId: "task-old",
            asset: { status: "IN_USE", holderType: "EMPLOYEE" },
        });
        mockPrisma.employee.findUnique.mockResolvedValueOnce({
            employeeId: "ID-25020044",
            name: "Daffa Fakhuddin",
            isActive: true,
        });
        mockTx.meetingTask.findUnique.mockResolvedValueOnce({
            id: "task-old",
            isCancelled: false,
            assignees: [{ employeeId: "ID-24100031" }],
        });
        mockTx.meetingTask.create.mockResolvedValueOnce({ id: "task-new" });
        mockTx.assetTicket.update.mockResolvedValueOnce({ id: "ticket-1" });
        mockPrisma.assetTicket.findMany.mockResolvedValueOnce([
            {
                id: "ticket-1",
                ticketCode: "TKT-20261201-002",
                employeeId: "ID-26010074",
                type: "DAMAGE_REPORT",
                assetId: "asset-1",
                simCardId: null,
                title: "Laptop tidak menyala",
                description: "Mati total sejak pagi",
                status: "IN_PROGRESS",
                gaResponse: null,
                delegatedToEmployeeId: "ID-25020044",
                delegatedAt: new Date(),
                delegationNote: "Cek adaptor & baterai",
                activeTaskId: "task-new",
                resolvedAt: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                employee: { employeeId: "ID-26010074", name: "Dea Ayu", departmentRel: { name: "SGA" } },
                createdBy: null,
                asset: {
                    id: "asset-1",
                    name: "MacBook Pro",
                    assetCode: "LP-001",
                    serialNumber: "SN123",
                    status: "IN_USE",
                    kondisi: "RUSAK",
                    holderType: "EMPLOYEE",
                },
                simCard: null,
                delegatedTo: {
                    employeeId: "ID-25020044",
                    name: "Daffa Fakhuddin",
                    departmentRel: { name: "Operation and Maintenance" },
                    positionRel: { name: "IT Staff" },
                },
                resolvedBy: null,
                activeTask: null,
            },
        ]);

        const res = await delegateTicketToEmployee(wig002Session, "ticket-1", {
            assigneeEmployeeId: "ID-25020044",
            dueDate: "2026-12-03",
            dueTime: "17:00",
            delegationNote: "Cek adaptor & baterai",
        });

        expect(res.taskId).toBe("task-new");
        expect(res.previousAssigneeEmployeeId).toBe("ID-24100031");
        expect(mockTx.meetingTask.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "task-old" },
                data: expect.objectContaining({ isCancelled: true }),
            })
        );
        expect(mockTx.meetingTask.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    sourceType: "ASSET_TICKET",
                    sourceId: "ticket-1",
                    appointmentId: null,
                    assignerEmployeeId: null,
                    createdByUserId: "user-wig002",
                }),
            })
        );
    });

    it("menolak karyawan yang bukan penerima delegasi saat melihat detail atau menyelesaikan tiket", async () => {
        const { getDelegatedTicketDetailForEmployee, completeDelegatedTicketByEmployee } = await import(
            "@/lib/services/assetTicketService"
        );

        mockPrisma.meetingTaskAssignee.findFirst.mockResolvedValueOnce(null);
        await expect(
            getDelegatedTicketDetailForEmployee("ID-OTHER", "ticket-1")
        ).rejects.toMatchObject({ statusCode: 403 });

        mockPrisma.assetTicket.findUnique.mockResolvedValueOnce({
            id: "ticket-1",
            ticketCode: "TKT-20261201-002",
            title: "Laptop rusak",
            employeeId: "ID-26010074",
            delegatedToEmployeeId: "ID-OTHER",
            activeTaskId: "task-1",
        });
        await expect(
            completeDelegatedTicketByEmployee(employeeSession, "ticket-1", {
                note: "Sudah diperbaiki",
                files: [],
            })
        ).rejects.toMatchObject({ statusCode: 403 });
    });

    it("menyelesaikan tugas ASSET_TICKET dalam 1 tahap (tanpa file wajib) sekaligus mengubah AssetTicket menjadi RESOLVED", async () => {
        const { submitTaskWork } = await import("@/lib/services/meetingTaskService");

        mockPrisma.meetingTask.findUnique.mockResolvedValueOnce({
            id: "task-1",
            isCancelled: false,
            assignerEmployeeId: null,
            appointmentId: null,
            sourceType: "ASSET_TICKET",
            sourceId: "ticket-1",
        });
        mockPrisma.meetingTaskAssignee.findUnique.mockResolvedValueOnce({
            id: "asg-1",
            status: "OPEN",
        });
        mockTx.meetingTaskSubmission.count.mockResolvedValueOnce(0);
        mockTx.meetingTaskSubmission.create.mockResolvedValueOnce({
            id: "sub-1",
            attemptNo: 1,
            attachments: [],
        });
        mockTx.meetingTaskAssignee.update = vi.fn().mockResolvedValueOnce({ id: "asg-1" });
        mockPrisma.meetingTask.findUniqueOrThrow.mockResolvedValueOnce({
            id: "task-1",
            appointmentId: null,
            sourceType: "ASSET_TICKET",
            sourceId: "ticket-1",
            title: "[TKT-20261201-002] Laptop rusak",
            detail: "Detail",
            isCancelled: false,
            cancelReason: null,
            createdAt: new Date(),
            assigner: null,
            createdBy: { id: "user-wig002", username: "WIG002", displayName: "Admin GA" },
            appointment: null,
            deadlineHistory: [{ sequence: 1, deadlineDate: new Date("2026-12-03T10:00:00.000Z") }],
            assignees: [
                {
                    employeeId: "ID-25020044",
                    status: "SELESAI",
                    completedAt: new Date(),
                    deadlineTicketsUsed: 0,
                    acceptanceRespondedAt: null,
                    rejectionReason: null,
                    employee: { employeeId: "ID-25020044", name: "Daffa Fakhuddin" },
                },
            ],
            submissions: [
                {
                    id: "sub-1",
                    employeeId: "ID-25020044",
                    note: "Adaptor diganti baru dan sudah dites menyala normal.",
                    attemptNo: 1,
                    verdict: "DITERIMA",
                    resubmitDueAt: null,
                    verifiedBy: "AUTO_ASSET_TICKET",
                    verifiedAt: new Date(),
                    verifyNote: "Diselesaikan langsung oleh penerima delegasi tiket aset.",
                    createdAt: new Date(),
                    attachments: [],
                },
            ],
        });

        const dto = await submitTaskWork(
            employeeSession,
            "task-1",
            { note: "Adaptor diganti baru dan sudah dites menyala normal.", files: [] },
            { userId: employeeSession.userId, username: employeeSession.username }
        );

        expect(dto.allDone).toBe(true);
        expect(dto.assigner.name).toBe("Admin GA (WIG002)");
        expect(mockTx.assetTicket.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "ticket-1" },
                data: expect.objectContaining({
                    status: "RESOLVED",
                    gaResponse: "Adaptor diganti baru dan sudah dites menyala normal.",
                }),
            })
        );
    });

    it("mengecualikan sumber ASSET_TICKET dari perhitungan KPI Pantau Tugas", async () => {
        const { getWorkTaskMonitoring, getWorkTaskSourceLabel } = await import(
            "@/lib/services/workTaskService"
        );
        expect(getWorkTaskSourceLabel("ASSET_TICKET")).toBe("Tiket Aset GA");

        const result = await getWorkTaskMonitoring(employeeSession, { sourceType: "ASSET_TICKET" });
        expect(result.data).toEqual([]);
        expect(result.total).toBe(0);
    });
});
