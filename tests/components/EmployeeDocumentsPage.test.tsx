// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DocumentsPage from "@/app/employee/documents/page";

const mockToast = vi.fn();

vi.mock("@/components/Toast", () => ({
    useToast: () => mockToast,
}));

vi.mock("@/hooks/useEmployeeDraft", () => ({
    useEmployeeDraft: () => ({
        restored: false,
        clearDraft: vi.fn(),
        discardDraft: vi.fn(),
    }),
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (_res: Response, fallback: string) => fallback),
}));

describe("EmployeeDocumentsPage", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("renders minimalist history with status filters, zero redundant banners, and submits via ResponsiveSheet", async () => {
        fetchMock.mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
            if (init?.method === "POST") {
                const body = JSON.parse(String(init.body)) as { type: string; purpose: string };
                return new Response(
                    JSON.stringify({
                        id: "req-new",
                        type: body.type,
                        purpose: body.purpose,
                        status: "PENDING",
                        notes: null,
                        createdAt: "2026-12-05T07:00:00.000Z",
                        updatedAt: "2026-12-05T07:00:00.000Z",
                    }),
                    { status: 201, headers: { "Content-Type": "application/json" } },
                );
            }

            return new Response(
                JSON.stringify([
                    {
                        id: "req-1",
                        type: "SK_KERJA",
                        purpose: "Pengajuan KPR Bank Mandiri",
                        status: "READY",
                        notes: "Silakan ambil di ruang HR.",
                        createdAt: "2026-12-01T07:00:00.000Z",
                        updatedAt: "2026-12-02T07:00:00.000Z",
                    },
                    {
                        id: "req-2",
                        type: "BPJS",
                        purpose: "Klaim fasilitas kesehatan",
                        status: "REJECTED",
                        notes: "Nomor peserta belum lengkap.",
                        createdAt: "2026-12-03T07:00:00.000Z",
                        updatedAt: "2026-12-03T08:00:00.000Z",
                    },
                ]),
                { status: 200, headers: { "Content-Type": "application/json" } },
            );
        });

        const user = userEvent.setup();
        render(<DocumentsPage />);

        expect(await screen.findByText("Pengajuan KPR Bank Mandiri")).toBeInTheDocument();
        expect(screen.getByText("Klaim fasilitas kesehatan")).toBeInTheDocument();

        // No bloated static "Cara Kerja" box or duplicate rejected banner
        expect(screen.queryByText("Cara Kerja")).not.toBeInTheDocument();
        expect(screen.queryByText("Permintaan ini ditolak oleh HR")).not.toBeInTheDocument();

        // Filter by Siap
        await user.click(screen.getByRole("button", { name: "Siap (1)" }));
        expect(screen.getByText("Pengajuan KPR Bank Mandiri")).toBeInTheDocument();
        expect(screen.queryByText("Klaim fasilitas kesehatan")).not.toBeInTheDocument();

        // Open request sheet
        await user.click(screen.getByRole("button", { name: /Minta Surat/i }));
        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByText("Permintaan Surat")).toBeInTheDocument();

        // Zero redundant selection indicators inside modal
        expect(within(dialog).queryByText("Dipilih")).not.toBeInTheDocument();
        expect(within(dialog).queryByText("Siap Dibuat")).not.toBeInTheDocument();
        expect(within(dialog).queryByText("Surat yang dipilih:")).not.toBeInTheDocument();

        // Select "Keterangan Penghasilan"
        const incomeRadio = within(dialog).getByRole("radio", { name: /Keterangan Penghasilan/i });
        await user.click(incomeRadio);
        expect(incomeRadio).toHaveAttribute("aria-checked", "true");

        // Purpose validation (<5 chars disables submit and shows gentle inline hint)
        const textarea = within(dialog).getByLabelText("Keperluan Surat");
        const submitBtn = within(dialog).getByRole("button", { name: /Kirim Permintaan/i });
        await user.type(textarea, "KPR");
        expect(submitBtn).toBeDisabled();
        expect(
            within(dialog).getByText("Minimal 5 karakter agar HR memahami keperluan surat."),
        ).toBeInTheDocument();

        // Valid purpose enables submit & sends POST
        await user.clear(textarea);
        await user.type(textarea, "Pengajuan KPR Bank BCA");
        expect(submitBtn).toBeEnabled();
        await user.click(submitBtn);

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
        expect(await screen.findByText("Pengajuan KPR Bank BCA")).toBeInTheDocument();
        expect(mockToast).toHaveBeenCalledWith("Permintaan surat berhasil dikirim ke HR.", "success");
    });

    it("shows recoverable error state when loading fails and retries cleanly", async () => {
        fetchMock
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ error: "Server sibuk" }), { status: 500 }),
            )
            .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

        const user = userEvent.setup();
        render(<DocumentsPage />);

        expect(await screen.findByText("Gagal memuat data surat")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Coba lagi" }));

        expect(await screen.findByText("Belum ada permintaan surat")).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
