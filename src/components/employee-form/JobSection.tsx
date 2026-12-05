import { Briefcase, Building, Calendar, Clock, Layers, UserCog } from "lucide-react";
import { Division, Department, Position, WorkShift, FormState } from "./types";
import { Employee } from "@/types";

interface Props {
    form: FormState;
    setForm: React.Dispatch<React.SetStateAction<FormState>>;
    masterDivisions: Division[];
    availableDepartments: Department[];
    masterPositions: Position[];
    allEmployees: { employeeId: string; name: string }[];
    shifts: WorkShift[];
    initialData?: Partial<Employee>;
    isEdit?: boolean;
}

export function JobSection({
    form, setForm, masterDivisions, availableDepartments,
    masterPositions, allEmployees, shifts, initialData, isEdit = false
}: Props) {
    const usedLeave = initialData?.leaveBalance?.usedLeave ?? initialData?.usedLeave ?? 0;
    const pendingAnnualDays = initialData?.leaveBalance?.pendingAnnualDays ?? 0;
    const nonAnnualApprovedDays = initialData?.leaveBalance?.nonAnnualApprovedDays ?? 0;
    const normalizedTotalLeave = Number.isFinite(form.totalLeave) ? Math.max(0, Math.floor(form.totalLeave)) : 0;
    const previewRemaining = Math.max(0, normalizedTotalLeave - usedLeave);
    const previewAvailable = Math.max(0, previewRemaining - pendingAnnualDays);
    return (
        <div className="card p-6 space-y-5">
            <div className="flex items-center gap-2 pb-2 border-b border-[var(--border)]">
                <Briefcase className="w-4 h-4 text-[var(--primary)]" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">Data Pekerjaan</h2>
            </div>

            <div className="grid grid-cols-1 gap-4">
                <div className="form-group !mb-0">
                    <label className="form-label"><span className="flex items-center gap-1"><Layers className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Divisi</span></label>
                    <select className="form-select" value={form.divisionId} onChange={(e) => setForm({ ...form, divisionId: e.target.value, departmentId: "" })} required>
                        <option value="">Pilih Divisi</option>
                        {masterDivisions.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                </div>
                <div className="form-group !mb-0">
                    <label className="form-label"><span className="flex items-center gap-1"><Building className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Departemen</span></label>
                    <select className="form-select" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} required disabled={!form.divisionId}>
                        <option value="">Pilih Departemen</option>
                        {availableDepartments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
                <div className="form-group !mb-0">
                    <label className="form-label">Jabatan</label>
                    <select className="form-select" value={form.positionId} onChange={(e) => setForm({ ...form, positionId: e.target.value })} required>
                        <option value="">Pilih Jabatan</option>
                        {masterPositions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                </div>
                <div className="form-group !mb-0">
                    <label className="form-label">Status Karyawan</label>
                    <select className="form-select" value={form.employmentType} onChange={(event) => setForm({ ...form, employmentType: event.target.value as FormState["employmentType"] })} required>
                        <option value="PERMANENT">Tetap</option>
                        <option value="CONTRACT">Kontrak</option>
                        <option value="PROBATION">Probation</option>
                        <option value="INTERN">Magang</option>
                    </select>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="form-group !mb-0 sm:col-span-2">
                    <label className="form-label"><span className="flex items-center gap-1"><UserCog className="w-3.5 h-3.5 text-[var(--text-muted)]" /> Atasan Langsung</span></label>
                    <select className="form-select" value={form.managerId} onChange={(e) => setForm({ ...form, managerId: e.target.value })}>
                        <option value="">Tidak Ada (Persetujuan Cuti ke HR)</option>
                        {allEmployees
                            .filter(e => e.employeeId !== (initialData?.employeeId || ""))
                            .map(e => <option key={e.employeeId} value={e.employeeId}>{e.name} ({e.employeeId})</option>)
                        }
                    </select>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                        Jika diisi, persetujuan cuti yang masih menunggu maupun pengajuan baru otomatis diarahkan ke atasan ini, sementara HR hanya melihat dan menandai diketahui. Jika kosong, persetujuan ditangani langsung oleh HR.
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
                <div className="form-group !mb-0">
                    <label className="form-label"><span className="flex items-center gap-1"><Clock className="w-3 h-3 text-[var(--text-muted)]" /> Shift Kerja (dasar)</span></label>
                    <select className="form-select" value={form.shiftId} onChange={(e) => setForm({ ...form, shiftId: e.target.value })} required>
                        <option value="">Pilih Shift</option>
                        {shifts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">Shift dasar bila tanpa jadwal roster. Perubahan bertanggal (rotasi/cuti panjang) diatur di <a className="underline" href="/dashboard/shifts/roster">Roster Shift</a>.</p>
                </div>
                <div className="form-group !mb-0">
                    <label className="form-label"><span className="flex items-center gap-1"><Calendar className="w-3 h-3 text-[var(--text-muted)]" /> Tanggal Bergabung</span></label>
                    <input type="date" className="form-input" value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value, employmentStartDate: form.employmentStartDate || e.target.value })} required />
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="form-group !mb-0">
                    <label className="form-label">Tanggal Mulai Kerja</label>
                    <input type="date" className="form-input" value={form.employmentStartDate} onChange={(event) => setForm({ ...form, employmentStartDate: event.target.value })} />
                </div>
                <div className="form-group !mb-0">
                    <label className="form-label">Tanggal Selesai Kerja</label>
                    <input type="date" className="form-input" value={form.employmentEndDate} onChange={(event) => setForm({ ...form, employmentEndDate: event.target.value })} min={form.employmentStartDate || undefined} />
                </div>
                <div className="form-group !mb-0">
                    <label className="form-label">Selesai Probation/Magang</label>
                    <input type="date" className="form-input" value={form.probationEndDate} onChange={(event) => setForm({ ...form, probationEndDate: event.target.value })} min={form.employmentStartDate || undefined} />
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div className="form-group !mb-0 space-y-2">
                    <label htmlFor="employee-total-leave" className="form-label">
                        Jatah Cuti Tahunan (Kuota/Tahun)
                    </label>
                    <input
                        id="employee-total-leave"
                        type="number"
                        min={0}
                        step={1}
                        className="form-input"
                        value={form.totalLeave}
                        onChange={(e) => {
                            const parsed = Number(e.target.value);
                            setForm({ ...form, totalLeave: Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0 });
                        }}
                    />
                    <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                        Kuota awal cuti tahunan, bukan sisa cuti. Saldo terpakai diperbarui otomatis dari pengajuan Cuti Tahunan yang disetujui.
                    </p>
                    {isEdit && initialData && (
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--secondary)]/60 p-3 space-y-2">
                            <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                                Ringkasan Saldo Cuti Tahunan
                            </p>
                            <div className="grid grid-cols-3 gap-2 text-center">
                                <div className="rounded-lg bg-[var(--card)] border border-[var(--border)] px-2 py-1.5">
                                    <p className="text-sm font-bold text-[var(--primary)]">{normalizedTotalLeave}</p>
                                    <p className="text-[10px] text-[var(--text-muted)]">Kuota</p>
                                </div>
                                <div className="rounded-lg bg-[var(--card)] border border-[var(--border)] px-2 py-1.5">
                                    <p className="text-sm font-bold text-[var(--warning)]">{usedLeave}</p>
                                    <p className="text-[10px] text-[var(--text-muted)]">
                                        Terpakai{pendingAnnualDays > 0 ? ` (+${pendingAnnualDays})` : ""}
                                    </p>
                                </div>
                                <div className="rounded-lg bg-[var(--card)] border border-[var(--border)] px-2 py-1.5">
                                    <p className={`text-sm font-bold ${previewAvailable > 0 ? "text-[var(--success)]" : "text-[var(--destructive-text)]"}`}>
                                        {previewAvailable}
                                    </p>
                                    <p className="text-[10px] text-[var(--text-muted)]">Sisa Tersedia</p>
                                </div>
                            </div>
                            {nonAnnualApprovedDays > 0 && (
                                <p className="text-[11px] text-[var(--text-muted)]">
                                    Izin sakit/pribadi/cuti khusus disetujui tahun ini: {nonAnnualApprovedDays} hari (tidak memotong kuota tahunan).
                                </p>
                            )}
                        </div>
                    )}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] p-3 text-xs text-[var(--text-secondary)]">
                    Status aktif atau nonaktif dikelola dari halaman Manajemen Karyawan agar alasan dan riwayatnya tercatat.
                </div>
            </div>
        </div>
    );
}
