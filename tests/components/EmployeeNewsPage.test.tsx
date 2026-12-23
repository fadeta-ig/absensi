// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navMocks = vi.hoisted(() => ({
    replace: vi.fn(),
    queryId: null as string | null,
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: navMocks.replace }),
    useSearchParams: () => ({
        get: (key: string) => (key === "id" ? navMocks.queryId : null),
    }),
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (_res: Response, fallback: string) => fallback),
}));

import EmployeeNewsPage from "@/app/employee/news/page";

const SAMPLE_NEWS = [
    {
        id: "news-agenda-img",
        title: "Townhall Akhir Tahun WIG",
        content: "Harap seluruh tim hadir tepat waktu di aula lantai 2.",
        category: "event",
        author: "Tim HR",
        createdAt: "2026-12-09T02:00:00.000Z",
        isPinned: true,
        mediaUrl: "/uploads/poster-townhall.png",
        mediaName: "poster-townhall.png",
        audience: "ALL",
        eventStartDate: "2026-12-18",
        eventEndDate: "2026-12-19",
    },
    {
        id: "news-private",
        title: "Briefing Khusus Divisi IT",
        content: "Pembahasan migrasi server produksi.",
        category: "announcement",
        author: "Tim HR",
        createdAt: "2026-12-08T02:00:00.000Z",
        isPinned: false,
        mediaUrl: null,
        mediaName: null,
        audience: "SELECTED",
        eventStartDate: "2026-12-20",
        eventEndDate: "2026-12-20",
    },
];

describe("EmployeeNewsPage (ResponsiveSheet detail + lightbox Escape safety)", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        navMocks.queryId = null;
        window.sessionStorage.clear();
        fetchMock.mockResolvedValue(
            new Response(JSON.stringify(SAMPLE_NEWS), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            }),
        );
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        document.body.style.overflow = "";
    });

    it("auto-opens ResponsiveSheet from ?id= deep-link, keeps sheet open when closing nested image lightbox via Escape, and cleans URL without refetching", async () => {
        navMocks.queryId = "news-agenda-img";
        const user = userEvent.setup();

        render(<EmployeeNewsPage />);

        const sheet = await screen.findByRole("dialog", { name: "Townhall Akhir Tahun WIG" });
        expect(within(sheet).getByText(/Harap seluruh tim hadir/i)).toBeInTheDocument();
        expect(within(sheet).getByText(/Agenda: 18–19 Des 2026/i)).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // Open nested fullscreen image preview on top of ResponsiveSheet
        await user.click(within(sheet).getByRole("button", { name: "Perbesar Gambar" }));
        const lightbox = screen.getByRole("dialog", { name: "Pratinjau gambar lampiran" });
        expect(lightbox).toBeInTheDocument();

        // First Escape closes ONLY the lightbox; underlying ResponsiveSheet must remain open!
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("dialog", { name: "Pratinjau gambar lampiran" })).not.toBeInTheDocument();
        expect(screen.getByRole("dialog", { name: "Townhall Akhir Tahun WIG" })).toBeInTheDocument();

        // Second Escape closes the ResponsiveSheet and cleans ?id= without triggering another fetch
        await user.keyboard("{Escape}");
        await waitFor(() => {
            expect(screen.queryByRole("dialog", { name: "Townhall Akhir Tahun WIG" })).not.toBeInTheDocument();
        });
        expect(navMocks.replace).toHaveBeenCalledWith("/employee/news", { scroll: false });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("opens ResponsiveSheet when clicking a news card and handles SPA ?id= transitions without refetching", async () => {
        const user = userEvent.setup();
        const { rerender } = render(<EmployeeNewsPage />);

        const privateCard = await screen.findByRole("button", { name: /Briefing Khusus Divisi IT/i });
        await user.click(privateCard);

        const sheet = screen.getByRole("dialog", { name: "Briefing Khusus Divisi IT" });
        expect(within(sheet).getByText("Khusus Anda")).toBeInTheDocument();
        expect(within(sheet).getByText("Pembahasan migrasi server produksi.")).toBeInTheDocument();

        await user.click(within(sheet).getByRole("button", { name: "Tutup detail berita" }));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Simulate in-page SPA deep-link (?id=news-agenda-img) while already on /employee/news
        navMocks.queryId = "news-agenda-img";
        rerender(<EmployeeNewsPage />);
        expect(screen.getByRole("dialog", { name: "Townhall Akhir Tahun WIG" })).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("filters private/targeted news via the Khusus Anda chip and shows a resettable empty state when none exist", async () => {
        const user = userEvent.setup();
        render(<EmployeeNewsPage />);

        await screen.findByRole("button", { name: /Townhall Akhir Tahun WIG/i });

        const filterBar = screen.getByRole("group", { name: "Filter kategori dan audiens berita" });
        const privateFilterBtn = within(filterBar).getByRole("button", { name: /Khusus Anda/i });
        expect(privateFilterBtn).toHaveAttribute("aria-pressed", "false");
        expect(within(privateFilterBtn).getByText("1")).toBeInTheDocument();

        await user.click(privateFilterBtn);
        expect(privateFilterBtn).toHaveAttribute("aria-pressed", "true");
        expect(window.sessionStorage.getItem("employee-news-filter")).toBe("private");
        expect(screen.getByRole("button", { name: /Briefing Khusus Divisi IT/i })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Townhall Akhir Tahun WIG/i })).not.toBeInTheDocument();

        // Empty state when an employee has only public news
        cleanup();
        window.sessionStorage.clear();
        fetchMock.mockResolvedValueOnce(
            new Response(JSON.stringify([SAMPLE_NEWS[0]]), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            }),
        );
        render(<EmployeeNewsPage />);
        await screen.findByRole("button", { name: /Townhall Akhir Tahun WIG/i });

        const emptyFilterBar = screen.getByRole("group", { name: "Filter kategori dan audiens berita" });
        await user.click(within(emptyFilterBar).getByRole("button", { name: /Khusus Anda/i }));
        expect(screen.getByText("Belum ada berita khusus untuk Anda")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Lihat semua berita" }));
        expect(screen.getByRole("button", { name: /Townhall Akhir Tahun WIG/i })).toBeInTheDocument();
    });

    it("renders pinned news in the Disematkan oleh HR section above strictly newest-first regular news", async () => {
        fetchMock.mockResolvedValueOnce(
            new Response(
                JSON.stringify([
                    {
                        id: "reg-older",
                        title: "Info Lama Biasa",
                        content: "Konten lama",
                        category: "general",
                        author: "Tim HR",
                        createdAt: "2026-11-01T02:00:00.000Z",
                        isPinned: false,
                        audience: "ALL",
                    },
                    {
                        id: "reg-newest",
                        title: "Pengumuman Paling Baru Hari Ini",
                        content: "Baru saja diterbitkan",
                        category: "announcement",
                        author: "Tim HR",
                        createdAt: "2026-12-23T08:00:00.000Z",
                        isPinned: false,
                        audience: "ALL",
                    },
                    {
                        id: "pin-older",
                        title: "Kebijakan Cuti Disematkan",
                        content: "Penting untuk dibaca",
                        category: "policy",
                        author: "Tim HR",
                        createdAt: "2026-12-01T02:00:00.000Z",
                        isPinned: true,
                        audience: "ALL",
                    },
                    {
                        id: "pin-newer",
                        title: "Pengumuman Presensi Disematkan",
                        content: "Lebih baru dan disematkan",
                        category: "announcement",
                        author: "Tim HR",
                        createdAt: "2026-12-15T02:00:00.000Z",
                        isPinned: true,
                        audience: "ALL",
                    },
                ]),
                { status: 200, headers: { "Content-Type": "application/json" } },
            ),
        );

        render(<EmployeeNewsPage />);

        await screen.findByText("Pengumuman Paling Baru Hari Ini");
        expect(fetchMock).toHaveBeenCalledWith(
            "/api/news",
            expect.objectContaining({ cache: "no-store" }),
        );

        const pinnedSection = screen.getByRole("region", { name: "Berita disematkan oleh HR" });
        const regularSection = screen.getByRole("region", { name: "Berita terbaru" });

        const pinnedButtons = within(pinnedSection).getAllByRole("button");
        expect(pinnedButtons.map((b) => b.textContent)).toEqual([
            expect.stringContaining("Pengumuman Presensi Disematkan"),
            expect.stringContaining("Kebijakan Cuti Disematkan"),
        ]);
        expect(within(pinnedSection).getAllByText("Disematkan")).toHaveLength(2);

        const regularButtons = within(regularSection).getAllByRole("button");
        expect(regularButtons.map((b) => b.textContent)).toEqual([
            expect.stringContaining("Pengumuman Paling Baru Hari Ini"),
            expect.stringContaining("Info Lama Biasa"),
        ]);
    });
});
