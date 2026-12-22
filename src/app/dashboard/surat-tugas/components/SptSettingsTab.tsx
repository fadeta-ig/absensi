"use client";

import { useEffect, useRef, useState } from "react";
import { Building2, Hash, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { SettingCard } from "@/components/ui/SettingCard";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    formatSptLetterNumber,
    type SptBootstrapDto,
    type SptCompanyCode,
    type SptCompanyProfileConfig,
    type SptSequenceStatusDto,
} from "@/lib/services/spt/types";

interface SptSettingsTabProps {
    bootstrap: SptBootstrapDto;
    onRefreshBootstrap: () => Promise<void>;
}

export default function SptSettingsTab({ bootstrap, onRefreshBootstrap }: SptSettingsTabProps) {
    const toast = useToast();
    const currentYear = Number(bootstrap.todayWib.slice(0, 4));

    const [activeCompany, setActiveCompany] = useState<SptCompanyCode>("WIG");
    const [profiles, setProfiles] = useState<Record<SptCompanyCode, SptCompanyProfileConfig>>({
        WIG: { ...bootstrap.companySettings.WIG, defaultParafRoles: [...bootstrap.companySettings.WIG.defaultParafRoles] },
        MKI: { ...bootstrap.companySettings.MKI, defaultParafRoles: [...bootstrap.companySettings.MKI.defaultParafRoles] },
    });
    const [newRoleInput, setNewRoleInput] = useState("");
    const [savingProfile, setSavingProfile] = useState(false);
    const savingProfileRef = useRef(false);

    // Pengaturan counter nomor awal (dinamis per perusahaan & tahun)
    const [sequencesForYear, setSequencesForYear] = useState<SptSequenceStatusDto[]>(bootstrap.sequences);
    const [seqYear, setSeqYear] = useState<number>(currentYear);
    const [seqCompany, setSeqCompany] = useState<SptCompanyCode>("WIG");
    const [seqLastValue, setSeqLastValue] = useState<number>(
        () => bootstrap.sequences.find((s) => s.companyCode === "WIG" && s.year === currentYear)?.lastValue ?? 0
    );
    const [loadingSeqYear, setLoadingSeqYear] = useState(false);
    const [savingSeq, setSavingSeq] = useState(false);
    const savingSeqRef = useRef(false);

    useEffect(() => {
        setProfiles({
            WIG: { ...bootstrap.companySettings.WIG, defaultParafRoles: [...bootstrap.companySettings.WIG.defaultParafRoles] },
            MKI: { ...bootstrap.companySettings.MKI, defaultParafRoles: [...bootstrap.companySettings.MKI.defaultParafRoles] },
        });
    }, [bootstrap.companySettings]);

    // Muat counter nomor aktual saat tahun dipilih berubah (mis. 2026 -> 2027)
    useEffect(() => {
        if (seqYear < 2020 || seqYear > 2100) return;
        const alreadyLoaded = sequencesForYear.some((s) => s.year === seqYear);
        if (alreadyLoaded) return;

        const controller = new AbortController();
        const timer = setTimeout(() => {
            setLoadingSeqYear(true);
            void (async () => {
                try {
                    const res = await fetch(`/api/surat-tugas/settings?year=${seqYear}`, {
                        credentials: "same-origin",
                        cache: "no-store",
                        signal: controller.signal,
                    });
                    if (!res.ok) return;
                    const json = await res.json();
                    const fetched: SptSequenceStatusDto[] = Array.isArray(json.data?.sequences)
                        ? json.data.sequences
                        : [];
                    setSequencesForYear(fetched);
                    const matched = fetched.find((s) => s.companyCode === seqCompany);
                    setSeqLastValue(matched?.lastValue ?? 0);
                } catch (err) {
                    if ((err as Error)?.name === "AbortError") return;
                } finally {
                    if (!controller.signal.aborted) setLoadingSeqYear(false);
                }
            })();
        }, 250);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [seqYear, seqCompany, sequencesForYear]);

    const activeProfile = profiles[activeCompany];

    const updateProfileField = <K extends keyof SptCompanyProfileConfig>(
        key: K,
        value: SptCompanyProfileConfig[K]
    ) => {
        setProfiles((prev) => ({
            ...prev,
            [activeCompany]: { ...prev[activeCompany], [key]: value },
        }));
    };

    const handlePickSigner = (empId: string) => {
        if (!empId) {
            updateProfileField("defaultSignerEmployeeId", null);
            return;
        }
        const emp = bootstrap.employees.find((e) => e.employeeId === empId);
        if (!emp) return;
        setProfiles((prev) => ({
            ...prev,
            [activeCompany]: {
                ...prev[activeCompany],
                defaultSignerEmployeeId: emp.employeeId,
                defaultSignerNameFull: emp.name,
                defaultSignerNameSignature: emp.name,
                defaultSignerNip: emp.nipDisplay,
                defaultSignerPosition: emp.positionName,
            },
        }));
    };

    const handleSaveProfile = async () => {
        if (savingProfileRef.current) return;
        savingProfileRef.current = true;
        setSavingProfile(true);
        try {
            const res = await fetch("/api/surat-tugas/settings", {
                method: "PATCH",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    companySettings: {
                        [activeCompany]: activeProfile,
                    },
                }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan pengaturan kop SPT."));
            toast(`Pengaturan kop & default ${activeCompany} berhasil disimpan.`, "success");
            await onRefreshBootstrap();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyimpan pengaturan.";
            toast(msg, "error");
            reportClientError("SptSettingsTab", msg, err);
        } finally {
            savingProfileRef.current = false;
            setSavingProfile(false);
        }
    };

    const handleSaveSequence = async () => {
        if (savingSeqRef.current) return;
        savingSeqRef.current = true;
        setSavingSeq(true);
        try {
            const res = await fetch("/api/surat-tugas/settings", {
                method: "PATCH",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    sequenceUpdate: {
                        companyCode: seqCompany,
                        year: seqYear,
                        lastValue: Math.max(0, Math.round(seqLastValue)),
                    },
                }),
            });
            if (!res.ok) throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan nomor urut awal."));
            const json = await res.json();
            if (Array.isArray(json.data?.sequences)) {
                setSequencesForYear(json.data.sequences as SptSequenceStatusDto[]);
            }
            toast(`Nomor urut terakhir ${seqCompany} tahun ${seqYear} diperbarui ke ${seqLastValue}.`, "success");
            await onRefreshBootstrap();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyimpan nomor urut.";
            toast(msg, "error");
            reportClientError("SptSettingsTab", msg, err);
        } finally {
            savingSeqRef.current = false;
            setSavingSeq(false);
        }
    };

    const previewNextNumber = formatSptLetterNumber(
        Math.max(0, Math.round(seqLastValue)) + 1,
        seqCompany,
        `${seqYear}-${bootstrap.todayWib.slice(5, 7)}-${bootstrap.todayWib.slice(8, 10)}`
    );

    return (
        <div className="space-y-5">
            {/* 1. Pengaturan Nomor Urut Awal */}
            <SettingCard
                icon={Hash}
                title="Pengaturan Nomor Urut Surat"
                subtitle="Nomor surat otomatis kembali ke 01 setiap awal tahun. Atur nomor terakhir jika ingin melanjutkan arsip kertas manual."
            >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                        <label className="form-label" htmlFor="seq-company">Perusahaan</label>
                        <select
                            id="seq-company"
                            className="form-select text-xs"
                            value={seqCompany}
                            onChange={(e) => {
                                const code = e.target.value as SptCompanyCode;
                                setSeqCompany(code);
                                const matched = sequencesForYear.find((s) => s.companyCode === code && s.year === seqYear);
                                setSeqLastValue(matched?.lastValue ?? 0);
                            }}
                        >
                            <option value="WIG">WIG — PT Wijaya Inovasi Gemilang</option>
                            <option value="MKI">MKI — PT Mahakarya Kosmetika Indonesia</option>
                        </select>
                    </div>
                    <div>
                        <label className="form-label" htmlFor="seq-year">Tahun</label>
                        <input
                            id="seq-year"
                            type="number"
                            min={2020}
                            max={2100}
                            className="form-input text-xs font-mono"
                            value={seqYear}
                            onChange={(e) => setSeqYear(Number(e.target.value) || currentYear)}
                        />
                    </div>
                    <div>
                        <label className="form-label" htmlFor="seq-last">Nomor Terakhir Terpakai</label>
                        <input
                            id="seq-last"
                            type="number"
                            min={0}
                            max={99999}
                            className="form-input text-xs font-mono"
                            value={seqLastValue}
                            onChange={(e) => setSeqLastValue(Math.max(0, Number(e.target.value) || 0))}
                        />
                        <p className="text-[11px] text-[var(--text-muted)] mt-1">
                            Misal isi 22 bila arsip terakhir bernomor 22, agar surat baru mulai dari 23.
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-[var(--text-secondary)]">
                        Surat berikutnya akan terbit otomatis dengan nomor:{" "}
                        <strong className="font-mono text-[var(--primary)]">{previewNextNumber}</strong>
                    </p>
                    <button
                        type="button"
                        disabled={savingSeq || loadingSeqYear}
                        onClick={() => void handleSaveSequence()}
                        className="btn btn-primary btn-sm text-xs"
                    >
                        {savingSeq || loadingSeqYear ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Simpan Nomor Urut
                    </button>
                </div>
            </SettingCard>

            {/* 2. Pengaturan Kop, Penandatangan & Kotak Paraf Bawaan */}
            <SettingCard
                icon={Building2}
                title="Profil Kop Surat, Penandatangan & Kotak Paraf Bawaan"
                subtitle="Nilai di bawah ini otomatis terisi saat membuat SPT baru dan tetap bisa diubah khusus per surat."
            >
                <div className="flex gap-2 border-b border-[var(--border)] pb-3">
                    {(["WIG", "MKI"] as const).map((code) => (
                        <button
                            key={code}
                            type="button"
                            onClick={() => setActiveCompany(code)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                activeCompany === code
                                    ? "bg-[var(--primary)] text-white"
                                    : "bg-[var(--secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                        >
                            {code === "WIG" ? "PT Wijaya Inovasi Gemilang (WIG)" : "PT Mahakarya Kosmetika Indonesia (MKI)"}
                        </button>
                    ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                        <label className="form-label" htmlFor="spt-set-company-name">Nama Perusahaan di Kop Surat</label>
                        <input
                            id="spt-set-company-name"
                            className="form-input text-xs"
                            value={activeProfile.companyName}
                            onChange={(e) => updateProfileField("companyName", e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="form-label" htmlFor="spt-set-company-sentence">Nama Perusahaan di Isi Surat</label>
                        <input
                            id="spt-set-company-sentence"
                            className="form-input text-xs"
                            value={activeProfile.companyNameSentence}
                            onChange={(e) => updateProfileField("companyNameSentence", e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="form-label" htmlFor="spt-set-addr1">Alamat Baris 1</label>
                        <input
                            id="spt-set-addr1"
                            className="form-input text-xs"
                            value={activeProfile.addressLine1}
                            onChange={(e) => updateProfileField("addressLine1", e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="form-label" htmlFor="spt-set-addr2">Alamat Baris 2</label>
                        <input
                            id="spt-set-addr2"
                            className="form-input text-xs"
                            value={activeProfile.addressLine2}
                            onChange={(e) => updateProfileField("addressLine2", e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="form-label" htmlFor="spt-set-phone">Nomor Telepon Kop</label>
                        <input
                            id="spt-set-phone"
                            className="form-input text-xs"
                            value={activeProfile.phone}
                            onChange={(e) => updateProfileField("phone", e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="form-label" htmlFor="spt-set-city">Kota Terbit Bawaan</label>
                        <input
                            id="spt-set-city"
                            className="form-input text-xs"
                            value={activeProfile.defaultCity}
                            onChange={(e) => updateProfileField("defaultCity", e.target.value)}
                        />
                    </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] space-y-3">
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">Penandatangan Bawaan</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="form-label" htmlFor="spt-set-signer-pick">Pilih dari Daftar Karyawan</label>
                            <select
                                id="spt-set-signer-pick"
                                className="form-select text-xs"
                                value={activeProfile.defaultSignerEmployeeId ?? ""}
                                onChange={(e) => handlePickSigner(e.target.value)}
                            >
                                <option value="">Isi manual</option>
                                {bootstrap.employees.map((e) => (
                                    <option key={e.employeeId} value={e.employeeId}>
                                        {e.shortName} — {e.positionName} ({e.employeeId})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="form-label" htmlFor="spt-set-signer-nip">NIP di Surat</label>
                            <input
                                id="spt-set-signer-nip"
                                className="form-input text-xs font-mono"
                                value={activeProfile.defaultSignerNip}
                                onChange={(e) => updateProfileField("defaultSignerNip", e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="spt-set-signer-full">Nama Lengkap Penandatangan</label>
                            <input
                                id="spt-set-signer-full"
                                className="form-input text-xs"
                                value={activeProfile.defaultSignerNameFull}
                                onChange={(e) => updateProfileField("defaultSignerNameFull", e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="spt-set-signer-sig">Nama di Bawah Tanda Tangan</label>
                            <input
                                id="spt-set-signer-sig"
                                className="form-input text-xs"
                                value={activeProfile.defaultSignerNameSignature}
                                onChange={(e) => updateProfileField("defaultSignerNameSignature", e.target.value)}
                            />
                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                Boleh disingkat jika nama terlalu panjang.
                            </p>
                        </div>
                        <div className="md:col-span-2">
                            <label className="form-label" htmlFor="spt-set-signer-pos">Jabatan Penandatangan</label>
                            <input
                                id="spt-set-signer-pos"
                                className="form-input text-xs"
                                value={activeProfile.defaultSignerPosition}
                                onChange={(e) => updateProfileField("defaultSignerPosition", e.target.value)}
                            />
                        </div>
                    </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] space-y-2">
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">Baris Kotak Paraf Bawaan</h3>
                    {activeProfile.defaultParafRoles.map((role, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                            <span className="text-xs font-mono text-[var(--text-muted)] w-5">{idx + 1}.</span>
                            <input
                                className="form-input text-xs flex-1"
                                value={role}
                                onChange={(e) =>
                                    updateProfileField(
                                        "defaultParafRoles",
                                        activeProfile.defaultParafRoles.map((item, i) => (i === idx ? e.target.value : item))
                                    )
                                }
                            />
                            <button
                                type="button"
                                onClick={() =>
                                    updateProfileField(
                                        "defaultParafRoles",
                                        activeProfile.defaultParafRoles.filter((_, i) => i !== idx)
                                    )
                                }
                                className="btn btn-secondary btn-sm text-[var(--destructive-text)]"
                                aria-label={`Hapus baris paraf ${idx + 1}`}
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    ))}
                    {activeProfile.defaultParafRoles.length < 8 && (
                        <div className="flex items-center gap-2">
                            <input
                                className="form-input text-xs flex-1"
                                value={newRoleInput}
                                onChange={(e) => setNewRoleInput(e.target.value)}
                                placeholder="Tambah jabatan pemaraf bawaan..."
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    if (!newRoleInput.trim()) return;
                                    updateProfileField("defaultParafRoles", [
                                        ...activeProfile.defaultParafRoles,
                                        newRoleInput.trim(),
                                    ]);
                                    setNewRoleInput("");
                                }}
                                className="btn btn-secondary btn-sm text-xs"
                            >
                                <Plus className="w-3.5 h-3.5" /> Tambah
                            </button>
                        </div>
                    )}
                </div>

                <div className="flex justify-end pt-2">
                    <button
                        type="button"
                        disabled={savingProfile}
                        onClick={() => void handleSaveProfile()}
                        className="btn btn-primary btn-sm text-xs"
                    >
                        {savingProfile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Simpan Pengaturan {activeCompany}
                    </button>
                </div>
            </SettingCard>
        </div>
    );
}
