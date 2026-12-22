"use client";

import { useMemo, useRef, useState } from "react";
import {
    Building2,
    Calendar,
    ChevronDown,
    ChevronUp,
    FileCheck2,
    Loader2,
    Plus,
    RefreshCw,
    Save,
    Search,
    Send,
    Trash2,
    UserCheck,
    Users,
    Wallet,
    X,
} from "lucide-react";
import SectionCard from "@/components/ui/SectionCard";
import { NoticeBox } from "@/components/ui/NoticeBox";
import StatusBadge from "@/components/ui/StatusBadge";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import {
    buildDefaultAttachmentTitle,
    buildDefaultConsideringText,
    buildDefaultPurposeDisplayText,
    enumerateCalendarDates,
    formatRupiahSpt,
    formatSptDateLong,
    formatSptLetterNumber,
    type SptAllowanceTierDto,
    type SptBootstrapDto,
    type SptBootstrapEmployeeOption,
    type SptCompanyCode,
    type SptDocumentDetailDto,
} from "@/lib/services/spt/types";

interface AssigneeDraft {
    employeeId: string;
    displayName: string;
    shortName: string;
    positionName: string;
    componentRoleLabel: string;
    tierId: string | null;
    tierNameSnapshot: string | null;
}

interface DailyCostDraft {
    employeeId: string;
    costDateWib: string;
    incentive: number;
    mealBreakfast: number;
    mealLunch: number;
    mealDinner: number;
}

interface SptFormEditorProps {
    bootstrap: SptBootstrapDto;
    initialDoc?: SptDocumentDetailDto | null;
    onSaved: (saved: SptDocumentDetailDto) => void;
    onCancel?: () => void;
}

function shortenPositionLabel(positionName: string, tier?: SptAllowanceTierDto | null): string {
    if (tier?.shortLabel) return tier.shortLabel;
    if (/^general manager$/i.test(positionName.trim())) return "General Manager";
    if (/deputy/i.test(positionName)) return "Deputy General Manager";
    if (/supervisor/i.test(positionName)) return "Supervisor";
    if (/manager/i.test(positionName)) return "Manager";
    return positionName;
}

export default function SptFormEditor({
    bootstrap,
    initialDoc,
    onSaved,
    onCancel,
}: SptFormEditorProps) {
    const toast = useToast();
    const isEdit = Boolean(initialDoc);
    const isAlreadyIssued = Boolean(initialDoc && initialDoc.status !== "DRAFT");

    const defaultCompany: SptCompanyCode = initialDoc?.companyCode ?? "WIG";
    const initProfile = bootstrap.companySettings[defaultCompany];

    const [companyCode, setCompanyCode] = useState<SptCompanyCode>(defaultCompany);
    const [isManualNumber, setIsManualNumber] = useState<boolean>(initialDoc?.isManualNumber ?? false);
    const [letterNumber, setLetterNumber] = useState<string>(initialDoc?.letterNumber ?? "");
    const [issueCity, setIssueCity] = useState<string>(initialDoc?.issueCity ?? initProfile.defaultCity);
    const [issueDateWib, setIssueDateWib] = useState<string>(initialDoc?.issueDateWib ?? bootstrap.todayWib);
    const [destination, setDestination] = useState<string>(initialDoc?.destination ?? "");
    const [purpose, setPurpose] = useState<string>(initialDoc?.purpose ?? "");
    const [startDateWib, setStartDateWib] = useState<string>(initialDoc?.startDateWib ?? bootstrap.todayWib);
    const [endDateWib, setEndDateWib] = useState<string>(initialDoc?.endDateWib ?? bootstrap.todayWib);
    const [consideringText, setConsideringText] = useState<string>(
        initialDoc?.consideringText ?? buildDefaultConsideringText(initProfile.companyNameSentence)
    );
    const [purposeDisplayOverride, setPurposeDisplayOverride] = useState<string>(
        initialDoc ? initialDoc.purposeDisplayText : ""
    );
    const [showAdvancedWording, setShowAdvancedWording] = useState(false);

    // Penandatangan & Kotak Paraf
    const [signerEmployeeId, setSignerEmployeeId] = useState<string | null>(
        initialDoc ? initialDoc.signerEmployeeId : initProfile.defaultSignerEmployeeId
    );
    const [signerNameFull, setSignerNameFull] = useState<string>(
        initialDoc?.signerNameFull ?? initProfile.defaultSignerNameFull
    );
    const [signerNameSignature, setSignerNameSignature] = useState<string>(
        initialDoc?.signerNameSignature ?? initProfile.defaultSignerNameSignature
    );
    const [signerNip, setSignerNip] = useState<string>(
        initialDoc?.signerNip ?? initProfile.defaultSignerNip
    );
    const [signerPosition, setSignerPosition] = useState<string>(
        initialDoc?.signerPosition ?? initProfile.defaultSignerPosition
    );
    const [showParafBox, setShowParafBox] = useState<boolean>(initialDoc?.showParafBox ?? true);
    const [parafRoles, setParafRoles] = useState<string[]>(
        initialDoc ? [...initialDoc.parafRoles] : [...initProfile.defaultParafRoles]
    );
    const [newParafRole, setNewParafRole] = useState("");
    const [showSignerEditor, setShowSignerEditor] = useState(false);

    // Penerima Tugas
    const [assignees, setAssignees] = useState<AssigneeDraft[]>(() =>
        initialDoc
            ? initialDoc.assignees.map((a) => ({
                  employeeId: a.employeeId,
                  displayName: a.displayName,
                  shortName: a.shortName,
                  positionName: a.positionName,
                  componentRoleLabel: a.componentRoleLabel,
                  tierId: a.tierId,
                  tierNameSnapshot: a.tierNameSnapshot,
              }))
            : []
    );
    const [empQuery, setEmpQuery] = useState("");
    const [empSearchFocused, setEmpSearchFocused] = useState(false);
    const [expandedAssignees, setExpandedAssignees] = useState<Set<string>>(new Set());

    // Lampiran Biaya
    const [includeCostAttachment, setIncludeCostAttachment] = useState<boolean>(
        initialDoc?.includeCostAttachment ?? true
    );
    const [attachmentTitleOverride, setAttachmentTitleOverride] = useState<string>(
        initialDoc?.attachmentTitle ?? ""
    );
    const [dailyCosts, setDailyCosts] = useState<DailyCostDraft[]>(() =>
        initialDoc
            ? initialDoc.dailyCosts.map((c) => ({
                  employeeId: c.employeeId,
                  costDateWib: c.costDateWib,
                  incentive: c.incentive,
                  mealBreakfast: c.mealBreakfast,
                  mealLunch: c.mealLunch,
                  mealDinner: c.mealDinner,
              }))
            : []
    );
    const [extraDateInput, setExtraDateInput] = useState("");
    const [notes, setNotes] = useState<string>(initialDoc?.notes ?? "");

    const [submitting, setSubmitting] = useState<"DRAFT" | "ISSUE" | "SAVE" | null>(null);
    const submittingRef = useRef(false);
    const [error, setError] = useState("");

    const tierMap = useMemo(
        () => new Map(bootstrap.tiers.map((t) => [t.id, t])),
        [bootstrap.tiers]
    );
    const employeeMap = useMemo(
        () => new Map(bootstrap.employees.map((e) => [e.employeeId, e])),
        [bootstrap.employees]
    );
    const activeTiers = useMemo(
        () => bootstrap.tiers.filter((t) => t.isActive),
        [bootstrap.tiers]
    );

    const sequencePreview = useMemo(() => {
        const year = Number(issueDateWib.slice(0, 4)) || Number(bootstrap.todayWib.slice(0, 4));
        const match = bootstrap.sequences.find((s) => s.companyCode === companyCode && s.year === year);
        const nextSeq = (match?.lastValue ?? 0) + 1;
        return formatSptLetterNumber(nextSeq, companyCode, issueDateWib);
    }, [bootstrap.sequences, bootstrap.todayWib, companyCode, issueDateWib]);

    const handleCompanyChange = (nextCode: SptCompanyCode) => {
        const prevProfile = bootstrap.companySettings[companyCode];
        const nextProfile = bootstrap.companySettings[nextCode];
        setCompanyCode(nextCode);

        // Perbarui redaksi Menimbang jika masih memakai teks default PT sebelumnya
        if (consideringText.trim() === buildDefaultConsideringText(prevProfile.companyNameSentence).trim()) {
            setConsideringText(buildDefaultConsideringText(nextProfile.companyNameSentence));
        }
        // Perbarui penandatangan & paraf jika belum diedit manual (saat buat baru)
        if (!isEdit) {
            setIssueCity(nextProfile.defaultCity);
            setSignerEmployeeId(nextProfile.defaultSignerEmployeeId);
            setSignerNameFull(nextProfile.defaultSignerNameFull);
            setSignerNameSignature(nextProfile.defaultSignerNameSignature);
            setSignerNip(nextProfile.defaultSignerNip);
            setSignerPosition(nextProfile.defaultSignerPosition);
            setParafRoles([...nextProfile.defaultParafRoles]);
        }
    };

    const handleSelectSignerEmployee = (empId: string) => {
        if (!empId) {
            setSignerEmployeeId(null);
            return;
        }
        const emp = employeeMap.get(empId);
        if (!emp) return;
        setSignerEmployeeId(emp.employeeId);
        setSignerNameFull(emp.name);
        setSignerNameSignature(emp.name);
        setSignerNip(emp.nipDisplay);
        setSignerPosition(emp.positionName);
    };

    // Sinkronkan baris dailyCosts dari rentang tanggal & daftar penerima dengan mempertahankan nominal lama jika ada
    const syncDailyCosts = (
        nextAssignees: AssigneeDraft[],
        nextStart: string,
        nextEnd: string,
        forceResetRates = false
    ) => {
        const dates = enumerateCalendarDates(nextStart, nextEnd);
        if (dates.length === 0 || nextAssignees.length === 0) {
            setDailyCosts([]);
            return;
        }
        const existingMap = new Map(
            dailyCosts.map((c) => [`${c.employeeId}::${c.costDateWib}`, c])
        );
        const built: DailyCostDraft[] = [];
        for (const d of dates) {
            for (const a of nextAssignees) {
                const existing = existingMap.get(`${a.employeeId}::${d}`);
                if (existing && !forceResetRates) {
                    built.push(existing);
                } else {
                    const tier = a.tierId ? (tierMap.get(a.tierId) ?? null) : null;
                    built.push({
                        employeeId: a.employeeId,
                        costDateWib: d,
                        incentive: tier?.incentiveAmount ?? 0,
                        mealBreakfast: tier?.mealBreakfast ?? 0,
                        mealLunch: tier?.mealLunch ?? 0,
                        mealDinner: tier?.mealDinner ?? 0,
                    });
                }
            }
        }
        setDailyCosts(built);
    };

    const handleStartDateChange = (val: string) => {
        setStartDateWib(val);
        const nextEnd = endDateWib < val ? val : endDateWib;
        if (endDateWib < val) setEndDateWib(val);
        if (assignees.length > 0) {
            syncDailyCosts(assignees, val, nextEnd, false);
        }
    };

    const handleEndDateChange = (val: string) => {
        setEndDateWib(val);
        if (val >= startDateWib && assignees.length > 0) {
            syncDailyCosts(assignees, startDateWib, val, false);
        }
    };

    const filteredEmployeeOptions = useMemo(() => {
        const pickedSet = new Set(assignees.map((a) => a.employeeId));
        const q = empQuery.trim().toLowerCase();
        return bootstrap.employees
            .filter((e) => !pickedSet.has(e.employeeId))
            .filter((e) => {
                if (!q) return true;
                return (
                    e.name.toLowerCase().includes(q) ||
                    e.shortName.toLowerCase().includes(q) ||
                    e.employeeId.toLowerCase().includes(q) ||
                    e.positionName.toLowerCase().includes(q) ||
                    e.departmentName.toLowerCase().includes(q)
                );
            })
            .slice(0, 12);
    }, [bootstrap.employees, assignees, empQuery]);

    const addAssignee = (emp: SptBootstrapEmployeeOption) => {
        const tier = emp.mappedTierId ? (tierMap.get(emp.mappedTierId) ?? null) : null;
        const nextItem: AssigneeDraft = {
            employeeId: emp.employeeId,
            displayName: emp.name,
            shortName: emp.shortName,
            positionName: emp.positionName,
            componentRoleLabel: shortenPositionLabel(emp.positionName, tier),
            tierId: tier?.id ?? null,
            tierNameSnapshot: tier?.name ?? null,
        };
        const nextList = [...assignees, nextItem];
        setAssignees(nextList);
        setEmpQuery("");

        // Tambahkan baris biaya harian untuk penerima baru pada semua tanggal yang sudah ada (atau rentang SPT)
        const existingDates = [...new Set(dailyCosts.map((c) => c.costDateWib))].sort();
        const targetDates =
            existingDates.length > 0 ? existingDates : enumerateCalendarDates(startDateWib, endDateWib);
        if (targetDates.length > 0) {
            const addedRows: DailyCostDraft[] = targetDates.map((d) => ({
                employeeId: emp.employeeId,
                costDateWib: d,
                incentive: tier?.incentiveAmount ?? 0,
                mealBreakfast: tier?.mealBreakfast ?? 0,
                mealLunch: tier?.mealLunch ?? 0,
                mealDinner: tier?.mealDinner ?? 0,
            }));
            setDailyCosts((prev) => [...prev, ...addedRows]);
        }
    };

    const removeAssignee = (employeeId: string) => {
        setAssignees((prev) => prev.filter((a) => a.employeeId !== employeeId));
        setDailyCosts((prev) => prev.filter((c) => c.employeeId !== employeeId));
    };

    const updateAssigneeField = <K extends keyof AssigneeDraft>(
        employeeId: string,
        key: K,
        value: AssigneeDraft[K]
    ) => {
        setAssignees((prev) =>
            prev.map((a) => (a.employeeId === employeeId ? { ...a, [key]: value } : a))
        );
    };

    const applyTierToAssignee = (employeeId: string, tierId: string) => {
        const tier = tierId ? (tierMap.get(tierId) ?? null) : null;
        setAssignees((prev) =>
            prev.map((a) =>
                a.employeeId === employeeId
                    ? {
                          ...a,
                          tierId: tier?.id ?? null,
                          tierNameSnapshot: tier?.name ?? null,
                          componentRoleLabel: tier ? tier.shortLabel : a.componentRoleLabel,
                      }
                    : a
            )
        );
        if (tier) {
            setDailyCosts((prev) =>
                prev.map((c) =>
                    c.employeeId === employeeId
                        ? {
                              ...c,
                              incentive: tier.incentiveAmount,
                              mealBreakfast: tier.mealBreakfast,
                              mealLunch: tier.mealLunch,
                              mealDinner: tier.mealDinner,
                          }
                        : c
                )
            );
        }
    };

    const updateCostCell = (
        employeeId: string,
        costDateWib: string,
        field: "incentive" | "mealBreakfast" | "mealLunch" | "mealDinner",
        value: number
    ) => {
        const clean = Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
        setDailyCosts((prev) =>
            prev.map((c) =>
                c.employeeId === employeeId && c.costDateWib === costDateWib
                    ? { ...c, [field]: clean }
                    : c
            )
        );
    };

    const toggleCostComponent = (
        employeeId: string,
        costDateWib: string,
        field: "incentive" | "mealBreakfast" | "mealLunch" | "mealDinner"
    ) => {
        const assignee = assigneeMap.get(employeeId);
        const tier = assignee?.tierId ? (tierMap.get(assignee.tierId) ?? null) : null;
        const defaultValue =
            field === "incentive"
                ? (tier?.incentiveAmount ?? 0)
                : field === "mealBreakfast"
                  ? (tier?.mealBreakfast ?? 0)
                  : field === "mealLunch"
                    ? (tier?.mealLunch ?? 0)
                    : (tier?.mealDinner ?? 0);

        setDailyCosts((prev) =>
            prev.map((c) => {
                if (c.employeeId !== employeeId || c.costDateWib !== costDateWib) return c;
                return { ...c, [field]: c[field] > 0 ? 0 : defaultValue };
            })
        );
    };

    const removeCostRow = (employeeId: string, costDateWib: string) => {
        setDailyCosts((prev) =>
            prev.filter((c) => !(c.employeeId === employeeId && c.costDateWib === costDateWib))
        );
    };

    const addExtraDate = () => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(extraDateInput)) {
            toast("Pilih tanggal tambahan yang valid terlebih dahulu.", "warning");
            return;
        }
        if (assignees.length === 0) {
            toast("Tambahkan minimal 1 karyawan penerima terlebih dahulu.", "warning");
            return;
        }
        const existingKeys = new Set(dailyCosts.map((c) => `${c.employeeId}::${c.costDateWib}`));
        const additions: DailyCostDraft[] = [];
        for (const a of assignees) {
            if (existingKeys.has(`${a.employeeId}::${extraDateInput}`)) continue;
            const tier = a.tierId ? (tierMap.get(a.tierId) ?? null) : null;
            additions.push({
                employeeId: a.employeeId,
                costDateWib: extraDateInput,
                incentive: tier?.incentiveAmount ?? 0,
                mealBreakfast: tier?.mealBreakfast ?? 0,
                mealLunch: tier?.mealLunch ?? 0,
                mealDinner: tier?.mealDinner ?? 0,
            });
        }
        if (additions.length === 0) {
            toast("Tanggal tersebut sudah tercantum untuk seluruh penerima.", "info");
            return;
        }
        setDailyCosts((prev) => [...prev, ...additions]);
        setExtraDateInput("");
    };

    // Pengelompokan & kalkulasi live 100% akurat
    const groupedCosts = useMemo(() => {
        const orderMap = new Map(assignees.map((a, idx) => [a.employeeId, idx]));
        const byDate = new Map<string, DailyCostDraft[]>();
        for (const row of dailyCosts) {
            const list = byDate.get(row.costDateWib) ?? [];
            list.push(row);
            byDate.set(row.costDateWib, list);
        }
        const sortedDates = [...byDate.keys()].sort();
        return sortedDates.map((date) => ({
            date,
            rows: (byDate.get(date) ?? []).sort(
                (a, b) => (orderMap.get(a.employeeId) ?? 999) - (orderMap.get(b.employeeId) ?? 999)
            ),
        }));
    }, [dailyCosts, assignees]);

    const hasOutOfRangeCostDate = useMemo(() => {
        if (!includeCostAttachment || groupedCosts.length === 0) return false;
        return groupedCosts.some((g) => g.date < startDateWib || g.date > endDateWib);
    }, [includeCostAttachment, groupedCosts, startDateWib, endDateWib]);

    const totals = useMemo(() => {
        let incentive = 0;
        let mealBreakfast = 0;
        let mealLunch = 0;
        let mealDinner = 0;
        const perEmployee = new Map<string, number>();

        if (includeCostAttachment) {
            for (const c of dailyCosts) {
                incentive += c.incentive;
                mealBreakfast += c.mealBreakfast;
                mealLunch += c.mealLunch;
                mealDinner += c.mealDinner;
                const rowSum = c.incentive + c.mealBreakfast + c.mealLunch + c.mealDinner;
                perEmployee.set(c.employeeId, (perEmployee.get(c.employeeId) ?? 0) + rowSum);
            }
        }
        return {
            incentive,
            mealBreakfast,
            mealLunch,
            mealDinner,
            grandTotal: incentive + mealBreakfast + mealLunch + mealDinner,
            perEmployee,
        };
    }, [dailyCosts, includeCostAttachment]);

    const assigneeMap = useMemo(
        () => new Map(assignees.map((a) => [a.employeeId, a])),
        [assignees]
    );

    const previewPurposeText =
        purposeDisplayOverride.trim() ||
        buildDefaultPurposeDisplayText(purpose || "…", startDateWib, endDateWib);
    const previewAttachmentTitle =
        attachmentTitleOverride.trim() || buildDefaultAttachmentTitle(destination);

    const handleSubmit = async (mode: "DRAFT" | "ISSUE" | "SAVE") => {
        if (submittingRef.current) return;
        setError("");
        if (!destination.trim()) {
            setError("Tujuan/kota perjalanan dinas wajib diisi.");
            return;
        }
        if (!purpose.trim()) {
            setError("Keperluan perjalanan dinas wajib diisi.");
            return;
        }
        if (startDateWib > endDateWib) {
            setError("Tanggal selesai dinas tidak boleh lebih awal dari tanggal mulai.");
            return;
        }
        if (assignees.length === 0) {
            setError("Pilih minimal 1 karyawan yang ditugaskan.");
            return;
        }
        if (isManualNumber && (mode === "ISSUE" || isAlreadyIssued) && !letterNumber.trim()) {
            setError("Nomor surat wajib diisi bila menggunakan penomoran manual.");
            return;
        }

        submittingRef.current = true;
        setSubmitting(mode);
        try {
            const payload = {
                companyCode,
                isManualNumber,
                letterNumber: isManualNumber ? letterNumber.trim() || null : null,
                issueCity: issueCity.trim() || "Sleman",
                issueDateWib,
                consideringText: consideringText.trim(),
                purpose: purpose.trim(),
                destination: destination.trim(),
                startDateWib,
                endDateWib,
                purposeDisplayText: purposeDisplayOverride.trim() || null,
                signerEmployeeId,
                signerNameFull: signerNameFull.trim(),
                signerNameSignature: signerNameSignature.trim(),
                signerNip: signerNip.trim(),
                signerPosition: signerPosition.trim(),
                showParafBox,
                parafRoles: parafRoles.filter((r) => r.trim().length > 0),
                includeCostAttachment,
                attachmentTitle: attachmentTitleOverride.trim() || null,
                notes: notes.trim() || null,
                assignees,
                dailyCosts: includeCostAttachment ? dailyCosts : [],
            };

            let res: Response;
            if (isEdit && initialDoc) {
                res = await fetch(`/api/surat-tugas/${initialDoc.id}`, {
                    method: "PATCH",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        ...payload,
                        action: mode === "ISSUE" ? "ISSUE" : "SAVE",
                    }),
                });
            } else {
                res = await fetch("/api/surat-tugas", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        ...payload,
                        publishImmediately: mode === "ISSUE",
                    }),
                });
            }

            if (!res.ok) {
                throw new Error(await getResponseErrorMessage(res, "Gagal menyimpan Surat Perintah Tugas."));
            }
            const json = await res.json();
            toast(
                mode === "ISSUE"
                    ? `Surat tugas ${json.data.letterNumber ?? ""} diterbitkan.`
                    : isEdit
                      ? "Perubahan surat tugas disimpan."
                      : "Draf surat tugas disimpan.",
                "success"
            );
            onSaved(json.data as SptDocumentDetailDto);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal menyimpan Surat Perintah Tugas.";
            setError(msg);
            reportClientError("SptFormEditor", msg, err);
        } finally {
            submittingRef.current = false;
            setSubmitting(null);
        }
    };

    return (
        <div className="space-y-5">
            {error && <NoticeBox kind="error">{error}</NoticeBox>}

            {/* 1. Kop, Nomor Surat & Informasi Perjalanan Dinas */}
            <SectionCard
                title="1. Kop, Nomor & Jadwal Dinas"
                description="Pilih perusahaan, tanggal surat, tujuan, dan tanggal perjalanan dinas."
                icon={Building2}
            >
                <div className="space-y-4">
                    {/* Perusahaan Kop */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(["WIG", "MKI"] as const).map((code) => {
                            const prof = bootstrap.companySettings[code];
                            const selected = companyCode === code;
                            return (
                                <button
                                    key={code}
                                    type="button"
                                    onClick={() => handleCompanyChange(code)}
                                    className={`text-left rounded-xl p-3 border transition-colors ${
                                        selected
                                            ? "border-2 border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)]"
                                            : "border-[var(--border)] hover:bg-[var(--secondary)]"
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-sm font-bold text-[var(--text-primary)]">{prof.companyName}</span>
                                        <StatusBadge tone={selected ? "info" : "neutral"}>{code}</StatusBadge>
                                    </div>
                                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                                        {prof.addressLine1}
                                    </p>
                                </button>
                            );
                        })}
                    </div>

                    {/* Mode Penomoran */}
                    <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_45%,transparent)] p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--text-primary)]">Nomor Surat</span>
                            <div className="flex items-center gap-2 text-xs">
                                <label
                                    className={`inline-flex items-center gap-1.5 ${
                                        isAlreadyIssued && initialDoc?.isManualNumber ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="spt-num-mode"
                                        checked={!isManualNumber}
                                        disabled={Boolean(isAlreadyIssued && initialDoc?.isManualNumber)}
                                        onChange={() => setIsManualNumber(false)}
                                    />
                                    <span>Otomatis</span>
                                </label>
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                        type="radio"
                                        name="spt-num-mode"
                                        checked={isManualNumber}
                                        onChange={() => {
                                            setIsManualNumber(true);
                                            if (!letterNumber.trim()) setLetterNumber(sequencePreview);
                                        }}
                                    />
                                    <span>Isi Manual</span>
                                </label>
                            </div>
                        </div>

                        {!isManualNumber ? (
                            <p className="text-xs text-[var(--text-secondary)]">
                                {isAlreadyIssued && initialDoc?.letterNumber ? (
                                    <>
                                        Nomor surat resmi:{" "}
                                        <strong className="font-mono text-[var(--text-primary)]">{initialDoc.letterNumber}</strong>
                                    </>
                                ) : (
                                    <>
                                        Perkiraan nomor surat:{" "}
                                        <strong className="font-mono text-[var(--primary)]">{sequencePreview}</strong>
                                        <span className="text-[var(--text-muted)]"> — nomor resmi diberikan saat diterbitkan.</span>
                                    </>
                                )}
                            </p>
                        ) : (
                            <input
                                className="form-input font-mono text-xs"
                                value={letterNumber}
                                onChange={(e) => setLetterNumber(e.target.value)}
                                placeholder="Contoh: 23/SPT/HR/WIG/XII/2026"
                                maxLength={100}
                            />
                        )}
                    </div>

                    {/* Grid Field Utama */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                            <label className="form-label" htmlFor="spt-city">Kota Terbit *</label>
                            <input
                                id="spt-city"
                                className="form-input"
                                value={issueCity}
                                onChange={(e) => setIssueCity(e.target.value)}
                                placeholder="Sleman"
                                maxLength={80}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="spt-issue-date">Tanggal Surat *</label>
                            <input
                                id="spt-issue-date"
                                type="date"
                                className="form-input"
                                value={issueDateWib}
                                onChange={(e) => setIssueDateWib(e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="spt-start-date">Tanggal Mulai Dinas *</label>
                            <input
                                id="spt-start-date"
                                type="date"
                                className="form-input"
                                value={startDateWib}
                                onChange={(e) => handleStartDateChange(e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="form-label" htmlFor="spt-end-date">Tanggal Selesai Dinas *</label>
                            <input
                                id="spt-end-date"
                                type="date"
                                className="form-input"
                                value={endDateWib}
                                min={startDateWib}
                                onChange={(e) => handleEndDateChange(e.target.value)}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                            <label className="form-label" htmlFor="spt-dest">Kota Tujuan *</label>
                            <input
                                id="spt-dest"
                                className="form-input"
                                value={destination}
                                onChange={(e) => setDestination(e.target.value)}
                                placeholder="Contoh: Surabaya"
                                maxLength={150}
                            />
                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                Dipakai pada judul lampiran biaya.
                            </p>
                        </div>
                        <div className="md:col-span-2">
                            <label className="form-label" htmlFor="spt-purpose">Keperluan Dinas *</label>
                            <input
                                id="spt-purpose"
                                className="form-input"
                                value={purpose}
                                onChange={(e) => setPurpose(e.target.value)}
                                placeholder="Contoh: Bertemu Vendor Mesin di Surabaya"
                                maxLength={500}
                            />
                            <p className="text-[11px] text-[var(--text-muted)] mt-1">
                                Tercetak pada bagian &ldquo;Untuk&rdquo; di Halaman 1.
                            </p>
                        </div>
                    </div>

                    <div className="rounded-lg bg-[color-mix(in_srgb,var(--secondary)_55%,transparent)] border border-[var(--border)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--text-primary)]">Teks tercetak di &ldquo;Untuk&rdquo;: </span>
                        <span className="font-semibold">{previewPurposeText}</span>
                    </div>

                    <button
                        type="button"
                        onClick={() => setShowAdvancedWording((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                    >
                        {showAdvancedWording ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {showAdvancedWording ? "Sembunyikan penyesuaian redaksi" : "Ubah redaksi surat & catatan internal (opsional)"}
                    </button>

                    {showAdvancedWording && (
                        <div className="space-y-3 pt-1 border-t border-[var(--border)]">
                            <div>
                                <label className="form-label" htmlFor="spt-considering">Paragraf Menimbang</label>
                                <textarea
                                    id="spt-considering"
                                    className="form-textarea text-xs"
                                    rows={3}
                                    value={consideringText}
                                    onChange={(e) => setConsideringText(e.target.value)}
                                />
                            </div>
                            <div>
                                <label className="form-label" htmlFor="spt-purpose-override">
                                    Redaksi kalimat &ldquo;Untuk&rdquo; (kosongkan agar terisi otomatis)
                                </label>
                                <input
                                    id="spt-purpose-override"
                                    className="form-input text-xs"
                                    value={purposeDisplayOverride}
                                    onChange={(e) => setPurposeDisplayOverride(e.target.value)}
                                    placeholder={buildDefaultPurposeDisplayText(purpose || "Bertemu Vendor", startDateWib, endDateWib)}
                                />
                            </div>
                            <div>
                                <label className="form-label" htmlFor="spt-notes">Catatan Internal HR (tidak dicetak di PDF)</label>
                                <textarea
                                    id="spt-notes"
                                    className="form-textarea text-xs"
                                    rows={2}
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    placeholder="Opsional, misal catatan serah terima ke Finance..."
                                />
                            </div>
                        </div>
                    )}
                </div>
            </SectionCard>

            {/* 2. Penandatangan & Kotak Paraf */}
            <SectionCard
                title="2. Penandatangan & Kotak Paraf"
                description="Sudah terisi otomatis sesuai perusahaan. Tanda tangan dan paraf dilakukan manual setelah PDF dicetak."
                icon={UserCheck}
                action={
                    <button
                        type="button"
                        onClick={() => setShowSignerEditor((prev) => !prev)}
                        className="btn btn-secondary btn-sm text-xs"
                    >
                        {showSignerEditor ? "Selesai" : "Sesuaikan"}
                    </button>
                }
            >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-[var(--border)] p-3 bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)] space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Penandatangan Utama</p>
                        <p className="font-bold text-[var(--text-primary)]">{signerNameFull}</p>
                        <p className="text-[var(--text-secondary)]">
                            NIP: <span className="font-mono">{signerNip}</span> · {signerPosition}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                            Nama di bawah TTD: <span className="underline">{signerNameSignature}</span>
                        </p>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] p-3 bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)] space-y-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Kotak Paraf ({showParafBox ? `${parafRoles.length} baris` : "Disembunyikan"})
                        </p>
                        {showParafBox && parafRoles.length > 0 ? (
                            <ol className="list-decimal list-inside space-y-0.5 text-[var(--text-secondary)]">
                                {parafRoles.map((r, i) => (
                                    <li key={`${r}-${i}`}>{r}</li>
                                ))}
                            </ol>
                        ) : (
                            <p className="text-[var(--text-muted)] italic">Kotak paraf tidak ditampilkan di PDF.</p>
                        )}
                    </div>
                </div>

                {showSignerEditor && (
                    <div className="mt-4 pt-4 border-t border-[var(--border)] space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                                <label className="form-label" htmlFor="spt-signer-pick">Pilih dari Daftar Karyawan</label>
                                <select
                                    id="spt-signer-pick"
                                    className="form-select text-xs"
                                    value={signerEmployeeId ?? ""}
                                    onChange={(e) => handleSelectSignerEmployee(e.target.value)}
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
                                <label className="form-label" htmlFor="spt-signer-nip">NIP di Surat *</label>
                                <input
                                    id="spt-signer-nip"
                                    className="form-input text-xs font-mono"
                                    value={signerNip}
                                    onChange={(e) => setSignerNip(e.target.value)}
                                />
                            </div>
                            <div>
                                <label className="form-label" htmlFor="spt-signer-full">Nama Lengkap (Blok Atas) *</label>
                                <input
                                    id="spt-signer-full"
                                    className="form-input text-xs"
                                    value={signerNameFull}
                                    onChange={(e) => setSignerNameFull(e.target.value)}
                                />
                            </div>
                            <div>
                                <label className="form-label" htmlFor="spt-signer-sig">Nama di Bawah TTD *</label>
                                <input
                                    id="spt-signer-sig"
                                    className="form-input text-xs"
                                    value={signerNameSignature}
                                    onChange={(e) => setSignerNameSignature(e.target.value)}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="form-label" htmlFor="spt-signer-pos">Jabatan Penandatangan *</label>
                                <input
                                    id="spt-signer-pos"
                                    className="form-input text-xs"
                                    value={signerPosition}
                                    onChange={(e) => setSignerPosition(e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={showParafBox}
                                    onChange={(e) => setShowParafBox(e.target.checked)}
                                />
                                Tampilkan Kotak Paraf di kiri bawah Halaman 1
                            </label>
                            {showParafBox && (
                                <div className="space-y-2">
                                    {parafRoles.map((role, idx) => (
                                        <div key={idx} className="flex items-center gap-2">
                                            <span className="text-xs font-mono text-[var(--text-muted)] w-5">{idx + 1}.</span>
                                            <input
                                                className="form-input text-xs flex-1"
                                                value={role}
                                                onChange={(e) =>
                                                    setParafRoles((prev) =>
                                                        prev.map((item, i) => (i === idx ? e.target.value : item))
                                                    )
                                                }
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setParafRoles((prev) => prev.filter((_, i) => i !== idx))
                                                }
                                                className="btn btn-secondary btn-sm text-[var(--destructive-text)]"
                                                aria-label={`Hapus baris paraf ${idx + 1}`}
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    ))}
                                    {parafRoles.length < 8 && (
                                        <div className="flex items-center gap-2">
                                            <input
                                                className="form-input text-xs flex-1"
                                                value={newParafRole}
                                                onChange={(e) => setNewParafRole(e.target.value)}
                                                placeholder="Tambah jabatan pemaraf baru..."
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (!newParafRole.trim()) return;
                                                    setParafRoles((prev) => [...prev, newParafRole.trim()]);
                                                    setNewParafRole("");
                                                }}
                                                className="btn btn-secondary btn-sm text-xs"
                                            >
                                                <Plus className="w-3.5 h-3.5" /> Tambah
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </SectionCard>

            {/* 3. Karyawan yang Ditugaskan */}
            <SectionCard
                title={`3. Karyawan yang Ditugaskan (${assignees.length} orang)`}
                description="Cari dan pilih karyawan. Tarif dinas otomatis mengikuti jabatannya."
                icon={Users}
            >
                <div className="space-y-3">
                    <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                        <input
                            className="form-input pl-9 text-xs"
                            value={empQuery}
                            onFocus={() => setEmpSearchFocused(true)}
                            onBlur={() => setTimeout(() => setEmpSearchFocused(false), 180)}
                            onChange={(e) => setEmpQuery(e.target.value)}
                            placeholder="Cari nama, NIP, jabatan, atau departemen…"
                            aria-label="Cari karyawan yang ditugaskan"
                        />
                    </div>

                    {(empSearchFocused || empQuery.trim().length > 0 || assignees.length === 0) && filteredEmployeeOptions.length > 0 && (
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] divide-y divide-[var(--border)] max-h-52 overflow-y-auto">
                            {filteredEmployeeOptions.map((emp) => {
                                const tier = emp.mappedTierId ? (tierMap.get(emp.mappedTierId) ?? null) : null;
                                return (
                                    <button
                                        key={emp.employeeId}
                                        type="button"
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => addAssignee(emp)}
                                        className="w-full text-left px-3 py-2 hover:bg-[var(--secondary)] flex items-center justify-between gap-3 transition-colors"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                                {emp.shortName}{" "}
                                                <span className="font-mono text-[var(--text-muted)] font-normal">({emp.employeeId})</span>
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                                                {emp.positionName} · {emp.departmentName}
                                            </p>
                                        </div>
                                        <span className="inline-flex items-center gap-1.5 shrink-0 text-[11px] font-semibold text-[var(--primary)]">
                                            {tier && (
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--text-secondary)]">
                                                    {tier.shortLabel}
                                                </span>
                                            )}
                                            <Plus className="w-3.5 h-3.5" /> Tambah
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {assignees.length > 0 && (
                        <div className="space-y-2.5">
                            {assignees.map((a, idx) => {
                                const isExpanded = expandedAssignees.has(a.employeeId);
                                const toggleExpand = () =>
                                    setExpandedAssignees((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(a.employeeId)) next.delete(a.employeeId);
                                        else next.add(a.employeeId);
                                        return next;
                                    });

                                return (
                                    <div
                                        key={a.employeeId}
                                        className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 space-y-2.5"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                <span className="w-6 h-6 rounded-full bg-primary/10 text-[var(--primary)] text-xs font-bold flex items-center justify-center shrink-0">
                                                    {idx + 1}
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                                        {a.displayName}
                                                    </p>
                                                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                                                        {a.positionName} · <span className="font-mono">{a.employeeId}</span>
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {includeCostAttachment && (
                                                    <>
                                                        <select
                                                            aria-label={`Golongan tarif untuk ${a.shortName}`}
                                                            className="form-select text-xs h-8 py-0.5 w-auto max-w-[210px]"
                                                            value={a.tierId ?? ""}
                                                            onChange={(e) => applyTierToAssignee(a.employeeId, e.target.value)}
                                                        >
                                                            <option value="">Tanpa golongan (isi manual)</option>
                                                            {activeTiers.map((t) => (
                                                                <option key={t.id} value={t.id}>
                                                                    {t.name} ({formatRupiahSpt(t.dailyTotal)}/hr)
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <StatusBadge tone="info">
                                                            {formatRupiahSpt(totals.perEmployee.get(a.employeeId) ?? 0)}
                                                        </StatusBadge>
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={toggleExpand}
                                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--primary)] hover:underline px-1.5 py-1"
                                                >
                                                    {isExpanded ? (
                                                        <>
                                                            <ChevronUp className="w-3.5 h-3.5" /> Tutup
                                                        </>
                                                    ) : (
                                                        <>
                                                            <ChevronDown className="w-3.5 h-3.5" /> Sesuaikan nama
                                                        </>
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => removeAssignee(a.employeeId)}
                                                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--destructive-text)] hover:bg-[var(--secondary)]"
                                                    title="Hapus dari daftar penerima"
                                                    aria-label={`Hapus ${a.shortName} dari daftar penerima`}
                                                >
                                                    <X className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </div>

                                        {isExpanded && (
                                            <div className="pt-2.5 border-t border-[var(--border)] space-y-2">
                                                <p className="text-[11px] text-[var(--text-muted)]">
                                                    Perubahan di bawah hanya berlaku untuk cetakan surat ini, tidak mengubah data karyawan.
                                                </p>
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                                    <div>
                                                        <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                                            Nama lengkap di surat
                                                        </label>
                                                        <input
                                                            className="form-input text-xs mt-0.5"
                                                            value={a.displayName}
                                                            onChange={(e) => updateAssigneeField(a.employeeId, "displayName", e.target.value)}
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                                            Nama panggilan di rincian biaya
                                                        </label>
                                                        <input
                                                            className="form-input text-xs mt-0.5"
                                                            value={a.shortName}
                                                            onChange={(e) => updateAssigneeField(a.employeeId, "shortName", e.target.value)}
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                                            Jabatan di rekap
                                                        </label>
                                                        <input
                                                            className="form-input text-xs mt-0.5"
                                                            value={a.positionName}
                                                            onChange={(e) => updateAssigneeField(a.employeeId, "positionName", e.target.value)}
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                                            Jabatan singkat di rincian biaya
                                                        </label>
                                                        <input
                                                            className="form-input text-xs mt-0.5"
                                                            value={a.componentRoleLabel}
                                                            onChange={(e) => updateAssigneeField(a.employeeId, "componentRoleLabel", e.target.value)}
                                                            placeholder="Contoh: Supervisor"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </SectionCard>

            {/* 4. Lampiran Biaya Insentif & Uang Makan (Halaman 2) */}
            <SectionCard
                title="4. Lampiran Biaya Insentif & Uang Makan"
                description="Terisi otomatis mengikuti tanggal dinas dan tarif golongan. Hapus centang untuk meniadakan komponen pada hari tertentu."
                icon={Wallet}
                action={
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                        <input
                            type="checkbox"
                            checked={includeCostAttachment}
                            onChange={(e) => setIncludeCostAttachment(e.target.checked)}
                        />
                        Sertakan Lampiran Biaya
                    </label>
                }
            >
                {!includeCostAttachment ? (
                    <NoticeBox kind="info">
                        Lampiran biaya dinonaktifkan. PDF hanya akan mencetak <strong>Halaman 1 (Surat Perintah Tugas)</strong>.
                    </NoticeBox>
                ) : assignees.length === 0 ? (
                    <NoticeBox kind="warning">
                        Pilih minimal 1 karyawan pada Bagian 3 terlebih dahulu agar rincian biaya harian otomatis terbentuk.
                    </NoticeBox>
                ) : (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-end">
                            <div className="lg:col-span-2">
                                <label className="form-label" htmlFor="spt-attach-title">
                                    Judul Lampiran (kosongkan untuk format otomatis)
                                </label>
                                <input
                                    id="spt-attach-title"
                                    className="form-input text-xs"
                                    value={attachmentTitleOverride}
                                    onChange={(e) => setAttachmentTitleOverride(e.target.value)}
                                    placeholder={previewAttachmentTitle}
                                />
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => syncDailyCosts(assignees, startDateWib, endDateWib, true)}
                                    className="btn btn-secondary btn-sm text-xs flex-1"
                                    title="Muat ulang seluruh baris sesuai rentang tanggal Hal. 1 dan golongan tarif"
                                >
                                    <RefreshCw className="w-3.5 h-3.5" /> Samakan dengan Jadwal & Tarif
                                </button>
                            </div>
                        </div>

                        {hasOutOfRangeCostDate && (
                            <NoticeBox kind="warning">
                                Ada tanggal pada rincian biaya di luar rentang tanggal Halaman 1 (
                                <strong>{formatSptDateLong(startDateWib)}</strong> s.d.{" "}
                                <strong>{formatSptDateLong(endDateWib)}</strong>). Pastikan memang disengaja (misal berangkat H-1 / pulang H+1).
                            </NoticeBox>
                        )}

                        {/* Tambah tanggal khusus (opsional) */}
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            <span className="text-[var(--text-secondary)] font-medium">Tambah tanggal khusus di Lampiran:</span>
                            <input
                                type="date"
                                className="form-input text-xs py-1 h-8 w-auto"
                                value={extraDateInput}
                                onChange={(e) => setExtraDateInput(e.target.value)}
                            />
                            <button
                                type="button"
                                onClick={addExtraDate}
                                className="btn btn-secondary btn-sm h-8 text-xs"
                            >
                                <Plus className="w-3.5 h-3.5" /> Tambah Tanggal
                            </button>
                        </div>

                        {/* Matriks Harian */}
                        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                            <table className="w-full text-xs border-collapse min-w-[780px]">
                                <thead>
                                    <tr className="bg-[var(--secondary)] text-[var(--text-primary)] border-b border-[var(--border)]">
                                        <th className="px-3 py-2 text-left font-bold">Tanggal</th>
                                        <th className="px-3 py-2 text-left font-bold">Komponen</th>
                                        <th className="px-2 py-2 text-right font-bold">Insentif</th>
                                        <th className="px-2 py-2 text-right font-bold">Makan Pagi</th>
                                        <th className="px-2 py-2 text-right font-bold">Makan Siang</th>
                                        <th className="px-2 py-2 text-right font-bold">Makan Malam</th>
                                        <th className="px-3 py-2 text-right font-bold">Total</th>
                                        <th className="px-2 py-2 w-8" />
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--border)]">
                                    {groupedCosts.map((group) =>
                                        group.rows.map((row, rIdx) => {
                                            const emp = assigneeMap.get(row.employeeId);
                                            const rowTotal =
                                                row.incentive + row.mealBreakfast + row.mealLunch + row.mealDinner;
                                            return (
                                                <tr key={`${row.costDateWib}-${row.employeeId}`} className="hover:bg-[color-mix(in_srgb,var(--secondary)_35%,transparent)]">
                                                    {rIdx === 0 && (
                                                        <td
                                                            rowSpan={group.rows.length}
                                                            className="px-3 py-2 font-semibold text-[var(--text-primary)] align-middle border-r border-[var(--border)] bg-[color-mix(in_srgb,var(--secondary)_25%,transparent)] whitespace-nowrap"
                                                        >
                                                            {formatSptDateLong(group.date, false)}
                                                        </td>
                                                    )}
                                                    <td className="px-3 py-2">
                                                        <div className="font-medium text-[var(--text-primary)]">
                                                            {emp ? `${emp.componentRoleLabel} – ${emp.shortName}` : row.employeeId}
                                                        </div>
                                                    </td>
                                                    {(["incentive", "mealBreakfast", "mealLunch", "mealDinner"] as const).map((field) => (
                                                        <td key={field} className="px-2 py-1.5">
                                                            <div className="flex items-center justify-end gap-1">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={row[field] > 0}
                                                                    onChange={() => toggleCostComponent(row.employeeId, row.costDateWib, field)}
                                                                    title="Aktifkan / nonaktifkan komponen ini"
                                                                    className="shrink-0"
                                                                />
                                                                <input
                                                                    type="number"
                                                                    min={0}
                                                                    step={5000}
                                                                    value={row[field]}
                                                                    onChange={(e) =>
                                                                        updateCostCell(
                                                                            row.employeeId,
                                                                            row.costDateWib,
                                                                            field,
                                                                            Number(e.target.value)
                                                                        )
                                                                    }
                                                                    className="form-input text-xs text-right py-1 px-2 h-8 w-24 font-mono"
                                                                />
                                                            </div>
                                                        </td>
                                                    ))}
                                                    <td className="px-3 py-2 text-right font-mono font-bold text-[var(--text-primary)] whitespace-nowrap">
                                                        {formatRupiahSpt(rowTotal)}
                                                    </td>
                                                    <td className="px-2 py-1.5 text-center">
                                                        <button
                                                            type="button"
                                                            onClick={() => removeCostRow(row.employeeId, row.costDateWib)}
                                                            className="p-1 text-[var(--text-muted)] hover:text-[var(--destructive-text)]"
                                                            title="Hapus baris hari ini untuk karyawan ini"
                                                        >
                                                            <X className="w-3.5 h-3.5" />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-[color-mix(in_srgb,var(--success-bg)_55%,transparent)] border-t-2 border-[var(--border)] font-bold text-[var(--text-primary)]">
                                        <td colSpan={2} className="px-3 py-2">Total per Komponen</td>
                                        <td className="px-2 py-2 text-right font-mono">{formatRupiahSpt(totals.incentive)}</td>
                                        <td className="px-2 py-2 text-right font-mono">{formatRupiahSpt(totals.mealBreakfast)}</td>
                                        <td className="px-2 py-2 text-right font-mono">{formatRupiahSpt(totals.mealLunch)}</td>
                                        <td className="px-2 py-2 text-right font-mono">{formatRupiahSpt(totals.mealDinner)}</td>
                                        <td colSpan={2} />
                                    </tr>
                                    <tr className="bg-[var(--success-bg)] font-extrabold text-[var(--success)] border-t border-[var(--border)]">
                                        <td colSpan={6} className="px-3 py-2.5 text-sm">GRAND TOTAL</td>
                                        <td colSpan={2} className="px-3 py-2.5 text-right font-mono text-sm">
                                            {formatRupiahSpt(totals.grandTotal)}
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>
                )}
            </SectionCard>

            {/* Footer Aksi */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {onCancel ? (
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={submitting !== null}
                        className="btn btn-secondary btn-sm min-h-10"
                    >
                        Batal
                    </button>
                ) : (
                    <div />
                )}

                <div className="flex flex-wrap items-center gap-2">
                    {!isAlreadyIssued && (
                        <button
                            type="button"
                            disabled={submitting !== null}
                            onClick={() => void handleSubmit("DRAFT")}
                            className="btn btn-secondary btn-sm min-h-10"
                        >
                            {submitting === "DRAFT" ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Save className="w-4 h-4" />
                            )}
                            Simpan Draf
                        </button>
                    )}

                    {!isAlreadyIssued ? (
                        <button
                            type="button"
                            disabled={submitting !== null}
                            onClick={() => void handleSubmit("ISSUE")}
                            className="btn btn-primary btn-sm min-h-10"
                        >
                            {submitting === "ISSUE" ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Send className="w-4 h-4" />
                            )}
                            Terbitkan Surat
                        </button>
                    ) : (
                        <button
                            type="button"
                            disabled={submitting !== null}
                            onClick={() => void handleSubmit("SAVE")}
                            className="btn btn-primary btn-sm min-h-10"
                        >
                            {submitting === "SAVE" ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <FileCheck2 className="w-4 h-4" />
                            )}
                            Simpan Perubahan
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
