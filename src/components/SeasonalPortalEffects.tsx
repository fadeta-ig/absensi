"use client";

import { memo } from "react";
import {
    ChristmasCornerScene,
    ChristmasGarlandLights,
    ChristmasSantaSleigh,
    ChristmasSnowfall,
} from "@/components/ChristmasDecorations";
import {
    NewYearConfettiAndSparkles,
    NewYearCornerScene,
    NewYearSkyFireworks,
    NewYearTopGarland,
} from "@/components/NewYearDecorations";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

interface SeasonalPortalEffectsProps {
    theme?: SeasonalTheme;
    /** Status collapse sidebar desktop agar posisi ornamen gantung sejajar tepat di samping sidebar. */
    sidebarCollapsed?: boolean;
}

/**
 * Efek tema musiman global reusable untuk portal berbasis `AppShell`.
 * - `"default"`       : Tidak merender DOM apa pun (nol beban runtime).
 * - `"christmas"`     : Hujan salju 3-layer, Santa & kereta rusa, diorama pojok Natal, & lampu Natal gantung.
 * - `"new-year-2027"` : Konfeti foil emas-burgundy 3-layer, kembang api custom SVG, diorama Gala 2027 pojok
 *                       desktop, & bunting chandelier mewah 2027 — seluruhnya `pointer-events-none` & `print:hidden`.
 */
const SeasonalPortalEffects = memo(function SeasonalPortalEffects({
    theme = ACTIVE_SEASONAL_THEME,
    sidebarCollapsed = false,
}: SeasonalPortalEffectsProps) {
    if (theme === "default") return null;

    const desktopLeftClass = sidebarCollapsed ? "lg:left-[72px]" : "lg:left-64";

    if (theme === "christmas") {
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
                    className={`pointer-events-none fixed top-0 right-0 z-[40] hidden lg:block transition-[left] duration-300 print:hidden ${desktopLeftClass}`}
                    aria-hidden="true"
                >
                    <ChristmasGarlandLights />
                </div>
            </>
        );
    }

    if (theme === "new-year-2027") {
        return (
            <>
                <NewYearConfettiAndSparkles className="z-[35]" />

                {/* Pertunjukan kembang api custom SVG mewah di langit atas portal */}
                <NewYearSkyFireworks className="top-[calc(3.5rem+env(safe-area-inset-top)+0.25rem)] lg:top-8 z-[36]" />

                {/* Diorama mewah 2027, gelas champagne bersulang, balon foil, & kado di pojok kanan bawah desktop */}
                <NewYearCornerScene className="bottom-0 right-4 z-[34]" />

                {/* Bunting bendera mewah & charm 2027 mobile: tepat di bawah header tetap (z-50) */}
                <div
                    className="pointer-events-none fixed top-[calc(3.5rem+env(safe-area-inset-top))] left-0 right-0 z-[40] lg:hidden print:hidden"
                    aria-hidden="true"
                >
                    <NewYearTopGarland />
                </div>

                {/* Bunting bendera mewah & charm 2027 desktop: tepat di tepi atas area konten di samping sidebar */}
                <div
                    className={`pointer-events-none fixed top-0 right-0 z-[40] hidden lg:block transition-[left] duration-300 print:hidden ${desktopLeftClass}`}
                    aria-hidden="true"
                >
                    <NewYearTopGarland />
                </div>
            </>
        );
    }

    return null;
});

export default SeasonalPortalEffects;
