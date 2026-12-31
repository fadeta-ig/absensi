"use client";

import { memo } from "react";
import Image from "next/image";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

// ─── 1. Konfeti Foil Emas, Pita Burgundy & Kilau Berlian 3-Layer ─────────────

interface ConfettiSpec {
    id: number;
    leftPct: number;
    size: number;
    durationSec: number;
    delaySec: number;
    driftPx: number;
    opacity: number;
    kind: "diamond" | "ribbon" | "foil" | "spark";
    color: string;
}

// Koordinat & durasi deterministik (tanpa Math.random) agar 100% bebas hydration mismatch.
const NEW_YEAR_CONFETTI: readonly ConfettiSpec[] = [
    // Layer depan: bintang berlian 4-sudut & pita metalik emas-burgundy
    { id: 1, leftPct: 5, size: 14, durationSec: 12.2, delaySec: -2.4, driftPx: 26, opacity: 0.78, kind: "diamond", color: "#D4A574" },
    { id: 2, leftPct: 14, size: 12, durationSec: 13.8, delaySec: -8.1, driftPx: -22, opacity: 0.72, kind: "ribbon", color: "#9B1B30" },
    { id: 3, leftPct: 24, size: 15, durationSec: 11.6, delaySec: -4.7, driftPx: 24, opacity: 0.82, kind: "diamond", color: "#E8C5A0" },
    { id: 4, leftPct: 37, size: 11, durationSec: 14.4, delaySec: -10.5, driftPx: -20, opacity: 0.7, kind: "foil", color: "#D4A574" },
    { id: 5, leftPct: 49, size: 14, durationSec: 12.9, delaySec: -6.3, driftPx: 22, opacity: 0.75, kind: "ribbon", color: "#D4A574" },
    { id: 6, leftPct: 62, size: 15, durationSec: 11.9, delaySec: -1.8, driftPx: -26, opacity: 0.8, kind: "diamond", color: "#D4A574" },
    { id: 7, leftPct: 75, size: 12, durationSec: 13.4, delaySec: -9.2, driftPx: 20, opacity: 0.72, kind: "ribbon", color: "#800020" },
    { id: 8, leftPct: 87, size: 14, durationSec: 12.6, delaySec: -5.1, driftPx: -24, opacity: 0.78, kind: "diamond", color: "#F5D79E" },
    { id: 9, leftPct: 95, size: 11, durationSec: 14.1, delaySec: -11.8, driftPx: -18, opacity: 0.68, kind: "foil", color: "#9B1B30" },
    // Layer tengah: potongan foil champagne, bintang kecil, & serbuk emas
    { id: 10, leftPct: 2, size: 9, durationSec: 10.2, delaySec: -5.6, driftPx: 16, opacity: 0.68, kind: "foil", color: "#E8C5A0" },
    { id: 11, leftPct: 10, size: 10, durationSec: 11.1, delaySec: -1.2, driftPx: -15, opacity: 0.66, kind: "diamond", color: "#9B1B30" },
    { id: 12, leftPct: 19, size: 8, durationSec: 9.8, delaySec: -7.4, driftPx: 18, opacity: 0.64, kind: "foil", color: "#D4A574" },
    { id: 13, leftPct: 29, size: 10, durationSec: 10.7, delaySec: -3.5, driftPx: -16, opacity: 0.7, kind: "ribbon", color: "#F5D79E" },
    { id: 14, leftPct: 33, size: 6, durationSec: 9.4, delaySec: -8.8, driftPx: 14, opacity: 0.62, kind: "spark", color: "#D4A574" },
    { id: 15, leftPct: 43, size: 9, durationSec: 11.5, delaySec: -2.1, driftPx: -14, opacity: 0.66, kind: "foil", color: "#800020" },
    { id: 16, leftPct: 54, size: 10, durationSec: 10.4, delaySec: -6.9, driftPx: 16, opacity: 0.7, kind: "diamond", color: "#F5D79E" },
    { id: 17, leftPct: 58, size: 6, durationSec: 9.6, delaySec: -0.8, driftPx: -15, opacity: 0.6, kind: "spark", color: "#E8C5A0" },
    { id: 18, leftPct: 68, size: 9, durationSec: 11.3, delaySec: -4.4, driftPx: 18, opacity: 0.68, kind: "foil", color: "#D4A574" },
    { id: 19, leftPct: 79, size: 10, durationSec: 10.1, delaySec: -7.7, driftPx: -17, opacity: 0.66, kind: "diamond", color: "#9B1B30" },
    { id: 20, leftPct: 83, size: 6, durationSec: 9.5, delaySec: -3.1, driftPx: 14, opacity: 0.64, kind: "spark", color: "#F5D79E" },
    { id: 21, leftPct: 91, size: 9, durationSec: 10.9, delaySec: -6.0, driftPx: -15, opacity: 0.66, kind: "ribbon", color: "#D4A574" },
    // Layer jauh: serbuk kilau champagne halus untuk efek mewah berdimensi
    { id: 22, leftPct: 7, size: 5, durationSec: 8.6, delaySec: -4.2, driftPx: 11, opacity: 0.56, kind: "spark", color: "#F5D79E" },
    { id: 23, leftPct: 17, size: 4, durationSec: 8.1, delaySec: -1.9, driftPx: -10, opacity: 0.52, kind: "spark", color: "#D4A574" },
    { id: 24, leftPct: 27, size: 5, durationSec: 8.9, delaySec: -6.5, driftPx: 12, opacity: 0.54, kind: "spark", color: "#9B1B30" },
    { id: 25, leftPct: 40, size: 4, durationSec: 8.3, delaySec: -2.7, driftPx: -11, opacity: 0.52, kind: "spark", color: "#F5D79E" },
    { id: 26, leftPct: 52, size: 5, durationSec: 8.7, delaySec: -5.3, driftPx: 10, opacity: 0.56, kind: "spark", color: "#D4A574" },
    { id: 27, leftPct: 65, size: 4, durationSec: 8.2, delaySec: -0.6, driftPx: -9, opacity: 0.54, kind: "spark", color: "#E8C5A0" },
    { id: 28, leftPct: 73, size: 5, durationSec: 9.0, delaySec: -7.1, driftPx: 12, opacity: 0.52, kind: "spark", color: "#9B1B30" },
    { id: 29, leftPct: 85, size: 4, durationSec: 8.4, delaySec: -3.8, driftPx: -11, opacity: 0.56, kind: "spark", color: "#F5D79E" },
    { id: 30, leftPct: 97, size: 5, durationSec: 8.8, delaySec: -1.4, driftPx: -10, opacity: 0.5, kind: "spark", color: "#D4A574" },
];

/** Hujan konfeti foil emas, pita burgundy, & bintang berlian 3-layer (GPU-only, 60fps, pointer-events-none, print:hidden). */
export const NewYearConfettiAndSparkles = memo(function NewYearConfettiAndSparkles({
    className = "z-[5]",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none fixed inset-0 overflow-hidden print:hidden ${className}`}
            aria-hidden="true"
            data-testid="newyear-confetti"
        >
            {NEW_YEAR_CONFETTI.map((item) => (
                <span
                    key={item.id}
                    className="absolute top-[-28px] will-change-transform"
                    style={
                        {
                            left: `${item.leftPct}%`,
                            opacity: item.opacity,
                            color: item.color,
                            "--ny-drift": `${item.driftPx}px`,
                            animation: `${
                                item.kind === "foil" || item.kind === "ribbon"
                                    ? "newYearConfettiFlip"
                                    : "newYearConfettiFall"
                            } ${item.durationSec}s linear ${item.delaySec}s infinite`,
                        } as React.CSSProperties
                    }
                >
                    {item.kind === "diamond" && (
                        <svg width={item.size} height={item.size} viewBox="0 0 16 16" fill="currentColor">
                            <path d="M8 0 L9.7 6.1 L16 8 L9.7 9.9 L8 16 L6.3 9.9 L0 8 L6.3 6.1 Z" />
                        </svg>
                    )}
                    {item.kind === "ribbon" && (
                        <svg width={item.size} height={item.size * 1.4} viewBox="0 0 14 20" fill="none">
                            <path
                                d="M4 1 C11 5, 2 10, 10 14 C12 15.5, 8 18, 5 19"
                                stroke="currentColor"
                                strokeWidth="2.4"
                                strokeLinecap="round"
                            />
                        </svg>
                    )}
                    {item.kind === "foil" && (
                        <span
                            className="block rounded-[2px] bg-current"
                            style={{ width: item.size, height: Math.max(4, Math.round(item.size * 0.52)) }}
                        />
                    )}
                    {item.kind === "spark" && (
                        <span
                            className="block rounded-full bg-current shadow-[0_0_6px_currentColor]"
                            style={{ width: item.size, height: item.size }}
                        />
                    )}
                </span>
            ))}
        </div>
    );
});

// ─── 2. Pertunjukan Kembang Api Custom SVG Mewah di Langit Atas ──────────────

interface FireworkBurstSpec {
    id: string;
    leftClass: string;
    topClass: string;
    sizeClass: string;
    primary: string;
    secondary: string;
    accent: string;
    durationSec: number;
    delaySec: number;
    desktopOnly?: boolean;
}

const SKY_FIREWORKS: readonly FireworkBurstSpec[] = [
    {
        id: "fw-left",
        leftClass: "left-[3%] sm:left-[6%] lg:left-[8%]",
        topClass: "top-[10px] sm:top-[6px]",
        sizeClass: "w-[88px] h-[88px] sm:w-[116px] sm:h-[116px] lg:w-[136px] lg:h-[136px]",
        primary: "#D4A574",
        secondary: "#F5D79E",
        accent: "#9B1B30",
        durationSec: 5.8,
        delaySec: -0.6,
    },
    {
        id: "fw-center-left",
        leftClass: "left-[30%] xl:left-[32%]",
        topClass: "top-[18px]",
        sizeClass: "w-[104px] h-[104px] xl:w-[122px] xl:h-[122px]",
        primary: "#9B1B30",
        secondary: "#E8C5A0",
        accent: "#F59E0B",
        durationSec: 6.6,
        delaySec: -3.2,
        desktopOnly: true,
    },
    {
        id: "fw-center-right",
        leftClass: "right-[28%] xl:right-[30%]",
        topClass: "top-[12px]",
        sizeClass: "w-[112px] h-[112px] xl:w-[128px] xl:h-[128px]",
        primary: "#F5D79E",
        secondary: "#D4A574",
        accent: "#800020",
        durationSec: 6.1,
        delaySec: -1.8,
        desktopOnly: true,
    },
    {
        id: "fw-right",
        leftClass: "right-[2%] sm:right-[5%] lg:right-[7%]",
        topClass: "top-[12px] sm:top-[8px]",
        sizeClass: "w-[84px] h-[84px] sm:w-[112px] sm:h-[112px] lg:w-[132px] lg:h-[132px]",
        primary: "#E8C5A0",
        secondary: "#9B1B30",
        accent: "#F59E0B",
        durationSec: 5.4,
        delaySec: -3.9,
    },
];

const FW_RAYS_12 = Array.from({ length: 12 }, (_, i) => i * 30);
const FW_RAYS_8 = Array.from({ length: 8 }, (_, i) => i * 45 + 22.5);

function LuxuryFireworkBurstSvg({
    primary,
    secondary,
    accent,
    durationSec,
    delaySec,
}: {
    primary: string;
    secondary: string;
    accent: string;
    durationSec: number;
    delaySec: number;
}) {
    return (
        <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible block" fill="none">
            {/* Inti kilatan cahaya kembang api */}
            <circle
                cx="60"
                cy="60"
                r="14"
                fill={secondary}
                fillOpacity="0.48"
                style={{
                    transformOrigin: "60px 60px",
                    animation: `newYearFireworkCore ${durationSec}s ease-out ${delaySec}s infinite`,
                }}
            />

            {/* Cincin ledakan utama: 12 sinar emas & titik percikan */}
            <g
                style={{
                    transformOrigin: "60px 60px",
                    animation: `newYearFireworkBloom ${durationSec}s cubic-bezier(0.16, 1, 0.3, 1) ${delaySec}s infinite`,
                }}
            >
                {FW_RAYS_12.map((deg) => (
                    <g key={deg} transform={`rotate(${deg} 60 60)`}>
                        <line
                            x1="60"
                            y1="44"
                            x2="60"
                            y2="17"
                            stroke={primary}
                            strokeWidth="2.1"
                            strokeLinecap="round"
                            strokeDasharray="16 6"
                        />
                        <circle cx="60" cy="11.5" r="2.5" fill={secondary} />
                        <circle cx="60" cy="24" r="1.4" fill={accent} />
                    </g>
                ))}
            </g>

            {/* Cincin sekunder: 8 bintang berlian mekar beriringan */}
            <g
                style={{
                    transformOrigin: "60px 60px",
                    animation: `newYearFireworkRing ${durationSec}s cubic-bezier(0.16, 1, 0.3, 1) ${delaySec}s infinite`,
                }}
            >
                {FW_RAYS_8.map((deg) => (
                    <g key={deg} transform={`rotate(${deg} 60 60)`}>
                        <line
                            x1="60"
                            y1="46"
                            x2="60"
                            y2="29"
                            stroke={accent}
                            strokeWidth="1.5"
                            strokeLinecap="round"
                        />
                        <path
                            d="M60 19 L61.4 23 L65.4 24.4 L61.4 25.8 L60 29.8 L58.6 25.8 L54.6 24.4 L58.6 23 Z"
                            fill={secondary}
                        />
                    </g>
                ))}
            </g>
        </svg>
    );
}

/** Pertunjukan kembang api custom SVG mewah bertahap di langit atas (non-interaktif, print:hidden). */
export const NewYearSkyFireworks = memo(function NewYearSkyFireworks({
    className = "top-12 lg:top-8 z-[6]",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none fixed left-0 right-0 h-[155px] overflow-hidden select-none print:hidden ${className}`}
            aria-hidden="true"
            data-testid="newyear-sky-fireworks"
        >
            {SKY_FIREWORKS.map((fw) => (
                <div
                    key={fw.id}
                    className={`absolute ${fw.leftClass} ${fw.topClass} ${fw.sizeClass} ${
                        fw.desktopOnly ? "hidden lg:block" : ""
                    } opacity-75 dark:opacity-90`}
                >
                    <LuxuryFireworkBurstSvg
                        primary={fw.primary}
                        secondary={fw.secondary}
                        accent={fw.accent}
                        durationSec={fw.durationSec}
                        delaySec={fw.delaySec}
                    />
                </div>
            ))}
        </div>
    );
});

// ─── 3. Bunting & Chandelier Mewah 2027 di Tepi Atas Layar ───────────────────

const ARCH_STARTS = [0, 240, 480, 720, 960, 1200] as const;

const PENNANT_COLORS = [
    { fill: "#800020", trim: "#E8C5A0" }, // WITS Burgundy
    { fill: "#D4A574", trim: "#FFF7E6" }, // Champagne Gold
    { fill: "#1E293B", trim: "#D4A574" }, // Midnight Navy
    { fill: "#9B1B30", trim: "#F5D79E" }, // Crimson Ruby
    { fill: "#F5E6D0", trim: "#B8854C" }, // Ivory Pearl
] as const;

interface TopPennantSpec {
    x: number;
    y: number;
    tiltDeg: number;
    fill: string;
    trim: string;
    delaySec: number;
    durationSec: number;
}

// Lengkungan Bezier P0=(s,4), P1=(s+120,30), P2=(s+240,4)
// Titik tepat pada kurva: t=0.22 -> (s+53, 12.9), t=0.5 -> (s+120, 17), t=0.78 -> (s+187, 12.9)
const TOP_PENNANTS: readonly TopPennantSpec[] = ARCH_STARTS.flatMap((start, archIdx) =>
    [
        { x: start + 53, y: 12.9, tiltDeg: 11, offset: 0 },
        { x: start + 120, y: 17.0, tiltDeg: 0, offset: 1 },
        { x: start + 187, y: 12.9, tiltDeg: -11, offset: 2 },
    ].map(({ x, y, tiltDeg, offset }) => {
        const idx = archIdx * 3 + offset;
        const swatch = PENNANT_COLORS[idx % PENNANT_COLORS.length];
        return {
            x,
            y,
            tiltDeg,
            fill: swatch.fill,
            trim: swatch.trim,
            delaySec: Number(((idx * 0.34) % 2.4).toFixed(2)),
            durationSec: Number((2.5 + (idx % 4) * 0.28).toFixed(2)),
        };
    })
);

const TOP_CHARMS: readonly { x: number; kind: "medallion2027" | "flute" | "starburst" | "popper"; delay: number }[] = [
    { x: 240, kind: "medallion2027", delay: 0.0 },
    { x: 480, kind: "flute", delay: 0.65 },
    { x: 720, kind: "medallion2027", delay: 1.1 },
    { x: 960, kind: "popper", delay: 0.35 },
    { x: 1200, kind: "starburst", delay: 0.9 },
];

/** Ornamen bunting bendera pesta burgundy-emas, lampu champagne, & charm gantung 2027 di tepi atas layar. */
export const NewYearTopGarland = memo(function NewYearTopGarland({
    className = "",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none w-full overflow-hidden select-none print:hidden ${className}`}
            aria-hidden="true"
            data-testid="newyear-top-garland"
        >
            <svg
                viewBox="0 0 1440 56"
                preserveAspectRatio="xMidYMin slice"
                className="w-full h-10 sm:h-11 lg:h-12 block"
            >
                <defs>
                    <linearGradient id="ny-gold-cable" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#B8854C" />
                        <stop offset="50%" stopColor="#F5D79E" />
                        <stop offset="100%" stopColor="#B8854C" />
                    </linearGradient>
                </defs>

                {/* Tali rantai emas ganda yang melengkung anggun */}
                <path
                    d="M 0 4 Q 120 30 240 4 Q 360 30 480 4 Q 600 30 720 4 Q 840 30 960 4 Q 1080 30 1200 4 Q 1320 30 1440 4"
                    fill="none"
                    stroke="url(#ny-gold-cable)"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                />
                <path
                    d="M 0 6 Q 120 35 240 6 Q 360 35 480 6 Q 600 35 720 6 Q 840 35 960 6 Q 1080 35 1200 6 Q 1320 35 1440 6"
                    fill="none"
                    stroke="#D4A574"
                    strokeOpacity="0.42"
                    strokeWidth="1"
                    strokeDasharray="3 5"
                    strokeLinecap="round"
                />

                {/* Bendera bunting pesta segitiga + titik lampu champagne berkilau */}
                {TOP_PENNANTS.map((pennant) => (
                    <g key={pennant.x} transform={`translate(${pennant.x}, ${pennant.y})`}>
                        <g transform={`rotate(${pennant.tiltDeg})`}>
                            <polygon
                                points="-10,0 10,0 0,16.5"
                                fill={pennant.fill}
                                stroke={pennant.trim}
                                strokeWidth="0.95"
                                strokeLinejoin="round"
                            />
                            {/* Aksen bintang mikro di tengah bendera */}
                            <circle cx="0" cy="6.2" r="1.45" fill={pennant.trim} />
                        </g>
                        {/* Kilau fairy light champagne di pangkal tiap bendera */}
                        <circle
                            cx="0"
                            cy="-0.5"
                            r="7.5"
                            fill="rgba(245,215,158,0.52)"
                            style={{
                                animation: `christmasTwinkle ${pennant.durationSec}s ease-in-out ${pennant.delaySec}s infinite`,
                            }}
                        />
                        <circle cx="0" cy="-0.5" r="2.2" fill="#FFF7E6" />
                    </g>
                ))}

                {/* Charm mewah 2027 menggantung & berayun lembut pada 5 simpul lengkungan */}
                {TOP_CHARMS.map((charm) => (
                    <g key={charm.x} transform={`translate(${charm.x}, 4)`}>
                        {/* Simpul pita emas-burgundy */}
                        <circle cx="0" cy="1.5" r="3" fill="#800020" stroke="#F5D79E" strokeWidth="1" />
                        <g
                            style={{
                                transformOrigin: "0px 2px",
                                animation: `newYearCharmSway 4.4s ease-in-out ${charm.delay}s infinite`,
                            }}
                        >
                            <line x1="0" y1="4.5" x2="0" y2="12" stroke="#D4A574" strokeWidth="1.2" />

                            {charm.kind === "medallion2027" && (
                                <g transform="translate(0, 23)">
                                    <circle r="11.5" fill="#800020" stroke="#E8C5A0" strokeWidth="1.6" />
                                    <circle r="9.2" fill="none" stroke="#D4A574" strokeOpacity="0.65" strokeWidth="0.6" />
                                    <text
                                        x="0"
                                        y="2.7"
                                        textAnchor="middle"
                                        fill="#FFF5DB"
                                        fontSize="7.4"
                                        fontWeight="800"
                                        fontFamily="system-ui, -apple-system, sans-serif"
                                        letterSpacing="0.2"
                                    >
                                        2027
                                    </text>
                                </g>
                            )}

                            {charm.kind === "flute" && (
                                <g transform="translate(0, 12)">
                                    <path d="M -4.2 2 L 4.2 2 L 2.8 14 C 2.2 17, -2.2 17, -2.8 14 Z" fill="#F5D79E" fillOpacity="0.88" stroke="#B8854C" strokeWidth="0.9" />
                                    <path d="M -3.4 7 L 3.4 7 L 2.6 13.8 C 2 16, -2 16, -2.6 13.8 Z" fill="#D4A574" />
                                    <line x1="0" y1="16.5" x2="0" y2="25" stroke="#B8854C" strokeWidth="1.3" />
                                    <line x1="-4.5" y1="25" x2="4.5" y2="25" stroke="#B8854C" strokeWidth="1.5" strokeLinecap="round" />
                                    <circle cx="-1.5" cy="4.5" r="1" fill="#FFFFFF" />
                                    <circle cx="1.8" cy="3" r="0.9" fill="#FFF7E6" />
                                </g>
                            )}

                            {charm.kind === "popper" && (
                                <g transform="translate(0, 13)">
                                    <polygon points="0,24 -7.5,7 7.5,7" fill="#800020" stroke="#E8C5A0" strokeWidth="1" />
                                    <line x1="-5" y1="12" x2="5" y2="12" stroke="#F5D79E" strokeWidth="1.5" />
                                    <line x1="-3" y1="17" x2="3" y2="17" stroke="#D4A574" strokeWidth="1.3" />
                                    <path d="M -3 5 Q -7 1 -4 -1 M 3 5 Q 7 1 5 -1" stroke="#D4A574" strokeWidth="1.2" fill="none" strokeLinecap="round" />
                                    <circle cx="0" cy="2" r="1.6" fill="#F5D79E" />
                                </g>
                            )}

                            {charm.kind === "starburst" && (
                                <g transform="translate(0, 22)">
                                    <circle
                                        cx="0"
                                        cy="0"
                                        r="12"
                                        fill="rgba(245,215,158,0.42)"
                                        style={{ animation: "christmasTwinkle 2.8s ease-in-out infinite" }}
                                    />
                                    <path
                                        d="M 0 -10.5 L 2.4 -2.8 L 10.5 0 L 2.4 2.8 L 0 10.5 L -2.4 2.8 L -10.5 0 L -2.4 -2.8 Z"
                                        fill="#D4A574"
                                        stroke="#FFF7E6"
                                        strokeWidth="0.7"
                                    />
                                    <circle cx="0" cy="0" r="2.2" fill="#FFF7E6" />
                                </g>
                            )}
                        </g>
                    </g>
                ))}
            </svg>
        </div>
    );
});

// ─── 4. Diorama Gala New Year 2027 Pojok Kanan Bawah Desktop ─────────────────

/** Diorama mewah pojok kanan bawah desktop: kembang api, skyline, plakat 2027 emas, gelas champagne bersulang, party popper, & kado. */
export const NewYearCornerScene = memo(function NewYearCornerScene({
    className = "bottom-0 right-4 z-[34]",
}: {
    className?: string;
}) {
    return (
        <div
            className={`pointer-events-none fixed hidden lg:block select-none print:hidden ${className}`}
            aria-hidden="true"
            data-testid="newyear-corner-scene"
        >
            <svg viewBox="0 0 248 152" className="w-[204px] xl:w-[232px] h-auto block" fill="none">
                <defs>
                    <linearGradient id="ny-corner-gold" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#FFF5DB" />
                        <stop offset="48%" stopColor="#D4A574" />
                        <stop offset="100%" stopColor="#9A6B38" />
                    </linearGradient>
                    <linearGradient id="ny-corner-stage" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#1E293B" stopOpacity="0.16" />
                        <stop offset="100%" stopColor="#800020" stopOpacity="0.08" />
                    </linearGradient>
                </defs>

                {/* Kembang api mini mekar di latar belakang skyline */}
                <g
                    transform="translate(174, 38)"
                    style={{
                        transformOrigin: "174px 38px",
                        animation: "newYearFireworkBloom 5.4s ease-out infinite",
                    }}
                >
                    {FW_RAYS_12.map((deg) => (
                        <g key={deg} transform={`rotate(${deg})`}>
                            <line x1="0" y1="-8" x2="0" y2="-28" stroke="#D4A574" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="10 4" />
                            <circle cx="0" cy="-31" r="1.9" fill="#F5D79E" />
                        </g>
                    ))}
                </g>

                <g
                    transform="translate(62, 46)"
                    style={{
                        transformOrigin: "62px 46px",
                        animation: "newYearFireworkBloom 6.2s ease-out -2.6s infinite",
                    }}
                >
                    {FW_RAYS_8.map((deg) => (
                        <g key={deg} transform={`rotate(${deg})`}>
                            <line x1="0" y1="-6" x2="0" y2="-20" stroke="#9B1B30" strokeWidth="1.5" strokeLinecap="round" />
                            <circle cx="0" cy="-23" r="1.6" fill="#E8C5A0" />
                        </g>
                    ))}
                </g>

                {/* Dasar panggung lengkung halus */}
                <path
                    d="M 8 152 C 42 126, 108 122, 162 132 C 198 139, 224 128, 244 152 Z"
                    fill="url(#ny-corner-stage)"
                />

                {/* Siluet gedung kota minimalis di belakang */}
                <g fill="#1E293B" fillOpacity="0.16" className="dark:fill-slate-400/20">
                    <rect x="34" y="102" width="16" height="36" rx="1" />
                    <rect x="54" y="88" width="20" height="50" rx="1" />
                    <rect x="164" y="82" width="22" height="56" rx="1" />
                    <rect x="190" y="96" width="18" height="42" rx="1" />
                </g>

                {/* ── Balon Foil Burgundy & Emas Melayang di Sisi Kiri ── */}
                <g
                    style={{
                        transformOrigin: "36px 115px",
                        animation: "newYearBalloonBob 4.6s ease-in-out infinite",
                    }}
                >
                    <path d="M 32 94 Q 30 112 36 130" stroke="#B8854C" strokeWidth="1.1" />
                    <path d="M 46 86 Q 44 108 38 130" stroke="#B8854C" strokeWidth="1.1" />
                    <ellipse cx="32" cy="79" rx="12" ry="15" fill="#800020" />
                    <ellipse cx="28" cy="74" rx="3" ry="5" fill="#FFFFFF" fillOpacity="0.28" transform="rotate(-18 28 74)" />
                    <ellipse cx="47" cy="71" rx="13" ry="16" fill="url(#ny-corner-gold)" />
                    <ellipse cx="43" cy="65" rx="3.2" ry="5.5" fill="#FFFFFF" fillOpacity="0.45" transform="rotate(-18 43 65)" />
                </g>

                {/* ── Plakat Mewah "2027" Burgundy & Emas (Tengah) ── */}
                <g transform="translate(64, 72)">
                    <rect x="0" y="16" width="104" height="44" rx="10" fill="#1A1A2E" stroke="url(#ny-corner-gold)" strokeWidth="2.2" />
                    <rect x="4" y="20" width="96" height="36" rx="7" fill="#800020" stroke="#E8C5A0" strokeOpacity="0.55" strokeWidth="0.9" />
                    {/* Bintang mahkota di puncak plakat */}
                    <path
                        d="M 52 2 L 54.6 9.2 L 62 11.8 L 54.6 14.4 L 52 21.6 L 49.4 14.4 L 42 11.8 L 49.4 9.2 Z"
                        fill="#F5D79E"
                        style={{
                            transformOrigin: "52px 11.8px",
                            animation: "newYearSparklePulse 2.8s ease-in-out infinite",
                        }}
                    />
                    <text
                        x="52"
                        y="46.5"
                        textAnchor="middle"
                        fill="url(#ny-corner-gold)"
                        fontSize="26"
                        fontWeight="800"
                        fontFamily="system-ui, -apple-system, sans-serif"
                        letterSpacing="1.6"
                    >
                        2027
                    </text>
                </g>

                {/* ── Dua Gelas Champagne Bersulang + Gelembung Naik (Kanan) ── */}
                <g transform="translate(174, 74)">
                    {/* Gelembung champagne naik lembut */}
                    <circle
                        cx="24"
                        cy="8"
                        r="2.1"
                        fill="#F5D79E"
                        style={{ "--bubble-dx": "-2px", animation: "newYearChampagneBubble 2.6s ease-out infinite" } as React.CSSProperties}
                    />
                    <circle
                        cx="30"
                        cy="5"
                        r="1.6"
                        fill="#FFF7E6"
                        style={{ "--bubble-dx": "3px", animation: "newYearChampagneBubble 2.9s ease-out 0.9s infinite" } as React.CSSProperties}
                    />
                    <circle
                        cx="27"
                        cy="10"
                        r="1.8"
                        fill="#D4A574"
                        style={{ "--bubble-dx": "1px", animation: "newYearChampagneBubble 2.4s ease-out 1.6s infinite" } as React.CSSProperties}
                    />

                    {/* Gelas kiri miring ke kanan */}
                    <g transform="translate(16, 36) rotate(16)">
                        <path d="M -7 -26 L 7 -26 L 4.5 -5 C 3.8 0, -3.8 0, -4.5 -5 Z" fill="#FFF7E6" fillOpacity="0.88" stroke="#B8854C" strokeWidth="1.3" />
                        <path d="M -5.4 -16 L 5.4 -16 L 4 -5.5 C 3.4 -1.5, -3.4 -1.5, -4 -5.5 Z" fill="#E8C5A0" />
                        <line x1="0" y1="0" x2="0" y2="20" stroke="#B8854C" strokeWidth="1.8" />
                        <line x1="-8" y1="20" x2="8" y2="20" stroke="#B8854C" strokeWidth="2.2" strokeLinecap="round" />
                    </g>

                    {/* Gelas kanan miring ke kiri */}
                    <g transform="translate(38, 36) rotate(-16)">
                        <path d="M -7 -26 L 7 -26 L 4.5 -5 C 3.8 0, -3.8 0, -4.5 -5 Z" fill="#FFF7E6" fillOpacity="0.88" stroke="#B8854C" strokeWidth="1.3" />
                        <path d="M -5.4 -16 L 5.4 -16 L 4 -5.5 C 3.4 -1.5, -3.4 -1.5, -4 -5.5 Z" fill="#D4A574" />
                        <line x1="0" y1="0" x2="0" y2="20" stroke="#B8854C" strokeWidth="1.8" />
                        <line x1="-8" y1="20" x2="8" y2="20" stroke="#B8854C" strokeWidth="2.2" strokeLinecap="round" />
                    </g>

                    {/* Kilatan bersulang di pertemuan kedua gelas */}
                    <path
                        d="M 27 8 L 28.6 12.2 L 32.8 13.8 L 28.6 15.4 L 27 19.6 L 25.4 15.4 L 21.2 13.8 L 25.4 12.2 Z"
                        fill="#FFF7E6"
                        style={{
                            transformOrigin: "27px 13.8px",
                            animation: "newYearSparklePulse 2.4s ease-in-out 0.4s infinite",
                        }}
                    />
                </g>

                {/* ── Kotak Kado Mewah Burgundy & Emas di Depan ── */}
                <g transform="translate(30, 122)">
                    <rect x="0" y="6" width="24" height="22" rx="2.5" fill="#800020" />
                    <rect x="10" y="6" width="4" height="22" fill="#F5D79E" />
                    <rect x="0" y="14" width="24" height="3.6" fill="#F5D79E" />
                    <path d="M 12 6 C 8 0.5, 3 5, 9.5 6 M 12 6 C 16 0.5, 21 5, 14.5 6" stroke="#F5D79E" strokeWidth="1.9" strokeLinecap="round" />

                    <rect x="28" y="11" width="19" height="17" rx="2" fill="#D4A574" />
                    <rect x="36" y="11" width="3" height="17" fill="#800020" />
                    <rect x="28" y="18" width="19" height="3" fill="#800020" />
                </g>
            </svg>
        </div>
    );
});

// ─── 5. Aset Mobile Login Zero-Scroll (Crest 2027 + Horizon Kembang Api) ─────

/** Emblem 2D medali mewah "2027" (khusus mobile login di samping heading, 0px tambahan tinggi vertikal). */
export const MobileNewYearCrest = memo(function MobileNewYearCrest({
    className = "",
}: {
    className?: string;
}) {
    return (
        <div
            className={`relative w-[58px] h-[58px] min-[390px]:w-[64px] min-[390px]:h-[64px] shrink-0 select-none pointer-events-none print:hidden ${className}`}
            style={{
                transformOrigin: "50% 8%",
                animation: "newYearCharmSway 6.2s ease-in-out infinite",
            }}
            data-testid="mobile-newyear-crest"
        >
            <Image
                src="/assets/login-mobile-newyear-2027-crest.webp"
                alt="Emblem Tahun Baru 2027 WITS"
                fill
                sizes="(max-width: 1023px) 64px, 0px"
                className="object-contain"
                priority
            />
            {/* Kilau bintang puncak & percikan berlian hidup di atas emblem */}
            <svg
                viewBox="0 0 256 256"
                className="pointer-events-none absolute inset-0 w-full h-full"
                aria-hidden="true"
            >
                <defs>
                    <radialGradient id="mobile-ny-crest-glow" cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor="#FFF5DB" stopOpacity="0.92" />
                        <stop offset="55%" stopColor="#D4A574" stopOpacity="0.34" />
                        <stop offset="100%" stopColor="#D4A574" stopOpacity="0" />
                    </radialGradient>
                </defs>
                <circle
                    cx="128"
                    cy="28"
                    r="26"
                    fill="url(#mobile-ny-crest-glow)"
                    style={{ animation: "christmasTwinkle 3s ease-in-out infinite" }}
                />
                <path
                    d="M 216 56 L 219 64 L 227 67 L 219 70 L 216 78 L 213 70 L 205 67 L 213 64 Z"
                    fill="#D4A574"
                    style={{
                        transformOrigin: "216px 67px",
                        animation: "newYearSparklePulse 2.8s ease-in-out 0.6s infinite",
                    }}
                />
                <path
                    d="M 38 192 L 40.5 198.5 L 47 201 L 40.5 203.5 L 38 210 L 35.5 203.5 L 29 201 L 35.5 198.5 Z"
                    fill="#E8C5A0"
                    style={{
                        transformOrigin: "38px 201px",
                        animation: "newYearSparklePulse 3.2s ease-in-out 1.4s infinite",
                    }}
                />
            </svg>
        </div>
    );
});

/** Panorama 2D skyline kembang api 2027, champagne flutes, & balon emas menempel rapi di atas footer mobile login. */
export const MobileNewYearHorizon = memo(function MobileNewYearHorizon({
    className = "",
}: {
    className?: string;
}) {
    return (
        <div
            className={`lg:hidden pointer-events-none select-none print:hidden w-full shrink-0 overflow-hidden relative z-[4] ${className}`}
            data-testid="mobile-newyear-horizon"
        >
            <div className="relative w-full max-w-[460px] mx-auto aspect-[960/244] sm:[mask-image:linear-gradient(to_right,transparent,black_7%,black_93%,transparent)]">
                <Image
                    src="/assets/login-mobile-newyear-2027-horizon.webp"
                    alt="Dekorasi kembang api dan perayaan Tahun Baru 2027 WITS"
                    fill
                    sizes="(max-width: 1023px) 100vw, 0px"
                    className="object-contain object-bottom"
                    priority
                />
                {/* Lapisan kilau kembang api & percikan bintang animasi di atas horizon */}
                <svg
                    viewBox="0 0 960 244"
                    className="pointer-events-none absolute inset-0 w-full h-full"
                    aria-hidden="true"
                >
                    <defs>
                        <radialGradient id="mobile-ny-fw-glow" cx="50%" cy="50%" r="50%">
                            <stop offset="0%" stopColor="#FFF5DB" stopOpacity="0.92" />
                            <stop offset="55%" stopColor="#D4A574" stopOpacity="0.34" />
                            <stop offset="100%" stopColor="#D4A574" stopOpacity="0" />
                        </radialGradient>
                    </defs>
                    {/* Kilau kembang api sisi kiri */}
                    <circle
                        cx="68"
                        cy="48"
                        r="34"
                        fill="url(#mobile-ny-fw-glow)"
                        style={{ animation: "christmasTwinkle 3.2s ease-in-out infinite" }}
                    />
                    <circle
                        cx="232"
                        cy="68"
                        r="30"
                        fill="url(#mobile-ny-fw-glow)"
                        style={{ animation: "christmasTwinkle 2.8s ease-in-out 0.9s infinite" }}
                    />
                    {/* Bintang berlian berkelip di area tengah & kembang api kanan */}
                    <path
                        d="M 480 156 L 484 166 L 494 170 L 484 174 L 480 184 L 476 174 L 466 170 L 476 166 Z"
                        fill="#D4A574"
                        style={{
                            transformOrigin: "480px 170px",
                            animation: "newYearSparklePulse 3s ease-in-out 0.3s infinite",
                        }}
                    />
                    <circle
                        cx="796"
                        cy="64"
                        r="28"
                        fill="url(#mobile-ny-fw-glow)"
                        style={{ animation: "christmasTwinkle 3.4s ease-in-out 1.2s infinite" }}
                    />
                    <path
                        d="M 836 86 L 839 94 L 847 97 L 839 100 L 836 108 L 833 100 L 825 97 L 833 94 Z"
                        fill="#F5D79E"
                        style={{
                            transformOrigin: "836px 97px",
                            animation: "newYearSparklePulse 2.6s ease-in-out 0.8s infinite",
                        }}
                    />
                </svg>
            </div>
        </div>
    );
});

// ─── 6. Mahkota Mewah 2027 Custom SVG di Tepi Atas MobileBottomNav ───────────

const NAV_NY_SPARKLES: readonly {
    id: number;
    leftPct: number;
    topPx: number;
    size: number;
    color: string;
    delaySec: number;
    durationSec: number;
}[] = [
    { id: 1, leftPct: 24, topPx: -18, size: 10, color: "#F5D79E", delaySec: 0.1, durationSec: 2.8 },
    { id: 2, leftPct: 37, topPx: -14, size: 8, color: "#D4A574", delaySec: 1.0, durationSec: 3.1 },
    { id: 3, leftPct: 63, topPx: -14, size: 8, color: "#D4A574", delaySec: 0.5, durationSec: 2.9 },
    { id: 4, leftPct: 76, topPx: -18, size: 10, color: "#F5D79E", delaySec: 1.4, durationSec: 2.7 },
];

/**
 * Mahkota pesta mewah Tahun Baru 2027 custom SVG di tepi atas MobileBottomNav:
 * - Pita gelombang champagne-gold berkilau memeluk lengkungan kapsul nav
 * - Bahu kiri: 2 gelas champagne bersulang + gelembung emas naik + mini kembang api
 * - Puncak tengah: Medali perisai mewah "2027" burgundy-emas + bintang mahkota berkelip
 * - Bahu kanan: Party popper burgundy-emas + balon foil emas-burgundy mengayun + pita konfeti
 * 100% custom SVG, GPU-only, pointer-events-none, print:hidden.
 */
export const NewYearBottomNavCrown = memo(function NewYearBottomNavCrown({
    theme = ACTIVE_SEASONAL_THEME,
}: {
    theme?: SeasonalTheme;
}) {
    if (theme !== "new-year-2027") return null;

    return (
        <div
            className="pointer-events-none select-none print:hidden absolute inset-0 z-20 overflow-visible"
            aria-hidden="true"
            data-testid="newyear-bottom-nav-crown"
        >
            {/* Lapisan kilau champagne gold hangat tepat di bibir atas kapsul nav */}
            <div className="absolute inset-x-4 top-0 h-3.5 rounded-t-[2rem] bg-gradient-to-b from-[#F5D79E]/45 via-[#D4A574]/18 to-transparent dark:from-[#D4A574]/28 dark:via-[#F5D79E]/10 dark:to-transparent" />

            {/* ── Lapisan 1A: Gelombang Pita Emas Metalik & Tetesan Kilau Memeluk Tepi Kapsul ── */}
            <svg
                viewBox="0 0 360 32"
                preserveAspectRatio="none"
                className="absolute -top-[10px] left-[10px] right-[10px] w-[calc(100%-20px)] h-[26px] block drop-shadow-[0_2px_5px_rgba(184,133,76,0.34)]"
                fill="none"
            >
                <defs>
                    <linearGradient id="ny-nav-gold-wave" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#9A6B38" />
                        <stop offset="22%" stopColor="#F5D79E" />
                        <stop offset="50%" stopColor="#FFF5DB" />
                        <stop offset="78%" stopColor="#F5D79E" />
                        <stop offset="100%" stopColor="#9A6B38" />
                    </linearGradient>
                    <linearGradient id="ny-nav-burgundy-trim" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#800020" stopOpacity="0.88" />
                        <stop offset="50%" stopColor="#9B1B30" stopOpacity="0.95" />
                        <stop offset="100%" stopColor="#800020" stopOpacity="0.88" />
                    </linearGradient>
                </defs>

                {/* Pita burgundy ramping yang menempel rapi di tepi atas kapsul */}
                <path
                    d="M 4 13
                       C 26 7, 56 8, 86 11
                       C 118 14, 148 7, 180 7
                       C 212 7, 242 14, 274 11
                       C 304 8, 334 7, 356 13
                       C 348 16.5, 330 14, 308 14
                       C 278 14, 248 16.5, 214 14.5
                       C 198 13.5, 190 15.5, 180 15.5
                       C 170 15.5, 162 13.5, 146 14.5
                       C 112 16.5, 82 14, 52 14
                       C 30 14, 12 16.5, 4 13 Z"
                    fill="url(#ny-nav-burgundy-trim)"
                />

                {/* Garis mahkota emas metalik mengilap di sepanjang lengkungan atas */}
                <path
                    d="M 3 12.5
                       C 26 6.2, 56 7.5, 86 10.5
                       C 118 13.5, 148 6.5, 180 6.5
                       C 212 6.5, 242 13.5, 274 10.5
                       C 304 7.5, 334 6.2, 357 12.5"
                    stroke="url(#ny-nav-gold-wave)"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                />

                {/* Aksen permata titik emas di celah antar ikon navigasi (20%, 40%, 60%, 80%) */}
                {[72, 144, 216, 288].map((cx, i) => (
                    <g key={cx}>
                        <path
                            d={`M ${cx} 13.5 L ${cx + 2.6} 18 L ${cx} 22.5 L ${cx - 2.6} 18 Z`}
                            fill="#F5D79E"
                            stroke="#B8854C"
                            strokeWidth="0.6"
                            style={{
                                transformOrigin: `${cx}px 18px`,
                                animation: `christmasIcicleGlint ${2.8 + i * 0.35}s ease-in-out ${i * 0.4}s infinite`,
                            }}
                        />
                    </g>
                ))}
            </svg>

            {/* ── Lapisan 1B: Bahu Kiri — Gelas Champagne Bersulang + Mini Kembang Api ── */}
            <svg
                viewBox="0 0 60 46"
                className="absolute left-[14px] sm:left-[24px] -top-[36px] w-[50px] h-[38px] block drop-shadow-[0_2px_4px_rgba(26,26,46,0.22)]"
                fill="none"
            >
                {/* Mini kembang api mekar di kiri atas */}
                <g
                    transform="translate(14, 15)"
                    style={{
                        transformOrigin: "14px 15px",
                        animation: "newYearFireworkBloom 4.6s ease-out infinite",
                    }}
                >
                    {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                        <g key={deg} transform={`rotate(${deg})`}>
                            <line x1="0" y1="-3" x2="0" y2="-10" stroke="#D4A574" strokeWidth="1.3" strokeLinecap="round" />
                            <circle cx="0" cy="-12" r="1.2" fill="#FFF5DB" />
                        </g>
                    ))}
                </g>

                {/* Gelembung champagne naik */}
                <circle
                    cx="36"
                    cy="9"
                    r="1.5"
                    fill="#FFF5DB"
                    style={{ "--bubble-dx": "-2px", animation: "newYearChampagneBubble 2.3s ease-out infinite" } as React.CSSProperties}
                />
                <circle
                    cx="40"
                    cy="7"
                    r="1.2"
                    fill="#F5D79E"
                    style={{ "--bubble-dx": "2px", animation: "newYearChampagneBubble 2.7s ease-out 0.8s infinite" } as React.CSSProperties}
                />

                {/* Dua gelas champagne bersulang */}
                <g transform="translate(30, 30) rotate(14)">
                    <path d="M -4.2 -16 L 4.2 -16 L 2.8 -3 C 2.3 0, -2.3 0, -2.8 -3 Z" fill="#FFF7E6" fillOpacity="0.92" stroke="#B8854C" strokeWidth="1" />
                    <path d="M -3.2 -10 L 3.2 -10 L 2.4 -3.2 C 2 -0.8, -2 -0.8, -2.4 -3.2 Z" fill="#E8C5A0" />
                    <line x1="0" y1="0" x2="0" y2="11" stroke="#B8854C" strokeWidth="1.3" />
                    <line x1="-4.5" y1="11" x2="4.5" y2="11" stroke="#B8854C" strokeWidth="1.5" strokeLinecap="round" />
                </g>
                <g transform="translate(44, 30) rotate(-14)">
                    <path d="M -4.2 -16 L 4.2 -16 L 2.8 -3 C 2.3 0, -2.3 0, -2.8 -3 Z" fill="#FFF7E6" fillOpacity="0.92" stroke="#B8854C" strokeWidth="1" />
                    <path d="M -3.2 -10 L 3.2 -10 L 2.4 -3.2 C 2 -0.8, -2 -0.8, -2.4 -3.2 Z" fill="#D4A574" />
                    <line x1="0" y1="0" x2="0" y2="11" stroke="#B8854C" strokeWidth="1.3" />
                    <line x1="-4.5" y1="11" x2="4.5" y2="11" stroke="#B8854C" strokeWidth="1.5" strokeLinecap="round" />
                </g>
                {/* Kilatan bersulang */}
                <path
                    d="M 37 11 L 38.2 14 L 41.2 15.2 L 38.2 16.4 L 37 19.4 L 35.8 16.4 L 32.8 15.2 L 35.8 14 Z"
                    fill="#FFF7E6"
                    style={{
                        transformOrigin: "37px 15.2px",
                        animation: "newYearSparklePulse 2.4s ease-in-out infinite",
                    }}
                />
            </svg>

            {/* ── Lapisan 1C: Bahu Kanan — Party Popper & Balon Foil Emas-Burgundy ── */}
            <svg
                viewBox="0 0 62 48"
                className="absolute right-[14px] sm:right-[24px] -top-[38px] w-[52px] h-[40px] block drop-shadow-[0_2px_4px_rgba(26,26,46,0.22)]"
                fill="none"
            >
                <defs>
                    <linearGradient id="ny-nav-balloon-gold" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#FFF5DB" />
                        <stop offset="55%" stopColor="#D4A574" />
                        <stop offset="100%" stopColor="#9A6B38" />
                    </linearGradient>
                </defs>

                {/* Party popper menembakkan pita & bintang ke kiri atas */}
                <g transform="translate(8, 17)">
                    <path d="M 10 8 Q 3 1 1 5" stroke="#D4A574" strokeWidth="1.4" strokeLinecap="round" />
                    <path d="M 14 5 Q 11 -2 17 -3" stroke="#9B1B30" strokeWidth="1.4" strokeLinecap="round" />
                    <circle cx="5" cy="0" r="1.5" fill="#F5D79E" />
                    <path
                        d="M 1 10 L 2.2 12.6 L 4.8 13.8 L 2.2 15 L 1 17.6 L -0.2 15 L -2.8 13.8 L -0.2 12.6 Z"
                        fill="#D4A574"
                        style={{
                            transformOrigin: "1px 13.8px",
                            animation: "newYearSparklePulse 2.6s ease-in-out 0.6s infinite",
                        }}
                    />
                    <polygon points="22,26 10,12 18,7" fill="#800020" stroke="#F5D79E" strokeWidth="1" strokeLinejoin="round" />
                    <line x1="13" y1="14" x2="18.5" y2="11" stroke="#F5D79E" strokeWidth="1.5" />
                    <line x1="16" y1="19" x2="20" y2="16.5" stroke="#D4A574" strokeWidth="1.3" />
                </g>

                {/* Sepasang balon foil emas & burgundy mengayun ceria */}
                <g
                    style={{
                        transformOrigin: "44px 40px",
                        animation: "newYearBalloonBob 4.2s ease-in-out infinite",
                    }}
                >
                    <path d="M 38 25 Q 39 34 42 42" stroke="#B8854C" strokeWidth="1" />
                    <path d="M 49 21 Q 47 32 43 42" stroke="#B8854C" strokeWidth="1" />
                    <ellipse cx="37" cy="17" rx="7.2" ry="9" fill="#800020" />
                    <ellipse cx="34.5" cy="14" rx="1.8" ry="3.2" fill="#FFFFFF" fillOpacity="0.32" transform="rotate(-16 34.5 14)" />
                    <ellipse cx="49" cy="13" rx="7.8" ry="9.6" fill="url(#ny-nav-balloon-gold)" />
                    <ellipse cx="46.5" cy="10" rx="2" ry="3.5" fill="#FFFFFF" fillOpacity="0.48" transform="rotate(-16 46.5 10)" />
                </g>
            </svg>

            {/* ── Lapisan 2: Mahkota Medali Perisai "2027" di Puncak Tengah ── */}
            <svg
                viewBox="0 0 84 32"
                className="absolute left-1/2 -translate-x-1/2 -top-[21px] w-[72px] h-[28px] block drop-shadow-[0_2px_5px_rgba(128,0,32,0.34)]"
                fill="none"
            >
                <defs>
                    <linearGradient id="ny-plaque-gold" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#FFF5DB" />
                        <stop offset="50%" stopColor="#D4A574" />
                        <stop offset="100%" stopColor="#A6763E" />
                    </linearGradient>
                    <clipPath id="ny-plaque-clip">
                        <rect x="14" y="8" width="56" height="20" rx="10" />
                    </clipPath>
                </defs>

                {/* Sayap daun laurel emas di kiri & kanan medali */}
                <path d="M 14 18 C 8 15, 5 11, 2 13 C 5 16, 7 20, 14 21 Z" fill="#D4A574" />
                <path d="M 70 18 C 76 15, 79 11, 82 13 C 79 16, 77 20, 70 21 Z" fill="#D4A574" />

                {/* Kapsul medali burgundy berlapis emas */}
                <rect x="13" y="7" width="58" height="22" rx="11" fill="#1A1A2E" stroke="url(#ny-plaque-gold)" strokeWidth="1.8" />
                <rect x="15.5" y="9.5" width="53" height="17" rx="8.5" fill="#800020" stroke="#F5D79E" strokeOpacity="0.55" strokeWidth="0.7" />

                {/* Sapuan kilau cahaya melintasi plakat 2027 */}
                <g clipPath="url(#ny-plaque-clip)">
                    <rect
                        x="30"
                        y="6"
                        width="14"
                        height="24"
                        fill="#FFFFFF"
                        fillOpacity="0.22"
                        style={{ animation: "newYearShimmer 3.8s ease-in-out infinite" }}
                    />
                </g>

                {/* Bintang berlian puncak mahkota */}
                <path
                    d="M 42 0.5 L 43.4 4.1 L 47 5.5 L 43.4 6.9 L 42 10.5 L 40.6 6.9 L 37 5.5 L 40.6 4.1 Z"
                    fill="#FFF5DB"
                    stroke="#D4A574"
                    strokeWidth="0.4"
                    style={{
                        transformOrigin: "42px 5.5px",
                        animation: "newYearSparklePulse 2.8s ease-in-out 0.3s infinite",
                    }}
                />

                {/* Angka 2027 emas tajam & mewah */}
                <text
                    x="42"
                    y="22.1"
                    textAnchor="middle"
                    fill="url(#ny-plaque-gold)"
                    fontSize="12.5"
                    fontWeight="800"
                    fontFamily="system-ui, -apple-system, sans-serif"
                    letterSpacing="1.1"
                >
                    2027
                </text>
            </svg>

            {/* ── Lapisan 3: Kilau Berlian Emas Melayang di Atas Kapsul ── */}
            {NAV_NY_SPARKLES.map((sparkle) => (
                <svg
                    key={sparkle.id}
                    viewBox="0 0 12 12"
                    width={sparkle.size}
                    height={sparkle.size}
                    className="absolute -translate-x-1/2"
                    style={{
                        left: `${sparkle.leftPct}%`,
                        top: `${sparkle.topPx}px`,
                        animation: `newYearSparklePulse ${sparkle.durationSec}s ease-in-out ${sparkle.delaySec}s infinite`,
                    }}
                    fill={sparkle.color}
                >
                    <path d="M 6 0 L 7.2 4.4 L 12 6 L 7.2 7.6 L 6 12 L 4.8 7.6 L 0 6 L 4.8 4.4 Z" />
                </svg>
            ))}
        </div>
    );
});
