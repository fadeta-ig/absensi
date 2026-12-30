"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Loader2, Wallet } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Employee } from "@/types";
import { useToast } from "@/components/Toast";
import { getResponseErrorMessage, reportClientError } from "@/lib/clientErrors";
import { toWIBDateString } from "@/lib/timezone";
import { Department, Division, Location, Position, WorkShift, FormState } from "./employee-form/types";
import { IdentitySection } from "./employee-form/IdentitySection";
import { JobSection } from "./employee-form/JobSection";
import { LocationSection } from "./employee-form/LocationSection";
import { PrivateDataSection } from "./employee-form/PrivateDataSection";
import { EmployeeDocumentManager } from "./employee-form/EmployeeDocumentManager";
import { AvatarSection } from "./employee-form/AvatarSection";

import { useFormDraft } from "@/hooks/useFormDraft";
import { useUnsavedChanges } from "@/hooks/useUnsavedChanges";
import { FormDraftBanner } from "@/components/FormDraftBanner";

interface Props {
    initialData?: Partial<Employee>;
    isEdit?: boolean;
}

export default function EmployeeForm({ initialData, isEdit }: Props) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const returnPage = searchParams.get("returnPage");
    const returnDestination = returnPage ? `/dashboard/employees?page=${returnPage}` : "/dashboard/employees";

    const [loading, setLoading] = useState(false);
    const [fetching, setFetching] = useState(true);
    const toast = useToast();

    // Foto formal HR — di luar draft (hindari base64 besar di localStorage).
    const [avatarPending, setAvatarPending] = useState<string | null>(null);
    const [avatarCleared, setAvatarCleared] = useState(false);

    // Master data states (murni data SDM — pengaturan gaji dikelola di /dashboard/master-payroll)
    const [shifts, setShifts] = useState<WorkShift[]>([]);
    const [masterDepts, setMasterDepts] = useState<Department[]>([]);
    const [masterDivisions, setMasterDivisions] = useState<Division[]>([]);
    const [masterPositions, setMasterPositions] = useState<Position[]>([]);
    const [masterLocations, setMasterLocations] = useState<Location[]>([]);
    const [allEmployees, setAllEmployees] = useState<{ employeeId: string; name: string }[]>([]);

    const dateInput = (value?: string | null) => (value ? String(value).slice(0, 10) : "");
    const today = toWIBDateString();

    const draftKey = isEdit
        ? `draft_employee_edit_${initialData?.id || initialData?.employeeId || ""}`
        : "draft_employee_create";

    const initialFormState: FormState = {
        employeeId: initialData?.employeeId || "",
        name: initialData?.name || "",
        academicTitle: initialData?.academicTitle || "",
        preferredName: initialData?.preferredName || "",
        email: initialData?.email || "",
        phone: initialData?.phone || "",
        alternatePhone: initialData?.alternatePhone || "",
        gender: initialData?.gender || "Laki-Laki",
        departmentId: initialData?.departmentId || "",
        divisionId: initialData?.divisionId || "",
        positionId: initialData?.positionId || "",
        joinDate: dateInput(initialData?.joinDate) || today,
        employmentType: initialData?.employmentType || "PERMANENT",
        employmentStartDate: dateInput(initialData?.employmentStartDate) || dateInput(initialData?.joinDate) || today,
        employmentEndDate: dateInput(initialData?.employmentEndDate),
        probationEndDate: dateInput(initialData?.probationEndDate),
        totalLeave: initialData?.totalLeave ?? 12,
        usedLeave: initialData?.usedLeave ?? 0,
        shiftId: initialData?.shiftId || "",
        bypassLocation: initialData?.bypassLocation || false,
        locations: initialData?.locations || ([] as { id: string; name: string }[]),
        managerId: initialData?.managerId || "",
        birthPlace: initialData?.birthPlace || "",
        birthDate: dateInput(initialData?.birthDate),
        maritalStatus: initialData?.maritalStatus || "",
        bloodType: initialData?.bloodType || "",
        religion: initialData?.religion || "",
        lastEducation: initialData?.lastEducation || "",
        notes: initialData?.notes || "",
        nationalId: initialData?.nationalId || "",
        familyCardNumber: initialData?.familyCardNumber || "",
        bpjsEmploymentNumber: initialData?.bpjsEmploymentNumber || "",
        bpjsHealthNumber: initialData?.bpjsHealthNumber || "",
        idCardAddress: initialData?.idCardAddress || "",
        domicileAddress: initialData?.domicileAddress || "",
        emergencyContactName: initialData?.emergencyContactName || "",
        emergencyContactRelationship: initialData?.emergencyContactRelationship || "",
        emergencyContactPhone: initialData?.emergencyContactPhone || "",
        bankName: initialData?.bankName || "",
        bankAccountNumber: initialData?.bankAccountNumber || "",
        bankAccountHolderName: initialData?.bankAccountHolderName || "",
        ptkpStatus: initialData?.ptkpStatus || "",
        ptkpEffectiveDate: dateInput(initialData?.ptkpEffectiveDate),
    };

    const {
        formData: form,
        setFormData: setForm,
        hasDraft,
        lastSaved,
        clearDraft,
    } = useFormDraft<FormState>({
        key: draftKey,
        initialValue: initialFormState,
    });

    // Protect against unsaved changes on refresh/navigation
    useUnsavedChanges(hasDraft);

    useEffect(() => {
        const load = async () => {
            try {
                const responses = await Promise.all([
                    fetch("/api/master/departments"),
                    fetch("/api/master/divisions"),
                    fetch("/api/master/positions"),
                    fetch("/api/master/locations"),
                    fetch("/api/shifts"),
                    fetch("/api/employees"),
                ]);
                const failedResponse = responses.find((response) => !response.ok);
                if (failedResponse) throw new Error(await getResponseErrorMessage(failedResponse, "Gagal memuat master data karyawan."));

                const [d, v, p, l, s, emps] = await Promise.all(responses.map((response) => response.json()));
                setMasterDepts(d);
                setMasterDivisions(v);
                setMasterPositions(p);
                setMasterLocations(l);
                setShifts(s);
                if (Array.isArray(emps)) setAllEmployees(emps.map((e: { employeeId: string; name: string }) => ({ employeeId: e.employeeId, name: e.name })));

                // Set default shift if creating new
                if (!isEdit && !form.shiftId) {
                    const def = s.find((x: WorkShift) => x.isDefault);
                    if (def) setForm((f) => ({ ...f, shiftId: def.id }));
                }
            } catch (err) {
                reportClientError("EmployeeForm", "Gagal memuat master data karyawan", err, { isEdit });
                toast(err instanceof Error ? err.message : "Gagal memuat master data karyawan.", "error");
            } finally {
                setFetching(false);
            }
        };
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isEdit]);

    const selectedDivision = masterDivisions.find((v) => v.id === form.divisionId);
    const availableDepartments = masterDepts.filter((d) =>
        selectedDivision ? d.divisionId === selectedDivision.id : false
    );

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        try {
            const method = isEdit ? "PUT" : "POST";
            // Defensif: jangan pernah kirim usedLeave, basicSalary, atau payrollComponents
            // (termasuk bila ada draft lama di localStorage) agar profil SDM tidak menimpa data payroll.
            const rawForm = form as FormState & { basicSalary?: unknown; payrollComponents?: unknown };
            const {
                usedLeave: _omitUsedLeave,
                basicSalary: _omitBasicSalary,
                payrollComponents: _omitPayrollComponents,
                ...cleanForm
            } = rawForm;
            void _omitUsedLeave;
            void _omitBasicSalary;
            void _omitPayrollComponents;

            const body = isEdit
                ? { ...cleanForm, id: initialData?.id }
                : { ...cleanForm, usedLeave: form.usedLeave };

            const res = await fetch("/api/employees", {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (res.ok) {
                clearDraft();
                const data = await res.json();
                // Foto formal HR (opsional): diunggah setelah employee tersimpan.
                const savedId: string | undefined = isEdit ? initialData?.id : data?.id;
                if ((avatarPending || avatarCleared) && savedId) {
                    try {
                        const avatarRes = await fetch(`/api/employees/${savedId}/avatar`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ avatarUrl: avatarPending ?? null }),
                        });
                        if (!avatarRes.ok) throw new Error(await getResponseErrorMessage(avatarRes, "Gagal menyimpan foto."));
                        setAvatarPending(null);
                        setAvatarCleared(false);
                        toast("Foto karyawan tersimpan.", "success");
                    } catch (avatarErr) {
                        reportClientError("EmployeeForm", "Gagal menyimpan foto karyawan", avatarErr, { isEdit });
                        toast(`Data karyawan tersimpan, tetapi foto gagal: ${avatarErr instanceof Error ? avatarErr.message : "coba lagi via Edit."}`, "warning");
                    }
                } else if ((avatarPending || avatarCleared) && !savedId) {
                    toast("Data karyawan tersimpan, tetapi foto tidak dapat diunggah (ID tidak ditemukan).", "warning");
                }
                if (data._emailWarning) {
                    toast("Karyawan ditambahkan, namun gagal mengirim email password. Silakan kirim manual.", "warning");
                } else {
                    toast(isEdit ? "Data karyawan berhasil diperbarui!" : "Karyawan baru berhasil ditambahkan!", "success");
                }
                router.push(returnDestination);
                router.refresh();
            } else {
                toast(await getResponseErrorMessage(res, "Gagal menyimpan data karyawan."), "error");
            }
        } catch (error) {
            reportClientError("EmployeeForm", "Gagal menyimpan data karyawan", error, { isEdit, employeeDatabaseId: initialData?.id });
            toast("Data karyawan belum tersimpan karena koneksi ke server bermasalah. Periksa internet lalu coba lagi.", "error");
        } finally {
            setLoading(false);
        }
    };

    const toggleLocation = (loc: Location) => {
        const exists = form.locations.find((l) => l.id === loc.id);
        if (exists) {
            setForm({ ...form, locations: form.locations.filter((l) => l.id !== loc.id) });
        } else {
            setForm({ ...form, locations: [...form.locations, { id: loc.id, name: loc.name }] });
        }
    };

    if (fetching) return (
        <div className="flex flex-col items-center justify-center py-20 text-[var(--text-muted)] animate-pulse">
            <Loader2 className="w-8 h-8 animate-spin mb-2" />
            <p className="text-sm font-medium">Memuat data...</p>
        </div>
    );

    return (
        <form onSubmit={handleSubmit} className="space-y-8 pb-10 max-w-5xl mx-auto">
            <div className="flex items-center justify-between sticky top-0 bg-[var(--background)]/80 backdrop-blur-sm z-10 py-4 border-b border-[var(--border)]">
                <div className="flex items-center gap-4">
                    <button type="button" onClick={() => router.push(returnDestination)} className="w-9 h-9 flex items-center justify-center rounded-lg border border-[var(--border)] hover:bg-[var(--secondary)] transition-colors">
                        <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div>
                        <h1 className="text-xl font-bold text-[var(--text-primary)]">{isEdit ? "Edit Karyawan" : "Tambah Karyawan Baru"}</h1>
                        <p className="text-xs text-[var(--text-muted)]">Kelola identitas, jabatan, jam kerja, dan lokasi presensi karyawan.</p>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <button type="button" onClick={() => router.push(returnDestination)} className="btn btn-secondary">Batal</button>
                    <button type="submit" className="btn btn-primary" disabled={loading}>
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                        {isEdit ? "Simpan Perubahan" : "Simpan Karyawan"}
                    </button>
                </div>
            </div>

            <FormDraftBanner
                hasDraft={hasDraft}
                lastSaved={lastSaved}
                onClearDraft={clearDraft}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Left Column (Identity & Job) */}
                <div className="lg:col-span-7 space-y-6">
                    <IdentitySection form={form} setForm={setForm} isEdit={isEdit} />
                    <JobSection
                        form={form}
                        setForm={setForm}
                        masterDivisions={masterDivisions}
                        availableDepartments={availableDepartments}
                        masterPositions={masterPositions}
                        allEmployees={allEmployees}
                        shifts={shifts}
                        initialData={initialData}
                        isEdit={isEdit}
                    />
                </div>

                {/* Right Column (Locations + Read-only Payroll Shortcut on Edit) */}
                <div className="lg:col-span-5 space-y-6">
                    <LocationSection
                        form={form}
                        setForm={setForm}
                        masterLocations={masterLocations}
                        toggleLocation={toggleLocation}
                    />

                    {isEdit && initialData?.employeeId && (
                        <div className="card p-5 space-y-3 bg-[var(--secondary)]/30 border-[var(--border)]">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] flex items-center justify-center shrink-0">
                                    <Wallet className="w-4 h-4" />
                                </div>
                                <div>
                                    <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                                        Pengaturan Gaji & Komponen
                                    </h2>
                                    <p className="text-[11px] text-[var(--text-muted)]">Dikelola terpusat di Master Payroll</p>
                                </div>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                Gaji pokok, tunjangan/potongan tetap, dan aturan penalti kehadiran untuk karyawan ini diatur melalui menu <b>Master Payroll</b> agar terpisah dari data administrasi SDM.
                            </p>
                            <Link
                                href={`/dashboard/master-payroll?tab=employees&employeeId=${encodeURIComponent(initialData.employeeId)}`}
                                className="btn btn-secondary btn-sm w-full justify-between"
                            >
                                <span>Atur Gaji di Master Payroll</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                        </div>
                    )}
                </div>
            </div>

            <PrivateDataSection form={form} setForm={setForm} />

            <AvatarSection
                employeeName={form.name}
                currentUrl={initialData?.avatarUrl ?? null}
                pendingDataUrl={avatarPending}
                cleared={avatarCleared}
                disabled={loading}
                onSelect={(dataUrl) => { setAvatarPending(dataUrl); setAvatarCleared(false); }}
                onClearRequest={() => { setAvatarCleared(true); setAvatarPending(null); }}
                onCancelPending={() => { setAvatarPending(null); setAvatarCleared(false); }}
            />

            {isEdit && initialData?.id && (
                <EmployeeDocumentManager employeeDatabaseId={initialData.id} employeeIsActive={Boolean(initialData.isActive)} />
            )}
        </form>
    );
}
