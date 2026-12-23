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
    rememberMe?: boolean;
    disabled?: boolean;
    allowAutofill?: boolean;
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
        const platform =
            typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function"
                ? await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false)
                : false;
        const conditional =
            typeof PublicKeyCredential.isConditionalMediationAvailable === "function"
                ? await PublicKeyCredential.isConditionalMediationAvailable().catch(() => false)
                : false;
        return { webauthn: true, platform, conditional };
    } catch {
        return { webauthn: false, platform: false, conditional: false };
    }
}

export default function PasskeyLoginButton({
    username,
    rememberMe = false,
    disabled,
    allowAutofill = true,
    onError,
    onSuccess,
}: PasskeyLoginButtonProps) {
    const [support, setSupport] = useState<{ webauthn: boolean; platform: boolean } | null>(null);
    const [loading, setLoading] = useState(false);
    const rememberMeRef = useRef(rememberMe);
    const conditionalTriedRef = useRef(false);
    const conditionalActiveRef = useRef(false);
    const conditionalAbortedRef = useRef(false);

    useEffect(() => {
        rememberMeRef.current = rememberMe;
    }, [rememberMe]);

    useEffect(() => {
        let cancelled = false;
        void browserSupported().then((s) => {
            if (!cancelled) setSupport({ webauthn: s.webauthn, platform: s.platform });
        });
        return () => {
            cancelled = true;
        };
    }, []);

    // Conditional mediation: tempel jari langsung masuk tanpa ketik username.
    // Jalan sekali setelah kebijakan mutu disetujui bila browser mendukung.
    useEffect(() => {
        if (support?.webauthn !== true || !allowAutofill || conditionalTriedRef.current || disabled) return;
        conditionalTriedRef.current = true;
        let cancelled = false;
        (async () => {
            try {
                const { isConditionalMediationAvailable } = PublicKeyCredential as unknown as {
                    isConditionalMediationAvailable?: () => Promise<boolean>;
                };
                if (typeof isConditionalMediationAvailable !== "function") return;
                if (!(await isConditionalMediationAvailable().catch(() => false))) return;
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
                rememberMe: rememberMeRef.current,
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

    return (
        <button
            type="button"
            onClick={() => { void handleClick(); }}
            disabled={disabled || loading}
            className="w-full flex items-center justify-center gap-2 py-3 bg-[var(--secondary)] border border-[var(--border)] text-[var(--text-primary)] font-semibold rounded-lg hover:border-[var(--primary)] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4 text-[var(--primary)]" />}
            {loading
                ? "Memverifikasi…"
                : support.platform
                    ? "Masuk dengan Sidik Jari / Face ID"
                    : "Masuk dengan Passkey / Sidik Jari"}
        </button>
    );
}
