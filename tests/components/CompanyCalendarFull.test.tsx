// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCompanyCalendarCache } from "@/hooks/useCompanyCalendar";
import CompanyCalendarFull from "@/components/calendar/CompanyCalendarFull";

vi.mock("@/hooks/useGlobalHolidays", () => ({
    useGlobalHolidays: () => ({
        holidays: [{ date: "2026-12-25", name: "Hari Raya Natal", type: "national" }],
        holidaysByDate: new Map([
            ["2026-12-25", [{ date: "2026-12-25", name: "Hari Raya Natal", type: "national" }]],
        ]),
        isLoading: false,
        error: "",
    }),
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (_res: Response, fallback: string) => fallback),
}));

describe("CompanyCalendarFull (HR Desktop Global Calendar)", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        clearCompanyCalendarCache();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("renders multi-source chips, filters by source, opens full date detail modal, and toggles Hari ini button", async () => {
        fetchMock.mockResolvedValue(
            new Response(
                JSON.stringify({
                    year: 2026,
                    month: 12,
                    scope: "hr",
                    serverWibDate: "2026-12-09",
                    sources: ["news", "birthday", "leave"],
                    failedSources: [],
                    events: [
                        {
                            id: "news:n-1",
                            source: "news",
                            title: "Rapat Kerja Tahunan",
                            startDate: "2026-12-15",
                            endDate: "2026-12-16",
                            tone: "primary",
                            badge: "Acara",
                            href: "/dashboard/news",
                            meta: { audience: "ALL" },
                        },
                        {
                            id: "birthday:EMP005:2026",
                            source: "birthday",
                            title: "Rina Wulandari",
                            startDate: "2026-12-15",
                            endDate: "2026-12-15",
                            tone: "success",
                            badge: "Ulang Tahun",
                            href: "/dashboard/birthdays",
                        },
                        {
                            id: "leave:lv-1",
                            source: "leave",
                            title: "Budi Santoso",
                            startDate: "2026-12-15",
                            endDate: "2026-12-15",
                            tone: "warning",
                            badge: "Pending",
                            subtitle: "Cuti Tahunan (Menunggu persetujuan)",
                            href: "/dashboard/leave",
                            meta: { leaveType: "annual", status: "pending" },
                        },
                    ],
                }),
                { status: 200, headers: { "Content-Type": "application/json" } },
            ),
        );

        const user = userEvent.setup();
        render(<CompanyCalendarFull scope="hr" serverWibDate="2026-12-09" />);

        await waitFor(() => {
            expect(screen.getAllByText("Rapat Kerja Tahunan")).toHaveLength(2);
        });
        expect(screen.getByText("Rina Wulandari")).toBeInTheDocument();
        expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
        expect(screen.getByText("Hari Raya Natal")).toBeInTheDocument();

        // Filter to Agenda only -> hides birthdays & leaves
        await user.click(screen.getByRole("tab", { name: "Agenda" }));
        expect(screen.getAllByText("Rapat Kerja Tahunan")).toHaveLength(2);
        expect(screen.queryByText("Rina Wulandari")).not.toBeInTheDocument();
        expect(screen.queryByText("Budi Santoso")).not.toBeInTheDocument();

        // Switch back to Semua and open Dec 15 detail modal
        await user.click(screen.getByRole("tab", { name: "Semua" }));
        await user.click(screen.getByRole("button", { name: "Lihat detail 15 Desember 2026" }));

        const modal = screen.getByRole("dialog");
        expect(within(modal).getByText("Rapat Kerja Tahunan")).toBeInTheDocument();
        expect(within(modal).getByText("Rina Wulandari")).toBeInTheDocument();
        expect(within(modal).getByText("Budi Santoso")).toBeInTheDocument();
        expect(within(modal).getByRole("link", { name: /Buka/i })).toHaveAttribute(
            "href",
            "/dashboard/news",
        );

        await user.click(within(modal).getByRole("button", { name: "Tutup detail tanggal" }));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Stepping month reveals tactile "Hari ini" button, clicking returns cleanly
        expect(screen.queryByRole("button", { name: "Kembali ke bulan ini" })).not.toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Bulan berikutnya" }));
        expect(screen.getByText("Januari 2027")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Kembali ke bulan ini" }));
        expect(screen.getByText("Desember 2026")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Kembali ke bulan ini" })).not.toBeInTheDocument();
    });
});
