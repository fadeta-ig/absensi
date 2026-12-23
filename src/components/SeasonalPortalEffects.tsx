"use client";

import { memo } from "react";
import {
    ChristmasCornerScene,
    ChristmasGarlandLights,
    ChristmasSantaSleigh,
    ChristmasSnowfall,
} from "@/components/ChristmasDecorations";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

interface SeasonalPortalEffectsProps {
    theme?: SeasonalTheme;
    /** Status collapse sidebar desktop agar posisi lampu gantung sejajar tepat di samping sidebar. */
    sidebarCollapsed?: boolean;
}

/**
 * Efek tema musiman global reusable untuk portal berbasis `AppShell`.
 * Saat `theme === "default"`, tidak merender DOM apa pun (nol beban runtime).
 * Saat `theme === "christmas"`, merender hujan salju penuh (`z-[35]`), Santa & kereta rusa (`z-[36]`),
 * diorama pohon Natal & manusia salju pojok desktop (`z-[34]`), dan lampu + charm Natal gantung
 * (`z-[40]`, responsif mobile & desktop) — seluruhnya `pointer-events-none` dan `print:hidden`.
 */
const SeasonalPortalEffects = memo(function SeasonalPortalEffects({
    theme = ACTIVE_SEASONAL_THEME,
    sidebarCollapsed = false,
}: SeasonalPortalEffectsProps) {
    if (theme !== "christmas") return null;

    return (
        <>
            <ChristmasSnowfall className="z-[35]" />

            {/* Santa & kereta rusa melintas ceria di langit atas portal */}
            <ChristmasSantaSleigh className="top-[calc(3.5rem+env(safe-area-inset-top)+0.4rem)] lg:top-8 z-[36]" />

            {/* Diorama pohon Natal, manusia salju melambai, & kado di pojok kanan bawah desktop */}
            <ChristmasCornerScene className="bottom-0 right-4 z-[34]" />

            {/* Lampu & charm Natal gantung mobile: tepat di bawah header tetap (z-50) */}
            <div
                className="pointer-events-none fixed top-[calc(3.5rem+env(safe-area-inset-top))] left-0 right-0 z-[40] lg:hidden print:hidden"
                aria-hidden="true"
            >
                <ChristmasGarlandLights />
            </div>

            {/* Lampu & charm Natal gantung desktop: tepat di tepi atas area konten di samping sidebar */}
            <div
                className={`pointer-events-none fixed top-0 right-0 z-[40] hidden lg:block transition-[left] duration-300 print:hidden ${
                    sidebarCollapsed ? "lg:left-[72px]" : "lg:left-64"
                }`}
                aria-hidden="true"
            >
                <ChristmasGarlandLights />
            </div>
        </>
    );
});

export default SeasonalPortalEffects;
