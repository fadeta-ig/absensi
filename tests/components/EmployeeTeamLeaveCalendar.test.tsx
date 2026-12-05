// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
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

describe("EmployeeTeamLeaveCalendar", () => {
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

    it("renders neutral Kalender title, (CUTI) pills without leave-type details, holidays, and caches months", async () => {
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

        // Neutral heading ("Kalender", never "Kalender Cuti")
        expect(screen.getByRole("heading", { name: "Kalender" })).toBeInTheDocument();
        expect(screen.queryByText("Kalender Cuti")).not.toBeInTheDocument();
        expect(screen.getByText("Desember 2026")).toBeInTheDocument();
        expect(screen.getByText("Tanggal Merah")).toBeInTheDocument();

        // Today's approved leave renders as Name + (CUTI) with zero private type labels
        expect(await screen.findByText("Arif Chandra Setiawan")).toBeInTheDocument();
        expect(screen.getByText("(CUTI)")).toBeInTheDocument();
        expect(screen.getByText("1 orang")).toBeInTheDocument();
        expect(screen.queryByText("Tahunan")).not.toBeInTheDocument();
        expect(screen.queryByText("Sakit")).not.toBeInTheDocument();
        expect(screen.queryByText("Pribadi")).not.toBeInTheDocument();
        expect(screen.queryByText("Melahirkan")).not.toBeInTheDocument();

        // Tap 24 Desember -> shows both approved employees with generic (CUTI)
        const dec24Btn = document.querySelector('button[data-date="2026-12-24"]');
        expect(dec24Btn).not.toBeNull();
        await user.click(dec24Btn as HTMLElement);

        expect(screen.getByText("Anang Siswanto")).toBeInTheDocument();
        expect(screen.getByText("Daffa Fakhuddin Arrozy")).toBeInTheDocument();
        expect(screen.getAllByText("(CUTI)")).toHaveLength(2);
        expect(screen.getByText("2 orang")).toBeInTheDocument();

        // Tap 25 Desember -> shows national holiday without redundant empty agenda line
        const dec25Btn = document.querySelector('button[data-date="2026-12-25"]');
        expect(dec25Btn).not.toBeNull();
        await user.click(dec25Btn as HTMLElement);

        expect(screen.getByText("Libur Nasional: Hari Raya Natal")).toBeInTheDocument();
        expect(screen.queryByText("Tidak ada agenda pada tanggal ini.")).not.toBeInTheDocument();

        // Tap 26 Desember -> joint-leave name starting with "Cuti Bersama" is not duplicated
        const dec26Btn = document.querySelector('button[data-date="2026-12-26"]');
        expect(dec26Btn).not.toBeNull();
        await user.click(dec26Btn as HTMLElement);

        expect(screen.getByText("Cuti Bersama Hari Raya Natal")).toBeInTheDocument();

        // Navigate to next month (Januari 2027) -> fetches Jan 2027 & shows New Year holiday on Jan 1
        await user.click(screen.getByRole("button", { name: "Bulan berikutnya" }));
        expect(screen.getByText("Januari 2027")).toBeInTheDocument();
        expect(await screen.findByText("Libur Nasional: Tahun Baru 2027 Masehi")).toBeInTheDocument();

        const jan22Btn = document.querySelector('button[data-date="2027-01-22"]');
        expect(jan22Btn).not.toBeNull();
        await user.click(jan22Btn as HTMLElement);
        expect(await screen.findByText("Anang Siswanto")).toBeInTheDocument();

        // Jump back to "Hari Ini" -> reuses Dec 2026 cache without firing a 3rd fetch
        expect(fetchMock).toHaveBeenCalledTimes(2);

        await user.click(screen.getByRole("button", { name: "Hari Ini" }));
        expect(screen.getByText("Desember 2026")).toBeInTheDocument();
        expect(screen.getByText("Arif Chandra Setiawan")).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("shows recoverable error state and retries cleanly", async () => {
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

        expect(await screen.findByText("Kalender belum dapat dimuat.")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Coba lagi" }));

        await waitFor(() => {
            expect(
                screen.getByText("Tidak ada agenda pada tanggal ini."),
            ).toBeInTheDocument();
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
