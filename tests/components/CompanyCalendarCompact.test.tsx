// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyAuthChanged } from "@/lib/authEvents";
import { pickCellDotEvents } from "@/lib/calendar/monthGrid";
import type { CalendarEvent } from "@/lib/calendar/types";
import CompanyCalendarCompact, {
    clearCompanyCalendarCache,
} from "@/components/calendar/CompanyCalendarCompact";

const mockUseGlobalHolidays = vi.fn();

vi.mock("@/hooks/useGlobalHolidays", () => ({
    useGlobalHolidays: (...args: unknown[]) => mockUseGlobalHolidays(...args),
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (_res: Response, fallback: string) => fallback),
}));

function buildHolidayMap(year: number) {
    const map = new Map();
    if (year === 2026) {
        map.set("2026-12-25", [
            { date: "2026-12-25", name: "Hari Raya Natal", type: "national" },
        ]);
        map.set("2026-12-26", [
            { date: "2026-12-26", name: "Cuti Bersama Hari Raya Natal", type: "joint-leave" },
        ]);
    } else if (year === 2027) {
        map.set("2027-01-01", [
            { date: "2027-01-01", name: "Tahun Baru 2027 Masehi", type: "national" },
        ]);
    }
    return {
        holidays: [...map.values()].flat(),
        holidaysByDate: map,
        isLoading: false,
        error: "",
    };
}

describe("CompanyCalendarCompact (Global Calendar mobile/widget UX)", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        clearCompanyCalendarCache();
        mockUseGlobalHolidays.mockImplementation((year: number) => buildHolidayMap(year));
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("renders WITS News clickable agendas, privacy-safe (CUTI) rows, holidays, smart popover flip, and month cache", async () => {
        fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("year=2026&month=12&scope=employee")) {
                return new Response(
                    JSON.stringify({
                        year: 2026,
                        month: 12,
                        scope: "employee",
                        serverWibDate: "2026-12-05",
                        sources: ["news", "leave"],
                        failedSources: [],
                        events: [
                            {
                                id: "news:n-townhall",
                                source: "news",
                                title: "Townhall Akhir Tahun WIG",
                                startDate: "2026-12-05",
                                endDate: "2026-12-06",
                                tone: "primary",
                                badge: "Acara",
                                href: "/employee/news?id=n-townhall",
                                meta: { audience: "ALL", category: "event" },
                            },
                            {
                                id: "leave:lv-today",
                                source: "leave",
                                title: "Arif Chandra Setiawan",
                                startDate: "2026-12-05",
                                endDate: "2026-12-05",
                                tone: "info",
                                badge: "(CUTI)",
                            },
                            {
                                id: "leave:lv-xmas-1",
                                source: "leave",
                                title: "Anang Siswanto",
                                startDate: "2026-12-24",
                                endDate: "2026-12-24",
                                tone: "info",
                                badge: "(CUTI)",
                            },
                        ],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }
            if (url.includes("year=2027&month=1&scope=employee")) {
                return new Response(
                    JSON.stringify({
                        year: 2027,
                        month: 1,
                        scope: "employee",
                        serverWibDate: "2026-12-05",
                        sources: ["news", "leave"],
                        failedSources: [],
                        events: [
                            {
                                id: "news:n-jan",
                                source: "news",
                                title: "Sosialisasi KPI 2027",
                                startDate: "2027-01-22",
                                endDate: "2027-01-22",
                                tone: "primary",
                                badge: "Khusus Anda",
                                href: "/employee/news?id=n-jan",
                                meta: { audience: "SELECTED", category: "announcement" },
                            },
                        ],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }
            return new Response(JSON.stringify({ events: [] }), { status: 200 });
        });

        const user = userEvent.setup();
        render(<CompanyCalendarCompact scope="employee" serverWibDate="2026-12-05" />);

        expect(screen.getByRole("heading", { name: "Kalender" })).toBeInTheDocument();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Kembali ke bulan ini" })).not.toBeInTheDocument();

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        // Row 0 date (5 Dec) -> bottom popover showing WITS News clickable link + (CUTI)
        const dec5Btn = document.querySelector('button[data-date="2026-12-05"]') as HTMLElement;
        await user.click(dec5Btn);

        const todayDialog = screen.getByRole("dialog");
        expect(todayDialog).toHaveAttribute("data-placement", "bottom");

        const newsLink = within(todayDialog).getByRole("link", {
            name: /Townhall Akhir Tahun WIG/i,
        });
        expect(newsLink).toHaveAttribute("href", "/employee/news?id=n-townhall");
        expect(within(todayDialog).getByText("Acara")).toBeInTheDocument();
        expect(within(todayDialog).getByText("Arif Chandra Setiawan")).toBeInTheDocument();
        expect(within(todayDialog).getByText("(CUTI)")).toBeInTheDocument();
        expect(within(todayDialog).getByText("2 item")).toBeInTheDocument();

        // Bottom-row date (24 Dec) -> flips above ("top")
        const dec24Btn = document.querySelector('button[data-date="2026-12-24"]') as HTMLElement;
        await user.click(dec24Btn);
        expect(screen.getByRole("dialog")).toHaveAttribute("data-placement", "top");
        expect(within(screen.getByRole("dialog")).getByText("Anang Siswanto")).toBeInTheDocument();

        // Holiday formatting (national + joint-leave)
        await user.click(document.querySelector('button[data-date="2026-12-25"]') as HTMLElement);
        expect(screen.getByText("Libur Nasional: Hari Raya Natal")).toBeInTheDocument();

        await user.click(document.querySelector('button[data-date="2026-12-26"]') as HTMLElement);
        expect(screen.getByText("Cuti Bersama Hari Raya Natal")).toBeInTheDocument();

        // Dismiss via Escape
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Navigate to Jan 2027 -> "Hari ini" appears & fetches Jan 2027
        await user.click(screen.getByRole("button", { name: "Bulan berikutnya" }));
        expect(screen.getByText("Januari 2027")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Kembali ke bulan ini" })).toBeInTheDocument();

        await user.click(document.querySelector('button[data-date="2027-01-22"]') as HTMLElement);
        const janDialog = screen.getByRole("dialog");
        expect(await within(janDialog).findByText("Sosialisasi KPI 2027")).toBeInTheDocument();
        expect(within(janDialog).getByText("Khusus Anda")).toBeInTheDocument();

        // Jump back to "Hari ini" -> reuses Dec 2026 cache without firing a 3rd request
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await user.click(screen.getByRole("button", { name: "Kembali ke bulan ini" }));
        expect(screen.getByText("Desember 2026")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Kembali ke bulan ini" })).not.toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("shows recoverable error state inside popover and retries cleanly", async () => {
        fetchMock
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ error: "Gagal" }), { status: 500 }),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        year: 2026,
                        month: 12,
                        scope: "employee",
                        serverWibDate: "2026-12-05",
                        sources: ["news", "leave"],
                        failedSources: [],
                        events: [],
                    }),
                    { status: 200 },
                ),
            );

        const user = userEvent.setup();
        render(<CompanyCalendarCompact scope="employee" serverWibDate="2026-12-05" />);

        await user.click(document.querySelector('button[data-date="2026-12-10"]') as HTMLElement);

        const dialog = screen.getByRole("dialog");
        expect(await within(dialog).findByText("Kalender belum dapat dimuat.")).toBeInTheDocument();

        await user.click(within(dialog).getByRole("button", { name: "Coba lagi" }));

        await waitFor(() => {
            expect(
                within(screen.getByRole("dialog")).getByText("Tidak ada agenda pada tanggal ini."),
            ).toBeInTheDocument();
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("clears module cache immediately on auth change so switching users on a shared tab never leaks private agendas", async () => {
        fetchMock
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        year: 2026,
                        month: 12,
                        scope: "employee",
                        serverWibDate: "2026-12-05",
                        sources: ["news", "leave"],
                        failedSources: [],
                        events: [
                            {
                                id: "news:private-user-a",
                                source: "news",
                                title: "Agenda Rahasia User A",
                                startDate: "2026-12-05",
                                endDate: "2026-12-05",
                                tone: "primary",
                                badge: "Khusus Anda",
                                href: "/employee/news?id=private-user-a",
                                meta: { audience: "SELECTED" },
                            },
                        ],
                    }),
                    { status: 200 },
                ),
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        year: 2026,
                        month: 12,
                        scope: "employee",
                        serverWibDate: "2026-12-05",
                        sources: ["news", "leave"],
                        failedSources: [],
                        events: [],
                    }),
                    { status: 200 },
                ),
            );

        const first = render(
            <CompanyCalendarCompact scope="employee" viewerKey="user-a" serverWibDate="2026-12-05" />,
        );
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });
        first.unmount();

        // Logout broadcast must flush calendarMonthCache even after unmount
        notifyAuthChanged("logout");

        render(
            <CompanyCalendarCompact scope="employee" viewerKey="user-a" serverWibDate="2026-12-05" />,
        );
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });
    });

    it("prioritizes distinct sources in pickCellDotEvents so busy agenda days still show leave indicators", () => {
        const busyDay: CalendarEvent[] = [
            { id: "news:1", source: "news", title: "A1", startDate: "2026-12-05", endDate: "2026-12-05", tone: "primary" },
            { id: "news:2", source: "news", title: "A2", startDate: "2026-12-05", endDate: "2026-12-05", tone: "primary" },
            { id: "news:3", source: "news", title: "A3", startDate: "2026-12-05", endDate: "2026-12-05", tone: "primary" },
            { id: "leave:1", source: "leave", title: "Budi", startDate: "2026-12-05", endDate: "2026-12-05", tone: "info" },
        ];
        const dots = pickCellDotEvents(busyDay, 3);
        expect(dots.map((d) => d.source)).toEqual(["news", "leave", "news"]);
    });
});
