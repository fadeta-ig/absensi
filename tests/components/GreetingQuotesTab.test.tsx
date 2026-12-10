// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import GreetingQuotesTab from "@/components/greeting/GreetingQuotesTab";

const toastMock = vi.hoisted(() => vi.fn());
const confirmMock = vi.hoisted(() => vi.fn());

vi.mock("@/components/Toast", () => ({ useToast: () => toastMock }));
vi.mock("@/components/ConfirmModal", () => ({ useConfirm: () => confirmMock }));

function jsonResponse(data: unknown): Response {
    return {
        ok: true,
        status: 200,
        json: vi.fn(async () => data),
        clone() {
            return this;
        },
    } as unknown as Response;
}

const SAMPLE_LIST = {
    success: true,
    data: {
        todayWib: "2026-12-10",
        counts: {
            ALL: 2,
            PENDING: 2,
            APPROVED: 0,
            REJECTED: 0,
            ACTIVE: 0,
            SCHEDULED: 0,
            EXPIRED: 0,
        },
        upcomingPreview: [
            { date: "2026-12-10", dayOfWeek: 4, quotes: [], hasActiveRule: true },
            { date: "2026-12-11", dayOfWeek: 5, quotes: [], hasActiveRule: true },
            { date: "2026-12-12", dayOfWeek: 6, quotes: [], hasActiveRule: false },
            { date: "2026-12-13", dayOfWeek: 0, quotes: [], hasActiveRule: false },
            { date: "2026-12-14", dayOfWeek: 1, quotes: [], hasActiveRule: true },
            { date: "2026-12-15", dayOfWeek: 2, quotes: [], hasActiveRule: true },
            { date: "2026-12-16", dayOfWeek: 3, quotes: [], hasActiveRule: true },
        ],
        items: [
            {
                id: "q-maretha",
                employeeId: "ID-26060097",
                submitterName: "Maretha Ririt Nurcahyani",
                departmentName: "Produksi",
                shiftDate: "2026-12-07",
                greeting: null,
                quote: "Very good mood to start the day,",
                authorName: "Maretha Ririt Nurcahyani",
                slot: "ALL",
                startTime: null,
                endTime: null,
                displayStartDate: null,
                displayEndDate: null,
                status: "PENDING",
                scheduleState: "PENDING",
                reviewedAt: null,
                createdAt: "2026-12-07T00:58:13.522Z",
            },
            {
                id: "q-ibnu",
                employeeId: "ID-25010038",
                submitterName: "R. Ibnu Wicaksono Wibowo",
                departmentName: "IT",
                shiftDate: "2026-12-07",
                greeting: null,
                quote: "Get back in track, boost out self motivation!",
                authorName: "R. Ibnu Wicaksono Wibowo",
                slot: "ALL",
                startTime: null,
                endTime: null,
                displayStartDate: null,
                displayEndDate: null,
                status: "PENDING",
                scheduleState: "PENDING",
                reviewedAt: null,
                createdAt: "2026-12-07T00:55:31.988Z",
            },
        ],
        pagination: { page: 1, limit: 15, total: 2, totalPages: 1 },
    },
};

describe("GreetingQuotesTab interactive scheduling & rolling bulk edit", () => {
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        vi.clearAllMocks();
        document.body.style.overflow = "";
    });

    it("membuka sheet Tampilkan & Jadwalkan untuk quote ID-26060097 dengan Jam Custom + chip 3 Hari dan mengirim PATCH", async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.startsWith("/api/ga/greeting-settings/quotes?")) {
                return jsonResponse(SAMPLE_LIST);
            }
            if (url === "/api/ga/greeting-settings/quotes/q-maretha" && init?.method === "PATCH") {
                return jsonResponse({ success: true, data: { quote: SAMPLE_LIST.data.items[0] } });
            }
            throw new Error(`Unexpected fetch ${url}`);
        });
        vi.stubGlobal("fetch", fetchMock);

        const user = userEvent.setup();
        render(<GreetingQuotesTab />);

        expect(await screen.findByText("Jadwal Tayang 7 Hari Ke Depan")).toBeInTheDocument();
        expect(screen.getByText(/Very good mood to start the day,/i)).toBeInTheDocument();

        const approveButtons = screen.getAllByRole("button", { name: /Tampilkan & Jadwalkan/i });
        await user.click(approveButtons[0]);

        expect(
            screen.getByRole("dialog", { name: "Olah & Jadwalkan Quotes Karyawan" })
        ).toBeInTheDocument();

        // Pilih Jam Custom dan chip cepat 3 Hari
        await user.click(screen.getByRole("button", { name: "Jam Custom" }));
        await user.click(screen.getByRole("button", { name: "3 Hari" }));
        await user.click(screen.getByRole("button", { name: /Simpan Jadwal & Kurasi/i }));

        const patchCall = fetchMock.mock.calls.find(
            ([url, init]) =>
                String(url) === "/api/ga/greeting-settings/quotes/q-maretha" &&
                (init as RequestInit | undefined)?.method === "PATCH"
        );
        expect(patchCall).toBeDefined();
        const sentBody = JSON.parse(String((patchCall?.[1] as RequestInit).body));
        expect(sentBody).toMatchObject({
            status: "APPROVED",
            slot: "ALL",
            startTime: "07:00",
            endTime: "11:00",
            displayStartDate: "2026-12-10",
            displayEndDate: "2026-12-12",
        });
    });

    it("memilih 2 quotes lalu membuka BulkSheet Mode Estafet Rolling dan mengirim urutan ke PATCH /quotes/bulk", async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.startsWith("/api/ga/greeting-settings/quotes?")) {
                return jsonResponse(SAMPLE_LIST);
            }
            if (url === "/api/ga/greeting-settings/quotes/bulk" && init?.method === "PATCH") {
                return jsonResponse({ success: true, data: { mode: "rolling", updatedCount: 2 } });
            }
            throw new Error(`Unexpected fetch ${url}`);
        });
        vi.stubGlobal("fetch", fetchMock);

        const user = userEvent.setup();
        render(<GreetingQuotesTab />);

        expect(await screen.findByText(/Very good mood to start the day,/i)).toBeInTheDocument();

        await user.click(screen.getByLabelText("Pilih quotes dari Maretha Ririt Nurcahyani"));
        await user.click(screen.getByLabelText("Pilih quotes dari R. Ibnu Wicaksono Wibowo"));

        // BulkActionBar muncul
        const bulkBtn = screen.getByRole("button", { name: /Atur Jadwal Massal/i });
        await user.click(bulkBtn);

        expect(
            screen.getByRole("dialog", { name: "Atur Jadwal Massal (2 Quotes)" })
        ).toBeInTheDocument();

        // Geser item ke-2 naik ke urutan 1, pilih 2 Hari dan Lewati Minggu, lalu simpan
        await user.click(screen.getByRole("button", { name: "Geser urutan 2 naik" }));
        await user.click(screen.getByRole("button", { name: "2 Hari" }));
        await user.click(screen.getByRole("button", { name: "Lewati Minggu" }));
        await user.click(screen.getByRole("button", { name: /Terapkan Jadwal Estafet/i }));

        const bulkCall = fetchMock.mock.calls.find(
            ([url, init]) =>
                String(url) === "/api/ga/greeting-settings/quotes/bulk" &&
                (init as RequestInit | undefined)?.method === "PATCH"
        );
        expect(bulkCall).toBeDefined();
        const sentBody = JSON.parse(String((bulkCall?.[1] as RequestInit).body));
        expect(sentBody).toEqual({
            mode: "rolling",
            ids: ["q-ibnu", "q-maretha"],
            startDate: "2026-12-10",
            daysPerQuote: 2,
            skipDaysMode: "SUNDAY",
            slot: "ALL",
            startTime: null,
            endTime: null,
        });
    });
});
