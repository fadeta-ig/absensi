// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmployeeDraftProvider } from "@/components/employee/EmployeeDraftContext";
import EmployeeMyTasksPage from "@/app/employee/my-tasks/page";
import CreateMyTaskPage from "@/app/employee/my-tasks/create/page";

const navMocks = vi.hoisted(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    searchParams: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: navMocks.push, replace: navMocks.replace }),
    useSearchParams: () => navMocks.searchParams,
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: vi.fn(),
    getResponseErrorMessage: vi.fn(async (_res: Response, fallback: string) => fallback),
}));

function jsonResponse(data: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: vi.fn(async () => data),
    } as unknown as Response;
}

describe("CAPA Internal UI Coming Soon Lock", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        navMocks.searchParams = new URLSearchParams();
        window.history.replaceState({}, "", "/employee/my-tasks");
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("locks the CAPA Internal tab on /employee/my-tasks with Segera Hadir and skips /api/capa/capabilities", async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/api/auth/me")) return jsonResponse({ employeeId: "EMP001", name: "Budi" });
            if (url.includes("/api/my-tasks")) return jsonResponse({ data: [] });
            return jsonResponse({});
        });
        vi.stubGlobal("fetch", fetchMock);

        render(<EmployeeMyTasksPage />);

        const capaTab = await screen.findByRole("tab", { name: /CAPA Internal/i });
        expect(capaTab).toBeDisabled();
        expect(capaTab).toHaveTextContent("Segera Hadir");

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const calledUrls = fetchMock.mock.calls.map(([url]) => String(url));
        expect(calledUrls.some((u) => u.includes("/api/capa"))).toBe(false);
    });

    it("renders CapaComingSoonCard when opening /employee/my-tasks?view=capa directly", async () => {
        navMocks.searchParams = new URLSearchParams("view=capa");
        const fetchMock = vi.fn(async () => jsonResponse({}));
        vi.stubGlobal("fetch", fetchMock);

        render(<EmployeeMyTasksPage />);

        expect(await screen.findByText("CAPA Internal Segera Hadir")).toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("locks the CAPA Internal category on /employee/my-tasks/create even with ?category=capa-internal", async () => {
        window.history.replaceState({}, "", "/employee/my-tasks/create?category=capa-internal");
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/api/auth/me")) return jsonResponse({ employeeId: "EMP001", name: "Budi" });
            if (url.includes("/api/my-tasks/recipients")) return jsonResponse({ data: [] });
            return jsonResponse({});
        });
        vi.stubGlobal("fetch", fetchMock);

        render(
            <EmployeeDraftProvider userId="u-1" employeeId="EMP001">
                <CreateMyTaskPage />
            </EmployeeDraftProvider>
        );

        const capaButton = await screen.findByRole("button", { name: /CAPA Internal/i });
        expect(capaButton).toBeDisabled();
        expect(capaButton).toHaveTextContent("Segera Hadir");
        expect(screen.getByLabelText("Form tugas operasional")).toBeInTheDocument();

        const calledUrls = fetchMock.mock.calls.map(([url]) => String(url));
        expect(calledUrls.some((u) => u.includes("/api/capa"))).toBe(false);
    });
});
