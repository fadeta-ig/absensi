// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EmployeeTeamLeaveCalendar, {
    clearTeamLeaveCalendarCache,
} from "@/components/employee/EmployeeTeamLeaveCalendar";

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

describe("EmployeeTeamLeaveCalendar (anchored popover UX)", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        clearTeamLeaveCalendarCache();
        mockUseGlobalHolidays.mockImplementation((year: number) => buildHolidayMap(year));
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("opens anchored popover on date click with smart top/bottom placement, (CUTI) rows, holidays, dismiss, and month cache", async () => {
        fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("year=2026&month=12")) {
                return new Response(
                    JSON.stringify({
                        year: 2026,
                        month: 12,
                        serverWibDate: "2026-12-05",
                        items: [
                            {
                                id: "lv-today",
                                name: "Arif Chandra Setiawan",
                                startDate: "2026-12-05",
                                endDate: "2026-12-05",
                            },
                            {
                                id: "lv-xmas-1",
                                name: "Anang Siswanto",
                                startDate: "2026-12-24",
                                endDate: "2026-12-24",
                            },
                            {
                                id: "lv-xmas-2",
                                name: "Daffa Fakhuddin Arrozy",
                                startDate: "2026-12-24",
                                endDate: "2026-12-24",
                            },
                        ],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }
            if (url.includes("year=2027&month=1")) {
                return new Response(
                    JSON.stringify({
                        year: 2027,
                        month: 1,
                        serverWibDate: "2026-12-05",
                        items: [
                            {
                                id: "lv-jan",
                                name: "Anang Siswanto",
                                startDate: "2027-01-22",
                                endDate: "2027-01-22",
                            },
                        ],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }
            return new Response(JSON.stringify({ items: [] }), { status: 200 });
        });

        const user = userEvent.setup();
        render(<EmployeeTeamLeaveCalendar serverWibDate="2026-12-05" />);

        // Neutral heading ("Kalender"), compact initial state without open popover
        expect(screen.getByRole("heading", { name: "Kalender" })).toBeInTheDocument();
        expect(screen.queryByText("Kalender Cuti")).not.toBeInTheDocument();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // "Hari ini" button is hidden on the current month; clicking today's date cell opens popover (Row 0 -> bottom placement)
        expect(screen.queryByRole("button", { name: "Kembali ke bulan ini" })).not.toBeInTheDocument();
        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });
        const dec5Btn = document.querySelector('button[data-date="2026-12-05"]') as HTMLElement;
        await user.click(dec5Btn);

        const todayDialog = screen.getByRole("dialog");
        expect(todayDialog).toHaveAttribute("data-placement", "bottom");
        expect(within(todayDialog).getByText("Arif Chandra Setiawan")).toBeInTheDocument();
        expect(within(todayDialog).getByText("(CUTI)")).toBeInTheDocument();
        expect(within(todayDialog).getByText("1 orang")).toBeInTheDocument();
        expect(within(todayDialog).queryByText("Tahunan")).not.toBeInTheDocument();
        expect(within(todayDialog).queryByText("Sakit")).not.toBeInTheDocument();
        expect(within(todayDialog).queryByText("Pribadi")).not.toBeInTheDocument();

        // Tap bottom-row date (24 Desember) -> popover flips above ("top") and updates directly
        const dec24Btn = document.querySelector('button[data-date="2026-12-24"]') as HTMLElement;
        await user.click(dec24Btn);

        const dec24Dialog = screen.getByRole("dialog");
        expect(dec24Dialog).toHaveAttribute("data-placement", "top");
        expect(within(dec24Dialog).getByText("Anang Siswanto")).toBeInTheDocument();
        expect(within(dec24Dialog).getByText("Daffa Fakhuddin Arrozy")).toBeInTheDocument();
        expect(within(dec24Dialog).getAllByText("(CUTI)")).toHaveLength(2);
        expect(within(dec24Dialog).getByText("2 orang")).toBeInTheDocument();

        // Tap 25 Desember -> shows national holiday cleanly
        const dec25Btn = document.querySelector('button[data-date="2026-12-25"]') as HTMLElement;
        await user.click(dec25Btn);
        expect(screen.getByText("Libur Nasional: Hari Raya Natal")).toBeInTheDocument();

        // Tap 26 Desember -> joint-leave name is not duplicated
        const dec26Btn = document.querySelector('button[data-date="2026-12-26"]') as HTMLElement;
        await user.click(dec26Btn);
        expect(screen.getByText("Cuti Bersama Hari Raya Natal")).toBeInTheDocument();

        // Close via Escape key
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Navigate to next month (Januari 2027) -> fetches Jan 2027; click Jan 1 & Jan 22
        await user.click(screen.getByRole("button", { name: "Bulan berikutnya" }));
        expect(screen.getByText("Januari 2027")).toBeInTheDocument();

        const jan1Btn = document.querySelector('button[data-date="2027-01-01"]') as HTMLElement;
        await user.click(jan1Btn);
        expect(await screen.findByText("Libur Nasional: Tahun Baru 2027 Masehi")).toBeInTheDocument();

        const jan22Btn = document.querySelector('button[data-date="2027-01-22"]') as HTMLElement;
        await user.click(jan22Btn);
        expect(await screen.findByText("Anang Siswanto")).toBeInTheDocument();

        // Close via explicit close button inside mini modal
        await user.click(screen.getByRole("button", { name: "Tutup detail tanggal" }));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Jump back to "Hari ini" -> reuses Dec 2026 cache without firing a 3rd fetch and hides the button again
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
                        serverWibDate: "2026-12-05",
                        items: [],
                    }),
                    { status: 200 },
                ),
            );

        const user = userEvent.setup();
        render(<EmployeeTeamLeaveCalendar serverWibDate="2026-12-05" />);

        const dec10Btn = document.querySelector('button[data-date="2026-12-10"]') as HTMLElement;
        await user.click(dec10Btn);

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
});
