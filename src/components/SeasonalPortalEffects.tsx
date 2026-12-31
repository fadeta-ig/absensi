"use client";

import { memo } from "react";
import dynamic from "next/dynamic";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

// Code-split tiap tema ke chunk terpisah (`ssr: false` aman 0 CLS karena semua lapisan fixed/pointer-events-none):
// tema nonaktif = 0 byte JS diunduh browser & 0 byte SVG duplikat pada SSR HTML.
const ChristmasPortalLayer = dynamic(
    () =>
        import("@/components/ChristmasDecorations").then((m) => {
            function ChristmasLayer({ desktopLeftClass }: { desktopLeftClass: string }) {
                return (
                    <>
                        <m.ChristmasSnowfall className="z-[35]" />
                        <m.ChristmasSantaSleigh className="top-[calc(3.5rem+env(safe-area-inset-top)+0.4rem)] lg:top-8 z-[36]" />
                        <m.ChristmasCornerScene className="bottom-0 right-4 z-[34]" />
                        <div
                            className={`pointer-events-none fixed top-[calc(3.5rem+env(safe-area-inset-top))] left-0 right-0 lg:top-0 z-[40] transition-[left] duration-300 print:hidden ${desktopLeftClass}`}
                            aria-hidden="true"
                        >
                            <m.ChristmasGarlandLights />
                        </div>
                    </>
                );
            }
            return ChristmasLayer;
        }),
    { ssr: false }
);

const NewYearPortalLayer = dynamic(
    () =>
        import("@/components/NewYearDecorations").then((m) => {
            function NewYearLayer({ desktopLeftClass }: { desktopLeftClass: string }) {
                return (
                    <>
                        <m.NewYearConfettiAndSparkles className="z-[35]" />
                        <m.NewYearSkyFireworks className="top-[calc(3.5rem+env(safe-area-inset-top)+0.25rem)] lg:top-8 z-[36]" />
                        <m.NewYearCornerScene className="bottom-0 right-4 z-[34]" />
                        {/* 1 instance responsif (bukan 2) agar 0 duplikasi SVG DOM & 0 bentrok gradient ID */}
                        <div
                            className={`pointer-events-none fixed top-[calc(3.5rem+env(safe-area-inset-top))] left-0 right-0 lg:top-0 z-[40] transition-[left] duration-300 print:hidden ${desktopLeftClass}`}
                            aria-hidden="true"
                        >
                            <m.NewYearTopGarland />
                        </div>
                    </>
                );
            }
            return NewYearLayer;
        }),
    { ssr: false }
);

interface SeasonalPortalEffectsProps {
    theme?: SeasonalTheme;
    /** Status collapse sidebar desktop agar posisi ornamen gantung sejajar tepat di samping sidebar. */
    sidebarCollapsed?: boolean;
}

/**
 * Efek tema musiman global reusable untuk portal berbasis `AppShell`.
 * - `"default"`       : 0 byte chunk musiman diunduh & 0 DOM dirender.
 * - `"christmas"`     : Hanya mengunduh chunk Natal saat aktif.
 * - `"new-year-2027"` : Hanya mengunduh chunk Tahun Baru 2027 saat aktif (chunk Natal = 0 byte).
 */
const SeasonalPortalEffects = memo(function SeasonalPortalEffects({
    theme = ACTIVE_SEASONAL_THEME,
    sidebarCollapsed = false,
}: SeasonalPortalEffectsProps) {
    if (theme === "default") return null;

    const desktopLeftClass = sidebarCollapsed ? "lg:left-[72px]" : "lg:left-64";

    if (theme === "christmas") {
        return <ChristmasPortalLayer desktopLeftClass={desktopLeftClass} />;
    }

    if (theme === "new-year-2027") {
        return <NewYearPortalLayer desktopLeftClass={desktopLeftClass} />;
    }

    return null;
});

export default SeasonalPortalEffects;
