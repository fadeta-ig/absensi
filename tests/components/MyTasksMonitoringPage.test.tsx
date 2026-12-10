// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: pushMock }),
}));

vi.mock("next/link", () => ({
    default: ({
        href,
        children,
        ...props
    }: {
        href: string;
        children: React.ReactNode;
        [key: string]: unknown;
    }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (res: Response, fallback: string) => {
        try {
            const payload = (await res.json()) as { error?: string };
            return payload.error || fallback;
        } catch {
            return fallback;
        }
    }),
}));

import MeetingMonitorPage from "@/app/employee/my-tasks/monitoring/page";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

function buildMonitoringPayload() {
    return {
        success: true,
        period: { from: "2026-12-01", to: "2026-12-31" },
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
        divisions: ["Operasional", "Keuangan"],
        summary: {
            totalEmployees: 2,
            totalTasks: 3,
            tepat: 1,
            overdue: 1,
            tunggakan: 2,
            onProgress: 1,
            awaitingVerification: 1,
            avgKetepatan: 50,
        },
        focusCounts: {
            all: 2,
            attention: 1,
            onProgress: 1,
            onTime: 1,
        },
        tunggakanLalu: [
            { month: "2026-11", label: "November 2026", taskCount: 2, employeeCount: 1 },
        ],
        data: [
            {
                employeeId: "ID-007",
                name: "Ir. Budi Santoso, S.T.",
                division: "Operasional",
                department: "Produksi",
                total: 2,
                tepat: 1,
                overdue: 1,
                tunggakan: 1,
                onProgress: 0,
                awaitingVerification: 1,
                tingkatKetepatan: 50,
                rataPengumpulan: 1,
                tasks: [
                    {
                        taskId: "task-meet-1",
                        title: "Susun laporan audit mesin",
                        detail: "Sertakan hasil inspeksi seluruh lini produksi.",
                        sourceType: "APPOINTMENTS",
                        meetingId: "meet-99",
                        meetingTitle: "Rapat Evaluasi Bulanan",
                        assignerEmployeeId: "ID-001",
                        assignerName: "Drs. Hendra Wijaya",
                        createdAt: "2026-12-01T02:00:00.000Z",
                        deadline: "2026-12-05",
                        initialDeadlineAt: "2026-12-05T10:00:00.000Z",
                        activeDeadlineAt: "2026-12-08T10:00:00.000Z",
                        resubmitDueAt: "2026-12-10T16:59:00.000Z",
                        submittedAt: "2026-12-06T03:00:00.000Z",
                        completedAt: null,
                        assigneeStatus: "OPEN",
                        status: "Overdue",
                        selisihHari: -1,
                        masihBerjalan: false,
                        belumTuntas: true,
                        extensionsCount: 1,
                        revisionCount: 1,
                        submissionCount: 1,
                        workflowStage: "NEEDS_REVISION",
                        progressSteps: [
                            { key: "created", label: "Dibuat", state: "done" },
                            { key: "work", label: "Revisi", state: "active" },
                            { key: "verify", label: "Verifikasi", state: "todo" },
                            { key: "done", label: "Selesai", state: "todo" },
                        ],
                        currentProgressHeadline: "Revisi ke-1 melewati tenggat (10 Des, 23.59 WIB)",
                        lastActivityAt: "2026-12-07T04:00:00.000Z",
                        timeline: [
                            {
                                id: "ev-1",
                                kind: "CREATED",
                                title: "Tugas dibuat dari E-Meeting",
                                detail: "Meeting: Rapat Evaluasi Bulanan",
                                actorLabel: "Hendra Wijaya",
                                timestamp: "2026-12-01T02:00:00.000Z",
                                tone: "neutral",
                            },
                            {
                                id: "ev-2",
                                kind: "DEADLINE_EXTENDED",
                                title: "Tenggat diperpanjang",
                                detail: "Menunggu data vendor",
                                actorLabel: "Hendra Wijaya",
                                timestamp: "2026-12-04T03:00:00.000Z",
                                tone: "warning",
                                meta: {
                                    sequence: 2,
                                    newDeadlineAt: "2026-12-08T10:00:00.000Z",
                                },
                            },
                            {
                                id: "ev-3",
                                kind: "SUBMITTED",
                                title: "Hasil kerja dikumpulkan",
                                detail: "Lampiran hasil inspeksi awal",
                                actorLabel: "Budi Santoso",
                                timestamp: "2026-12-06T03:00:00.000Z",
                                tone: "info",
                                meta: {
                                    attemptNo: 1,
                                    attachmentsCount: 2,
                                },
                            },
                            {
                                id: "ev-4",
                                kind: "REVISION_REQUESTED",
                                title: "Diminta revisi (percobaan ke-1)",
                                detail: "Mohon lengkapi tabel kalibrasi",
                                actorLabel: "Hendra Wijaya",
                                timestamp: "2026-12-07T04:00:00.000Z",
                                tone: "danger",
                                meta: {
                                    attemptNo: 1,
                                    resubmitDueAt: "2026-12-10T16:59:00.000Z",
                                },
                            },
                        ],
                    },
                    {
                        taskId: "task-op-2",
                        title: "Cek stok alat kerja",
                        detail: null,
                        sourceType: "OPERASIONAL",
                        meetingId: null,
                        meetingTitle: "Operasional",
                        assignerEmployeeId: "ID-002",
                        assignerName: "Siti Aminah",
                        createdAt: "2026-12-02T01:00:00.000Z",
                        deadline: "2026-12-12",
                        initialDeadlineAt: "2026-12-12T10:00:00.000Z",
                        activeDeadlineAt: "2026-12-12T10:00:00.000Z",
                        resubmitDueAt: null,
                        submittedAt: "2026-12-09T04:00:00.000Z",
                        completedAt: null,
                        assigneeStatus: "ON_PROGRESS",
                        status: "Tepat Waktu",
                        selisihHari: 3,
                        masihBerjalan: false,
                        belumTuntas: false,
                        extensionsCount: 0,
                        revisionCount: 0,
                        submissionCount: 1,
                        workflowStage: "AWAITING_VERIFICATION",
                        progressSteps: [
                            { key: "accepted", label: "Disetujui", state: "done" },
                            { key: "work", label: "Dikerjakan", state: "done" },
                            { key: "verify", label: "Verifikasi", state: "active" },
                            { key: "done", label: "Selesai", state: "todo" },
                        ],
                        currentProgressHeadline: "Sudah dikumpulkan · Menunggu verifikasi Siti Aminah",
                        lastActivityAt: "2026-12-09T04:00:00.000Z",
                        timeline: [
                            {
                                id: "op-ev-1",
                                kind: "CREATED",
                                title: "Tugas operasional dibuat",
                                detail: null,
                                actorLabel: "Siti Aminah",
                                timestamp: "2026-12-02T01:00:00.000Z",
                                tone: "neutral",
                            },
                            {
                                id: "op-ev-2",
                                kind: "SUBMITTED",
                                title: "Hasil kerja dikumpulkan",
                                detail: "Stok aman",
                                actorLabel: "Budi Santoso",
                                timestamp: "2026-12-09T04:00:00.000Z",
                                tone: "info",
                                meta: { attemptNo: 1, attachmentsCount: 1 },
                            },
                        ],
                    },
                ],
            },
        ],
    };
}

describe("MyTasksMonitoringPage (Mobile Timeline UX)", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        document.body.style.overflow = "";
    });

    it("menampilkan empty state akses ditolak jika bukan pemantau", async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse({ data: { canMonitor: false } }));

        render(<MeetingMonitorPage />);

        expect(await screen.findByText("Anda belum bisa membuka halaman ini")).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("menampilkan ringkasan eksekutif, kartu tugas ber-stepper, dan membuka sheet timeline baca-saja tanpa tombol tutup ganda", async () => {
        const user = userEvent.setup();
        const payload = buildMonitoringPayload();

        fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/api/my-tasks/capabilities")) {
                return jsonResponse({ data: { canMonitor: true } });
            }
            if (url.includes("/api/my-tasks/monitoring")) {
                return jsonResponse(payload);
            }
            return jsonResponse({}, 404);
        });

        render(<MeetingMonitorPage />);

        // Ringkasan eksekutif & banner tunggakan bulan lalu tampil
        expect(await screen.findByText("Ringkasan Periode")).toBeInTheDocument();
        expect(screen.getByText("November 2026 · 2 tugas (1 karyawan)")).toBeInTheDocument();
        expect(screen.getByText(/menunggu verifikasi pemberi/i)).toBeInTheDocument();

        // Kartu karyawan dengan nama tanpa gelar
        expect(screen.getByText("Budi Santoso")).toBeInTheDocument();

        // Buka daftar tugas karyawan
        await user.click(screen.getByRole("button", { name: /Lihat 2 tugas & timeline/i }));

        // Kartu tugas tampil dengan headline & tombol Detail & Timeline
        expect(screen.getByText("Susun laporan audit mesin")).toBeInTheDocument();
        expect(screen.getByText("Revisi ke-1 melewati tenggat (10 Des, 23.59 WIB)")).toBeInTheDocument();
        expect(screen.getByText("Cek stok alat kerja")).toBeInTheDocument();

        // Buka Detail & Timeline untuk tugas E-Meeting (4 aktivitas)
        await user.click(screen.getByRole("button", { name: /Detail & Timeline \(4\)/i }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Susun laporan audit mesin")).toBeInTheDocument();
        expect(within(dialog).getByText("Sertakan hasil inspeksi seluruh lini produksi.")).toBeInTheDocument();
        expect(within(dialog).getByText("Timeline Progres Lengkap")).toBeInTheDocument();
        expect(within(dialog).getByText("4 aktivitas")).toBeInTheDocument();
        expect(within(dialog).getByText("Menunggu data vendor")).toBeInTheDocument();
        expect(within(dialog).getByText("Mohon lengkapi tabel kalibrasi")).toBeInTheDocument();
        expect(within(dialog).getByText("2 lampiran dikumpulkan")).toBeInTheDocument();

        // Link navigasi E-Meeting tersedia
        expect(within(dialog).getByRole("link", { name: /Detail E-Meeting/i })).toHaveAttribute(
            "href",
            "/employee/appointments/detail/meet-99"
        );
        expect(within(dialog).getByRole("link", { name: /Riwayat Meeting/i })).toHaveAttribute(
            "href",
            "/employee/appointments/detail/meet-99/history"
        );

        // Privasi ketat: tidak ada tautan unduh lampiran
        const links = within(dialog).getAllByRole("link");
        expect(links.every((a) => !a.getAttribute("href")?.includes("attachment"))).toBe(true);

        // Tanpa tombol "Tutup" ganda di footer: hanya tombol X di header
        expect(within(dialog).queryByRole("button", { name: /^Tutup$/i })).not.toBeInTheDocument();
        const closeBtn = within(dialog).getByRole("button", { name: "Tutup detail tugas" });
        await user.click(closeBtn);
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });

        // Klik tab fokus "Perlu Perhatian" memicu query focus=ATTENTION ke server
        await user.click(screen.getByRole("tab", { name: /Perlu Perhatian/i }));
        await waitFor(() => {
            const urls = fetchMock.mock.calls.map((c) => String(c[0]));
            expect(urls.some((u) => u.includes("focus=ATTENTION"))).toBe(true);
        });

        // Klik sumber "Operasional" memicu query source=OPERASIONAL
        await user.click(screen.getByRole("button", { name: "Operasional" }));
        await waitFor(() => {
            const urls = fetchMock.mock.calls.map((c) => String(c[0]));
            expect(urls.some((u) => u.includes("source=OPERASIONAL"))).toBe(true);
        });

        // Buka Detail & Timeline untuk tugas Operasional (2 aktivitas): tanpa link E-Meeting
        await user.click(screen.getByRole("button", { name: /Detail & Timeline \(2\)/i }));
        const opDialog = await screen.findByRole("dialog");
        expect(within(opDialog).getByText("Cek stok alat kerja")).toBeInTheDocument();
        expect(within(opDialog).getByText(/Tidak ada catatan rincian tambahan/i)).toBeInTheDocument();
        expect(within(opDialog).queryByRole("link", { name: /Detail E-Meeting/i })).not.toBeInTheDocument();
        await user.click(within(opDialog).getByRole("button", { name: "Tutup detail tugas" }));
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });

        // Klik strip tunggakan bulan lalu melompat ke periode 2026-11
        await user.click(screen.getByRole("button", { name: /November 2026/i }));
        await waitFor(() => {
            const urls = fetchMock.mock.calls.map((c) => String(c[0]));
            expect(urls.some((u) => u.includes("from=2026-11-01") && u.includes("to=2026-11-30"))).toBe(true);
        });
    });
});
