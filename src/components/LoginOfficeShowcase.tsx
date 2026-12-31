"use client";

import { memo, useEffect, useState } from "react";
import Image from "next/image";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

interface WibTimeParts {
    hours: number;
    minutes: number;
    seconds: number;
    label: string;
}

function readWibTimeParts(now: Date): WibTimeParts {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    }).formatToParts(now);

    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
    const hours = get("hour");
    const minutes = get("minute");
    const seconds = get("second");
    const hh = String(hours).padStart(2, "0");
    const mm = String(minutes).padStart(2, "0");

    return { hours, minutes, seconds, label: `${hh}:${mm} WIB` };
}

/** Jam analog minimalis bergaya Swiss dengan jarum detik burgundy (waktu WIB live, bebas hydration mismatch). */
export const SwissWibClock = memo(function SwissWibClock() {
    const [time, setTime] = useState<WibTimeParts | null>(null);

    useEffect(() => {
        const update = () => setTime(readWibTimeParts(new Date()));
        const raf = window.requestAnimationFrame(update);
        const interval = window.setInterval(update, 1000);
        return () => {
            window.cancelAnimationFrame(raf);
            window.clearInterval(interval);
        };
    }, []);

    const hourAngle = time ? ((time.hours % 12) + time.minutes / 60) * 30 : 300;
    const minuteAngle = time ? (time.minutes + time.seconds / 60) * 6 : 60;
    const secondAngle = time ? time.seconds * 6 : 0;

    return (
        <div
            className="inline-flex items-center gap-2.5 px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)]"
            aria-label={time ? `Waktu saat ini ${time.label}` : "Waktu Indonesia Barat"}
        >
            <svg viewBox="0 0 32 32" className="w-5 h-5 shrink-0" aria-hidden="true">
                <circle cx="16" cy="16" r="14.5" fill="var(--card)" stroke="var(--border)" strokeWidth="1.25" />
                <line x1="16" y1="3.5" x2="16" y2="5.5" stroke="var(--text-muted)" strokeWidth="1.25" strokeLinecap="round" />
                <line x1="28.5" y1="16" x2="26.5" y2="16" stroke="var(--text-muted)" strokeWidth="1.25" strokeLinecap="round" />
                <line x1="16" y1="28.5" x2="16" y2="26.5" stroke="var(--text-muted)" strokeWidth="1.25" strokeLinecap="round" />
                <line x1="3.5" y1="16" x2="5.5" y2="16" stroke="var(--text-muted)" strokeWidth="1.25" strokeLinecap="round" />
                <g transform={`rotate(${hourAngle} 16 16)`}>
                    <line x1="16" y1="16" x2="16" y2="9" stroke="var(--text-primary)" strokeWidth="1.8" strokeLinecap="round" />
                </g>
                <g transform={`rotate(${minuteAngle} 16 16)`}>
                    <line x1="16" y1="16" x2="16" y2="6.2" stroke="var(--text-primary)" strokeWidth="1.35" strokeLinecap="round" />
                </g>
                {time && (
                    <g transform={`rotate(${secondAngle} 16 16)`}>
                        <line x1="16" y1="19" x2="16" y2="6.5" stroke="var(--primary)" strokeWidth="0.9" strokeLinecap="round" />
                        <circle cx="16" cy="7.2" r="1.25" fill="var(--primary)" />
                    </g>
                )}
                <circle cx="16" cy="16" r="1.4" fill="var(--text-primary)" />
            </svg>
            <span className="font-mono text-[11px] font-medium tabular-nums tracking-[0.04em] text-[var(--text-secondary)] min-w-[64px]">
                {time ? time.label : "--:-- WIB"}
            </span>
        </div>
    );
});

const WINDOW_STRING_BULBS = [
    { x: 502, y: 112, delay: 0.0, dur: 2.6 },
    { x: 530, y: 124, delay: 0.5, dur: 3.0 },
    { x: 562, y: 132, delay: 1.0, dur: 2.8 },
    { x: 594, y: 137, delay: 1.5, dur: 3.2 },
    { x: 624, y: 138, delay: 0.3, dur: 2.7 },
    { x: 655, y: 135, delay: 0.8, dur: 3.1 },
    { x: 685, y: 129, delay: 1.3, dur: 2.9 },
    { x: 714, y: 121, delay: 1.8, dur: 2.6 },
    { x: 742, y: 108, delay: 0.6, dur: 3.0 },
] as const;

const TREE_FAIRY_LIGHTS = [
    { x: 444, y: 304, delay: 0.2, dur: 2.4 },
    { x: 416, y: 356, delay: 0.9, dur: 2.9 },
    { x: 468, y: 368, delay: 1.4, dur: 2.6 },
    { x: 400, y: 420, delay: 0.5, dur: 3.1 },
    { x: 454, y: 432, delay: 1.7, dur: 2.5 },
    { x: 486, y: 468, delay: 1.1, dur: 2.8 },
] as const;

const WINDOW_SNOW_DOTS = [
    { x: 506, r: 3.2, dur: 7.4, delay: -1.2 },
    { x: 534, r: 2.4, dur: 8.8, delay: -4.6 },
    { x: 566, r: 3.6, dur: 6.9, delay: -2.8 },
    { x: 598, r: 2.6, dur: 8.2, delay: -6.1 },
    { x: 630, r: 3.4, dur: 7.1, delay: -0.9 },
    { x: 662, r: 2.5, dur: 8.5, delay: -5.3 },
    { x: 694, r: 3.2, dur: 7.6, delay: -3.4 },
    { x: 726, r: 2.8, dur: 8.0, delay: -6.9 },
    { x: 520, r: 2.2, dur: 9.4, delay: -7.1 },
    { x: 614, r: 2.4, dur: 9.1, delay: -3.9 },
    { x: 708, r: 2.2, dur: 8.9, delay: -1.8 },
] as const;

// Koordinat presisi untuk `login-office-newyear-2027-2d.webp` (1152×864)
const NY_WINDOW_BULBS = [
    { x: 356, y: 156, delay: 0.0, dur: 2.5 },
    { x: 404, y: 138, delay: 0.4, dur: 2.9 },
    { x: 454, y: 112, delay: 0.9, dur: 2.7 },
    { x: 524, y: 120, delay: 1.3, dur: 3.1 },
    { x: 576, y: 112, delay: 0.2, dur: 2.6 },
    { x: 630, y: 116, delay: 0.7, dur: 3.0 },
    { x: 696, y: 112, delay: 1.1, dur: 2.8 },
    { x: 750, y: 136, delay: 1.6, dur: 2.5 },
    { x: 794, y: 156, delay: 0.5, dur: 2.9 },
] as const;

const NY_WINDOW_FIREWORKS = [
    { cx: 472, cy: 224, r: 66, dur: 4.8, delay: -0.4, color: "#F5D79E", accent: "#D4A574" },
    { cx: 708, cy: 220, r: 68, dur: 5.2, delay: -2.5, color: "#E8C5A0", accent: "#9B1B30" },
    { cx: 397, cy: 300, r: 34, dur: 5.6, delay: -1.7, color: "#F5D79E", accent: "#9B1B30" },
    { cx: 622, cy: 166, r: 30, dur: 4.5, delay: -3.2, color: "#FFF5DB", accent: "#D4A574" },
    { cx: 629, cy: 308, r: 42, dur: 5.0, delay: -1.1, color: "#F5D79E", accent: "#9B1B30" },
    { cx: 760, cy: 324, r: 34, dur: 5.4, delay: -3.8, color: "#FFF5DB", accent: "#D4A574" },
] as const;

const NY_BURST_ANGLES = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324] as const;

interface LoginOfficeShowcaseProps {
    theme?: SeasonalTheme;
    variant?: "desktop" | "mobile";
}

/**
 * Ilustrasi 2D ruang kerja Swiss-style dengan lapisan animasi 60fps presisi (`viewBox="0 0 1152 864"`).
 * - `"default"`       : Ruang kerja modern Swiss (`login-office-2d.webp`) — uap kopi, cahaya jendela, lampu meja.
 * - `"christmas"`     : Edisi Natal (`login-office-christmas-2d.webp`) — pohon Natal berkelip, salju jendela.
 * - `"new-year-2027"` : Edisi Tahun Baru 2027 (`login-office-newyear-2027-2d.webp`) — kembang api emas-burgundy
 *                       berkelip di balik jendela skyline malam, lampu gantung jendela, gelembung champagne,
 *                       kilau balon foil bintang, plakat 2027, lampu meja hangat, & uap kopi.
 */
const LoginOfficeShowcase = memo(function LoginOfficeShowcase({
    theme = ACTIVE_SEASONAL_THEME,
    variant = "desktop",
}: LoginOfficeShowcaseProps) {
    const isChristmas = theme === "christmas";
    const isNewYear = theme === "new-year-2027";
    const clipId = `office-window-clip-${variant}`;
    const nyClipId = `office-ny-window-clip-${variant}`;
    const daylightGradId = `office-daylight-beam-${variant}`;
    const lampGradId = `office-lamp-cone-${variant}`;
    const starGlowId = `office-star-glow-${variant}`;

    const imageSrc = isNewYear
        ? "/assets/login-office-newyear-2027-2d.webp"
        : isChristmas
          ? "/assets/login-office-christmas-2d.webp"
          : "/assets/login-office-2d.webp";
    const imageAlt = isNewYear
        ? "Ilustrasi ruang kerja modern WITS bertema Tahun Baru 2027"
        : isChristmas
          ? "Ilustrasi ruang kerja modern WITS bertema Natal"
          : "Ilustrasi ruang kerja modern WITS";

    return (
        <div
            className={
                variant === "mobile"
                    ? "w-full max-w-[380px] mx-auto select-none"
                    : "w-full max-w-[660px] mx-auto select-none"
            }
            style={{ animation: "officeFloat 7.5s ease-in-out infinite" }}
            data-testid={`login-office-showcase-${variant}`}
            data-theme={theme}
        >
            <div className="relative w-full aspect-[4/3] dark:bg-[#FAFAFA] dark:rounded-xl dark:border dark:border-[var(--border)] dark:p-2 sm:dark:p-3 overflow-hidden">
                <Image
                    src={imageSrc}
                    alt={imageAlt}
                    fill
                    sizes={
                        variant === "mobile"
                            ? "(max-width: 1023px) 380px, 0px"
                            : "(min-width: 1280px) 660px, (min-width: 1024px) 520px, 0px"
                    }
                    className="object-contain mix-blend-multiply dark:mix-blend-normal"
                    priority={variant === "desktop" && (isNewYear || isChristmas)}
                />

                {/* Lapisan animasi 2D presisi terkunci ke viewBox 1152x864 */}
                <svg
                    viewBox="0 0 1152 864"
                    className="pointer-events-none absolute inset-0 w-full h-full"
                    aria-hidden="true"
                >
                    <defs>
                        <clipPath id={clipId}>
                            <rect x="486" y="94" width="268" height="402" />
                        </clipPath>
                        <clipPath id={nyClipId}>
                            <rect x="334" y="74" width="484" height="486" />
                        </clipPath>
                        <linearGradient id={daylightGradId} x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
                            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.82" />
                            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                        </linearGradient>
                        <linearGradient id={lampGradId} x1="50%" y1="0%" x2="35%" y2="100%">
                            <stop offset="0%" stopColor="#D4A574" stopOpacity="0.65" />
                            <stop offset="100%" stopColor="#D4A574" stopOpacity="0" />
                        </linearGradient>
                        <radialGradient id={starGlowId} cx="50%" cy="50%" r="50%">
                            <stop offset="0%" stopColor="#FFF5DB" stopOpacity="0.92" />
                            <stop offset="55%" stopColor="#D4A574" stopOpacity="0.35" />
                            <stop offset="100%" stopColor="#D4A574" stopOpacity="0" />
                        </radialGradient>
                    </defs>

                    {/* Lapisan jendela New Year 2027: kembang api mekar + fairy lights berkilau */}
                    {isNewYear && (
                        <>
                            <g clipPath={`url(#${nyClipId})`}>
                                {NY_WINDOW_FIREWORKS.map((fw) => (
                                    <g key={`${fw.cx}-${fw.cy}`}>
                                        <circle
                                            cx={fw.cx}
                                            cy={fw.cy}
                                            r={fw.r * 0.72}
                                            fill={`url(#${starGlowId})`}
                                            style={{
                                                transformOrigin: `${fw.cx}px ${fw.cy}px`,
                                                animation: `newYearFireworkCore ${fw.dur}s ease-out ${fw.delay}s infinite`,
                                            }}
                                        />
                                        <g
                                            style={{
                                                transformOrigin: `${fw.cx}px ${fw.cy}px`,
                                                animation: `newYearFireworkBloom ${fw.dur}s cubic-bezier(0.16, 1, 0.3, 1) ${fw.delay}s infinite`,
                                            }}
                                        >
                                            {NY_BURST_ANGLES.map((deg) => (
                                                <g key={deg} transform={`rotate(${deg} ${fw.cx} ${fw.cy})`}>
                                                    <line
                                                        x1={fw.cx}
                                                        y1={fw.cy - fw.r * 0.25}
                                                        x2={fw.cx}
                                                        y2={fw.cy - fw.r * 0.85}
                                                        stroke={fw.color}
                                                        strokeWidth="2.4"
                                                        strokeLinecap="round"
                                                        strokeDasharray="14 8"
                                                    />
                                                    <circle cx={fw.cx} cy={fw.cy - fw.r} r="3.2" fill={fw.accent} />
                                                </g>
                                            ))}
                                        </g>
                                    </g>
                                ))}

                                {NY_WINDOW_BULBS.map((bulb) => (
                                    <circle
                                        key={bulb.x}
                                        cx={bulb.x}
                                        cy={bulb.y}
                                        r="16"
                                        fill={`url(#${starGlowId})`}
                                        style={{
                                            animation: `christmasTwinkle ${bulb.dur}s ease-in-out ${bulb.delay}s infinite`,
                                        }}
                                    />
                                ))}
                            </g>

                            {/* Kilau bintang foil balon kiri & plakat 2027 di tengah meja */}
                            <circle
                                cx="178"
                                cy="366"
                                r="36"
                                fill={`url(#${starGlowId})`}
                                style={{ animation: "christmasTwinkle 3.4s ease-in-out infinite" }}
                            />
                            <path
                                d="M 576 528 L 579.5 538.5 L 590 542 L 579.5 545.5 L 576 556 L 572.5 545.5 L 562 542 L 572.5 538.5 Z"
                                fill="#FFF5DB"
                                style={{
                                    transformOrigin: "576px 542px",
                                    animation: "newYearSparklePulse 2.8s ease-in-out 0.5s infinite",
                                }}
                            />

                            {/* Gelembung champagne naik halus di atas kedua gelas meja */}
                            {[
                                { cx: 514, cy: 506, dx: -3, delay: 0.0, dur: 2.6 },
                                { cx: 519, cy: 502, dx: 2, delay: 1.1, dur: 2.9 },
                                { cx: 637, cy: 506, dx: 3, delay: 0.5, dur: 2.7 },
                                { cx: 642, cy: 502, dx: -2, delay: 1.5, dur: 2.5 },
                            ].map((b) => (
                                <circle
                                    key={`${b.cx}-${b.delay}`}
                                    cx={b.cx}
                                    cy={b.cy}
                                    r="2.6"
                                    fill="#F5D79E"
                                    style={
                                        {
                                            "--bubble-dx": `${b.dx}px`,
                                            animation: `newYearChampagneBubble ${b.dur}s ease-out ${b.delay}s infinite`,
                                        } as React.CSSProperties
                                    }
                                />
                            ))}

                            {/* Pendar lampu meja kanan & uap kopi cangkir kiri */}
                            <polygon
                                points="874,458 906,482 868,568 782,554"
                                fill={`url(#${lampGradId})`}
                                style={{ animation: "officeLampGlow 5.5s ease-in-out infinite" }}
                            />
                            <g stroke="#9B8E8E" strokeWidth="2.4" strokeLinecap="round" fill="none">
                                <path
                                    d="M 290 546 C 285 537, 294 530, 289 520"
                                    style={{ animation: "officeSteam 4.2s ease-in-out infinite" }}
                                />
                                <path
                                    d="M 302 544 C 307 535, 298 528, 303 518"
                                    style={{ animation: "officeSteam 4.2s ease-in-out 2.1s infinite" }}
                                />
                            </g>
                        </>
                    )}

                    {/* Lapisan jendela Default & Christmas */}
                    {!isNewYear && (
                        <>
                            <g clipPath={`url(#${clipId})`}>
                                {isChristmas ? (
                                    <>
                                        {WINDOW_SNOW_DOTS.map((dot) => (
                                            <circle
                                                key={`${dot.x}-${dot.delay}`}
                                                cx={dot.x}
                                                cy="94"
                                                r={dot.r}
                                                fill="#FFFFFF"
                                                style={{
                                                    animation: `christmasWindowSnow ${dot.dur}s linear ${dot.delay}s infinite`,
                                                }}
                                            />
                                        ))}
                                        {WINDOW_STRING_BULBS.map((bulb) => (
                                            <circle
                                                key={bulb.x}
                                                cx={bulb.x}
                                                cy={bulb.y}
                                                r="14"
                                                fill={`url(#${starGlowId})`}
                                                style={{
                                                    animation: `christmasTwinkle ${bulb.dur}s ease-in-out ${bulb.delay}s infinite`,
                                                }}
                                            />
                                        ))}
                                    </>
                                ) : (
                                    <g style={{ animation: "officeLightDrift 9s ease-in-out infinite" }}>
                                        <polygon
                                            points="540,90 615,90 520,500 445,500"
                                            fill={`url(#${daylightGradId})`}
                                        />
                                        <polygon
                                            points="645,90 685,90 590,500 550,500"
                                            fill={`url(#${daylightGradId})`}
                                            opacity="0.65"
                                        />
                                    </g>
                                )}
                            </g>

                            {/* Pendar bintang emas & lampu pohon Natal berkelap-kelip */}
                            {isChristmas && (
                                <>
                                    <circle
                                        cx="448"
                                        cy="243"
                                        r="36"
                                        fill={`url(#${starGlowId})`}
                                        style={{ animation: "christmasTwinkle 3.2s ease-in-out infinite" }}
                                    />
                                    {TREE_FAIRY_LIGHTS.map((light) => (
                                        <g key={`${light.x}-${light.y}`}>
                                            <circle
                                                cx={light.x}
                                                cy={light.y}
                                                r="12"
                                                fill={`url(#${starGlowId})`}
                                                style={{
                                                    animation: `christmasTwinkle ${light.dur}s ease-in-out ${light.delay}s infinite`,
                                                }}
                                            />
                                            <circle
                                                cx={light.x}
                                                cy={light.y}
                                                r="3.2"
                                                fill="#FFF6E0"
                                                style={{
                                                    animation: `christmasBulbPulse ${light.dur}s ease-in-out ${light.delay}s infinite`,
                                                }}
                                            />
                                        </g>
                                    ))}
                                </>
                            )}

                            {/* Pendar hangat halus dari lampu meja champagne gold */}
                            <polygon
                                points="832,386 868,412 830,536 732,512"
                                fill={`url(#${lampGradId})`}
                                style={{ animation: "officeLampGlow 5.5s ease-in-out infinite" }}
                            />

                            {/* Uap kopi 2D lembut naik dari cangkir di sisi kiri meja */}
                            <g stroke="#9B8E8E" strokeWidth="2.5" strokeLinecap="round" fill="none">
                                <path
                                    d="M 263 506 C 258 497, 267 490, 262 480"
                                    style={{ animation: "officeSteam 4.2s ease-in-out infinite" }}
                                />
                                <path
                                    d="M 275 504 C 280 495, 271 488, 276 478"
                                    style={{ animation: "officeSteam 4.2s ease-in-out 2.1s infinite" }}
                                />
                            </g>
                        </>
                    )}
                </svg>
            </div>
        </div>
    );
});

export default LoginOfficeShowcase;
