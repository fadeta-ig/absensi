"use client";

import { useEffect, useRef, useState } from "react";
import { Fingerprint, Loader2 } from "lucide-react";
import { notifyAuthChanged } from "@/lib/authEvents";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";

export interface PasskeyAuthSuccessPayload {
    landingPath: string;
    roles: string[];
    permissions: string[];
    employeeId: string | null;
}

interface PasskeyLoginButtonProps {
    username: string;
    disabled?: boolean;
    allowAutofill?: boolean;
    showDivider?: boolean;
    onError: (message: string) => void;
    onSuccess: (payload: PasskeyAuthSuccessPayload) => void;
}

async function browserSupported(): Promise<{ webauthn: boolean; platform: boolean; conditional: boolean }> {
    try {
        if (
            typeof window === "undefined"
            || window.isSecureContext === false
            || typeof PublicKeyCredential === "undefined"
        ) {
            return { webauthn: false, platform: false, conditional: false };
        }
        const [platform, conditional] = await Promise.all([
            typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function"
                ? PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false)
                : Promise.resolve(false),
            typeof PublicKeyCredential.isConditionalMediationAvailable === "function"
                ? PublicKeyCredential.isConditionalMediationAvailable().catch(() => false)
                : Promise.resolve(false),
        ]);
        return { webauthn: true, platform, conditional };
    } catch {
        return { webauthn: false, platform: false, conditional: false };
    }
}

export default function PasskeyLoginButton({
    username,
    disabled,
    allowAutofill = true,
    showDivider = false,
    onError,
    onSuccess,
}: PasskeyLoginButtonProps) {
    const [support, setSupport] = useState<{ webauthn: boolean; platform: boolean; conditional: boolean } | null>(null);
    const [loading, setLoading] = useState(false);
    const conditionalTriedRef = useRef(false);
    const conditionalActiveRef = useRef(false);
    const conditionalAbortedRef = useRef(false);

    useEffect(() => {
        let cancelled = false;
        void browserSupported().then((s) => {
            if (!cancelled) setSupport(s);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    // Conditional mediation: tempel jari langsung masuk tanpa ketik username.
    // Jalan sekali setelah kebijakan mutu disetujui bila browser mendukung.
    useEffect(() => {
        if (support?.webauthn !== true || !support.conditional || !allowAutofill || conditionalTriedRef.current || disabled) return;
        conditionalTriedRef.current = true;
        let cancelled = false;
        (async () => {
            try {
                const optRes = await fetch("/api/auth/passkeys/auth-options", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ username: null }),
                    credentials: "same-origin",
                    signal: AbortSignal.timeout(10000),
                });
                if (!optRes.ok || cancelled || conditionalAbortedRef.current) return;
                const { data: options } = await optRes.json();
                const { startAuthentication } = await import("@simplewebauthn/browser");
                if (cancelled || conditionalAbortedRef.current) return;
                conditionalActiveRef.current = true;
                try {
                    const authResponse = await startAuthentication({ optionsJSON: options, useBrowserAutofill: true });
                    if (cancelled || conditionalAbortedRef.current) return;
                    await verifyAndEnter(null, authResponse);
                } finally {
                    conditionalActiveRef.current = false;
                }
            } catch {
                // Batal/tidak ada passkey = diam, user pakai tombol/manual.
            }
        })();
        return () => {
            cancelled = true;
            if (conditionalActiveRef.current) {
                conditionalActiveRef.current = false;
                void import("@simplewebauthn/browser")
                    .then(({ WebAuthnAbortService }) => WebAuthnAbortService.cancelCeremony())
                    .catch(() => undefined);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [support, allowAutofill, disabled]);

    async function verifyAndEnter(name: string | null, authResponse: unknown) {
        const verifyRes = await fetch("/api/auth/passkeys/auth-verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                username: name,
                response: authResponse,
            }),
            credentials: "same-origin",
        });
        const data = await verifyRes.json();
        if (!verifyRes.ok) throw new Error(data.error || "Login passkey gagal.");
        await new Promise((r) => setTimeout(r, 200));
        const resolvedPath = typeof data.landingPath === "string" && data.landingPath ? data.landingPath : "/";
        if (resolvedPath !== "/") {
            notifyAuthChanged("login");
        }
        onSuccess({
            landingPath: resolvedPath,
            roles: Array.isArray(data.roles) ? data.roles : [],
            permissions: Array.isArray(data.permissions) ? data.permissions : [],
            employeeId: data.employeeId ?? null,
        });
    }

    async function handleClick() {
        if (disabled || loading) return;
        setLoading(true);
        try {
            // Batalkan conditional autofill yang sedang berjalan atau masih in-flight sebelum ceremony modal.
            conditionalAbortedRef.current = true;
            const { startAuthentication, WebAuthnAbortService } = await import("@simplewebauthn/browser");
            if (conditionalActiveRef.current) {
                conditionalActiveRef.current = false;
            }
            WebAuthnAbortService.cancelCeremony();

            const name = username.trim() || null;
            const optRes = await fetch("/api/auth/passkeys/auth-options", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: name }),
                credentials: "same-origin",
            });
            if (!optRes.ok) throw new Error(await getResponseErrorMessage(optRes, "Login passkey gagal."));
            const { data: options } = await optRes.json();

            let authResponse;
            try {
                authResponse = await startAuthentication({ optionsJSON: options });
            } catch (err) {
                const errName = err instanceof Error ? err.name : "";
                if (errName === "NotAllowedError" || errName === "AbortError") return; // Batal oleh user / superseded
                if (errName === "SecurityError") throw new Error("Domain tidak cocok. Hubungi IT.");
                throw new Error("Verifikasi biometrik gagal atau dibatalkan. Coba lagi atau gunakan password.");
            }

            await verifyAndEnter(name, authResponse);
        } catch (error) {
            reportClientError("PasskeyLoginButton", "Login passkey gagal", error);
            onError(error instanceof Error ? error.message : "Login passkey gagal. Gunakan password.");
        } finally {
            setLoading(false);
        }
    }

    if (support?.webauthn !== true) return null;

    const button = (
        <button
            type="button"
            onClick={() => { void handleClick(); }}
            disabled={disabled || loading}
            className="w-full h-11 sm:h-12 inline-flex items-center justify-center gap-2.5 px-4 bg-[var(--card)] !border !border-solid !border-[var(--border)] text-[var(--text-primary)] text-sm font-semibold rounded-md hover:!border-[var(--text-primary)]/40 hover:bg-[var(--secondary)]/60 active:scale-[0.99] transition-all disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100"
        >
            {loading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--primary)]" />
            ) : (
                <Fingerprint className="w-4 h-4 text-[var(--primary)]" strokeWidth={1.75} />
            )}
            <span>
                {loading
                    ? "Memverifikasi…"
                    : support.platform
                        ? "Masuk dengan Sidik Jari / Face ID"
                        : "Masuk dengan Passkey / Sidik Jari"}
            </span>
        </button>
    );

    if (!showDivider) return button;

    return (
        <div className="space-y-2.5 sm:space-y-4">
            <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]" aria-hidden="true">
                <span className="flex-1 border-t border-[var(--border)]" />
                <span>atau</span>
                <span className="flex-1 border-t border-[var(--border)]" />
            </div>
            {button}
        </div>
    );
}
