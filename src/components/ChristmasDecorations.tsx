"use client";

import { memo } from "react";
import Image from "next/image";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

interface SnowFlakeSpec {
    id: number;
    leftPct: number;
    size: number;
    durationSec: number;
    delaySec: number;
    driftPx: number;
    opacity: number;
    kind: "crystal" | "dot";
    tone: "frost" | "ice" | "gold";
}

// Koordinat & durasi deterministik (tanpa Math.random) agar 100% aman dari hydration mismatch.
const SNOW_FLAKES: readonly SnowFlakeSpec[] = [
    // Layer depan: kristal salju 6-sudut bergaya geometris Swiss
    { id: 1, leftPct: 6, size: 15, durationSec: 13.5, delaySec: -3.2, driftPx: 26, opacity: 0.72, kind: "crystal", tone: "frost" },
    { id: 2, leftPct: 19, size: 13, durationSec: 15.2, delaySec: -9.8, driftPx: -22, opacity: 0.62, kind: "crystal", tone: "ice" },
    { id: 3, leftPct: 34, size: 16, durationSec: 12.8, delaySec: -5.4, driftPx: 20, opacity: 0.68, kind: "crystal", tone: "frost" },
    { id: 4, leftPct: 52, size: 14, durationSec: 14.6, delaySec: -11.1, driftPx: -24, opacity: 0.6, kind: "crystal", tone: "ice" },
    { id: 5, leftPct: 69, size: 15, durationSec: 13.1, delaySec: -2.0, driftPx: 28, opacity: 0.7, kind: "crystal", tone: "frost" },
    { id: 6, leftPct: 86, size: 14, durationSec: 14.9, delaySec: -7.6, driftPx: -18, opacity: 0.66, kind: "crystal", tone: "ice" },
    { id: 7, leftPct: 95, size: 12, durationSec: 16.0, delaySec: -13.4, driftPx: -16, opacity: 0.56, kind: "crystal", tone: "frost" },
    // Layer tengah: kristal kecil & butiran salju
    { id: 8, leftPct: 3, size: 7, durationSec: 10.4, delaySec: -6.1, driftPx: 14, opacity: 0.65, kind: "dot", tone: "frost" },
    { id: 9, leftPct: 12, size: 10, durationSec: 11.8, delaySec: -1.4, driftPx: -15, opacity: 0.55, kind: "crystal", tone: "gold" },
    { id: 10, leftPct: 24, size: 6, durationSec: 9.6, delaySec: -7.9, driftPx: 18, opacity: 0.62, kind: "dot", tone: "ice" },
    { id: 11, leftPct: 31, size: 8, durationSec: 11.2, delaySec: -4.3, driftPx: -14, opacity: 0.58, kind: "dot", tone: "frost" },
    { id: 12, leftPct: 41, size: 10, durationSec: 12.4, delaySec: -8.7, driftPx: 16, opacity: 0.54, kind: "crystal", tone: "frost" },
    { id: 13, leftPct: 47, size: 6, durationSec: 10.1, delaySec: -2.9, driftPx: -12, opacity: 0.6, kind: "dot", tone: "ice" },
    { id: 14, leftPct: 58, size: 9, durationSec: 11.5, delaySec: -6.8, driftPx: 15, opacity: 0.52, kind: "crystal", tone: "gold" },
    { id: 15, leftPct: 64, size: 7, durationSec: 9.8, delaySec: -0.9, driftPx: -18, opacity: 0.64, kind: "dot", tone: "frost" },
    { id: 16, leftPct: 75, size: 10, durationSec: 12.1, delaySec: -5.2, driftPx: 14, opacity: 0.56, kind: "crystal", tone: "ice" },
    { id: 17, leftPct: 81, size: 6, durationSec: 10.6, delaySec: -9.1, driftPx: -16, opacity: 0.62, kind: "dot", tone: "frost" },
    { id: 18, leftPct: 91, size: 7, durationSec: 9.9, delaySec: -3.7, driftPx: 12, opacity: 0.6, kind: "dot", tone: "ice" },
    // Layer jauh: gerimis salju halus untuk kedalaman paralaks
    { id: 19, leftPct: 9, size: 4, durationSec: 8.6, delaySec: -4.8, driftPx: 10, opacity: 0.5, kind: "dot", tone: "ice" },
    { id: 20, leftPct: 16, size: 5, durationSec: 8.1, delaySec: -2.2, driftPx: -10, opacity: 0.48, kind: "dot", tone: "frost" },
    { id: 21, leftPct: 28, size: 4, durationSec: 9.1, delaySec: -6.4, driftPx: 12, opacity: 0.45, kind: "dot", tone: "gold" },
    { id: 22, leftPct: 38, size: 5, durationSec: 8.4, delaySec: -1.1, driftPx: -11, opacity: 0.52, kind: "dot", tone: "ice" },
    { id: 23, leftPct: 55, size: 4, durationSec: 8.9, delaySec: -5.9, driftPx: 9, opacity: 0.48, kind: "dot", tone: "frost" },
    { id: 24, leftPct: 67, size: 5, durationSec: 8.2, delaySec: -3.5, driftPx: -9, opacity: 0.5, kind: "dot", tone: "ice" },
    { id: 25, leftPct: 78, size: 4, durationSec: 9.3, delaySec: -7.3, driftPx: 11, opacity: 0.46, kind: "dot", tone: "gold" },
    { id: 26, leftPct: 88, size: 5, durationSec: 8.5, delaySec: -0.4, driftPx: -12, opacity: 0.52, kind: "dot", tone: "frost" },
];

const TONE_CLASS: Record<SnowFlakeSpec["tone"], string> = {
    frost: "text-[#9FB4C8] dark:text-slate-200/80",
    ice: "text-[#B8C7D6] dark:text-sky-100/75",
    gold: "text-[#D4A574] dark:text-[#E8C5A0]/80",
};

function SwissSnowflakeSvg({ size }: { size: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true">
            <line x1="12" y1="2.5" x2="12" y2="21.5" />
            <line x1="3.8" y1="7.25" x2="20.2" y2="16.75" />
            <line x1="20.2" y1="7.25" x2="3.8" y2="16.75" />
            <polyline points="9.6 5.2 12 7.4 14.4 5.2" />
            <polyline points="9.6 18.8 12 16.6 14.4 18.8" />
            <polyline points="5.2 11.4 7.8 9.6 7.4 6.5" />
            <polyline points="18.8 12.6 16.2 14.4 16.6 17.5" />
            <polyline points="16.6 6.5 16.2 9.6 18.8 11.4" />
            <polyline points="7.4 17.5 7.8 14.4 5.2 12.6" />
            <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </svg>
    );
}

/** Hujan salju 3-layer (kristal Swiss & gerimis salju), 60fps GPU-only, non-interaktif, dan sembunyi saat cetak/PDF. */
export const ChristmasSnowfall = memo(function ChristmasSnowfall({
    className = "z-[5]",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none fixed inset-0 overflow-hidden print:hidden ${className}`}
            aria-hidden="true"
            data-testid="christmas-snowfall"
        >
            {SNOW_FLAKES.map((flake) => (
                <span
                    key={flake.id}
                    className={`absolute top-[-24px] will-change-transform ${TONE_CLASS[flake.tone]}`}
                    style={
                        {
                            left: `${flake.leftPct}%`,
                            opacity: flake.opacity,
                            "--snow-drift": `${flake.driftPx}px`,
                            animation: `${flake.kind === "crystal" ? "christmasSnowSpin" : "christmasSnowFall"} ${flake.durationSec}s linear ${flake.delaySec}s infinite`,
                        } as React.CSSProperties
                    }
                >
                    {flake.kind === "crystal" ? (
                        <SwissSnowflakeSvg size={flake.size} />
                    ) : (
                        <span
                            className="block rounded-full bg-current"
                            style={{ width: flake.size, height: flake.size }}
                        />
                    )}
                </span>
            ))}
        </div>
    );
});

interface GarlandBulb {
    x: number;
    y: number;
    color: string;
    glow: string;
    delaySec: number;
    durationSec: number;
}

const SWAG_STARTS = [0, 240, 480, 720, 960, 1200] as const;

const BULB_PALETTE = [
    { color: "#D4A574", glow: "rgba(212,165,116,0.58)" },
    { color: "#9B1B30", glow: "rgba(155,27,48,0.46)" },
    { color: "#2D6A4F", glow: "rgba(45,106,79,0.46)" },
    { color: "#E8C5A0", glow: "rgba(232,197,160,0.68)" },
    { color: "#800020", glow: "rgba(128,0,32,0.46)" },
] as const;

// Setiap lengkungan selebar 240px: P0=(s,3), P1=(s+120,31), P2=(s+240,3)
// Titik tepat pada kurva Bezier kuadrat: t=0.25 -> (s+60, 13.5), t=0.5 -> (s+120, 17), t=0.75 -> (s+180, 13.5)
const GARLAND_BULBS: readonly GarlandBulb[] = SWAG_STARTS.flatMap((start, swagIdx) =>
    [
        { x: start + 60, y: 13.5, offset: 0 },
        { x: start + 120, y: 17.0, offset: 1 },
        { x: start + 180, y: 13.5, offset: 2 },
    ].map(({ x, y, offset }) => {
        const idx = swagIdx * 3 + offset;
        const swatch = BULB_PALETTE[idx % BULB_PALETTE.length];
        return {
            x,
            y,
            color: swatch.color,
            glow: swatch.glow,
            delaySec: Number(((idx * 0.37) % 2.4).toFixed(2)),
            durationSec: Number((2.6 + (idx % 4) * 0.25).toFixed(2)),
        };
    })
);

const GARLAND_CHARMS: readonly { x: number; kind: "tree" | "candy" | "star"; delay: number }[] = [
    { x: 240, kind: "tree", delay: 0 },
    { x: 480, kind: "candy", delay: 0.6 },
    { x: 720, kind: "tree", delay: 1.2 },
    { x: 960, kind: "star", delay: 0.4 },
    { x: 1200, kind: "tree", delay: 1.0 },
];

/** Ornamen lampu Natal gantung + charm lucu (pohon mini, permen tongkat, bintang emas) di tepi atas layar. */
export const ChristmasGarlandLights = memo(function ChristmasGarlandLights({
    className = "",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none w-full overflow-hidden select-none print:hidden ${className}`}
            aria-hidden="true"
            data-testid="christmas-garland"
        >
            <svg
                viewBox="0 0 1440 48"
                preserveAspectRatio="xMidYMin slice"
                className="w-full h-9 sm:h-10 lg:h-11 block"
            >
                {/* 6 lengkungan garland simetris 240px */}
                <path
                    d="M 0 3 Q 120 31 240 3 Q 360 31 480 3 Q 600 31 720 3 Q 840 31 960 3 Q 1080 31 1200 3 Q 1320 31 1440 3"
                    fill="none"
                    stroke="#1F4D3A"
                    strokeOpacity="0.54"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                />

                {/* Charm Natal lucu menggantung berayun lembut pada tiap simpul lengkungan */}
                {GARLAND_CHARMS.map((charm) => (
                    <g key={charm.x} transform={`translate(${charm.x}, 4)`}>
                        {/* Pita / ranting pinus kecil di simpul */}
                        <path d="M 0 0 L -7 5 M 0 0 L 7 5" stroke="#1F4D3A" strokeOpacity="0.6" strokeWidth="1.4" strokeLinecap="round" />
                        <circle cx="0" cy="1.5" r="2.1" fill="#800020" />
                        <g
                            style={{
                                transformOrigin: "0px 2px",
                                animation: `christmasCharmSway 4.2s ease-in-out ${charm.delay}s infinite`,
                            }}
                        >
                            {/* Benang gantung tipis */}
                            <line x1="0" y1="3" x2="0" y2="11" stroke="#D4A574" strokeWidth="1" />
                            {charm.kind === "tree" && (
                                <g transform="translate(0, 12)">
                                    <polygon points="0,0 -6,9 6,9" fill="#1F4D3A" />
                                    <polygon points="0,5 -8,16 8,16" fill="#2D6A4F" />
                                    <polygon points="0,11 -9.5,22 9.5,22" fill="#1F4D3A" />
                                    <rect x="-2" y="22" width="4" height="3.5" rx="0.6" fill="#7A5238" />
                                    <circle cx="0" cy="0" r="2.2" fill="#E8C5A0" />
                                    <circle cx="-3" cy="13" r="1.4" fill="#B91C1C" />
                                    <circle cx="3.2" cy="18" r="1.4" fill="#E8C5A0" />
                                    <circle cx="-3.5" cy="19.5" r="1.2" fill="#FFFFFF" fillOpacity="0.9" />
                                </g>
                            )}
                            {charm.kind === "candy" && (
                                <g transform="translate(0, 12)">
                                    <path
                                        d="M 4 6 C 4 1, -4 1, -4 6 L -4 23"
                                        fill="none"
                                        stroke="#FFFFFF"
                                        strokeWidth="4.2"
                                        strokeLinecap="round"
                                    />
                                    <path
                                        d="M 4 6 C 4 1, -4 1, -4 6 L -4 23"
                                        fill="none"
                                        stroke="#9B1B30"
                                        strokeWidth="4.2"
                                        strokeDasharray="3.2 3.2"
                                        strokeLinecap="round"
                                    />
                                    <circle cx="-4" cy="12" r="2.3" fill="#2D6A4F" />
                                    <circle cx="-4" cy="12" r="1" fill="#E8C5A0" />
                                </g>
                            )}
                            {charm.kind === "star" && (
                                <g transform="translate(0, 12)">
                                    <polygon
                                        points="0,0 2.8,6.5 9.8,7.2 4.5,11.8 6.1,18.8 0,15.1 -6.1,18.8 -4.5,11.8 -9.8,7.2 -2.8,6.5"
                                        fill="#D4A574"
                                        stroke="#B8854C"
                                        strokeWidth="0.7"
                                    />
                                    <circle cx="0" cy="9.5" r="2" fill="#FFF7E6" />
                                </g>
                            )}
                        </g>
                    </g>
                ))}

                {/* Bohlam lampu Natal menempel persis pada kurva tali */}
                {GARLAND_BULBS.map((bulb) => (
                    <g key={bulb.x} transform={`translate(${bulb.x}, ${bulb.y})`}>
                        <rect x="-2" y="-1" width="4" height="3.5" rx="0.8" fill="#1A1A2E" fillOpacity="0.7" />
                        <circle
                            cx="0"
                            cy="8"
                            r="9"
                            fill={bulb.glow}
                            style={{
                                animation: `christmasTwinkle ${bulb.durationSec}s ease-in-out ${bulb.delaySec}s infinite`,
                            }}
                        />
                        <path
                            d="M -3.2 4.5 C -3.2 9.5, -1.5 12.5, 0 13 C 1.5 12.5, 3.2 9.5, 3.2 4.5 C 3.2 2.8, 1.8 2, 0 2 C -1.8 2, -3.2 2.8, -3.2 4.5 Z"
                            fill={bulb.color}
                            style={{
                                animation: `christmasBulbPulse ${bulb.durationSec}s ease-in-out ${bulb.delaySec}s infinite`,
                            }}
                        />
                        <circle cx="-1" cy="5.5" r="0.9" fill="#FFFFFF" fillOpacity="0.85" />
                    </g>
                ))}
            </svg>
        </div>
    );
});

/** Santa & kereta rusa lucu yang melintas halus di bagian atas layar (GPU-only, pointer-events-none, print:hidden). */
export const ChristmasSantaSleigh = memo(function ChristmasSantaSleigh({
    className = "top-14 sm:top-11 z-[6]",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none fixed left-0 right-0 overflow-hidden select-none print:hidden ${className}`}
            aria-hidden="true"
            data-testid="christmas-santa-sleigh"
        >
            <div
                className="w-[152px] sm:w-[196px] lg:w-[228px] will-change-transform"
                style={{ animation: "christmasSantaFly 24s linear -4s infinite" }}
            >
                <svg viewBox="0 0 240 68" className="w-full h-auto block" fill="none">
                    {/* Jejak bintang emas kecil di belakang kereta */}
                    <g fill="#D4A574">
                        <circle cx="10" cy="40" r="1.6" opacity="0.45" />
                        <circle cx="22" cy="34" r="2.1" opacity="0.6" />
                        <circle cx="32" cy="45" r="1.5" opacity="0.5" />
                        <path d="M 16 26 L 17.2 29 L 20.2 30.2 L 17.2 31.4 L 16 34.4 L 14.8 31.4 L 11.8 30.2 L 14.8 29 Z" opacity="0.7" />
                    </g>

                    {/* Tali kekang emas menghubungkan kereta ke kedua rusa */}
                    <path d="M 110 35 Q 134 42 152 33 Q 176 39 198 31" stroke="#D4A574" strokeWidth="1.2" strokeLinecap="round" />

                    {/* ── Kereta Santa (Burgundy WITS + Emas) ── */}
                    <g>
                        {/* Pelari kereta (gold runners) */}
                        <path d="M 42 56 L 114 56 C 122 56, 126 51, 125 45" stroke="#D4A574" strokeWidth="2.6" strokeLinecap="round" />
                        <line x1="58" y1="48" x2="58" y2="56" stroke="#B8854C" strokeWidth="2.2" />
                        <line x1="98" y1="48" x2="98" y2="56" stroke="#B8854C" strokeWidth="2.2" />

                        {/* Tumpukan kado lucu di belakang Santa */}
                        <rect x="46" y="25" width="16" height="15" rx="2" fill="#2D6A4F" />
                        <line x1="54" y1="25" x2="54" y2="40" stroke="#E8C5A0" strokeWidth="2.2" />
                        <line x1="46" y1="32" x2="62" y2="32" stroke="#E8C5A0" strokeWidth="2.2" />
                        <rect x="58" y="20" width="14" height="14" rx="2" fill="#D4A574" />
                        <line x1="65" y1="20" x2="65" y2="34" stroke="#800020" strokeWidth="2" />
                        <circle cx="52" cy="23" r="4.5" fill="#9B1B30" />

                        {/* Santa Claus lucu (duduk melambai) */}
                        <circle cx="84" cy="29" r="9.5" fill="#9B1B30" />
                        <circle cx="85" cy="18" r="6" fill="#F5C9B0" />
                        {/* Janggut putih mengembang */}
                        <path d="M 79 20 C 79 27, 92 27, 91 20 Z" fill="#FFFFFF" />
                        {/* Mata ceria */}
                        <circle cx="87.5" cy="17.2" r="1" fill="#1A1A2E" />
                        {/* Topi Santa */}
                        <path d="M 79 15 C 80 7, 90 7, 92 14 Z" fill="#800020" />
                        <path d="M 78 14 C 75 11, 74 15, 76 17" stroke="#800020" strokeWidth="3" strokeLinecap="round" />
                        <rect x="78" y="13.5" width="14.5" height="3" rx="1.5" fill="#FFFFFF" />
                        <circle cx="74" cy="15.5" r="2.2" fill="#FFFFFF" />
                        {/* Lengan Santa melambai */}
                        <path d="M 90 27 L 99 20" stroke="#9B1B30" strokeWidth="3.6" strokeLinecap="round" />
                        <circle cx="100" cy="19.5" r="2.2" fill="#FFFFFF" />

                        {/* Badan kereta */}
                        <path
                            d="M 42 35 C 42 46, 50 50, 62 50 L 106 50 C 115 50, 118 44, 117 34 L 108 34 C 107 40, 102 42, 95 42 L 60 42 C 52 42, 48 39, 46 33 Z"
                            fill="#800020"
                        />
                        <path d="M 48 45 L 111 45" stroke="#E8C5A0" strokeWidth="1.6" strokeLinecap="round" />
                    </g>

                    {/* ── Rusa Belakang ── */}
                    <g transform="translate(136, 22)">
                        <ellipse cx="18" cy="18" rx="11.5" ry="6.2" fill="#8B6248" />
                        {/* Kaki berlari */}
                        <path d="M 10 22 L 5 31 M 14 23 L 12 31 M 24 22 L 30 30 M 27 21 L 34 27" stroke="#6B4833" strokeWidth="2.2" strokeLinecap="round" />
                        {/* Ekor lucu */}
                        <circle cx="6.5" cy="15.5" r="2.2" fill="#F5EFEA" />
                        {/* Leher & kepala */}
                        <path d="M 25 15 L 29 7" stroke="#8B6248" strokeWidth="5.5" strokeLinecap="round" />
                        <ellipse cx="32" cy="7.5" rx="6" ry="4.2" fill="#8B6248" />
                        {/* Tanduk */}
                        <path d="M 29 4 L 26 -3 M 27.5 0 L 23 -1 M 31 4 L 31 -3 M 31 0 L 34 -2" stroke="#5A3A27" strokeWidth="1.3" strokeLinecap="round" />
                        {/* Syal burgundy kecil */}
                        <path d="M 23 13 L 30 15" stroke="#9B1B30" strokeWidth="2.6" strokeLinecap="round" />
                        {/* Mata & hidung */}
                        <circle cx="33.5" cy="6.5" r="1" fill="#1A1A2E" />
                        <circle cx="38" cy="8" r="1.4" fill="#3B2518" />
                    </g>

                    {/* ── Rusa Depan (Rudolph dengan hidung merah menyala lucu!) ── */}
                    <g transform="translate(184, 18)">
                        <ellipse cx="18" cy="18" rx="12" ry="6.4" fill="#9A7054" />
                        {/* Kaki melompat ceria */}
                        <path d="M 10 22 L 4 30 M 14 23 L 11 32 M 24 22 L 31 29 M 27 20 L 35 25" stroke="#75503A" strokeWidth="2.3" strokeLinecap="round" />
                        {/* Ekor */}
                        <circle cx="6" cy="15.5" r="2.3" fill="#F5EFEA" />
                        {/* Leher & kepala */}
                        <path d="M 25 15 L 29 7" stroke="#9A7054" strokeWidth="5.6" strokeLinecap="round" />
                        <ellipse cx="32.5" cy="7.5" rx="6.2" ry="4.4" fill="#9A7054" />
                        {/* Tanduk */}
                        <path d="M 29 4 L 26 -3.5 M 27.5 0 L 23 -1 M 31.5 4 L 32 -3.5 M 31.5 0 L 35 -2" stroke="#5A3A27" strokeWidth="1.35" strokeLinecap="round" />
                        {/* Syal hijau pinus & lonceng emas */}
                        <path d="M 23 13 L 30 15" stroke="#2D6A4F" strokeWidth="2.8" strokeLinecap="round" />
                        <circle cx="29.5" cy="16.5" r="1.7" fill="#E8C5A0" />
                        {/* Mata ceria */}
                        <circle cx="34" cy="6.5" r="1.05" fill="#1A1A2E" />
                        {/* Hidung merah Rudolph berkilau */}
                        <circle
                            cx="39"
                            cy="8"
                            r="4.2"
                            fill="rgba(220,38,38,0.35)"
                            style={{ animation: "christmasRudolphNose 1.8s ease-in-out infinite" }}
                        />
                        <circle cx="39" cy="8" r="2" fill="#DC2626" />
                    </g>
                </svg>
            </div>
        </div>
    );
});

/** Diorama lucu pojok kanan bawah (desktop): pohon Natal berlapis, manusia salju melambai bersyal burgundy, & kado. */
export const ChristmasCornerScene = memo(function ChristmasCornerScene({
    className = "bottom-0 right-4 z-[34]",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none fixed hidden lg:block select-none print:hidden ${className}`}
            aria-hidden="true"
            data-testid="christmas-corner-scene"
        >
            <svg viewBox="0 0 210 132" className="w-[180px] xl:w-[204px] h-auto block" fill="none">
                {/* Bukit salju lembut di dasar */}
                <path
                    d="M 8 132 C 36 112, 86 110, 128 118 C 162 124, 186 114, 206 132 Z"
                    fill="#EBF1F6"
                    className="dark:fill-slate-800/70"
                />

                {/* ── Pohon Natal Kecil (Kiri) ── */}
                <g transform="translate(24, 52)">
                    <rect x="18" y="60" width="8" height="14" rx="1.5" fill="#7A5238" />
                    <polygon points="22,6 6,32 38,32" fill="#2D6A4F" />
                    <polygon points="22,22 2,50 42,50" fill="#1F4D3A" />
                    <polygon points="22,38 0,64 44,64" fill="#2D6A4F" />
                    {/* Bintang kecil */}
                    <circle cx="22" cy="5" r="3.4" fill="#E8C5A0" />
                    {/* Ornamen lucu */}
                    <circle cx="17" cy="27" r="2.2" fill="#9B1B30" />
                    <circle cx="27" cy="39" r="2.2" fill="#E8C5A0" style={{ animation: "christmasBulbPulse 2.8s ease-in-out infinite" }} />
                    <circle cx="14" cy="52" r="2.4" fill="#D4A574" />
                    <circle cx="30" cy="55" r="2.2" fill="#9B1B30" />
                </g>

                {/* ── Manusia Salju Lucu Bersyal Burgundy (Tengah) ── */}
                <g transform="translate(68, 56)">
                    {/* Badan bawah & atas */}
                    <circle cx="26" cy="52" r="18" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
                    <circle cx="26" cy="28" r="13" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.4" />
                    {/* Lengan kanan melambai ceria */}
                    <g
                        style={{
                            transformOrigin: "37px 46px",
                            animation: "christmasSnowmanWave 3.6s ease-in-out infinite",
                        }}
                    >
                        <path d="M 37 46 L 51 34 M 46 38 L 49 32 M 48 36 L 53 38" stroke="#6B4833" strokeWidth="2.2" strokeLinecap="round" />
                    </g>
                    {/* Lengan kiri */}
                    <path d="M 13 47 L 2 39 M 6 42 L 3 36" stroke="#6B4833" strokeWidth="2.2" strokeLinecap="round" />
                    {/* Kancing kecil */}
                    <circle cx="26" cy="48" r="1.9" fill="#1A1A2E" />
                    <circle cx="26" cy="56" r="1.9" fill="#1A1A2E" />
                    {/* Syal burgundy WITS */}
                    <rect x="14" y="36" width="24" height="5.5" rx="2.75" fill="#800020" />
                    <path d="M 31 40 L 34 52 L 29 53 L 27 41 Z" fill="#9B1B30" />
                    {/* Wajah ceria: mata, pipi merona, hidung wortel, senyum */}
                    <circle cx="21.5" cy="25.5" r="1.5" fill="#1A1A2E" />
                    <circle cx="30.5" cy="25.5" r="1.5" fill="#1A1A2E" />
                    <circle cx="18" cy="28.5" r="2.1" fill="#FCA5A5" opacity="0.65" />
                    <circle cx="34" cy="28.5" r="2.1" fill="#FCA5A5" opacity="0.65" />
                    <polygon points="26,27.5 34,29.5 26,31.2" fill="#EA580C" />
                    <path d="M 22 32.5 Q 26 35.5 30 32.5" stroke="#1A1A2E" strokeWidth="1.2" strokeLinecap="round" />
                    {/* Topi silinder kecil beraksen pita emas */}
                    <rect x="13" y="15.5" width="26" height="3.2" rx="1.6" fill="#1A1A2E" />
                    <rect x="17.5" y="4" width="17" height="12" rx="2" fill="#1A1A2E" />
                    <rect x="17.5" y="12.5" width="17" height="3" fill="#D4A574" />
                </g>

                {/* ── Pohon Natal Utama (Kanan) ── */}
                <g transform="translate(122, 12)">
                    <rect x="33" y="96" width="12" height="18" rx="2" fill="#7A5238" />
                    <polygon points="39,14 17,48 61,48" fill="#1F4D3A" />
                    <polygon points="39,34 11,72 67,72" fill="#2D6A4F" />
                    <polygon points="39,56 4,98 74,98" fill="#1F4D3A" />
                    {/* Garland emas melingkar halus */}
                    <path d="M 23 40 Q 39 48 54 38" stroke="#E8C5A0" strokeWidth="1.8" strokeLinecap="round" />
                    <path d="M 16 64 Q 39 74 62 62" stroke="#E8C5A0" strokeWidth="2" strokeLinecap="round" />
                    <path d="M 10 88 Q 39 98 68 86" stroke="#E8C5A0" strokeWidth="2" strokeLinecap="round" />
                    {/* Bintang puncak berkilau */}
                    <circle
                        cx="39"
                        cy="11"
                        r="11"
                        fill="rgba(232,197,160,0.45)"
                        style={{ animation: "christmasTwinkle 3s ease-in-out infinite" }}
                    />
                    <polygon
                        points="39,2 41.5,8.2 48,8.8 43,13 44.5,19.4 39,16 33.5,19.4 35,13 30,8.8 36.5,8.2"
                        fill="#D4A574"
                    />
                    {/* Ornamen bola Natal & lampu kelip */}
                    <circle cx="31" cy="36" r="3" fill="#9B1B30" />
                    <circle cx="48" cy="44" r="2.8" fill="#FFF7E6" style={{ animation: "christmasBulbPulse 2.4s ease-in-out 0.3s infinite" }} />
                    <circle cx="25" cy="62" r="3.2" fill="#E8C5A0" />
                    <circle cx="44" cy="67" r="3.4" fill="#800020" />
                    <circle cx="56" cy="60" r="2.6" fill="#FFF7E6" style={{ animation: "christmasBulbPulse 2.9s ease-in-out 1.1s infinite" }} />
                    <circle cx="20" cy="86" r="3.4" fill="#9B1B30" />
                    <circle cx="38" cy="89" r="3" fill="#FFF7E6" style={{ animation: "christmasBulbPulse 2.6s ease-in-out 0.7s infinite" }} />
                    <circle cx="57" cy="88" r="3.2" fill="#D4A574" />
                </g>

                {/* ── Kotak Kado Lucu di Depan Pohon ── */}
                <g transform="translate(118, 102)">
                    <rect x="0" y="6" width="22" height="20" rx="2.5" fill="#800020" />
                    <rect x="9" y="6" width="4" height="20" fill="#E8C5A0" />
                    <rect x="0" y="13" width="22" height="3.5" fill="#E8C5A0" />
                    <path d="M 11 6 C 7 1, 3 5, 9 6 M 11 6 C 15 1, 19 5, 13 6" stroke="#E8C5A0" strokeWidth="1.8" strokeLinecap="round" />

                    <rect x="26" y="11" width="18" height="15" rx="2" fill="#D4A574" />
                    <rect x="33.5" y="11" width="3" height="15" fill="#800020" />
                    <rect x="26" y="17" width="18" height="3" fill="#800020" />
                </g>
            </svg>
        </div>
    );
});

/** Emblem 2D karangan pinus Natal Swiss (khusus mobile login, 0px tambahan tinggi vertikal di samping heading). */
export const MobileChristmasWreath = memo(function MobileChristmasWreath({
    className = "",
}: {
    className?: string;
}) {
    return (
        <div
            className={`relative w-[56px] h-[56px] min-[390px]:w-[62px] min-[390px]:h-[62px] shrink-0 select-none pointer-events-none print:hidden ${className}`}
            style={{
                transformOrigin: "50% 6%",
                animation: "christmasCharmSway 6.5s ease-in-out infinite",
            }}
            data-testid="mobile-christmas-wreath"
        >
            <Image
                src="/assets/login-mobile-christmas-wreath.webp"
                alt="Ornamen karangan pinus Natal WITS"
                fill
                sizes="(max-width: 1023px) 64px, 0px"
                className="object-contain"
                priority
            />
            <svg
                viewBox="0 0 256 256"
                className="pointer-events-none absolute inset-0 w-full h-full"
                aria-hidden="true"
            >
                <defs>
                    <radialGradient id="mobile-wreath-star-glow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#FFF4D6" stopOpacity="0.9" />
                        <stop offset="55%" stopColor="#D4A574" stopOpacity="0.32" />
                        <stop offset="100%" stopColor="#D4A574" stopOpacity="0" />
                    </radialGradient>
                </defs>
                <circle
                    cx="124.4"
                    cy="38.1"
                    r="26"
                    fill="url(#mobile-wreath-star-glow)"
                    style={{ animation: "christmasTwinkle 3.2s ease-in-out infinite" }}
                />
            </svg>
        </div>
    );
});

/** Panorama 2D bukit salju, pohon Natal, kado, & manusia salju yang menempel rapi di atas footer mobile login. */
export const MobileChristmasHorizon = memo(function MobileChristmasHorizon({
    className = "",
}: {
    className?: string;
}) {
    return (
        <div
            className={`lg:hidden pointer-events-none select-none print:hidden w-full shrink-0 overflow-hidden relative z-[4] ${className}`}
            data-testid="mobile-christmas-horizon"
        >
            <div className="relative w-full max-w-[460px] mx-auto aspect-[960/244] sm:[mask-image:linear-gradient(to_right,transparent,black_7%,black_93%,transparent)]">
                <Image
                    src="/assets/login-mobile-christmas-horizon.webp"
                    alt="Dekorasi pohon Natal dan manusia salju WITS"
                    fill
                    sizes="(max-width: 1023px) 100vw, 0px"
                    className="object-contain object-bottom"
                    priority
                />
                <svg
                    viewBox="0 0 960 244"
                    className="pointer-events-none absolute inset-0 w-full h-full"
                    aria-hidden="true"
                >
                    <defs>
                        <radialGradient id="mobile-horizon-star-glow" cx="50%" cy="50%" r="50%">
                            <stop offset="0%" stopColor="#FFF5DB" stopOpacity="0.92" />
                            <stop offset="55%" stopColor="#D4A574" stopOpacity="0.34" />
                            <stop offset="100%" stopColor="#D4A574" stopOpacity="0" />
                        </radialGradient>
                    </defs>
                    {/* Pendar hangat bintang puncak pohon Natal kiri */}
                    <circle
                        cx="98.5"
                        cy="32.7"
                        r="26"
                        fill="url(#mobile-horizon-star-glow)"
                        style={{ animation: "christmasTwinkle 3.4s ease-in-out infinite" }}
                    />
                    {/* Kilau lembut pada ornamen pohon kiri */}
                    <circle
                        cx="84"
                        cy="98"
                        r="7"
                        fill="#FFF6E0"
                        style={{ animation: "christmasTwinkle 2.8s ease-in-out 0.6s infinite" }}
                    />
                    <circle
                        cx="116"
                        cy="126"
                        r="6.5"
                        fill="#FFF6E0"
                        style={{ animation: "christmasTwinkle 3.1s ease-in-out 1.4s infinite" }}
                    />
                </svg>
            </div>
        </div>
    );
});

const NAV_SNOW_SPARKLES: readonly { id: number; leftPct: number; topPx: number; size: number; color: string; delaySec: number; durationSec: number }[] = [
    { id: 1, leftPct: 22, topPx: -16, size: 9, color: "#E8C5A0", delaySec: 0.2, durationSec: 3.0 },
    { id: 2, leftPct: 38, topPx: -14, size: 8, color: "#93C5FD", delaySec: 1.1, durationSec: 3.4 },
    { id: 3, leftPct: 62, topPx: -14, size: 8, color: "#93C5FD", delaySec: 0.6, durationSec: 3.2 },
    { id: 4, leftPct: 78, topPx: -16, size: 9, color: "#E8C5A0", delaySec: 1.5, durationSec: 2.9 },
];

/**
 * Selimut salju 3D berlapis + es gantung + ornamen Natal mini
 * (pohon Natal & kado kiri, daun holly & buah beri tengah, snowman melambai & permen tongkat kanan)
 * khusus menghiasi tepi atas MobileBottomNav. 100% custom SVG, pointer-events-none, print:hidden.
 */
export const ChristmasBottomNavSnow = memo(function ChristmasBottomNavSnow({
    theme = ACTIVE_SEASONAL_THEME,
}: {
    theme?: SeasonalTheme;
}) {
    if (theme !== "christmas") return null;

    return (
        <div
            className="pointer-events-none select-none print:hidden absolute inset-0 z-20 overflow-visible"
            aria-hidden="true"
            data-testid="christmas-bottom-nav-snow"
        >
            {/* Lapisan kilau es lembut tepat di bawah tepi atas kapsul nav */}
            <div className="absolute inset-x-4 top-0 h-3.5 rounded-t-[2rem] bg-gradient-to-b from-sky-100/55 via-white/35 to-transparent dark:from-sky-200/20 dark:via-white/10 dark:to-transparent" />

            {/* ── Lapisan 1A: Bukit Salju Latar (di belakang pohon & snowman untuk efek tertanam 3D) ── */}
            <svg
                viewBox="0 0 360 34"
                preserveAspectRatio="none"
                className="absolute -top-[14px] left-[10px] right-[10px] w-[calc(100%-20px)] h-[30px] block"
                fill="none"
            >
                <defs>
                    <linearGradient id="nav-snow-back-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#EFF6FC" />
                        <stop offset="100%" stopColor="#C9DDF0" />
                    </linearGradient>
                </defs>
                <path
                    d="M 4 17
                       C 14 7, 34 4, 56 8
                       C 76 11, 92 4, 118 6
                       C 142 8, 158 3, 180 4
                       C 202 3, 218 8, 242 6
                       C 268 4, 284 11, 304 8
                       C 326 4, 346 7, 356 17
                       L 352 19 L 8 19 Z"
                    fill="url(#nav-snow-back-grad)"
                    stroke="#B7CDE2"
                    strokeOpacity="0.65"
                    strokeWidth="0.7"
                />
            </svg>

            {/* ── Lapisan 1B: Pohon Natal Mini Bersalju + Kado (tertanam di bahu kiri gundukan salju) ── */}
            <svg
                viewBox="0 0 56 44"
                className="absolute left-[18px] sm:left-[26px] -top-[37px] w-[46px] h-[36px] block drop-shadow-[0_1px_2px_rgba(30,41,59,0.2)]"
                fill="none"
            >
                {/* Batang pohon */}
                <rect x="17.5" y="34" width="5" height="8" rx="1" fill="#7A5238" />
                {/* 3 lapis daun pinus */}
                <polygon points="20,6 10,19 30,19" fill="#2D6A4F" />
                <polygon points="20,14 7,28 33,28" fill="#1F4D3A" />
                <polygon points="20,22 4,36 36,36" fill="#2D6A4F" />
                {/* Salju lembut menempel di ujung cabang pohon */}
                <path d="M 14 14 Q 20 11 26 14 Q 23 16.5 20 15.5 Q 17 16.5 14 14 Z" fill="#FFFFFF" fillOpacity="0.92" />
                <path d="M 10 24 Q 15 22 20 24.5 Q 25 22 30 24 Q 25 26 20 25.5 Q 15 26 10 24 Z" fill="#FFFFFF" fillOpacity="0.88" />
                <path d="M 6.5 34 Q 13 31.5 20 34 Q 27 31.5 33.5 34 Q 27 36 20 35.5 Q 13 36 6.5 34 Z" fill="#FFFFFF" fillOpacity="0.86" />
                {/* Bintang puncak berkilau */}
                <circle
                    cx="20"
                    cy="5.5"
                    r="5.5"
                    fill="rgba(232,197,160,0.52)"
                    style={{ animation: "christmasTwinkle 2.8s ease-in-out infinite" }}
                />
                <polygon
                    points="20,1 21.3,4.2 24.8,4.5 22.1,6.7 22.9,10 20,8.2 17.1,10 17.9,6.7 15.2,4.5 18.7,4.2"
                    fill="#D4A574"
                />
                {/* Bola ornamen kecil */}
                <circle cx="16.5" cy="18" r="1.5" fill="#9B1B30" />
                <circle cx="24" cy="21" r="1.4" fill="#FFF7E6" style={{ animation: "christmasBulbPulse 2.4s ease-in-out 0.3s infinite" }} />
                <circle cx="13.5" cy="30" r="1.6" fill="#E8C5A0" />
                <circle cx="25.5" cy="31" r="1.6" fill="#9B1B30" />
                {/* Kotak kado burgundy berpita emas di salju */}
                <g transform="translate(33, 27)">
                    <rect x="0" y="2" width="13" height="12" rx="1.6" fill="#800020" />
                    <rect x="5.3" y="2" width="2.4" height="12" fill="#E8C5A0" />
                    <rect x="0" y="6.3" width="13" height="2.2" fill="#E8C5A0" />
                    <path d="M 6.5 2 C 4 -0.5, 1.5 1.8, 5.2 2 M 6.5 2 C 9 -0.5, 11.5 1.8, 7.8 2" stroke="#E8C5A0" strokeWidth="1.3" strokeLinecap="round" />
                </g>
            </svg>

            {/* ── Lapisan 1C: Manusia Salju Mini Melambai + Permen Tongkat (tertanam di bahu kanan salju) ── */}
            <svg
                viewBox="0 0 58 46"
                className="absolute right-[18px] sm:right-[26px] -top-[38px] w-[48px] h-[38px] block drop-shadow-[0_1px_2px_rgba(30,41,59,0.2)]"
                fill="none"
            >
                {/* Permen tongkat merah-putih terselip di salju sebelah kiri snowman */}
                <g transform="translate(5, 19) rotate(-14 6 12)">
                    <path
                        d="M 10 6 C 10 2, 3.5 2, 3.5 6 L 3.5 22"
                        stroke="#FFFFFF"
                        strokeWidth="3.6"
                        strokeLinecap="round"
                    />
                    <path
                        d="M 10 6 C 10 2, 3.5 2, 3.5 6 L 3.5 22"
                        stroke="#9B1B30"
                        strokeWidth="3.6"
                        strokeDasharray="2.6 2.6"
                        strokeLinecap="round"
                    />
                </g>

                {/* Manusia salju mini duduk di gundukan salju */}
                <g transform="translate(18, 2)">
                    {/* Badan & kepala salju */}
                    <circle cx="17" cy="31" r="10.5" fill="#FFFFFF" stroke="#B6CCE0" strokeWidth="1.15" />
                    <circle cx="17" cy="17.5" r="7.5" fill="#FFFFFF" stroke="#B6CCE0" strokeWidth="1.15" />
                    {/* Lengan kanan melambai ceria */}
                    <g
                        style={{
                            transformOrigin: "24.5px 27.5px",
                            animation: "christmasSnowmanWave 3.4s ease-in-out infinite",
                        }}
                    >
                        <path d="M 24.5 27.5 L 33 20.5 M 30.2 22.8 L 32 19 M 31.2 21.8 L 34.4 22.6" stroke="#6B4833" strokeWidth="1.65" strokeLinecap="round" />
                    </g>
                    {/* Lengan kiri */}
                    <path d="M 9 28 L 3 23.5" stroke="#6B4833" strokeWidth="1.65" strokeLinecap="round" />
                    {/* Kancing kecil */}
                    <circle cx="17" cy="29.5" r="1.2" fill="#1A1A2E" />
                    <circle cx="17" cy="34.2" r="1.2" fill="#1A1A2E" />
                    {/* Syal burgundy WITS */}
                    <rect x="9.8" y="22.5" width="14.4" height="3.6" rx="1.8" fill="#800020" />
                    <path d="M 20.2 25 L 22 32.5 L 18.8 33 L 17.5 25.5 Z" fill="#9B1B30" />
                    {/* Wajah ceria: mata, pipi merona, hidung wortel, senyum */}
                    <circle cx="14.2" cy="16" r="1.05" fill="#1A1A2E" />
                    <circle cx="19.8" cy="16" r="1.05" fill="#1A1A2E" />
                    <circle cx="12.2" cy="18" r="1.35" fill="#FCA5A5" opacity="0.7" />
                    <circle cx="21.8" cy="18" r="1.35" fill="#FCA5A5" opacity="0.7" />
                    <polygon points="17,17.2 22.2,18.5 17,19.6" fill="#EA580C" />
                    <path d="M 14.5 20.4 Q 17 22.2 19.5 20.4" stroke="#1A1A2E" strokeWidth="0.95" strokeLinecap="round" />
                    {/* Topi silinder kecil berpita emas + titik salju */}
                    <rect x="9.5" y="10" width="15" height="2.2" rx="1.1" fill="#1A1A2E" />
                    <rect x="12" y="3" width="10" height="7.4" rx="1.3" fill="#1A1A2E" />
                    <rect x="12" y="8" width="10" height="1.9" fill="#D4A574" />
                    <path d="M 13 3.4 Q 17 1.8 21 3.4" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
                </g>
            </svg>

            {/* ── Lapisan 2: Selimut Salju Depan + Tetesan Salju + Es Gantung (di celah antar ikon) ── */}
            <svg
                viewBox="0 0 360 34"
                preserveAspectRatio="none"
                className="absolute -top-[14px] left-[10px] right-[10px] w-[calc(100%-20px)] h-[30px] block drop-shadow-[0_2px_4px_rgba(71,106,142,0.22)] dark:drop-shadow-[0_2px_8px_rgba(147,197,253,0.28)]"
                fill="none"
            >
                <defs>
                    <linearGradient id="nav-snow-front-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FFFFFF" />
                        <stop offset="58%" stopColor="#F4F9FE" />
                        <stop offset="100%" stopColor="#D7E7F6" />
                    </linearGradient>
                    <linearGradient id="nav-icicle-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
                        <stop offset="55%" stopColor="#BAE6FD" stopOpacity="0.72" />
                        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.9" />
                    </linearGradient>
                </defs>

                {/* Es gantung kristal kecil di celah antar tombol navigasi (20%, 40%, 60%, 80%) */}
                <g style={{ animation: "christmasIcicleGlint 3.6s ease-in-out infinite" }}>
                    <path d="M 69 19 L 72 29.5 L 75 19 Z" fill="url(#nav-icicle-grad)" />
                    <path d="M 141.5 19 L 144 27.5 L 146.5 19 Z" fill="url(#nav-icicle-grad)" />
                    <path d="M 213.5 19 L 216 27.5 L 218.5 19 Z" fill="url(#nav-icicle-grad)" />
                    <path d="M 285 19 L 288 29.5 L 291 19 Z" fill="url(#nav-icicle-grad)" />
                </g>

                {/* Selimut salju utama yang menyelimuti & meleleh halus di tepi atas kapsul */}
                <path
                    d="M 1 19
                       C 6 11, 18 7, 36 8
                       C 54 9, 64 5, 86 7
                       C 106 9, 120 5, 144 8
                       C 162 10, 170 6, 180 6
                       C 190 6, 198 10, 216 8
                       C 240 5, 254 9, 274 7
                       C 296 5, 306 9, 324 8
                       C 342 7, 354 11, 359 19
                       C 356 22, 349 21, 344 19
                       C 339 17, 336 24, 329 24
                       C 322 24, 320 18, 312 18
                       C 304 18, 301 21, 294 21
                       C 286 21, 283 17, 274 17
                       C 265 17, 261 23, 254 23
                       C 246 23, 243 18, 234 18
                       C 225 18, 220 22, 212 21
                       C 204 20, 198 17, 190 18
                       C 184 19, 184 22.5, 180 22.5
                       C 176 22.5, 176 19, 170 18
                       C 162 17, 156 20, 148 21
                       C 140 22, 135 18, 126 18
                       C 117 18, 114 23, 106 23
                       C 99 23, 95 17, 86 17
                       C 77 17, 74 21, 66 21
                       C 59 21, 56 18, 48 18
                       C 40 18, 38 24, 31 24
                       C 24 24, 21 17, 16 19
                       C 11 21, 4 22, 1 19 Z"
                    fill="url(#nav-snow-front-grad)"
                    stroke="#B6CCE0"
                    strokeOpacity="0.88"
                    strokeWidth="0.95"
                    strokeLinejoin="round"
                />

                {/* Kilau putih puncak salju (specular highlight) */}
                <path
                    d="M 18 11 C 28 8.5, 42 9.5, 52 10.5
                       M 78 9 C 92 7.5, 108 9.5, 122 8.5
                       M 164 9.5 C 174 7.5, 186 7.5, 196 9.5
                       M 238 8.5 C 252 9.5, 268 7.5, 282 9
                       M 308 10.5 C 318 9.5, 332 8.5, 342 11"
                    stroke="#FFFFFF"
                    strokeOpacity="0.95"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                />
            </svg>

            {/* ── Lapisan 3: Mahkota Daun Holly & Buah Beri Burgundy (Puncak Tengah) ── */}
            <svg
                viewBox="0 0 48 24"
                className="absolute left-1/2 -translate-x-1/2 -top-[18px] w-[40px] h-[20px] block drop-shadow-[0_1px_2px_rgba(30,41,59,0.16)]"
                fill="none"
            >
                {/* Daun holly kiri & kanan */}
                <path
                    d="M 23 14 C 18 7, 10 6, 4 11 C 9 12, 9 16, 13 17 C 16 15.5, 19 17.5, 23 14 Z"
                    fill="#1F4D3A"
                />
                <path
                    d="M 25 14 C 30 7, 38 6, 44 11 C 39 12, 39 16, 35 17 C 32 15.5, 29 17.5, 25 14 Z"
                    fill="#2D6A4F"
                />
                <path d="M 22 14 L 8 11.5 M 26 14 L 40 11.5" stroke="#4D8B6E" strokeWidth="0.9" strokeLinecap="round" />
                {/* 3 buah beri burgundy WITS mengilap */}
                <circle cx="21.5" cy="14.5" r="2.8" fill="#800020" />
                <circle cx="26.5" cy="14.5" r="2.8" fill="#9B1B30" />
                <circle cx="24" cy="11.2" r="3" fill="#800020" />
                <circle cx="23" cy="10.2" r="0.85" fill="#FFFFFF" fillOpacity="0.85" />
                <circle cx="20.7" cy="13.7" r="0.7" fill="#FFFFFF" fillOpacity="0.8" />
                <circle cx="25.7" cy="13.7" r="0.7" fill="#FFFFFF" fillOpacity="0.8" />
                {/* Bintang kecil emas berkelip di puncak */}
                <path
                    d="M 24 1 L 25 3.6 L 27.6 4.6 L 25 5.6 L 24 8.2 L 23 5.6 L 20.4 4.6 L 23 3.6 Z"
                    fill="#D4A574"
                    style={{ animation: "christmasNavSparkle 3.2s ease-in-out 0.5s infinite", transformOrigin: "24px 4.6px" }}
                />
            </svg>

            {/* ── Lapisan 4: Kilau Bintang Salju Halus di Atas Bukit Salju ── */}
            {NAV_SNOW_SPARKLES.map((sparkle) => (
                <svg
                    key={sparkle.id}
                    viewBox="0 0 12 12"
                    width={sparkle.size}
                    height={sparkle.size}
                    className="absolute -translate-x-1/2"
                    style={{
                        left: `${sparkle.leftPct}%`,
                        top: `${sparkle.topPx}px`,
                        animation: `christmasNavSparkle ${sparkle.durationSec}s ease-in-out ${sparkle.delaySec}s infinite`,
                    }}
                    fill={sparkle.color}
                >
                    <path d="M 6 0 L 7.2 4.4 L 12 6 L 7.2 7.6 L 6 12 L 4.8 7.6 L 0 6 L 4.8 4.4 Z" />
                </svg>
            ))}
        </div>
    );
});
