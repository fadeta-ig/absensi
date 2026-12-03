import { describe, expect, it } from "vitest";
import {
    buildEmployeeTicketTimeline,
    deriveEmployeeTicketSteps,
} from "@/lib/services/assetTickets/employeeTimeline";

function makeBaseTicket(overrides: Partial<Parameters<typeof buildEmployeeTicketTimeline>[0]> = {}) {
    return {
        id: "tkt-1",
        ticketCode: "TKT-20261202-002",
        type: "DAMAGE_REPORT" as const,
        assetId: "asset-1",
        title: "Lapor Kerusakan: iPhone 17 Pro",
        description: "Layar bergaris sejak pagi hari.",
        status: "IN_PROGRESS" as const,
        gaResponse: null,
        delegatedToEmployeeId: "ID-24100031",
        delegatedAt: new Date("2026-12-02T05:05:00.000Z"),
        delegationNote: "Mohon cek LCD dan konektor layar.",
        activeTaskId: "task-1",
        resolvedAt: null,
        createdAt: new Date("2026-12-02T05:04:31.000Z"),
        updatedAt: new Date("2026-12-02T05:05:01.000Z"),
        employee: { name: "Ir. Anang Siswanto, S.T., M.T." },
        asset: { id: "asset-1", name: "iPhone 17 Pro", assetCode: "HP-012", kondisi: "RUSAK" },
        simCard: null,
        delegatedTo: {
            name: "Fadeta Ilhan Gandhi, S.T.",
            departmentRel: { name: "IT" },
            positionRel: { name: "Staff IT" },
        },
        resolvedBy: null,
        ...overrides,
    };
}

describe("employeeAssetTimeline", () => {
    describe("deriveEmployeeTicketSteps", () => {
        it("builds 4 steps for PENDING ticket", () => {
            expect(deriveEmployeeTicketSteps("PENDING", false)).toEqual([
                { key: "created", label: "Diajukan", state: "done" },
                { key: "review", label: "Menunggu GA", state: "active" },
                { key: "handling", label: "Proses GA", state: "todo" },
                { key: "done", label: "Selesai", state: "todo" },
            ]);
        });

        it("labels handling step for delegated IN_PROGRESS ticket", () => {
            expect(deriveEmployeeTicketSteps("IN_PROGRESS", true)).toEqual([
                { key: "created", label: "Diajukan", state: "done" },
                { key: "review", label: "Ditinjau GA", state: "done" },
                { key: "handling", label: "Ditangani Petugas", state: "active" },
                { key: "done", label: "Selesai", state: "todo" },
            ]);
        });

        it("builds 3 steps with failed end state for REJECTED ticket", () => {
            expect(deriveEmployeeTicketSteps("REJECTED", false)).toEqual([
                { key: "created", label: "Diajukan", state: "done" },
                { key: "review", label: "Ditinjau GA", state: "done" },
                { key: "rejected", label: "Ditolak", state: "failed" },
            ]);
        });

        it("marks all 4 steps done for APPROVED ticket", () => {
            const steps = deriveEmployeeTicketSteps("APPROVED", false);
            expect(steps.every((s) => s.state === "done")).toBe(true);
            expect(steps[3]?.label).toBe("Disetujui");
        });
    });

    describe("buildEmployeeTicketTimeline", () => {
        it("builds full chronological timeline across create, delegation, extension, and completion", () => {
            const ticket = makeBaseTicket({
                status: "RESOLVED",
                resolvedAt: new Date("2026-12-03T08:00:00.000Z"),
            });

            const audits = [
                {
                    id: "aud-1",
                    action: "DELEGATE_ASSET_TICKET",
                    entityId: ticket.ticketCode,
                    actorName: "WIG002",
                    details: JSON.stringify({
                        assigneeEmployeeId: "ID-24100031",
                        assigneeName: "Fadeta Ilhan Gandhi, S.T.",
                        dueDate: "2026-12-10",
                        dueTime: "17:00",
                        previousAssigneeEmployeeId: null,
                    }),
                    createdAt: new Date("2026-12-02T05:05:01.000Z"),
                },
            ];

            const tasks = [
                {
                    id: "task-1",
                    sourceId: ticket.id,
                    isCancelled: false,
                    cancelReason: null,
                    createdAt: new Date("2026-12-02T05:05:01.000Z"),
                    assignees: [
                        {
                            employeeId: "ID-24100031",
                            status: "SELESAI",
                            completedAt: new Date("2026-12-03T08:00:00.000Z"),
                            employee: { name: "Fadeta Ilhan Gandhi, S.T." },
                        },
                    ],
                    deadlineHistory: [
                        { sequence: 1, deadlineDate: new Date("2026-12-10T10:00:00.000Z") },
                        { sequence: 2, deadlineDate: new Date("2026-12-14T10:00:00.000Z") },
                    ],
                    revisions: [
                        {
                            id: "rev-1",
                            revisionNumber: 1,
                            changeReason: "Tiket didelegasikan kepada Fadeta Ilhan Gandhi, S.T..",
                            changedBy: "WIG002",
                            createdAt: new Date("2026-12-02T05:05:01.000Z"),
                        },
                        {
                            id: "rev-2",
                            revisionNumber: 2,
                            changeReason: "Deadline diperpanjang ke 2026-12-14: Menunggu komponen layar.",
                            changedBy: "WIG002",
                            createdAt: new Date("2026-12-02T09:00:00.000Z"),
                        },
                    ],
                    submissions: [
                        {
                            id: "sub-1",
                            employeeId: "ID-24100031",
                            note: "Layar berhasil diganti dan lulus uji sentuh.",
                            attemptNo: 1,
                            verdict: "DISETUJUI",
                            createdAt: new Date("2026-12-03T08:00:00.000Z"),
                            attachments: [{ id: "att-1" }, { id: "att-2" }],
                        },
                    ],
                },
            ];

            const result = buildEmployeeTicketTimeline(
                ticket,
                audits,
                tasks,
                new Date("2026-12-03T09:00:00.000Z")
            );

            expect(result.timeline.map((e) => e.kind)).toEqual([
                "CREATED",
                "DELEGATED",
                "DEADLINE_EXTENDED",
                "TASK_COMPLETED",
            ]);
            // Names are stripped of titles and WIG002 is normalized to Admin GA
            expect(result.timeline[0]?.actorLabel).toBe("Anang Siswanto");
            expect(result.timeline[1]?.actorLabel).toBe("Admin GA");
            expect(result.timeline[1]?.title).toBe("Ditugaskan ke Fadeta Ilhan Gandhi");
            expect(result.timeline[1]?.detail).toContain("Instruksi GA: Mohon cek LCD");
            expect(result.timeline[2]?.detail).toBe("Alasan: Menunggu komponen layar.");
            expect(result.timeline[3]?.meta?.attachmentsCount).toBe(2);

            expect(result.activeTaskSummary?.extensionsCount).toBe(1);
            expect(result.activeTaskSummary?.attachmentsCount).toBe(2);
            expect(result.activeTaskSummary?.isOverdue).toBe(false);
            expect(result.currentProgressHeadline).toContain("Fadeta Ilhan Gandhi");
        });

        it("marks overdue when active delegated task deadline has passed", () => {
            const ticket = makeBaseTicket({ status: "IN_PROGRESS" });
            const tasks = [
                {
                    id: "task-1",
                    sourceId: ticket.id,
                    isCancelled: false,
                    cancelReason: null,
                    createdAt: new Date("2026-12-02T05:05:01.000Z"),
                    assignees: [
                        {
                            employeeId: "ID-24100031",
                            status: "OPEN",
                            completedAt: null,
                            employee: { name: "Fadeta Ilhan Gandhi, S.T." },
                        },
                    ],
                    deadlineHistory: [
                        { sequence: 1, deadlineDate: new Date("2026-12-02T10:00:00.000Z") },
                    ],
                    revisions: [],
                    submissions: [],
                },
            ];

            const result = buildEmployeeTicketTimeline(
                ticket,
                [],
                tasks,
                new Date("2026-12-03T10:00:00.000Z")
            );

            expect(result.activeTaskSummary?.isOverdue).toBe(true);
            // Fallback delegation event synthesized because audit log list was empty
            expect(result.timeline.map((e) => e.kind)).toEqual(["CREATED", "DELEGATED"]);
        });

        it("captures GA takeover and re-delegation accurately", () => {
            const ticket = makeBaseTicket({
                status: "IN_PROGRESS",
                delegatedTo: null,
                delegatedToEmployeeId: null,
                delegatedAt: null,
                activeTaskId: null,
            });

            const audits = [
                {
                    id: "aud-1",
                    action: "DELEGATE_ASSET_TICKET",
                    entityId: ticket.ticketCode,
                    actorName: "Admin GA",
                    details: JSON.stringify({
                        assigneeEmployeeId: "ID-24100031",
                        assigneeName: "Fadeta Ilhan Gandhi",
                        previousAssigneeEmployeeId: "ID-24010001",
                    }),
                    createdAt: new Date("2026-12-02T06:00:00.000Z"),
                },
                {
                    id: "aud-2",
                    action: "UPDATE_TICKET_IN_PROGRESS",
                    entityId: ticket.ticketCode,
                    actorName: "Admin GA",
                    details: JSON.stringify({
                        newStatus: "IN_PROGRESS",
                        takeOver: true,
                        response: "Diambil alih untuk dikirim ke service center resmi.",
                    }),
                    createdAt: new Date("2026-12-02T07:00:00.000Z"),
                },
            ];

            const result = buildEmployeeTicketTimeline(ticket, audits, []);
            expect(result.timeline.map((e) => e.kind)).toEqual([
                "CREATED",
                "DELEGATED",
                "TAKEOVER",
            ]);
            expect(result.timeline[1]?.title).toBe("Penanganan dialihkan ke Fadeta Ilhan Gandhi");
            expect(result.timeline[2]?.title).toBe("Penanganan diambil alih langsung oleh Admin GA");
            expect(result.timeline[2]?.detail).toContain("service center resmi");
        });

        it("synthesizes fallback rejection event for legacy tickets without audit logs", () => {
            const ticket = makeBaseTicket({
                type: "NEW_REQUEST",
                asset: null,
                assetId: null,
                status: "REJECTED",
                delegatedTo: null,
                delegatedToEmployeeId: null,
                delegatedAt: null,
                activeTaskId: null,
                gaResponse: "Stok belum tersedia pada kuartal ini.",
                resolvedAt: new Date("2026-12-02T08:00:00.000Z"),
            });

            const result = buildEmployeeTicketTimeline(ticket, [], []);
            expect(result.timeline.map((e) => e.kind)).toEqual(["CREATED", "REJECTED"]);
            expect(result.timeline[1]?.detail).toBe("Stok belum tersedia pada kuartal ini.");
        });
    });
});
