// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
    usePathname: () => "/employee",
}));

vi.mock("@/hooks/useGlobalHolidays", () => ({
    useGlobalHolidays: () => ({
        holidays: [],
        holidaysByDate: new Map(),
        isLoading: false,
        error: "",
    }),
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

import { notifyAuthChanged } from "@/lib/authEvents";
import { clearCompanyCalendarCache } from "@/hooks/useCompanyCalendar";
import CompanyCalendarCompact from "@/components/calendar/CompanyCalendarCompact";
import { EmployeeNotificationPanel } from "@/components/layout/EmployeeNotificationPanel";
import {
    clearNewsDetailCache,
    EmployeeNewsSheetProvider,
} from "@/components/news/EmployeeNewsSheetContext";

describe("Portal-wide in-place NewsDetailSheet (Calendar + Notification Bell)", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        clearCompanyCalendarCache();
        clearNewsDetailCache();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        document.body.style.overflow = "";
    });

    it("opens NewsDetailSheet in-place from Calendar and reuses cache from Notification Bell without navigating away, then wipes cache on logout", async () => {
        let newsDetailFetches = 0;

        fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.startsWith("/api/calendar/events")) {
                return new Response(
                    JSON.stringify({
                        year: 2026,
                        month: 12,
                        scope: "employee",
                        serverWibDate: "2026-12-09",
                        sources: ["news", "leave"],
                        failedSources: [],
                        events: [
                            {
                                id: "news:n-townhall",
                                source: "news",
                                title: "Townhall Akhir Tahun WIG",
                                startDate: "2026-12-18",
                                endDate: "2026-12-18",
                                tone: "primary",
                                badge: "Acara",
                                href: "/employee/news?id=n-townhall",
                                meta: { newsId: "n-townhall", audience: "ALL" },
                            },
                        ],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }

            if (url === "/api/news/n-townhall") {
                newsDetailFetches += 1;
                return new Response(
                    JSON.stringify({
                        id: "n-townhall",
                        title: "Townhall Akhir Tahun WIG",
                        content: "Seluruh karyawan diundang hadir pukul 09.00 WIB di aula.",
                        category: "event",
                        author: "Tim HR",
                        createdAt: "2026-12-09T02:00:00.000Z",
                        isPinned: true,
                        audience: "ALL",
                        eventStartDate: "2026-12-18",
                        eventEndDate: "2026-12-18",
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }

            if (url === "/api/news/n-deleted") {
                return new Response(
                    JSON.stringify({ error: "Berita tidak ditemukan atau sudah tidak tersedia." }),
                    { status: 404, headers: { "Content-Type": "application/json" } },
                );
            }

            if (url === "/api/notifications/employee?countOnly=1") {
                return new Response(JSON.stringify({ unread: 2 }), { status: 200 });
            }

            if (url === "/api/notifications/employee" && init?.method === "PATCH") {
                return new Response(JSON.stringify({ ok: true }), { status: 200 });
            }

            if (url === "/api/notifications/employee") {
                return new Response(
                    JSON.stringify({
                        unread: 2,
                        notifications: [
                            {
                                id: "news-n-townhall",
                                type: "news",
                                title: "Berita Baru",
                                message: "Townhall Akhir Tahun WIG",
                                href: "/employee/news?id=n-townhall",
                                time: "2026-12-09T02:00:00.000Z",
                                isRead: false,
                            },
                            {
                                id: "news-n-deleted",
                                type: "news",
                                title: "Berita Baru",
                                message: "Berita yang Sudah Dihapus",
                                href: "/employee/news?id=n-deleted",
                                time: "2026-12-09T01:00:00.000Z",
                                isRead: false,
                            },
                        ],
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } },
                );
            }

            return new Response(JSON.stringify({}), { status: 200 });
        });

        const user = userEvent.setup();

        render(
            <EmployeeNewsSheetProvider viewerKey="user-1">
                <EmployeeNotificationPanel enabled={true} />
                <CompanyCalendarCompact
                    scope="employee"
                    viewerKey="user-1"
                    serverWibDate="2026-12-09"
                />
            </EmployeeNewsSheetProvider>,
        );

        // 1. Click Dec 18 in Calendar -> click agenda button -> NewsDetailSheet opens in-place
        await waitFor(() => {
            expect(document.querySelector('button[data-date="2026-12-18"]')).toBeInTheDocument();
        });
        await user.click(document.querySelector('button[data-date="2026-12-18"]') as HTMLElement);
        const popover = screen.getByTestId("calendar-date-popover");
        await user.click(within(popover).getByRole("button", { name: /Townhall Akhir Tahun WIG/i }));

        // Popover closes and NewsDetailSheet opens in-place with full body & archive footer link
        expect(screen.queryByTestId("calendar-date-popover")).not.toBeInTheDocument();
        const sheet = await screen.findByRole("dialog", { name: "Townhall Akhir Tahun WIG" });
        expect(
            await within(sheet).findByText(
                "Seluruh karyawan diundang hadir pukul 09.00 WIB di aula.",
            ),
        ).toBeInTheDocument();
        expect(within(sheet).getByRole("link", { name: /Lihat semua WITS News/i })).toHaveAttribute(
            "href",
            "/employee/news",
        );
        expect(newsDetailFetches).toBe(1);

        await user.click(within(sheet).getByRole("button", { name: "Tutup detail berita" }));
        expect(screen.queryByRole("dialog", { name: "Townhall Akhir Tahun WIG" })).not.toBeInTheDocument();

        // 2. Open Notification Bell -> click the same news -> opens in-place from cache (ZERO extra fetch!)
        await user.click(screen.getByRole("button", { name: "Notifikasi" }));
        const bellItem = await screen.findByRole("button", { name: /Townhall Akhir Tahun WIG/i });
        await user.click(bellItem);

        const cachedSheet = await screen.findByRole("dialog", { name: "Townhall Akhir Tahun WIG" });
        expect(
            within(cachedSheet).getByText(
                "Seluruh karyawan diundang hadir pukul 09.00 WIB di aula.",
            ),
        ).toBeInTheDocument();
        expect(newsDetailFetches).toBe(1);

        await user.click(within(cachedSheet).getByRole("button", { name: "Tutup detail berita" }));

        // 3. Click a deleted news notification -> sheet shows friendly 404 message
        await user.click(screen.getByRole("button", { name: "Notifikasi" }));
        const deletedItem = await screen.findByRole("button", { name: /Berita yang Sudah Dihapus/i });
        await user.click(deletedItem);

        const errorSheet = await screen.findByRole("dialog", { name: "Berita yang Sudah Dihapus" });
        expect(
            await within(errorSheet).findByText(
                "Berita tidak ditemukan atau sudah tidak tersedia.",
            ),
        ).toBeInTheDocument();
        await user.click(within(errorSheet).getByRole("button", { name: "Tutup detail berita" }));

        // 4. Auth change wipes cache -> opening again fetches fresh from /api/news/n-townhall
        notifyAuthChanged("logout");
        await user.click(document.querySelector('button[data-date="2026-12-18"]') as HTMLElement);
        await user.click(
            within(screen.getByTestId("calendar-date-popover")).getByRole("button", {
                name: /Townhall Akhir Tahun WIG/i,
            }),
        );
        await waitFor(() => {
            expect(newsDetailFetches).toBe(2);
        });
    });
});
