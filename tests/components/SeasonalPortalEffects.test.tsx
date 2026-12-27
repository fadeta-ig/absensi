// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Home } from "lucide-react";
import type { ImgHTMLAttributes } from "react";

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/employee",
    useSearchParams: () => new URLSearchParams(),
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

vi.mock("@/components/ThemeToggle", () => ({
    ThemeToggle: () => <button type="button">Tema</button>,
}));

vi.mock("@/components/Toast", () => ({
    useToast: () => ({ info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

vi.mock("@/lib/authRedirectMessage", () => ({
    consumeAuthRedirectMessage: () => null,
}));

import SeasonalPortalEffects from "@/components/SeasonalPortalEffects";
import { ChristmasBottomNavSnow } from "@/components/ChristmasDecorations";
import AppShell from "@/components/layout/AppShell";

const sampleUser = {
    name: "Budi Santoso",
    employeeId: "ID-24010001",
    primaryRole: "EMPLOYEE_USER",
};

const sampleNav = [{ href: "/employee", icon: Home, label: "Beranda" }];

describe("Global SeasonalPortalEffects & AppShell scoping", () => {
    afterEach(() => {
        cleanup();
    });

    it("renders print-hidden, pointer-events-none snowfall, Santa sleigh, corner trees/snowman, and garland lights for christmas theme", () => {
        render(<SeasonalPortalEffects theme="christmas" sidebarCollapsed={false} />);

        const snowfall = screen.getByTestId("christmas-snowfall");
        expect(snowfall).toHaveClass("pointer-events-none", "print:hidden", "z-[35]");

        const santa = screen.getByTestId("christmas-santa-sleigh");
        expect(santa).toHaveClass("pointer-events-none", "print:hidden");

        const corner = screen.getByTestId("christmas-corner-scene");
        expect(corner).toHaveClass("pointer-events-none", "print:hidden");

        const garlands = screen.getAllByTestId("christmas-garland");
        expect(garlands).toHaveLength(2);
        for (const garland of garlands) {
            expect(garland).toHaveClass("pointer-events-none", "print:hidden");
        }
    });

    it("renders nothing when seasonal theme is switched back to default", () => {
        const { container } = render(<SeasonalPortalEffects theme="default" />);
        expect(container.firstChild).toBeNull();
    });

    it("enables Christmas decorations in AppShell ONLY when seasonalTheme={true} (e.g. /employee)", () => {
        render(
            <AppShell
                user={sampleUser}
                navItems={sampleNav}
                mobileTitle="WITS"
                storageKey="test-employee-sidebar"
                onLogout={vi.fn()}
                seasonalTheme={true}
            >
                <div>Konten Employee</div>
            </AppShell>
        );

        expect(screen.getByTestId("christmas-snowfall")).toBeInTheDocument();
        expect(screen.getByTestId("christmas-santa-sleigh")).toBeInTheDocument();
        expect(screen.getByTestId("christmas-corner-scene")).toBeInTheDocument();
        expect(screen.getAllByTestId("christmas-garland")).toHaveLength(2);
        expect(screen.getByText("Konten Employee")).toBeInTheDocument();
    });

    it("keeps AppShell completely clean by default for admin/HR/GA portals (WIG001 & WIG002)", () => {
        render(
            <AppShell
                user={{ name: "Admin HR", employeeId: null, username: "WIG001", primaryRole: "SUPER_ADMIN" }}
                navItems={sampleNav}
                mobileTitle="WITS HR"
                storageKey="test-hr-sidebar"
                onLogout={vi.fn()}
            >
                <div>Konten HR</div>
            </AppShell>
        );

        expect(screen.queryByTestId("christmas-snowfall")).not.toBeInTheDocument();
        expect(screen.queryByTestId("christmas-santa-sleigh")).not.toBeInTheDocument();
        expect(screen.queryByTestId("christmas-corner-scene")).not.toBeInTheDocument();
        expect(screen.queryByTestId("christmas-garland")).not.toBeInTheDocument();
        expect(screen.getByText("Konten HR")).toBeInTheDocument();
    });

    it("renders custom SVG snow cap with festive accents for MobileBottomNav only when theme is christmas", () => {
        const { rerender } = render(<ChristmasBottomNavSnow theme="christmas" />);

        const snowCap = screen.getByTestId("christmas-bottom-nav-snow");
        expect(snowCap).toHaveClass("pointer-events-none", "print:hidden");
        expect(snowCap).toHaveAttribute("aria-hidden", "true");
        // Contains sculpted snow blanket + mini props SVGs (zero external image downloads)
        expect(snowCap.querySelectorAll("svg").length).toBeGreaterThanOrEqual(4);

        rerender(<ChristmasBottomNavSnow theme="default" />);
        expect(screen.queryByTestId("christmas-bottom-nav-snow")).not.toBeInTheDocument();
    });
});
