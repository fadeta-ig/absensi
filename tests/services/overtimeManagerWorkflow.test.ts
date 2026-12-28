import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    employeeFindUnique: vi.fn(),
    employeeFindMany: vi.fn(),
    overtimeFindMany: vi.fn(),
    overtimeFindUnique: vi.fn(),
    overtimeCreate: vi.fn(),
    overtimeUpdate: vi.fn(),
    overtimeUpdateMany: vi.fn(),
    overtimeDeleteMany: vi.fn(),
}));

const prismaMock = vi.hoisted(() => {
    const client = {
        employee: {
            findUnique: mocks.employeeFindUnique,
            findMany: mocks.employeeFindMany,
        },
        overtimeRequest: {
            findMany: mocks.overtimeFindMany,
            findUnique: mocks.overtimeFindUnique,
            create: mocks.overtimeCreate,
            update: mocks.overtimeUpdate,
            updateMany: mocks.overtimeUpdateMany,
            deleteMany: mocks.overtimeDeleteMany,
        },
        $transaction: vi.fn(),
    };
    client.$transaction.mockImplementation(async (arg: unknown) => {
        if (typeof arg === "function") {
            return (arg as (tx: typeof client) => Promise<unknown>)(client);
        }
        return Promise.all(arg as Promise<unknown>[]);
    });
    return client;
});

vi.mock("@/lib/prisma", () => ({
    prisma: prismaMock,
}));

import {
    OvertimeConflictError,
    OvertimeForbiddenError,
    OvertimeValidationError,
    acknowledgeOvertimeRequestsByHr,
    createManagerAssignedOvertimes,
    createOvertimeRequest,
    deleteOvertimeRequest,
    getManagerOvertimeRequests,
    getOvertimeRequests,
    updateOvertimeRequest,
} from "@/lib/services/overtimeService";
import {
    reassignPendingOvertimesFromManager,
    syncPendingOvertimeAssignedManager,
} from "@/lib/services/overtimeRoutingService";
import {
    buildOvertimeStepperSteps,
    calculateOvertimeDurationHours,
    getOvertimeApprovalStatusLabel,
    getOvertimeHrAcknowledgeLabel,
} from "@/lib/constants/overtimeLabels";

const hrActor = {
    type: "USER" as const,
    userId: "user-wig001",
    identifier: "WIG001",
    name: "Admin HR",
    role: "SUPER_ADMIN",
};

const managerActor = {
    type: "USER" as const,
    userId: "user-mgr-46",
    identifier: "ID-25040046",
    name: "Budi Atasan",
    role: "EMPLOYEE_USER",
};

const empActor = {
    type: "USER" as const,
    userId: "user-emp-44",
    identifier: "ID-25020044",
    name: "Andi Bawahan",
    role: "EMPLOYEE_USER",
};

function makeDbRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "ot-1",
        employeeId: "ID-25020044",
        source: "employee_request",
        assignedManagerId: "ID-25040046",
        date: new Date("2026-12-10T00:00:00.000Z"),
        startTime: new Date("2026-12-10T10:00:00.000Z"), // 17:00 WIB
        endTime: new Date("2026-12-10T12:00:00.000Z"), // 19:00 WIB
        hours: 2,
        approvedHours: null,
        isHoliday: false,
        overtimePay: 101156,
        reason: "Deploy rilis produksi",
        status: "pending",
        createdByEmployeeId: "ID-25020044",
        createdByUserId: "user-emp-44",
        createdByNameSnapshot: "Andi Bawahan",
        decidedByEmployeeId: null,
        decidedByUserId: null,
        decidedByNameSnapshot: null,
        decidedAt: null,
        decisionNote: null,
        hrAcknowledgedAt: null,
        hrAcknowledgedByUserId: null,
        hrAcknowledgedByName: null,
        createdAt: new Date("2026-12-09T04:00:00.000Z"),
        updatedAt: new Date("2026-12-09T04:00:00.000Z"),
        employee: {
            id: "uuid-emp-44",
            name: "Andi Bawahan",
            employeeId: "ID-25020044",
            basicSalary: 5_000_000,
            departmentRel: { name: "Operasional" },
            positionRel: { name: "Staff" },
        },
        assignedManager: {
            employeeId: "ID-25040046",
            name: "Budi Atasan",
            isActive: true,
        },
        ...overrides,
    };
}

describe("Overtime 3-Flow Manager & HR Workflow", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        prismaMock.$transaction.mockImplementation(async (arg: unknown) => {
            if (typeof arg === "function") {
                return (arg as (tx: typeof prismaMock) => Promise<unknown>)(prismaMock);
            }
            return Promise.all(arg as Promise<unknown>[]);
        });
    });

    describe("Flow 1 (Default): Atasan -> Create Lembur -> Karyawan -> HR Mengetahui", () => {
        it("creates approved manager_assigned batch for active direct subordinates with PP 35/2021 pay and hrAcknowledgedAt = null", async () => {
            mocks.employeeFindMany.mockResolvedValue([
                {
                    employeeId: "ID-25020044",
                    name: "Andi Bawahan",
                    isActive: true,
                    managerId: "ID-25040046",
                    basicSalary: 5_000_000,
                },
                {
                    employeeId: "ID-25020045",
                    name: "Citra Bawahan",
                    isActive: true,
                    managerId: "ID-25040046",
                    basicSalary: 6_000_000,
                },
            ]);

            let seq = 0;
            mocks.overtimeCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
                seq += 1;
                return makeDbRow({
                    ...data,
                    id: `ot-assigned-${seq}`,
                    employee: {
                        id: `uuid-${seq}`,
                        name: data.employeeId === "ID-25020044" ? "Andi Bawahan" : "Citra Bawahan",
                        employeeId: data.employeeId,
                        departmentRel: { name: "Operasional" },
                        positionRel: { name: "Staff" },
                    },
                });
            });

            const res = await createManagerAssignedOvertimes(
                {
                    managerEmployeeId: "ID-25040046",
                    employeeIds: ["ID-25020044", "ID-25020045"],
                    date: "2026-12-10",
                    startTime: "17:00",
                    endTime: "19:00",
                    reason: "Stock opname akhir tahun",
                    isHoliday: false,
                },
                managerActor,
            );

            expect(res.count).toBe(2);
            expect(res.created[0].source).toBe("manager_assigned");
            expect(res.created[0].status).toBe("approved");
            expect(res.created[0].approvedHours).toBe(2);
            expect(res.created[0].overtimePay).toBeGreaterThan(0);
            expect(res.created[0].hrAcknowledgedAt).toBeNull();
            expect(res.created[0].assignedManagerId).toBe("ID-25040046");
            expect(res.created[1].overtimePay).toBeGreaterThan(res.created[0].overtimePay);
        });

        it("blocks manager from assigning overtime to self or non-direct/inactive employees", async () => {
            await expect(
                createManagerAssignedOvertimes(
                    {
                        managerEmployeeId: "ID-25040046",
                        employeeIds: ["ID-25040046"],
                        date: "2026-12-10",
                        startTime: "17:00",
                        endTime: "19:00",
                        reason: "Lembur sendiri",
                    },
                    managerActor,
                ),
            ).rejects.toThrow(OvertimeForbiddenError);

            mocks.employeeFindMany.mockResolvedValue([
                {
                    employeeId: "ID-99999999",
                    name: "Tim Lain",
                    isActive: true,
                    managerId: "ID-OTHER-MGR",
                    basicSalary: 5_000_000,
                },
            ]);
            await expect(
                createManagerAssignedOvertimes(
                    {
                        managerEmployeeId: "ID-25040046",
                        employeeIds: ["ID-99999999"],
                        date: "2026-12-10",
                        startTime: "17:00",
                        endTime: "19:00",
                        reason: "Salah tim",
                    },
                    managerActor,
                ),
            ).rejects.toThrow(OvertimeForbiddenError);
        });
    });

    describe("Flow 2: Employee -> Create Lembur -> Approval/Decline Atasan -> HR Mengetahui", () => {
        it("routes employee request to active direct manager when managerId exists", async () => {
            mocks.employeeFindUnique
                .mockResolvedValueOnce({ basicSalary: 5_000_000, name: "Andi Bawahan", isActive: true })
                .mockResolvedValueOnce({
                    managerId: "ID-25040046",
                    manager: { employeeId: "ID-25040046", name: "Budi Atasan", isActive: true },
                });
            mocks.overtimeCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
                makeDbRow({ ...data, id: "ot-flow2" }),
            );

            const created = await createOvertimeRequest(
                {
                    employeeId: "ID-25020044",
                    date: "2026-12-10",
                    startTime: "17:00",
                    endTime: "19:00",
                    reason: "Selesaikan rekonsiliasi data",
                    isHoliday: false,
                },
                empActor,
            );

            expect(created.source).toBe("employee_request");
            expect(created.status).toBe("pending");
            expect(created.assignedManagerId).toBe("ID-25040046");
        });

        it("lets assigned direct manager approve with adjusted hours while keeping hrAcknowledgedAt = null", async () => {
            const pending = makeDbRow({ status: "pending", assignedManagerId: "ID-25040046" });
            const approved = makeDbRow({
                status: "approved",
                approvedHours: 3,
                decidedByEmployeeId: "ID-25040046",
                decidedByNameSnapshot: "Budi Atasan",
                decidedAt: new Date("2026-12-10T13:00:00.000Z"),
                decisionNote: "Sesuai kebutuhan proyek",
                hrAcknowledgedAt: null,
            });
            mocks.overtimeFindUnique
                .mockResolvedValueOnce(pending)
                .mockResolvedValueOnce(approved);
            mocks.overtimeUpdateMany.mockResolvedValueOnce({ count: 1 });

            const updated = await updateOvertimeRequest(
                "ot-1",
                { status: "approved", approvedHours: 3, decisionNote: "Sesuai kebutuhan proyek" },
                managerActor,
                {
                    mode: "manager",
                    employeeId: "ID-25040046",
                    userId: "user-mgr-46",
                    displayName: "Budi Atasan",
                },
            );

            expect(updated?.status).toBe("approved");
            expect(updated?.approvedHours).toBe(3);
            expect(updated?.hrAcknowledgedAt).toBeNull();
            expect(mocks.overtimeUpdateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ id: "ot-1", status: "pending", assignedManagerId: "ID-25040046" }),
                }),
            );
        });

        it("forbids HR from approving or rejecting overtime owned by a direct manager", async () => {
            mocks.overtimeFindUnique.mockResolvedValueOnce(
                makeDbRow({ status: "pending", assignedManagerId: "ID-25040046" }),
            );

            await expect(
                updateOvertimeRequest(
                    "ot-1",
                    { status: "approved" },
                    hrActor,
                    { mode: "hr", userId: "user-wig001", displayName: "Admin HR" },
                ),
            ).rejects.toThrow(OvertimeForbiddenError);
        });

        it("blocks wrong manager, self-approval, and already-processed manager decisions", async () => {
            mocks.overtimeFindUnique.mockResolvedValueOnce(
                makeDbRow({ employeeId: "ID-25040046", assignedManagerId: "ID-25040046" }),
            );
            await expect(
                updateOvertimeRequest("ot-1", { status: "approved" }, managerActor, {
                    mode: "manager",
                    employeeId: "ID-25040046",
                }),
            ).rejects.toThrow(OvertimeForbiddenError);

            mocks.overtimeFindUnique.mockResolvedValueOnce(
                makeDbRow({ status: "approved", assignedManagerId: "ID-25040046" }),
            );
            await expect(
                updateOvertimeRequest("ot-1", { status: "rejected" }, managerActor, {
                    mode: "manager",
                    employeeId: "ID-25040046",
                }),
            ).rejects.toThrow(OvertimeConflictError);
        });
    });

    describe("Flow 3 (Fallback): Employee tanpa atasan -> HR Approval", () => {
        it("sets assignedManagerId = null when employee has no active direct manager and allows HR approval with auto hrAcknowledgedAt", async () => {
            mocks.employeeFindUnique
                .mockResolvedValueOnce({ basicSalary: 8_000_000, name: "Direktur", isActive: true })
                .mockResolvedValueOnce({ managerId: null, manager: null });
            mocks.overtimeCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
                makeDbRow({ ...data, id: "ot-fallback", assignedManager: null }),
            );

            const created = await createOvertimeRequest(
                {
                    employeeId: "ID-TOP-01",
                    date: "2026-12-10",
                    startTime: "18:00",
                    endTime: "20:00",
                    reason: "Audit tahunan",
                },
                empActor,
            );
            expect(created.assignedManagerId).toBeNull();

            const pendingNoMgr = makeDbRow({
                id: "ot-fallback",
                employeeId: "ID-TOP-01",
                assignedManagerId: null,
                assignedManager: null,
                status: "pending",
            });
            const approvedByHr = makeDbRow({
                id: "ot-fallback",
                employeeId: "ID-TOP-01",
                assignedManagerId: null,
                assignedManager: null,
                status: "approved",
                approvedHours: 2,
                decidedByNameSnapshot: "Admin HR",
                hrAcknowledgedAt: new Date("2026-12-10T14:00:00.000Z"),
                hrAcknowledgedByName: "Admin HR",
            });
            mocks.overtimeFindUnique
                .mockResolvedValueOnce(pendingNoMgr)
                .mockResolvedValueOnce(approvedByHr);
            mocks.overtimeUpdateMany.mockResolvedValueOnce({ count: 1 });

            const decided = await updateOvertimeRequest(
                "ot-fallback",
                { status: "approved", approvedHours: 2 },
                hrActor,
                { mode: "hr", userId: "user-wig001", displayName: "Admin HR" },
            );

            expect(decided?.status).toBe("approved");
            expect(decided?.hrAcknowledgedAt).not.toBeNull();
            const updateArg = mocks.overtimeUpdateMany.mock.calls[0][0];
            expect(updateArg.data.hrAcknowledgedAt).toBeInstanceOf(Date);
            expect(updateArg.data.hrAcknowledgedByUserId).toBe("user-wig001");
        });
    });

    describe("HR Mengetahui, Cancel, Routing Sync & Labels", () => {
        it("idempotently acknowledges decided overtime rows and skips pending/already-acknowledged rows", async () => {
            mocks.overtimeFindMany.mockResolvedValueOnce([{ id: "ot-1" }]);
            mocks.overtimeUpdateMany.mockResolvedValueOnce({ count: 1 });

            const res = await acknowledgeOvertimeRequestsByHr(["ot-1", "ot-pending"], hrActor);
            expect(res).toEqual({ acknowledgedCount: 1, ids: ["ot-1"] });
        });

        it("blocks employee from cancelling manager_assigned or already-approved overtime", async () => {
            mocks.overtimeFindUnique.mockResolvedValueOnce(
                makeDbRow({ source: "manager_assigned", status: "approved" }),
            );
            await expect(
                deleteOvertimeRequest("ot-1", { mode: "employee", employeeId: "ID-25020044" }),
            ).rejects.toThrow(OvertimeValidationError);
        });

        it("syncs pending overtime on manager change and reassigns on manager deactivation", async () => {
            mocks.overtimeUpdateMany.mockResolvedValueOnce({ count: 2 }).mockResolvedValueOnce({ count: 3 });

            const synced = await syncPendingOvertimeAssignedManager(prismaMock as never, "ID-25020044", "ID-NEW-MGR");
            expect(synced).toBe(2);
            expect(mocks.overtimeUpdateMany).toHaveBeenNthCalledWith(1, {
                where: { employeeId: "ID-25020044", status: "pending" },
                data: { assignedManagerId: "ID-NEW-MGR" },
            });

            const reassigned = await reassignPendingOvertimesFromManager(prismaMock as never, "ID-OLD-MGR", null);
            expect(reassigned).toBe(3);
            expect(mocks.overtimeUpdateMany).toHaveBeenNthCalledWith(2, {
                where: { assignedManagerId: "ID-OLD-MGR", status: "pending" },
                data: { assignedManagerId: null },
            });
        });

        it("computes duration with overnight rollover and produces accurate 3-step stepper timelines", () => {
            expect(calculateOvertimeDurationHours("17:00", "19:30")).toBe(2.5);
            expect(calculateOvertimeDurationHours("22:00", "01:00")).toBe(3);
            expect(calculateOvertimeDurationHours("17:00", "17:00")).toBe(0);
            expect(calculateOvertimeDurationHours("invalid", "19:00")).toBe(0);

            expect(
                buildOvertimeStepperSteps({
                    source: "manager_assigned",
                    status: "approved",
                    assignedManagerId: "MGR1",
                    hrAcknowledgedAt: null,
                }),
            ).toEqual([
                { label: "Perintah Atasan", state: "done" },
                { label: "Diterima Karyawan", state: "done" },
                { label: "Diketahui HR", state: "active" },
            ]);

            expect(
                buildOvertimeStepperSteps({
                    source: "employee_request",
                    status: "pending",
                    assignedManagerId: "MGR1",
                    hrAcknowledgedAt: null,
                }),
            ).toEqual([
                { label: "Diajukan", state: "done" },
                { label: "Persetujuan Atasan", state: "active" },
                { label: "Diketahui HR", state: "todo" },
            ]);

            expect(
                buildOvertimeStepperSteps({
                    source: "employee_request",
                    status: "approved",
                    assignedManagerId: null,
                    hrAcknowledgedAt: "2026-12-10T10:00:00Z",
                }),
            ).toEqual([
                { label: "Diajukan", state: "done" },
                { label: "Persetujuan HR", state: "done" },
                { label: "Selesai", state: "done" },
            ]);

            expect(getOvertimeApprovalStatusLabel({ status: "pending", assignedManagerId: "MGR1" })).toBe("Menunggu Atasan");
            expect(getOvertimeApprovalStatusLabel({ status: "pending", assignedManagerId: null })).toBe("Menunggu HR");
            expect(getOvertimeHrAcknowledgeLabel({ status: "approved", assignedManagerId: "MGR1", hrAcknowledgedAt: null })).toBe("Belum Diketahui HR");
            expect(getOvertimeHrAcknowledgeLabel({ status: "approved", assignedManagerId: null, hrAcknowledgedAt: null })).toBe("Ditangani HR");
        });

        it("computes PP 35/2021 pay using 6-day shift shortest workday + active earning allowances, and never leaks wage basis to managers", async () => {
            const sixDayShift = {
                id: "shift-op",
                name: "Operational",
                days: [
                    { dayOfWeek: 0, startTime: "08:00", endTime: "16:00", isOff: true },
                    { dayOfWeek: 1, startTime: "08:00", endTime: "16:00", isOff: false },
                    { dayOfWeek: 2, startTime: "08:00", endTime: "16:00", isOff: false },
                    { dayOfWeek: 3, startTime: "08:00", endTime: "16:00", isOff: false },
                    { dayOfWeek: 4, startTime: "08:00", endTime: "16:00", isOff: false },
                    { dayOfWeek: 5, startTime: "08:00", endTime: "16:00", isOff: false },
                    { dayOfWeek: 6, startTime: "08:00", endTime: "13:00", isOff: false },
                ],
            };

            // 2026-12-19 = Sabtu (hari terpendek). Basic 4.190.000 + Tunjangan Tetap 1.000.000 = 5.190.000 -> 30.000/jam.
            // 7 jam hari libur pada hari kerja terpendek = 5*2 + 1*3 + 1*4 = 17 * 30.000 = 510.000
            mocks.employeeFindUnique
                .mockResolvedValueOnce({
                    basicSalary: 4_190_000,
                    name: "Andi Operational",
                    isActive: true,
                    shift: sixDayShift,
                    payrollComponents: [
                        { amount: 1_000_000, component: { type: "earning", isActive: true } },
                        { amount: 250_000, component: { type: "deduction", isActive: true } },
                    ],
                })
                .mockResolvedValueOnce({ managerId: null, manager: null });

            mocks.overtimeCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) =>
                makeDbRow({
                    ...data,
                    id: "ot-pp35-short",
                    employee: {
                        id: "uuid-op",
                        name: "Andi Operational",
                        employeeId: "ID-OP-01",
                        basicSalary: 4_190_000,
                        departmentRel: { name: "Operasional" },
                        positionRel: { name: "Operator" },
                        shift: sixDayShift,
                        payrollComponents: [{ amount: 1_000_000, component: { type: "earning", isActive: true } }],
                    },
                }),
            );

            const created = await createOvertimeRequest(
                {
                    employeeId: "ID-OP-01",
                    date: "2026-12-19",
                    startTime: "08:00",
                    endTime: "15:00",
                    reason: "Produksi hari libur di Sabtu",
                    isHoliday: true,
                },
                empActor,
            );
            expect(created.overtimePay).toBe(510_000);
            expect(created.workDaySystem).toBe(6);
            expect(created.isShortestWorkday).toBe(true);

            // HR query exposes monthlySalaryBasis, whereas Manager query MUST NOT expose it
            const rowWithShift = makeDbRow({
                id: "ot-pp35-short",
                date: new Date("2026-12-19T00:00:00.000Z"),
                employee: {
                    id: "uuid-op",
                    name: "Andi Operational",
                    employeeId: "ID-OP-01",
                    basicSalary: 4_190_000,
                    departmentRel: { name: "Operasional" },
                    positionRel: { name: "Operator" },
                    shift: sixDayShift,
                    payrollComponents: [{ amount: 1_000_000, component: { type: "earning", isActive: true } }],
                },
            });
            mocks.overtimeFindMany.mockResolvedValueOnce([rowWithShift]).mockResolvedValueOnce([rowWithShift]);

            const hrRows = await getOvertimeRequests(undefined, { includeWageBasis: true });
            expect(hrRows[0].monthlySalaryBasis).toBe(5_190_000);
            expect(hrRows[0].workDaySystem).toBe(6);
            expect(hrRows[0].isShortestWorkday).toBe(true);

            const mgrRows = await getManagerOvertimeRequests("ID-25040046");
            expect(mgrRows[0].monthlySalaryBasis).toBeUndefined();
            expect(mgrRows[0].workDaySystem).toBe(6);
        });
    });
});
