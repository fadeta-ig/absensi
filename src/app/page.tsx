"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { User, Lock, LogIn, Loader2, KeyRound, Eye, EyeOff } from "lucide-react";
import { consumeAuthRedirectMessage } from "@/lib/authRedirectMessage";
import { clearAuthApiCaches, notifyAuthChanged } from "@/lib/authEvents";
import { reportClientError } from "@/lib/clientErrors";
import { getLandingPath, resolveSafeRedirectPath, type AccessPrincipal } from "@/lib/permissions";
import QualityPolicyModal from "@/components/QualityPolicyModal";
import PasskeyLoginButton, { type PasskeyAuthSuccessPayload } from "@/components/PasskeyLoginButton";

function getRequestedRedirect(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return new URLSearchParams(window.location.search).get("redirect");
  } catch {
    return null;
  }
}

export default function LoginPage() {
  const router = useRouter();
  const [policyAgreed, setPolicyAgreed] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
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
              setError("Akun Anda belum memiliki akses portal yang aktif. Hubungi HR atau Admin GA.");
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
    setError("Akun Anda belum memiliki akses portal yang aktif. Hubungi HR atau Admin GA.");
    setLoading(false);
    isSubmitting.current = false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyAgreed || isSubmitting.current || cooldown > 0) return;
    isSubmitting.current = true;
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: username, password, rememberMe }),
        credentials: "same-origin",
      });

      const data = await res.json();

      if (!res.ok) {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);

        if (nextFailed >= 5) {
          setCooldown(30);
          setError("Terlalu banyak percobaan gagal. Silakan tunggu 30 detik.");
        } else {
          setError(data.error || "Login gagal");
        }

        setLoading(false);
        isSubmitting.current = false;
        return;
      }

      setFailedAttempts(0);

      // Small delay to ensure cookie is properly set before navigation
      await new Promise((r) => setTimeout(r, 200));

      await handleResolvedLanding({
        landingPath: typeof data.landingPath === "string" ? data.landingPath : null,
        roles: Array.isArray(data.roles) ? data.roles : [],
        permissions: Array.isArray(data.permissions) ? data.permissions : [],
        employeeId: data.employeeId ?? null,
      });
    } catch (error) {
      reportClientError("LoginPage", "Login request failed", error, { username });
      setError("Login belum berhasil karena koneksi ke server bermasalah. Periksa internet lalu coba lagi.");
      setLoading(false);
      isSubmitting.current = false;
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-[#FFF5F7] via-white to-[#FFF0F0]">
        <div className="flex flex-col items-center gap-4">
          <div className="flex items-center justify-center gap-4">
            <div className="w-16 h-16 relative">
              <Image
                src="/assets/logo_wig.png"
                alt="PT Wijaya Inovasi Gemilang"
                fill
                sizes="64px"
                className="object-contain"
                priority
              />
            </div>
            <div className="w-16 h-16 relative">
              <Image
                src="/assets/logo_mki.png"
                alt="MKI"
                fill
                sizes="64px"
                className="object-contain"
                priority
              />
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm text-[var(--text-muted)] font-medium">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--primary)]" />
            <span>Memverifikasi sesi...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#FFF5F7] via-white to-[#FFF0F0] relative overflow-hidden">
      {/* Decorative Elements */}
      <div className="absolute top-[-120px] right-[-80px] w-[300px] h-[300px] bg-[var(--primary)]/5 rounded-full blur-3xl" />
      <div className="absolute bottom-[-100px] left-[-60px] w-[250px] h-[250px] bg-[var(--primary)]/8 rounded-full blur-3xl" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-[var(--primary)]/3 rounded-full blur-[128px]" />

      <div className="relative z-10 w-full max-w-[420px] mx-4">
        <div className="bg-[var(--card)] rounded-2xl shadow-lg border border-[var(--border)] p-8 md:p-10">
          {/* Logo */}
          <div className="flex flex-col items-center mb-8">
            <div className="flex items-center justify-center gap-4 mb-4">
              <div className="w-16 h-16 relative">
                <Image
                  src="/assets/logo_wig.png"
                  alt="PT Wijaya Inovasi Gemilang"
                  fill
                  sizes="64px"
                  className="object-contain"
                  priority
                />
              </div>
              <div className="w-16 h-16 relative">
                <Image
                  src="/assets/logo_mki.png"
                  alt="MKI"
                  fill
                  sizes="64px"
                  className="object-contain"
                  priority
                />
              </div>
            </div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">WITS</h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">Wijaya Integrated Talent System</p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
                <span className="text-red-500">!</span>
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="username" className="text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wide">
                Username / ID Karyawan
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                <input
                  id="username"
                  type="text"
                  autoComplete="username webauthn"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username atau ID karyawan"
                  className="w-full pl-10 pr-4 py-2.5 bg-[var(--secondary)] border border-[var(--border)] rounded-lg text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 transition-all duration-200"
                  required
                  disabled={loading}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wide">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  className="w-full pl-10 pr-10 py-2.5 bg-[var(--secondary)] border border-[var(--border)] rounded-lg text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 transition-all duration-200"
                  required
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-secondary)] focus:outline-none transition-colors"
                  tabIndex={-1}
                  aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center">
              <input
                id="rememberMe"
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 text-[var(--primary)] bg-[var(--secondary)] border-[var(--border)] rounded focus:ring-[var(--primary)] focus:ring-2"
                disabled={loading}
              />
              <label htmlFor="rememberMe" className="ml-2 text-sm font-medium text-[var(--text-secondary)] select-none">
                Ingat Saya
              </label>
            </div>

            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 py-3 bg-[var(--primary)] text-white font-semibold rounded-lg hover:bg-[var(--primary-light,#9B1B30)] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-md hover:shadow-lg"
              disabled={!policyAgreed || loading || cooldown > 0}
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : cooldown > 0 ? (
                <>Tunggu {cooldown}s</>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  Masuk
                </>
              )}
            </button>

            <div className="flex items-center gap-3 text-[11px] font-medium text-[var(--text-muted)]" aria-hidden="true">
              <span className="flex-1 border-t border-[var(--border)]" />
              atau
              <span className="flex-1 border-t border-[var(--border)]" />
            </div>

            <PasskeyLoginButton
              username={username}
              rememberMe={rememberMe}
              disabled={!policyAgreed || loading || cooldown > 0}
              allowAutofill={policyAgreed}
              onError={(msg) => setError(msg)}
              onSuccess={(result: PasskeyAuthSuccessPayload) => {
                void handleResolvedLanding(result, { skipLoginBroadcast: true });
              }}
            />

            <div className="mt-5 p-3 bg-[var(--secondary)] rounded-lg border border-[var(--border)]">
              <div className="flex items-center gap-2 mb-1">
                <KeyRound className="w-3.5 h-3.5 text-[var(--primary)]" />
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Informasi Login</span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Hubungi <strong className="text-[var(--text-secondary)]">HR</strong> untuk mendapatkan password akun Anda via email.
              </p>
            </div>
          </form>
        </div>

        <button
          type="button"
          onClick={() => setPolicyAgreed(false)}
          className="mt-4 w-full text-center text-xs text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
        >
          Lihat Kebijakan Mutu Perusahaan
        </button>
      </div>

      <QualityPolicyModal open={!policyAgreed} onAgree={() => setPolicyAgreed(true)} />
    </div>
  );
}
