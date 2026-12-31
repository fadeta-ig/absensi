"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import Image from "next/image";
import { AlertCircle, ArrowRight, Eye, EyeOff, FileText, Loader2 } from "lucide-react";
import { consumeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { clearAuthApiCaches, notifyAuthChanged } from "@/lib/authEvents";
import { reportClientError } from "@/lib/clientErrors";
import { getLandingPath, resolveSafeRedirectPath, type AccessPrincipal } from "@/lib/permissions";
import QualityPolicyModal from "@/components/QualityPolicyModal";
import PasskeyLoginButton, { type PasskeyAuthSuccessPayload } from "@/components/PasskeyLoginButton";
import LoginOfficeShowcase, { SwissWibClock } from "@/components/LoginOfficeShowcase";
import { ACTIVE_SEASONAL_THEME, type SeasonalTheme } from "@/lib/constants/seasonalTheme";

// Code-split komponen tema musiman: tema nonaktif (Christmas saat New Year aktif, atau keduanya saat default)
// tidak pernah diunduh browser (0 byte JS) dan overlay fixed tidak membebani SSR HTML.
const ChristmasLoginOverlays = dynamic(
  () =>
    import("@/components/ChristmasDecorations").then((m) => {
      function Layer() {
        return (
          <>
            <m.ChristmasSnowfall />
            <m.ChristmasSantaSleigh className="top-[58px] lg:top-10 z-[6]" />
            <m.ChristmasCornerScene className="bottom-[66px] right-3 z-[6]" />
            <div className="hidden lg:block pointer-events-none absolute top-[3px] inset-x-0 z-10">
              <m.ChristmasGarlandLights />
            </div>
          </>
        );
      }
      return Layer;
    }),
  { ssr: false }
);
const ChristmasMobileGarland = dynamic(
  () => import("@/components/ChristmasDecorations").then((m) => m.ChristmasGarlandLights),
  { ssr: false }
);
const MobileChristmasWreath = dynamic(
  () => import("@/components/ChristmasDecorations").then((m) => m.MobileChristmasWreath),
  { ssr: true }
);
const MobileChristmasHorizon = dynamic(
  () => import("@/components/ChristmasDecorations").then((m) => m.MobileChristmasHorizon),
  { ssr: true }
);

const NewYearLoginOverlays = dynamic(
  () =>
    import("@/components/NewYearDecorations").then((m) => {
      function Layer() {
        return (
          <>
            <m.NewYearConfettiAndSparkles />
            <m.NewYearSkyFireworks className="top-[54px] lg:top-9 z-[6]" />
            <m.NewYearCornerScene className="bottom-[66px] right-3 z-[6]" />
            <div className="hidden lg:block pointer-events-none absolute top-[3px] inset-x-0 z-10">
              <m.NewYearTopGarland />
            </div>
          </>
        );
      }
      return Layer;
    }),
  { ssr: false }
);
const NewYearMobileGarland = dynamic(
  () => import("@/components/NewYearDecorations").then((m) => m.NewYearTopGarland),
  { ssr: false }
);
const MobileNewYearCrest = dynamic(
  () => import("@/components/NewYearDecorations").then((m) => m.MobileNewYearCrest),
  { ssr: true }
);
const MobileNewYearHorizon = dynamic(
  () => import("@/components/NewYearDecorations").then((m) => m.MobileNewYearHorizon),
  { ssr: true }
);

function getRequestedRedirect(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return new URLSearchParams(window.location.search).get("redirect");
  } catch {
    return null;
  }
}

function EntityMarks({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`inline-flex items-center rounded-md border border-[var(--border)] bg-white ${
        compact ? "gap-2.5 px-2.5 py-1.5" : "gap-3.5 px-3.5 py-2"
      }`}
    >
      <div className={compact ? "w-10 h-6 relative" : "w-14 h-8 relative"}>
        <Image
          src="/assets/logo_wig.png"
          alt="PT Wijaya Inovasi Gemilang"
          fill
          sizes={compact ? "40px" : "56px"}
          className="object-contain"
          priority
        />
      </div>
      <span className="h-4 w-px bg-[#E5DEDE]" aria-hidden="true" />
      <div className={compact ? "w-10 h-6 relative" : "w-14 h-8 relative"}>
        <Image
          src="/assets/logo_mki.png"
          alt="PT Mahakarya Kosmetika Indonesia"
          fill
          sizes={compact ? "40px" : "56px"}
          className="object-contain"
          priority
        />
      </div>
    </div>
  );
}

export default function LoginPageView({ theme = ACTIVE_SEASONAL_THEME }: { theme?: SeasonalTheme }) {
  const isChristmas = theme === "christmas";
  const isNewYear = theme === "new-year-2027";
  const isSeasonal = isChristmas || isNewYear;
  const router = useRouter();
  const [policyAgreed, setPolicyAgreed] = useState(false);
  const [reviewingPolicy, setReviewingPolicy] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState(() => consumeAuthRedirectMessage() ?? "");
  const [cooldown, setCooldown] = useState(0);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const isSubmitting = useRef(false);

  // Cek sesi aktif saat pertama kali dibuka
  useEffect(() => {
    let isMounted = true;
    async function checkActiveSession() {
      try {
        const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (isMounted) {
            const principal: AccessPrincipal = {
              roles: Array.isArray(data.roles) ? data.roles : [],
              permissions: Array.isArray(data.permissions) ? data.permissions : [],
              employeeId: data.employeeId ?? null,
            };
            const defaultLanding = getLandingPath(principal);
            if (defaultLanding && defaultLanding !== "/") {
              const target = resolveSafeRedirectPath(getRequestedRedirect(), principal) ?? defaultLanding;
              router.replace(target);
              return;
            }
            // Sesi valid tetapi akun belum memiliki akses portal aktif:
            // akhiri sesi agar tidak terjebak spinner / loop di halaman login.
            await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
            await clearAuthApiCaches();
            notifyAuthChanged("logout");
            if (isMounted) {
              setError("Akun Anda belum memiliki akses portal yang aktif. Hubungi tim HR atau Admin GA.");
            }
          }
        }
      } catch {
        // Biarkan tetap di halaman login jika gagal verifikasi
      }
      if (isMounted) {
        setCheckingSession(false);
      }
    }
    void checkActiveSession();
    return () => {
      isMounted = false;
    };
  }, [router]);

  // Cooldown timer effect
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (cooldown > 0) {
      timer = setInterval(() => {
        setCooldown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResolvedLanding = async (
    payload: {
      landingPath?: string | null;
      roles?: string[];
      permissions?: string[];
      employeeId?: string | null;
    } | null,
    options?: { skipLoginBroadcast?: boolean }
  ) => {
    const landingPath = payload?.landingPath ?? null;
    if (landingPath && landingPath !== "/") {
      const principal: AccessPrincipal = {
        roles: Array.isArray(payload?.roles) ? payload.roles : [],
        permissions: Array.isArray(payload?.permissions) ? payload.permissions : [],
        employeeId: payload?.employeeId ?? null,
      };
      const target = resolveSafeRedirectPath(getRequestedRedirect(), principal) ?? landingPath;
      if (!options?.skipLoginBroadcast) {
        notifyAuthChanged("login");
      }
      router.replace(target);
      return;
    }

    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    await clearAuthApiCaches();
    notifyAuthChanged("logout");
    setError("Akun Anda belum memiliki akses portal yang aktif. Hubungi tim HR atau Admin GA.");
    setLoading(false);
    isSubmitting.current = false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyAgreed || isSubmitting.current || cooldown > 0) return;

    if (!username.trim() || !password) {
      setError("Masukkan ID karyawan atau username dan kata sandi Anda terlebih dahulu.");
      return;
    }

    isSubmitting.current = true;
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: username, password }),
        credentials: "same-origin",
      });

      const data = await res.json();

      if (!res.ok) {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);

        if (nextFailed >= 5) {
          setCooldown(30);
          setError("Terlalu banyak percobaan gagal. Tunggu 30 detik, lalu coba lagi.");
        } else {
          setError(data.error || "Belum bisa masuk. Periksa ID karyawan dan kata sandi Anda.");
        }

        setLoading(false);
        isSubmitting.current = false;
        return;
      }

      setFailedAttempts(0);

      // Jeda singkat agar cookie sesi tersimpan sebelum navigasi
      await new Promise((r) => setTimeout(r, 200));

      await handleResolvedLanding({
        landingPath: typeof data.landingPath === "string" ? data.landingPath : null,
        roles: Array.isArray(data.roles) ? data.roles : [],
        permissions: Array.isArray(data.permissions) ? data.permissions : [],
        employeeId: data.employeeId ?? null,
      });
    } catch (err) {
      reportClientError("LoginPage", "Login request failed", err, { username });
      setError("Belum bisa terhubung ke server. Periksa koneksi internet Anda, lalu coba lagi.");
      setLoading(false);
      isSubmitting.current = false;
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[var(--card)]">
        <div className="h-[3px] w-full bg-[var(--primary)]" aria-hidden="true" />
        <main className="flex-1 flex flex-col items-center justify-center px-6">
          <div className="flex flex-col items-center gap-5">
            <div className="w-12 h-12 relative rounded-md overflow-hidden border border-[var(--border)]">
              <Image
                src="/assets/wits.png"
                alt="WITS"
                fill
                sizes="48px"
                className="object-cover"
                priority
              />
            </div>
            <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--primary)]" />
              <span>Memeriksa sesi Anda…</span>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div
      className="min-h-[100dvh] flex flex-col lg:grid lg:grid-cols-12 bg-[var(--card)] relative"
      data-login-theme={theme}
    >
      {/* Overlay dekorasi musiman (di-code-split per tema, 0 byte untuk tema nonaktif) */}
      {isChristmas && <ChristmasLoginOverlays />}
      {isNewYear && <NewYearLoginOverlays />}

      {/* ================================================================
          LEFT VISUAL PANEL — DESKTOP ONLY (Swiss Architectural Grid)
         ================================================================ */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between bg-[var(--background)] border-r border-[var(--border)] relative overflow-hidden">
        {/* Top Swiss structural bar */}
        <div className="h-[3px] w-full bg-[var(--primary)] shrink-0" aria-hidden="true" />

        {/* Subtle Swiss structural grid background (pure CSS, zero blur cost) */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.4] dark:opacity-[0.2] [mask-image:radial-gradient(ellipse_80%_75%_at_20%_25%,black_40%,transparent_100%)]"
          style={{
            backgroundImage:
              "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
          }}
          aria-hidden="true"
        />

        <div
          className={`relative flex-1 flex flex-col justify-between px-10 pb-10 xl:px-14 xl:pb-14 w-full max-w-[760px] mx-auto ${
            isSeasonal ? "pt-12 xl:pt-14" : "pt-10 xl:pt-14"
          }`}
        >
          {/* Brand Lockup + Live Swiss Clock */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 relative rounded-md overflow-hidden shrink-0 border border-[var(--border)]">
                <Image
                  src="/assets/wits.png"
                  alt="WITS"
                  fill
                  sizes="40px"
                  className="object-cover"
                  priority
                />
              </div>
              <div className="h-6 w-px bg-[var(--border)]" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-none">
                  WITS
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-1 leading-none">
                  Wijaya Integrated Talent System
                </p>
              </div>
            </div>
            <SwissWibClock />
          </div>

          {/* Centerpiece — Animated 2D Swiss Office Illustration (Default / Christmas) */}
          <div className="my-auto py-8 flex items-center justify-center">
            <LoginOfficeShowcase theme={theme} variant="desktop" />
          </div>

          {/* Entity Marks Footer */}
          <div className="pt-6 border-t border-[var(--border)] flex items-center justify-between gap-4">
            <EntityMarks />
            <p className="text-xs text-[var(--text-muted)]">
              WIG &amp; MKI
            </p>
          </div>
        </div>
      </aside>

      {/* ================================================================
          PRIMARY AUTH WORKSPACE — MOBILE-FIRST FULL CANVAS, DESKTOP RIGHT
         ================================================================ */}
      <div className="flex-1 lg:col-span-6 xl:col-span-5 flex flex-col min-h-[100dvh] bg-[var(--card)] relative">
        {/* Top structural burgundy rule (visible on mobile & desktop for uniform top seam) */}
        <div className="h-[3px] w-full bg-[var(--primary)] shrink-0" aria-hidden="true" />

        {/* Mobile Header (compact, crisp, zero wasted vertical space) */}
        <header className="lg:hidden px-4 py-2.5 sm:px-5 sm:py-3 border-b border-[var(--border)] flex items-center justify-between gap-3 bg-[var(--card)] relative z-10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 relative rounded overflow-hidden shrink-0 border border-[var(--border)]">
              <Image
                src="/assets/wits.png"
                alt="WITS"
                fill
                sizes="32px"
                className="object-cover"
                priority
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-[-0.02em] text-[var(--text-primary)] leading-none">
                WITS
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate leading-none">
                Wijaya Integrated Talent System
              </p>
            </div>
          </div>
          <EntityMarks compact />
        </header>

        {/* Mobile Body: zero-scroll layout — ornamen gantung di tepi atas, form di tengah, horizon di dasar */}
        <div className="relative flex-1 flex flex-col">
          {/* Ornamen gantung di bawah header mobile (overlay 0px ekstra tinggi kotak) */}
          {isChristmas && (
            <div className="lg:hidden pointer-events-none absolute top-0 inset-x-0 z-10">
              <ChristmasMobileGarland />
            </div>
          )}
          {isNewYear && (
            <div className="lg:hidden pointer-events-none absolute top-0 inset-x-0 z-10">
              <NewYearMobileGarland />
            </div>
          )}

          {/* Form Container */}
          <main
            className={`flex-1 flex flex-col justify-center px-5 sm:px-8 lg:px-12 xl:px-16 relative z-10 ${
              isSeasonal ? "pt-9 pb-2 sm:py-10 lg:py-12" : "py-6 sm:py-8 lg:py-12"
            }`}
          >
            <div className="w-full max-w-[380px] mx-auto">
              {/* Swiss Left-Aligned Form Heading (+ emblem 2D musiman di mobile, 0px extra vertical height) */}
              <div
                className={`flex items-center justify-between gap-3 ${
                  isSeasonal ? "mb-3.5 sm:mb-6 lg:mb-8" : "mb-6 sm:mb-8"
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--primary)]">
                    Akses Akun
                  </p>
                  <h1 className="text-[22px] min-[390px]:text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] leading-tight mt-1 sm:mt-1.5">
                    Masuk ke WITS
                  </h1>
                  <p className="text-[13px] sm:text-sm text-[var(--text-muted)] mt-1 sm:mt-2 leading-snug sm:leading-relaxed">
                    Masukkan ID karyawan atau username dan kata sandi Anda.
                  </p>
                </div>
                {isChristmas && <MobileChristmasWreath className="lg:hidden" />}
                {isNewYear && <MobileNewYearCrest className="lg:hidden" />}
              </div>

              {/* Inline Error Alert */}
              {error && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="mb-3.5 sm:mb-6 flex items-start gap-2.5 px-3 py-2.5 sm:px-3.5 sm:py-3 rounded-md border border-[var(--destructive-border)] border-l-2 border-l-[var(--destructive)] bg-[var(--destructive-bg)] text-[var(--destructive-text)] text-xs sm:text-sm leading-snug"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Auth Form */}
              <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-4 lg:space-y-5" noValidate>
                <div className="space-y-1.5 lg:space-y-2">
                  <label
                    htmlFor="username"
                    className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--text-secondary)]"
                  >
                    ID Karyawan atau Username
                  </label>
                  <input
                    id="username"
                    type="text"
                    autoComplete="username webauthn"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError("");
                    }}
                    placeholder="Contoh: ID-24010001"
                    className="w-full h-11 sm:h-12 px-3.5 bg-[var(--background)] border border-[var(--input)] rounded-md text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/80 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/15 transition-colors disabled:opacity-55"
                    required
                    disabled={loading}
                  />
                </div>

                <div className="space-y-1.5 lg:space-y-2">
                  <label
                    htmlFor="password"
                    className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--text-secondary)]"
                  >
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError("");
                      }}
                      placeholder="Masukkan kata sandi"
                      className="w-full h-11 sm:h-12 pl-3.5 pr-12 bg-[var(--background)] border border-[var(--input)] rounded-md text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/80 focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/15 transition-colors disabled:opacity-55"
                      required
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      disabled={loading}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="pt-0.5 sm:pt-1 space-y-2.5 sm:space-y-4">
                  <button
                    type="submit"
                    className="w-full h-11 sm:h-12 inline-flex items-center justify-center gap-2 px-4 bg-[var(--primary)] text-white text-sm font-semibold rounded-md hover:bg-[var(--primary-light)] active:scale-[0.99] transition-all disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100"
                    disabled={!policyAgreed || loading || cooldown > 0}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Memproses…</span>
                      </>
                    ) : cooldown > 0 ? (
                      <span className="tabular-nums">Tunggu {cooldown} detik</span>
                    ) : (
                      <>
                        <span>Masuk</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <PasskeyLoginButton
                    username={username}
                    disabled={!policyAgreed || loading || cooldown > 0}
                    allowAutofill={policyAgreed}
                    showDivider
                    onError={(msg) => setError(msg)}
                    onSuccess={(result: PasskeyAuthSuccessPayload) => {
                      void handleResolvedLanding(result, { skipLoginBroadcast: true });
                    }}
                  />
                </div>
              </form>
            </div>
          </main>

          {/* Horizon 2D musiman menempel rapi di dasar (mobile only, zero-scroll) */}
          {isChristmas && <MobileChristmasHorizon />}
          {isNewYear && <MobileNewYearHorizon />}
        </div>

        {/* Structural Footer — Calm, Non-Distracting Help & Policy Link */}
        <footer className="px-4 py-2.5 sm:px-8 sm:py-4 lg:px-12 lg:py-6 xl:px-16 border-t border-[var(--border)] bg-[var(--background)]/60 safe-area-bottom relative z-10 shrink-0">
          <div className="w-full max-w-[380px] mx-auto flex items-center justify-between gap-3 text-[11px] sm:text-xs text-[var(--text-muted)]">
            <p className="min-w-0 leading-snug">
              Belum punya kata sandi? Hubungi{" "}
              <span className="font-semibold text-[var(--text-secondary)]">tim HR</span>.
            </p>
            <button
              type="button"
              onClick={() => setReviewingPolicy(true)}
              className="inline-flex items-center gap-1.5 shrink-0 font-medium text-[var(--text-secondary)] hover:text-[var(--primary)] transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Kebijakan Mutu</span>
            </button>
          </div>
        </footer>
      </div>

      {/* Mandatory first-time gate OR calm read-only review modal */}
      <QualityPolicyModal
        open={!policyAgreed || reviewingPolicy}
        reviewOnly={policyAgreed && reviewingPolicy}
        onAgree={() => {
          setPolicyAgreed(true);
          setReviewingPolicy(false);
        }}
        onCloseReview={() => setReviewingPolicy(false)}
      />
    </div>
  );
}
