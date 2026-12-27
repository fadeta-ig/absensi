// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ImgHTMLAttributes } from "react";

const mocks = vi.hoisted(() => ({
    replace: vi.fn(),
    notifyAuthChanged: vi.fn(),
    clearAuthApiCaches: vi.fn(async () => undefined),
    consumeAuthRedirectMessage: vi.fn(() => null as string | null),
    reportClientError: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("next/image", () => ({
    default: ({
        src,
        alt,
        className,
    }: ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; priority?: boolean; sizes?: string }) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={typeof src === "string" ? src : ""} alt={alt ?? ""} className={className} />
    ),
}));

vi.mock("@/lib/authEvents", () => ({
    notifyAuthChanged: mocks.notifyAuthChanged,
    clearAuthApiCaches: mocks.clearAuthApiCaches,
}));

vi.mock("@/lib/authRedirectMessage", () => ({
    consumeAuthRedirectMessage: mocks.consumeAuthRedirectMessage,
}));

vi.mock("@/lib/clientErrors", () => ({
    reportClientError: mocks.reportClientError,
    getResponseErrorMessage: vi.fn(async () => "Gagal"),
}));

import LoginPage from "@/app/page";
import LoginPageView from "@/components/LoginPageView";
import { ACTIVE_SEASONAL_THEME } from "@/lib/constants/seasonalTheme";

describe("Swiss LoginPage & QualityPolicyModal UX flows", () => {
    const originalFetch = globalThis.fetch;
    const originalResizeObserver = globalThis.ResizeObserver;
    const originalPublicKeyCredential = globalThis.PublicKeyCredential;

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.consumeAuthRedirectMessage.mockReturnValue(null);
        // Simulate tall screen where policy content fits without scrolling
        globalThis.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        } as unknown as typeof ResizeObserver;
        // Disable WebAuthn in default tests so divider does not dangle
        delete (globalThis as Record<string, unknown>).PublicKeyCredential;
    });

    afterEach(() => {
        cleanup();
        globalThis.fetch = originalFetch;
        globalThis.ResizeObserver = originalResizeObserver;
        if (originalPublicKeyCredential) {
            globalThis.PublicKeyCredential = originalPublicKeyCredential;
        }
    });

    it("gates login behind QualityPolicyModal, allows read-only review after agreeing, and omits orphan Passkey divider when unsupported", async () => {
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes("/api/auth/me")) {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
            }
            return new Response(JSON.stringify({ success: true, landingPath: "/employee", roles: ["EMPLOYEE_USER"], permissions: ["employee.self"], employeeId: "ID-24010001" }), {
                status: 200,
                headers: { "content-type": "application/json" },
            });
        }) as unknown as typeof fetch;

        render(<LoginPage />);

        // Modal appears after /api/auth/me finishes
        await waitFor(() => {
            expect(screen.getByRole("dialog", { name: /Kebijakan Mutu Perusahaan/i })).toBeInTheDocument();
        });

        // Submit button stays disabled until agreed
        expect(screen.getByRole("button", { name: /^Masuk$/i })).toBeDisabled();

        // Checkbox becomes enabled once content fits (rAF check)
        const checkbox = await waitFor(() => {
            const el = screen.getByRole("checkbox");
            expect(el).not.toBeDisabled();
            return el;
        });
        fireEvent.click(checkbox);
        fireEvent.click(screen.getByRole("button", { name: /Setuju & Lanjut Masuk/i }));

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });

        // No dangling "atau" divider when WebAuthn is unavailable
        expect(screen.queryByText(/^atau$/i)).not.toBeInTheDocument();

        // Re-opening Kebijakan Mutu opens in calm read-only review mode (Tutup button, no re-agreement gate)
        fireEvent.click(screen.getByRole("button", { name: /Kebijakan Mutu/i }));
        expect(screen.getByRole("dialog", { name: /Kebijakan Mutu Perusahaan/i })).toBeInTheDocument();
        expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /^Tutup$/i }));
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Submitting empty form shows clear Indonesian inline error without calling /api/auth/login
        fireEvent.click(screen.getByRole("button", { name: /^Masuk$/i }));
        expect(screen.getByRole("alert")).toHaveTextContent(/Masukkan ID karyawan atau username dan kata sandi Anda/i);

        // Typing into an input clears the stale validation alert immediately
        fireEvent.change(screen.getByLabelText(/ID Karyawan atau Username/i), { target: { value: "ID-24010001" } });
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("submits credentials cleanly without rememberMe and navigates to landingPath", async () => {
        const loginBodies: Array<Record<string, unknown>> = [];
        globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (url.includes("/api/auth/me")) {
                return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
            }
            if (url.includes("/api/auth/login")) {
                loginBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
                return new Response(
                    JSON.stringify({
                        success: true,
                        landingPath: "/employee",
                        roles: ["EMPLOYEE_USER"],
                        permissions: ["employee.self"],
                        employeeId: "ID-24010001",
                    }),
                    { status: 200, headers: { "content-type": "application/json" } }
                );
            }
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }) as unknown as typeof fetch;

        render(<LoginPage />);

        const checkbox = await waitFor(() => {
            const el = screen.getByRole("checkbox");
            expect(el).not.toBeDisabled();
            return el;
        });
        fireEvent.click(checkbox);
        fireEvent.click(screen.getByRole("button", { name: /Setuju & Lanjut Masuk/i }));

        fireEvent.change(screen.getByLabelText(/ID Karyawan atau Username/i), { target: { value: "ID-24010001" } });
        fireEvent.change(screen.getByLabelText(/^Kata Sandi$/i), { target: { value: "Rahasia@123" } });
        fireEvent.click(screen.getByRole("button", { name: /^Masuk$/i }));

        await waitFor(() => {
            expect(mocks.replace).toHaveBeenCalledWith("/employee");
        });

        expect(loginBodies).toEqual([{ employeeId: "ID-24010001", password: "Rahasia@123" }]);
        expect(mocks.notifyAuthChanged).toHaveBeenCalledWith("login");
    });

    it("renders full Christmas decorations (desktop 2D office + mobile compact wreath & horizon, never mobile office banner) with zero greeting text when theme is christmas", async () => {
        expect(ACTIVE_SEASONAL_THEME).toBe("christmas");
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })) as unknown as typeof fetch;

        render(<LoginPageView theme="christmas" />);

        await waitFor(() => {
            expect(screen.getByTestId("christmas-snowfall")).toBeInTheDocument();
        });
        expect(screen.getByTestId("christmas-santa-sleigh")).toBeInTheDocument();
        expect(screen.getByTestId("christmas-corner-scene")).toBeInTheDocument();
        expect(screen.getAllByTestId("christmas-garland")).toHaveLength(2);
        expect(screen.getByTestId("login-office-showcase-desktop")).toHaveAttribute("data-theme", "christmas");
        expect(screen.queryByTestId("login-office-showcase-mobile")).not.toBeInTheDocument();

        // login-office-christmas-2d.webp hanya tampil untuk panel desktop, tidak dipakai di mobile
        const christmasOfficeImages = screen.getAllByAltText(/Ilustrasi ruang kerja modern WITS bertema Natal/i);
        expect(christmasOfficeImages).toHaveLength(1);
        expect(christmasOfficeImages[0]).toHaveAttribute("src", "/assets/login-office-christmas-2d.webp");

        // Mobile memakai aset 2D Natal baru yang ringkas tanpa scroll
        expect(screen.getByTestId("mobile-christmas-wreath")).toBeInTheDocument();
        expect(screen.getByAltText("Ornamen karangan pinus Natal WITS")).toHaveAttribute(
            "src",
            "/assets/login-mobile-christmas-wreath.webp"
        );
        expect(screen.getByTestId("mobile-christmas-horizon")).toBeInTheDocument();
        expect(screen.getByAltText("Dekorasi pohon Natal dan manusia salju WITS")).toHaveAttribute(
            "src",
            "/assets/login-mobile-christmas-horizon.webp"
        );

        // Strict user decision: zero Christmas greeting text on login screen
        expect(screen.queryByText(/Selamat Natal|Merry Christmas|Season/i)).not.toBeInTheDocument();
    });

    it("cleanly restores default Swiss office illustration and omits all Christmas decorations when theme is default", async () => {
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })) as unknown as typeof fetch;

        render(<LoginPageView theme="default" />);

        await waitFor(() => {
            expect(screen.getByTestId("login-office-showcase-desktop")).toHaveAttribute("data-theme", "default");
        });
        expect(screen.queryByTestId("christmas-snowfall")).not.toBeInTheDocument();
        expect(screen.queryByTestId("christmas-santa-sleigh")).not.toBeInTheDocument();
        expect(screen.queryByTestId("christmas-corner-scene")).not.toBeInTheDocument();
        expect(screen.queryByTestId("christmas-garland")).not.toBeInTheDocument();
        expect(screen.queryByTestId("mobile-christmas-wreath")).not.toBeInTheDocument();
        expect(screen.queryByTestId("mobile-christmas-horizon")).not.toBeInTheDocument();
        expect(screen.queryByTestId("login-office-showcase-mobile")).not.toBeInTheDocument();

        const defaultImg = screen.getByAltText("Ilustrasi ruang kerja modern WITS");
        expect(defaultImg).toHaveAttribute("src", "/assets/login-office-2d.webp");
    });

    it("locks background html/body scroll while QualityPolicyModal is open, unlocks after agreeing, and uses one unified touch-scrollable container", async () => {
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })) as unknown as typeof fetch;

        render(<LoginPage />);

        const scrollContainer = await waitFor(() => screen.getByTestId("policy-scroll-container"));
        expect(scrollContainer).toHaveClass("overflow-y-auto", "overscroll-contain", "touch-pan-y");
        expect(document.body.style.overflow).toBe("hidden");
        expect(document.documentElement.style.overflow).toBe("hidden");

        // Agreement checkbox and CTA reside inside the same unified scroll container (no trapped inner box)
        const checkbox = await waitFor(() => {
            const el = screen.getByRole("checkbox");
            expect(el).not.toBeDisabled();
            return el;
        });
        expect(scrollContainer.contains(checkbox)).toBe(true);
        expect(scrollContainer.contains(screen.getByRole("button", { name: /Setuju & Lanjut Masuk/i }))).toBe(true);

        fireEvent.click(checkbox);
        fireEvent.click(screen.getByRole("button", { name: /Setuju & Lanjut Masuk/i }));

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
        expect(document.body.style.overflow).toBe("");
        expect(document.documentElement.style.overflow).toBe("");
    });
});
