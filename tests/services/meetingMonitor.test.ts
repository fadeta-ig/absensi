import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
    prisma: {
        appSetting: { findUnique: vi.fn(), upsert: vi.fn() },
        employee: { findUnique: vi.fn(), findMany: vi.fn() },
        meetingTask: { findMany: vi.fn() },
    },
}));

vi.mock("@/lib/env", () => ({
    env: {
        JWT_SECRET: "test-jwt-secret-at-least-sixteen",
        PII_ENCRYPTION_KEY: "test-pii-key-that-is-stable-and-long-enough",
    },
}));

import { prisma } from "@/lib/prisma";
import {
    getMeetingTopViewerEmployeeIds,
    getMeetingTopViewerInfos,
    invalidateMeetingTopViewersCache,
    isMeetingTopViewer,
    removeMeetingTopViewer,
    setMeetingTopViewers,
} from "@/lib/services/appSettingsService";
import { getKinerjaPantau } from "@/lib/services/meetingTaskService";

const mocked = prisma as unknown as {
    appSetting: { findUnique: ReturnType<typeof vi.fn>; upsert: ReturnType<typeof vi.fn> };
    employee: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    meetingTask: { findMany: ReturnType<typeof vi.fn> };
};

function empSession(over: Record<string, unknown> = {}) {
    return {
        userId: "u-7",
        username: "U7",
        primaryRole: "EMPLOYEE_USER",
        roles: ["EMPLOYEE_USER"],
        permissions: ["employee.self"],
        employeeId: "ID-007",
        ...over,
    } as never;
}

function monitorIds(ids: string[]) {
    mocked.appSetting.findUnique.mockResolvedValue({ value: JSON.stringify(ids) } as never);
    mocked.employee.findUnique.mockResolvedValue({ isActive: true } as never);
}

const DAY = 86_400_000;
const emp = (name = "Tujuh") => ({
    name,
    isActive: true,
    departmentRel: { name: "Produksi", division: { name: "Operasional" } },
    divisionRel: null,
});

function taskRow(over: Record<string, unknown> = {}) {
    const now = Date.now();
    return {
        id: "t-1",
        title: "Tugas",
        appointmentId: "m-1",
        assignerEmployeeId: "ID-001",
        assigner: { name: "Satu" },
        appointment: { title: "Rapat" },
        assignees: [
            {
                employeeId: "ID-007",
                status: "OPEN",
                employee: emp(),
            },
        ],
        deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now + 10 * DAY) }],
        submissions: [],
        ...over,
    };
}

function sub(employeeId: string, attemptNo: number, verdict: string, createdAt: Date, resubmitDueAt: Date | null = null) {
    return { employeeId, attemptNo, verdict, createdAt, resubmitDueAt };
}

beforeEach(() => {
    vi.resetAllMocks();
    invalidateMeetingTopViewersCache();
});

describe("meeting top viewers settings", () => {
    it("daftar kosong bila setting belum ada", async () => {
        mocked.appSetting.findUnique.mockResolvedValue(null);
        await expect(getMeetingTopViewerEmployeeIds()).resolves.toEqual([]);
    });
    it("bukan anggota daftar = bukan pemantau", async () => {
        monitorIds(["ID-001"]);
        await expect(isMeetingTopViewer(empSession())).resolves.toBe(false);
    });
    it("anggota aktif = pemantau", async () => {
        monitorIds(["ID-007"]);
        await expect(isMeetingTopViewer(empSession())).resolves.toBe(true);
    });
    it("anggota nonaktif = bukan pemantau", async () => {
        monitorIds(["ID-007"]);
        mocked.employee.findUnique.mockResolvedValue({ isActive: false } as never);
        await expect(isMeetingTopViewer(empSession())).resolves.toBe(false);
    });
    it("menolak lebih dari 5", async () => {
        await expect(setMeetingTopViewers(["1", "2", "3", "4", "5", "6"], "u-1")).rejects.toMatchObject({ statusCode: 409 });
    });
    it("setuju bila menulis daftar valid", async () => {
        mocked.employee.findUnique.mockResolvedValue({ employeeId: "ID-007", isActive: true, userAccount: { id: "u-7" } } as never);
        mocked.appSetting.upsert.mockResolvedValue({} as never);
        const out = await setMeetingTopViewers(["ID-007"], "u-1");
        expect(out.employeeIds).toEqual(["ID-007"]);
    });
    it("infos memetakan nama + status", async () => {
        monitorIds(["ID-007"]);
        mocked.employee.findMany.mockResolvedValue([{ employeeId: "ID-007", name: "Tujuh", isActive: true, email: "a@b.c" }] as never);
        const infos = await getMeetingTopViewerInfos();
        expect(infos).toEqual([{ employeeId: "ID-007", name: "Tujuh", isActive: true, email: "a@b.c" }]);
    });
    it("remove mengeluarkan satu ID", async () => {
        monitorIds(["ID-007", "ID-008"]);
        mocked.appSetting.upsert.mockResolvedValue({} as never);
        const out = await removeMeetingTopViewer("ID-007", "u-1");
        expect(out.employeeIds).toEqual(["ID-008"]);
    });
});

describe("getKinerjaPantau", () => {
    it("bukan pemantau = 403", async () => {
        monitorIds(["ID-999"]);
        await expect(getKinerjaPantau(empSession(), {})).rejects.toMatchObject({ statusCode: 403 });
    });

    it("menghitung Tepat Waktu/Overdue/Tunggakan + strip bulan lalu", async () => {
        monitorIds(["ID-007"]);
        const now = Date.now();
        const rows = [
            // Tepat Waktu: kumpul sebelum deadline, tanpa revisi
            taskRow({ id: "t-tepat", submissions: [sub("ID-007", 1, "PENDING", new Date(now - 1 * DAY), null)] }),
            // Overdue: kumpul lewat deadline awal (cap menempel walau sudah dikerjakan)
            taskRow({
                id: "t-telat",
                deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now - 3 * DAY) }],
                submissions: [sub("ID-007", 1, "PENDING", new Date(now - 1 * DAY), null)],
            }),
            // Overdue + menumpuk: tak pernah kumpul + sudah lewat
            taskRow({
                id: "t-tunggak",
                deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now - 3 * DAY) }],
                submissions: [],
            }),
            // Tunggakan (antre): belum kumpul, deadline masih lama
            taskRow({ id: "t-antre" }),
            // Overdue + menumpuk: tepat lalu revisi tak dikerjakan sampai lewat tenggat
            taskRow({
                id: "t-rev-mangkir",
                submissions: [sub("ID-007", 1, "DIREVISI", new Date(now - 5 * DAY), new Date(now - 1 * DAY))],
            }),
            // Tunggakan (menunggu resubmit): tepat lalu revisi, tenggat masih lama
            taskRow({
                id: "t-rev-tunggu",
                submissions: [sub("ID-007", 1, "DIREVISI", new Date(now - 1 * DAY), new Date(now + 5 * DAY))],
            }),
            // Tepat Waktu: tepat, revisi, resubmit tepat
            taskRow({
                id: "t-rev-tepat",
                submissions: [
                    sub("ID-007", 1, "DIREVISI", new Date(now - 2 * DAY), new Date(now + 5 * DAY)),
                    sub("ID-007", 2, "PENDING", new Date(now - 1 * DAY), null),
                ],
            }),
            // Overdue: revisi dikerjakan ulang tapi telat
            taskRow({
                id: "t-rev-telat",
                submissions: [
                    sub("ID-007", 1, "DIREVISI", new Date(now - 9 * DAY), new Date(now - 8 * DAY)),
                    sub("ID-007", 2, "PENDING", new Date(now - 7 * DAY), null),
                ],
            }),
        ];
        mocked.meetingTask.findMany
            .mockResolvedValueOnce(rows as never)
            .mockResolvedValueOnce([
                taskRow({
                    id: "t-lama",
                    deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now - 60 * DAY) }],
                    submissions: [],
                }),
            ] as never);
        const out = await getKinerjaPantau(empSession(), {});
        expect(out.data).toHaveLength(1);
        const row = out.data[0];
        expect(row.total).toBe(8);
        expect(row.tepat).toBe(2);
        expect(row.overdue).toBe(4);
        expect(row.tunggakan).toBe(4);
        expect(row.onProgress).toBe(2);
        expect(row.tingkatKetepatan).toBe(33.3);
        expect(row.rataPengumpulan).toBeGreaterThan(0);
        expect(row.tasks.find((t) => t.taskId === "t-antre")?.status).toBe("Tunggakan");
        expect(row.tasks.find((t) => t.taskId === "t-rev-tunggu")?.status).toBe("Tunggakan");
        expect(row.tasks.find((t) => t.taskId === "t-antre")?.masihBerjalan).toBe(true);
        expect(row.tasks.find((t) => t.taskId === "t-rev-tunggu")?.masihBerjalan).toBe(true);
        expect(row.tasks.find((t) => t.taskId === "t-tepat")?.masihBerjalan).toBe(false);
        expect(out.tunggakanLalu).toHaveLength(1);
        expect(out.tunggakanLalu[0].taskCount).toBe(1);
        expect(out.tunggakanLalu[0].employeeCount).toBe(1);
    });

    it("melewati karyawan nonaktif dan WIG", async () => {
        monitorIds(["ID-007"]);
        const off = taskRow({ id: "t-off", assignees: [{ employeeId: "ID-009", status: "OPEN", employee: { ...emp("Nonaktif"), isActive: false } }] });
        const wig = taskRow({ id: "t-wig", assignees: [{ employeeId: "WIG001", status: "OPEN", employee: emp("Wig") }] });
        mocked.meetingTask.findMany.mockResolvedValueOnce([off, wig] as never).mockResolvedValueOnce([] as never);
        const out = await getKinerjaPantau(empSession(), {});
        expect(out.data).toHaveLength(0);
    });

    it("task Operasional terhitung dan penerima yang menolak tidak dinilai", async () => {
        monitorIds(["ID-007"]);
        const now = Date.now();
        const operational = taskRow({
            id: "t-ops",
            sourceType: "OPERASIONAL",
            appointmentId: null,
            appointment: null,
            assignees: [
                { employeeId: "ID-007", status: "MENUNGGU_PERSETUJUAN", employee: emp() },
                { employeeId: "ID-008", status: "DITOLAK", employee: emp("Delapan") },
            ],
            deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now - 3 * DAY) }],
            submissions: [],
        });
        mocked.meetingTask.findMany.mockResolvedValueOnce([operational] as never).mockResolvedValueOnce([] as never);
        const out = await getKinerjaPantau(empSession(), { sourceType: "OPERASIONAL" });
        expect(out.data).toHaveLength(1);
        expect(out.data[0].employeeId).toBe("ID-007");
        expect(out.data[0].total).toBe(1);
        expect(out.data[0].overdue).toBe(1);
        expect(out.data[0].tasks[0]).toMatchObject({ sourceType: "OPERASIONAL", meetingId: null, meetingTitle: "Operasional" });
        // Query dibatasi ke sumber Operasional + meeting tidak batal untuk sumber lain.
        const where = mocked.meetingTask.findMany.mock.calls[0][0].where as Record<string, unknown>;
        expect(where.sourceType).toBe("OPERASIONAL");
    });

    it("pagination baris karyawan + filter server + faset divisi", async () => {
        monitorIds(["ID-007"]);
        const rows = [
            taskRow({ id: "t-a", assignees: [{ employeeId: "ID-007", status: "OPEN", employee: emp("Tujuh") }] }),
            taskRow({ id: "t-b", assignees: [{ employeeId: "ID-008", status: "OPEN", employee: emp("Delapan") }] }),
        ];
        mocked.meetingTask.findMany.mockResolvedValueOnce(rows as never).mockResolvedValueOnce([] as never);
        const page1 = await getKinerjaPantau(empSession(), { limit: 1, page: 1 });
        expect(page1.total).toBe(2);
        expect(page1.totalPages).toBe(2);
        expect(page1.data).toHaveLength(1);
        expect(page1.divisions).toEqual(["Operasional"]);
        mocked.meetingTask.findMany.mockResolvedValueOnce(rows as never).mockResolvedValueOnce([] as never);
        const page2 = await getKinerjaPantau(empSession(), { limit: 1, page: 99 });
        expect(page2.page).toBe(2);
        expect(page2.data[0].employeeId).not.toBe(page1.data[0].employeeId);
        mocked.meetingTask.findMany.mockResolvedValueOnce(rows as never).mockResolvedValueOnce([] as never);
        const searched = await getKinerjaPantau(empSession(), { q: "delapan" });
        expect(searched.total).toBe(1);
        expect(searched.data[0].employeeId).toBe("ID-008");
    });

    it("tanggal tidak valid memakai bulan berjalan", async () => {
        monitorIds(["ID-007"]);
        mocked.meetingTask.findMany.mockResolvedValueOnce([] as never).mockResolvedValueOnce([] as never);
        const out = await getKinerjaPantau(empSession(), { from: "salah", to: "salah" });
        expect(out.period.from).toMatch(/^\d{4}-\d{2}-01$/);
        expect(out.data).toEqual([]);
        expect(out.summary.totalEmployees).toBe(0);
        expect(out.focusCounts).toEqual({ all: 0, attention: 0, onProgress: 0, onTime: 0 });
    });

    it("menyusun timeline lengkap baca-saja, stepper, privasi lampiran, dan summary fokus server", async () => {
        monitorIds(["ID-007"]);
        const now = Date.now();
        const opDone = taskRow({
            id: "t-op-full",
            title: "Audit stok gudang",
            detail: "Cek seluruh rak utama dan foto berita acara.",
            sourceType: "OPERASIONAL",
            appointmentId: null,
            appointment: null,
            createdAt: new Date(now - 10 * DAY),
            assignerEmployeeId: "ID-001",
            assigner: { name: "Ir. Budi Santoso, M.T." },
            assignees: [
                {
                    employeeId: "ID-007",
                    status: "SELESAI",
                    acceptanceRespondedAt: new Date(now - 9 * DAY),
                    completedAt: new Date(now - 2 * DAY),
                    employee: emp("Ani Wijaya, S.T."),
                },
            ],
            deadlineHistory: [
                { sequence: 1, deadlineDate: new Date(now + 1 * DAY), createdAt: new Date(now - 10 * DAY), createdBy: "ID-001", reason: null },
                { sequence: 2, deadlineDate: new Date(now + 4 * DAY), createdAt: new Date(now - 7 * DAY), createdBy: "ID-001", reason: "Menunggu kiriman vendor" },
            ],
            submissions: [
                {
                    id: "sub-1",
                    employeeId: "ID-007",
                    attemptNo: 1,
                    verdict: "DIREVISI",
                    note: "Rekap awal rak A",
                    createdAt: new Date(now - 6 * DAY),
                    resubmitDueAt: new Date(now - 1 * DAY),
                    verifiedBy: "ID-001",
                    verifiedAt: new Date(now - 5 * DAY),
                    verifyNote: "Tambahkan foto rak B",
                    attachments: [{ id: "att-1" }, { id: "att-2" }],
                },
                {
                    id: "sub-2",
                    employeeId: "ID-007",
                    attemptNo: 2,
                    verdict: "DITERIMA",
                    note: "Sudah lengkap rak A & B",
                    createdAt: new Date(now - 3 * DAY),
                    resubmitDueAt: null,
                    verifiedBy: "ID-001",
                    verifiedAt: new Date(now - 2 * DAY),
                    verifyNote: "Lengkap, terima kasih",
                    attachments: [{ id: "att-3" }],
                },
            ],
        });

        const awaitingVerifyTask = taskRow({
            id: "t-await-verify",
            title: "Laporan mingguan",
            createdAt: new Date(now - 4 * DAY),
            assignees: [
                {
                    employeeId: "ID-008",
                    status: "ON_PROGRESS",
                    employee: emp("Citra Dewi"),
                },
            ],
            deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now + 2 * DAY), createdAt: new Date(now - 4 * DAY) }],
            submissions: [
                {
                    id: "sub-c1",
                    employeeId: "ID-008",
                    attemptNo: 1,
                    verdict: "PENDING",
                    note: "Sudah diunggah",
                    createdAt: new Date(now - 1 * DAY),
                    resubmitDueAt: null,
                    attachments: [{ id: "att-c1" }],
                },
            ],
        });

        const overdueTask = taskRow({
            id: "t-late",
            title: "Perbaikan SOP",
            createdAt: new Date(now - 8 * DAY),
            assignees: [
                {
                    employeeId: "ID-009",
                    status: "OPEN",
                    employee: emp("Dedi Pratama"),
                },
            ],
            deadlineHistory: [{ sequence: 1, deadlineDate: new Date(now - 2 * DAY), createdAt: new Date(now - 8 * DAY) }],
            submissions: [],
        });

        mocked.meetingTask.findMany
            .mockResolvedValueOnce([opDone, awaitingVerifyTask, overdueTask] as never)
            .mockResolvedValueOnce([] as never);

        const out = await getKinerjaPantau(empSession(), {});
        expect(out.summary).toMatchObject({
            totalEmployees: 3,
            totalTasks: 3,
            tepat: 2,
            overdue: 1,
            tunggakan: 1,
            awaitingVerification: 1,
        });
        expect(out.focusCounts).toEqual({
            all: 3,
            attention: 1,
            onProgress: 0,
            onTime: 2,
        });

        const aniRow = out.data.find((r) => r.employeeId === "ID-007")!;
        const task = aniRow.tasks[0];
        expect(task.workflowStage).toBe("COMPLETED");
        expect(task.extensionsCount).toBe(1);
        expect(task.revisionCount).toBe(1);
        expect(task.submissionCount).toBe(2);
        expect(task.detail).toBe("Cek seluruh rak utama dan foto berita acara.");
        expect(task.progressSteps.map((s) => `${s.label}:${s.state}`)).toEqual([
            "Disetujui:done",
            "Dikerjakan:done",
            "Verifikasi:done",
            "Selesai:done",
        ]);
        expect(task.timeline.map((e) => e.kind)).toEqual([
            "CREATED",
            "ACCEPTED",
            "DEADLINE_EXTENDED",
            "SUBMITTED",
            "REVISION_REQUESTED",
            "SUBMITTED",
            "VERIFIED_DONE",
        ]);
        const firstSubmitEvent = task.timeline.find((e) => e.kind === "SUBMITTED");
        expect(firstSubmitEvent?.meta?.attachmentsCount).toBe(2);
        // Privasi ketat: tidak ada filePath atau attachment ID yang bocor di payload JSON.
        const serialized = JSON.stringify(task);
        expect(serialized).not.toContain("att-1");
        expect(serialized).not.toContain("filePath");

        const citraRow = out.data.find((r) => r.employeeId === "ID-008")!;
        expect(citraRow.awaitingVerification).toBe(1);
        expect(citraRow.tasks[0].workflowStage).toBe("AWAITING_VERIFICATION");
        expect(citraRow.tasks[0].progressSteps[2]).toEqual({ key: "verify", label: "Verifikasi", state: "active" });

        // Filter fokus ATTENTION hanya menampilkan karyawan dengan overdue/tunggakan, namun focusCounts tetap utuh.
        mocked.meetingTask.findMany
            .mockResolvedValueOnce([opDone, awaitingVerifyTask, overdueTask] as never)
            .mockResolvedValueOnce([] as never);
        const attentionOnly = await getKinerjaPantau(empSession(), { focus: "ATTENTION" });
        expect(attentionOnly.total).toBe(1);
        expect(attentionOnly.data[0].employeeId).toBe("ID-009");
        expect(attentionOnly.focusCounts).toEqual({ all: 3, attention: 1, onProgress: 0, onTime: 2 });
    });
});
