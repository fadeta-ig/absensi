"use client";

import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Loader2, Plus, Trash2 } from "lucide-react";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmModal";
import { SettingCard } from "@/components/ui/SettingCard";
import { NoticeBox } from "@/components/ui/NoticeBox";
import DraftNotice from "@/components/ui/DraftNotice";
import { useEmployeeDraft } from "@/hooks/useEmployeeDraft";
import { isPlainObject } from "@/lib/formPersistence";

interface PasskeyDevice {
    id: string;
    label: string | null;
    deviceType: string | null;
    backedUp: boolean;
    lastUsedAt: string | null;
    createdAt: string;
}
function fmtDate(iso: string | null): string {
    if (!iso) return "-";
    return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

export default function PasskeyCard() {
    const confirm = useConfirm();
    const toast = useToast();
    const [devices, setDevices] = useState<PasskeyDevice[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [supported, setSupported] = useState<boolean | null>(null);
    const [label, setLabel] = useState("");
    const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

    const {
        restored: labelDraftRestored,
        clearDraft: clearLabelDraft,
        discardDraft: discardLabelDraft,
    } = useEmployeeDraft<{ label: string }>({
        formKey: "profile:passkey-label",
        value: { label },
        isDirty: (draft) => draft.label.trim().length > 0,
        validate: (raw): raw is { label: string } =>
            isPlainObject(raw) && typeof raw.label === "string",
        onRestore: (draft) => setLabel(draft.label),
    });

    useEffect(() => {
        let cancelled = false;
        async function check() {
            try {
                // Izinkan registrasi lintas-perangkat (QR HP / kunci USB FIDO2) selama WebAuthn tersedia di secure context.
                const ok =
                    typeof window !== "undefined"
                    && window.isSecureContext !== false
                    && typeof PublicKeyCredential !== "undefined";
                if (!cancelled) setSupported(ok);
            } catch {
                if (!cancelled) setSupported(false);
            }
        }
        void check();
        return () => {
            cancelled = true;
        };
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch("/api/auth/passkeys", { credentials: "same-origin", cache: "no-store" });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal memuat perangkat."));
            const json = await res.json();
            setDevices(Array.isArray(json.data) ? json.data : []);
        } catch (err) {
            reportClientError("PasskeyCard", "Gagal memuat perangkat", err);
            setMessage({ kind: "error", text: err instanceof Error ? err.message : "Gagal memuat perangkat." });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    async function handleAdd() {
        setBusy(true);
        try {
            const optRes = await fetch("/api/auth/passkeys/register-options", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({}),
            });
            if (!optRes.ok) throw new Error(await getResponseErrorMessage(optRes, "Gagal memulai pendaftaran."));
            const { data: options } = await optRes.json();

            const { startRegistration } = await import("@simplewebauthn/browser");
            let regResponse;
            try {
                regResponse = await startRegistration({ optionsJSON: options });
            } catch (err) {
                const name = err instanceof Error ? err.name : "";
                const msg = err instanceof Error ? err.message : "";
                reportClientError("PasskeyCard", "startRegistration gagal", err, { errorName: name });
                if (name === "InvalidStateError") {
                    toast("Perangkat ini sudah terdaftar untuk akun Anda.", "error");
                    return;
                }
                if (name === "NotAllowedError") {
                    toast("Pendaftaran dibatalkan. Coba lagi dan selesaikan verifikasi di perangkat.", "error");
                    return;
                }
                if (name === "SecurityError") {
                    toast("Domain tidak cocok (rpID). Pastikan buka via domain yang terdaftar.", "error");
                    return;
                }
                void msg;
                throw new Error("Perangkat tidak mendukung passkey. Pastikan HTTPS dan browser modern.");
            }

            const verifyRes = await fetch("/api/auth/passkeys/register-verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({ response: regResponse, label: label.trim() || null }),
            });
            const data = await verifyRes.json();
            if (!verifyRes.ok) throw new Error(data.error || "Gagal mendaftarkan perangkat.");
            clearLabelDraft();
            setLabel("");
            toast("Perangkat berhasil didaftarkan. Login berikutnya bisa pakai sidik jari / Face ID.", "success");
            await load();
        } catch (err) {
            reportClientError("PasskeyCard", "Gagal mendaftarkan perangkat", err);
            toast(err instanceof Error ? err.message : "Gagal mendaftarkan perangkat.", "error");
        } finally {
            setBusy(false);
        }
    }

    function handleRevoke(id: string, name: string | null) {
        confirm({
            title: "Hapus Perangkat?",
            message: `Perangkat "${name ?? "tanpa nama"}" tidak bisa lagi dipakai login. Password tetap berlaku.`,
            confirmLabel: "Ya, Hapus",
            variant: "danger",
            onConfirm: () => {
                void (async () => {
                    setBusy(true);
                    try {
                        const res = await fetch(`/api/auth/passkeys/${id}`, { method: "DELETE", credentials: "same-origin" });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || "Gagal menghapus perangkat.");
                        toast("Perangkat dihapus.", "success");
                        await load();
                    } catch (err) {
                        reportClientError("PasskeyCard", "Gagal menghapus perangkat", err);
                        toast(err instanceof Error ? err.message : "Gagal menghapus perangkat.", "error");
                    } finally {
                        setBusy(false);
                    }
                })();
            },
        });
    }

    return (
        <SettingCard icon={Fingerprint} title="Passkey / Login Sidik Jari" subtitle="Daftarkan perangkat ini agar bisa login dengan sidik jari atau Face ID. Data biometrik tidak pernah keluar dari perangkat ini.">

            {message && <NoticeBox kind={message.kind}>{message.text}</NoticeBox>}

            {supported === false && (
                <p className="text-[11px] leading-relaxed text-[var(--text-muted)] mb-4">
                    Perangkat/browser ini tidak mendukung passkey. Tetap gunakan password seperti biasa.
                </p>
            )}

            {loading ? (
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Memuat perangkat…
                </p>
            ) : (
                <>
                    {devices.length > 0 && (
                        <ul className="space-y-2">
                            {devices.map((d) => (
                                <li key={d.id} className="emp-surface flex items-center justify-between gap-2 px-3 py-2">
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{d.label || "Perangkat tanpa nama"}</p>
                                        <p className="text-[11px] text-[var(--text-muted)]">
                                            Didaftarkan {fmtDate(d.createdAt)} · Terakhir dipakai {fmtDate(d.lastUsedAt)}
                                            {d.deviceType ? ` · ${d.deviceType}` : ""}
                                            {d.backedUp ? " · Tersinkron" : ""}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => handleRevoke(d.id, d.label)}
                                        className="p-2 rounded-lg text-[var(--destructive-text)] hover:bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] transition-colors active:scale-[0.99] min-w-9 min-h-9 flex items-center justify-center shrink-0"
                                        aria-label={`Hapus ${d.label || "perangkat"}`}
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    {supported !== false && (
                        <div className="space-y-2">
                            <DraftNotice
                                compact
                                visible={labelDraftRestored && label.trim().length > 0}
                                onDiscard={() => {
                                    discardLabelDraft();
                                    setLabel("");
                                }}
                            />
                            <label className="form-label" htmlFor="passkey-label">Nama Perangkat (opsional)</label>
                            <input
                                id="passkey-label"
                                className="form-input"
                                value={label}
                                onChange={(e) => setLabel(e.target.value)}
                                placeholder="Contoh: iPhone saya, Laptop kantor"
                                maxLength={100}
                            />
                            <button
                                type="button"
                                onClick={() => { void handleAdd(); }}
                                disabled={busy}
                                className="btn btn-primary w-full"
                            >
                                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                                {busy ? "Mendaftarkan…" : "Daftarkan Perangkat Ini"}
                            </button>
                        </div>
                    )}
                </>
            )}
        </SettingCard>
    );
}
