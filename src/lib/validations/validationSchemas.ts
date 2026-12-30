import { z } from "zod";
import { CALENDAR_MAX_YEAR, CALENDAR_MIN_YEAR } from "@/lib/calendar/types";
import { isValidCalendarDate } from "@/lib/timezone";
import { validateLeaveDateRange } from "@/lib/services/leaveDateRange";

/* ───────────────────── Auth ───────────────────── */

export const loginSchema = z.object({
    employeeId: z.string().trim().min(1, "ID Karyawan harus diisi").max(100, "ID Karyawan maksimal 100 karakter"),
    password: z.string().min(1, "Password harus diisi").max(200, "Password maksimal 200 karakter"),
});

export const changePasswordSchema = z.object({
    currentPassword: z.string().min(1, "Password saat ini harus diisi").max(200, "Password saat ini maksimal 200 karakter"),
    newPassword: z
        .string()
        .min(8, "Password baru minimal 8 karakter")
        .max(200, "Password baru maksimal 200 karakter")
        .regex(/[A-Z]/, "Password harus mengandung minimal 1 huruf besar")
        .regex(/[0-9]/, "Password harus mengandung minimal 1 angka")
        .regex(/[^A-Za-z0-9]/, "Password harus mengandung minimal 1 simbol"),
});

export const sendPasswordSchema = z.object({
    employeeId: z.string().min(1, "Employee ID harus diisi"),
});

/* ───────────────────── Passkey / WebAuthn ───────────────────── */
// Respons WebAuthn adalah JSON opaque dari browser; validasi secukupnya di
// tepi (bentuk + batas ukuran), verifikasi kriptografi milik service.

const webauthnResponseShape = z.object({
    id: z.string().min(1).max(500),
    rawId: z.string().min(1).max(1000),
    type: z.literal("public-key"),
    authenticatorAttachment: z.string().max(50).nullable().optional(),
    response: z.object({}).passthrough(),
});

export const passkeyRegisterVerifySchema = z.object({
    response: webauthnResponseShape,
    label: z.string().trim().max(100).nullable().optional(),
});

export const passkeyAuthOptionsSchema = z.object({
    username: z.string().trim().max(100).nullable().optional(),
});

export const passkeyAuthVerifySchema = z.object({
    username: z.string().trim().max(100).nullable().optional(),
    response: webauthnResponseShape,
});

const AVATAR_HTTPS_MAX_LENGTH = 1000;
const AVATAR_DATA_URL_MAX_LENGTH = 2_800_000;
const AVATAR_DATA_PREFIXES = ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,"] as const;
const AVATAR_HTTPS_PATTERN = /^https:\/\/[^\s"'<>\\]+$/u;
const AVATAR_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Avatar hanya boleh URL https:// (maks 1000 karakter) atau gambar base64
 * jpeg/png/webp (maks ~2,8 juta karakter ≈ 2MB). Menolak javascript:,
 * data:text/html, dan svg agar tidak bisa disuntik via <img src>.
 */
function isAllowedAvatarUrl(value: string): boolean {
    if (value.startsWith("https://")) {
        return value.length <= AVATAR_HTTPS_MAX_LENGTH && AVATAR_HTTPS_PATTERN.test(value);
    }
    const prefix = AVATAR_DATA_PREFIXES.find((candidate) => value.startsWith(candidate));
    if (prefix === undefined) return false;
    const payload = value.slice(prefix.length);
    if (payload.length === 0 || payload.length % 4 !== 0) return false;
    return AVATAR_BASE64_PATTERN.test(payload);
}

export const avatarUrlSchema = z
    .string()
    .max(AVATAR_DATA_URL_MAX_LENGTH, "URL avatar terlalu panjang.")
    .refine(isAllowedAvatarUrl, "URL avatar tidak valid. Gunakan URL https:// atau gambar jpeg/png/webp.");

/**
 * Upload avatar oleh HR (WIG001): hanya file gambar (data-URL) atau null untuk hapus.
 * URL https:// eksternal tidak diterima — foto karyawan wajib berkas PAS foto.
 */
export const hrAvatarUploadSchema = z.object({
    avatarUrl: avatarUrlSchema
        .refine((v) => v.startsWith("data:"), "HR wajib mengunggah file gambar (JPG/PNG/WebP).")
        .nullable(),
});

/* ───────────────────── Attendance ───────────────────── */

const locationSchema = z.object({
    lat: z.number({ message: "Latitude harus berupa angka" }).min(-90).max(90),
    lng: z.number({ message: "Longitude harus berupa angka" }).min(-180).max(180),
    accuracyMeters: z.number().positive().max(10_000).nullable().optional(),
    acquiredAt: z.string().datetime({ offset: true }).nullable().optional(),
});

/** Max photo size ~2MB base64 (prevents DB bloat / DoS). */
const MAX_PHOTO_LENGTH = 2_800_000; // ~2MB file → ~2.7MB base64

export const attendanceSchema = z.object({
    action: z.enum(["CLOCK_IN", "CLOCK_OUT"]),
    shiftDate: z.string().refine(isValidCalendarDate, "Tanggal shift harus berformat YYYY-MM-DD yang valid"),
    /** Optional karena employees dengan bypassLocation=true tidak kirim lokasi. Validasi conditional di route handler. */
    location: locationSchema.optional(),
    photo: z.string()
        .min(1, "Foto presensi wajib disertakan sebagai bukti kehadiran")
        .max(MAX_PHOTO_LENGTH, "Ukuran foto terlalu besar (maks 2MB)"),
    offDayReason: z.string().trim().min(3, "Alasan presensi hari libur minimal 3 karakter").max(500, "Alasan presensi hari libur maksimal 500 karakter").optional(),
});

/* ───────────────────── Employee ───────────────────── */

const optionalNullableText = (max = 1000) => z.preprocess(
    (value) => value === "" ? null : value,
    z.string().trim().max(max).nullable().optional(),
);

const optionalEmployeeDate = z.preprocess(
    (value) => value === "" ? null : value,
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal harus berformat YYYY-MM-DD").nullable().optional(),
);

const employeeExtendedFields = {
    academicTitle: optionalNullableText(100),
    preferredName: optionalNullableText(100),
    alternatePhone: optionalNullableText(50),
    employmentType: z.enum(["PERMANENT", "CONTRACT", "PROBATION", "INTERN"]).optional().default("PERMANENT"),
    employmentStartDate: optionalEmployeeDate,
    employmentEndDate: optionalEmployeeDate,
    probationEndDate: optionalEmployeeDate,
    birthPlace: optionalNullableText(191),
    birthDate: optionalEmployeeDate,
    maritalStatus: optionalNullableText(50),
    bloodType: optionalNullableText(5),
    religion: optionalNullableText(50),
    lastEducation: optionalNullableText(100),
    notes: optionalNullableText(5000),
    nationalId: optionalNullableText(50),
    familyCardNumber: optionalNullableText(50),
    bpjsEmploymentNumber: optionalNullableText(50),
    bpjsHealthNumber: optionalNullableText(50),
    idCardAddress: optionalNullableText(5000),
    domicileAddress: optionalNullableText(5000),
    emergencyContactName: optionalNullableText(191),
    emergencyContactRelationship: optionalNullableText(100),
    emergencyContactPhone: optionalNullableText(50),
    bankName: optionalNullableText(100),
    bankAccountNumber: optionalNullableText(100),
    bankAccountHolderName: optionalNullableText(191),
    ptkpStatus: z.preprocess(
        (value) => value === "" ? null : value,
        z.enum(["TK", "K/0", "K/1", "K/2", "K/3", "TK/1", "TK/2", "TK/3"], { message: "Status PTKP tidak valid" }).nullable().optional(),
    ),
    ptkpEffectiveDate: optionalEmployeeDate,
};

function validateEmployeeDates(data: { employmentStartDate?: string | null; employmentEndDate?: string | null; birthDate?: string | null }, context: z.RefinementCtx) {
    if (data.employmentStartDate && data.employmentEndDate && data.employmentEndDate < data.employmentStartDate) {
        context.addIssue({ code: "custom", path: ["employmentEndDate"], message: "Tanggal selesai kerja tidak boleh sebelum tanggal mulai" });
    }
    if (data.birthDate && data.birthDate > new Date().toISOString().slice(0, 10)) {
        context.addIssue({ code: "custom", path: ["birthDate"], message: "Tanggal lahir tidak boleh berada di masa depan" });
    }
}

export const employeeCreateSchema = z.object({
    employeeId: z.string().min(1, "ID Karyawan harus diisi"),
    name: z.string().min(1, "Nama harus diisi"),
    email: z.string().email("Format email tidak valid"),
    phone: z.string().min(1, "Nomor telepon harus diisi"),
    departmentId: z.string().min(1, "Department ID harus diisi"),
    divisionId: z.string().nullable().optional(),
    positionId: z.string().min(1, "Position ID harus diisi"),
    gender: z.enum(["Laki-Laki", "Perempuan"]).default("Laki-Laki"),
    managerId: z.string().nullable().optional(),
    joinDate: z.string().min(1, "Tanggal bergabung harus diisi"),
    totalLeave: z.number().optional().default(12),
    usedLeave: z.number().optional().default(0),
    shiftId: z.string().nullable().optional(),
    bypassLocation: z.boolean().optional().default(false),
    locations: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
    basicSalary: z.number().optional().default(0),
    payrollComponents: z.array(z.object({
        componentId: z.string().min(1, "Component ID wajib diisi"),
        amount: z.number().min(0, "Amount tidak boleh negatif"),
    })).optional().default([]),
    // Foto profil dikelola hanya via PUT /api/employees/[id]/avatar (WIG001).
    ...employeeExtendedFields,
    employmentType: z.enum(["PERMANENT", "CONTRACT", "PROBATION", "INTERN"]).optional().default("PERMANENT"),
}).superRefine(validateEmployeeDates);

export const employeeUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    // Identitas dasar
    name: z.string().min(1).optional(),
    email: z.string().email("Format email tidak valid").optional(),
    phone: z.string().min(1).optional(),
    departmentId: z.string().min(1).optional(),
    divisionId: z.string().nullable().optional(),
    positionId: z.string().min(1).optional(),
    gender: z.enum(["Laki-Laki", "Perempuan"]).optional(),
    managerId: z.string().nullable().optional(),
    // Kepegawaian
    joinDate: z.string().optional(),
    totalLeave: z.number().min(0).optional(),
    usedLeave: z.number().min(0).optional(),
    bypassLocation: z.boolean().optional(),
    // Penugasan
    shiftId: z.string().nullable().optional(),
    locations: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
    // Payroll
    basicSalary: z.number().min(0).optional(),
    payrollComponents: z.array(z.object({
        componentId: z.string().min(1),
        amount: z.number().min(0),
    })).optional(),
    // Foto profil dikelola hanya via PUT /api/employees/[id]/avatar (WIG001).
    ...employeeExtendedFields,
    employmentType: z.enum(["PERMANENT", "CONTRACT", "PROBATION", "INTERN"]).optional(),
    // ⛔ DILARANG via schema ini: role akun, password, faceDescriptor, employeeId
}).superRefine(validateEmployeeDates);
// Tipe untuk route handler agar tidak perlu cast 'as any'
export type EmployeeUpdatePayload = z.infer<typeof employeeUpdateSchema>;
export type EmployeeCreatePayload = z.infer<typeof employeeCreateSchema>;

export const employeeStatusChangeSchema = z.object({
    isActive: z.boolean(),
    reason: z.string()
        .trim()
        .min(5, "Alasan perubahan status minimal 5 karakter")
        .max(1000, "Alasan perubahan status maksimal 1000 karakter"),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal efektif harus berformat YYYY-MM-DD"),
    reassignManagerId: z.string().min(1).nullable().optional(),
});

/* ───────────────────── Leave ───────────────────── */

const leaveStartDateSchema = z.string()
    .min(1, "Tanggal mulai harus diisi")
    .refine(
        isValidCalendarDate,
        "Tanggal mulai harus berformat YYYY-MM-DD yang valid",
    );
const leaveEndDateSchema = z.string()
    .min(1, "Tanggal selesai harus diisi")
    .refine(
        isValidCalendarDate,
        "Tanggal selesai harus berformat YYYY-MM-DD yang valid",
    );

const leaveDiscreteDateSchema = z.string()
    .min(1, "Tanggal cuti harus diisi")
    .refine(
        isValidCalendarDate,
        "Tanggal cuti harus berformat YYYY-MM-DD yang valid",
    );

export const leaveRequestSchema = z.object({
    type: z.enum(["annual", "sick", "personal", "maternity", "paternity"], {
        message: "Tipe cuti tidak valid",
    }),
    startDate: leaveStartDateSchema.optional(),
    endDate: leaveEndDateSchema.optional(),
    dates: z.array(leaveDiscreteDateSchema)
        .min(1, "Pilih minimal 1 tanggal cuti")
        .max(30, "Maksimal 30 tanggal cuti dalam satu pengajuan")
        .optional(),
    anchorDate: z.string()
        .refine(isValidCalendarDate, "Tanggal patokan harus berformat YYYY-MM-DD yang valid")
        .optional(),
    reason: z.string().trim().min(1, "Alasan harus diisi"),
    attachment: z.string().nullable().optional(),
}).superRefine((data, context) => {
    const hasDates = Array.isArray(data.dates) && data.dates.length > 0;
    if (hasDates) {
        if (data.type === "maternity" || data.type === "paternity") {
            context.addIssue({
                code: "custom",
                path: ["dates"],
                message: "Cuti melahirkan dan cuti ayah harus menggunakan rentang tanggal mulai dan selesai.",
            });
            return;
        }
        const unique = new Set(data.dates);
        if (unique.size !== data.dates!.length) {
            context.addIssue({
                code: "custom",
                path: ["dates"],
                message: "Terdapat tanggal cuti yang duplikat.",
            });
        }
        return;
    }

    if (!data.startDate) {
        context.addIssue({ code: "custom", path: ["startDate"], message: "Tanggal mulai harus diisi" });
    }
    if (!data.endDate) {
        context.addIssue({ code: "custom", path: ["endDate"], message: "Tanggal selesai harus diisi" });
    }
    if (!data.startDate || !data.endDate) return;
    if (!isValidCalendarDate(data.startDate) || !isValidCalendarDate(data.endDate)) return;
    const range = validateLeaveDateRange(data.startDate, data.endDate);
    if (!range.success) {
        context.addIssue({ code: "custom", path: [range.field], message: range.message });
    }
});

export const leaveUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi").optional(),
    ids: z.array(z.string().min(1, "ID harus diisi"))
        .min(1, "Pilih minimal 1 pengajuan cuti")
        .max(200, "Maksimal 200 pengajuan cuti dalam satu aksi massal")
        .optional(),
    action: z.enum(["decide", "acknowledge"]).optional(),
    status: z.enum(["pending", "approved", "rejected"]).optional(),
    startDate: leaveStartDateSchema.optional(),
    endDate: leaveEndDateSchema.optional(),
    reason: z.string().optional(),
    decisionNote: z.string().trim().max(500, "Catatan keputusan maksimal 500 karakter").nullable().optional(),
    attachment: z.string().nullable().optional(),
    // ⛔ employeeId tidak bisa diubah via update
}).superRefine((data, context) => {
    const hasIds = Array.isArray(data.ids) && data.ids.length > 0;
    if (data.action === "acknowledge") {
        if (!hasIds && !data.id) {
            context.addIssue({
                code: "custom",
                path: ["id"],
                message: "Pilih pengajuan cuti yang ingin ditandai diketahui.",
            });
        }
        return;
    }
    if (hasIds) {
        if (data.status !== "approved" && data.status !== "rejected") {
            context.addIssue({
                code: "custom",
                path: ["status"],
                message: "Status persetujuan massal harus berupa approved atau rejected.",
            });
        }
        return;
    }
    if (!data.id) {
        context.addIssue({
            code: "custom",
            path: ["id"],
            message: "ID harus diisi",
        });
    }
    if (!data.startDate || !data.endDate) return;
    const range = validateLeaveDateRange(data.startDate, data.endDate);
    if (!range.success) {
        context.addIssue({ code: "custom", path: [range.field], message: range.message });
    }
});

export const leaveDeleteSchema = z.object({
    id: z.string().trim().min(1, "ID pengajuan cuti harus diisi").max(191, "ID pengajuan cuti tidak valid"),
});

/* ───────────────────── Overtime ───────────────────── */

const OVERTIME_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const overtimeDateSchema = z
    .string()
    .trim()
    .min(1, "Tanggal lembur harus diisi")
    .refine(isValidCalendarDate, "Format tanggal lembur tidak valid (YYYY-MM-DD)");

const overtimeTimeSchema = (label: string) =>
    z
        .string()
        .trim()
        .min(1, `${label} harus diisi`)
        .regex(OVERTIME_TIME_PATTERN, `${label} harus berformat HH:MM (00:00–23:59)`);

export const overtimeCreateSchema = z.object({
    date: overtimeDateSchema,
    startTime: overtimeTimeSchema("Jam mulai"),
    endTime: overtimeTimeSchema("Jam selesai"),
    reason: z.string().trim().min(1, "Alasan lembur harus diisi").max(1000, "Alasan lembur maksimal 1000 karakter"),
    isHoliday: z.boolean().optional().default(false),
});

export const managerOvertimeCreateSchema = z.object({
    employeeIds: z
        .array(z.string().trim().min(1, "ID karyawan tidak valid").max(191))
        .min(1, "Pilih minimal 1 bawahan langsung")
        .max(50, "Maksimal 50 bawahan dalam satu perintah lembur"),
    date: overtimeDateSchema,
    startTime: overtimeTimeSchema("Jam mulai"),
    endTime: overtimeTimeSchema("Jam selesai"),
    reason: z.string().trim().min(1, "Alasan / tugas lembur harus diisi").max(1000, "Alasan lembur maksimal 1000 karakter"),
    isHoliday: z.boolean().optional().default(false),
});

export const overtimeUpdateSchema = z.object({
    id: z.string().trim().min(1, "ID harus diisi").max(191).optional(),
    ids: z
        .array(z.string().trim().min(1, "ID lembur tidak valid").max(191))
        .min(1, "Pilih minimal 1 pengajuan lembur")
        .max(200, "Maksimal 200 pengajuan lembur dalam satu aksi massal")
        .optional(),
    action: z.enum(["decide", "acknowledge"]).optional(),
    status: z.enum(["pending", "approved", "rejected"]).optional(),
    date: overtimeDateSchema.optional(),
    startTime: overtimeTimeSchema("Jam mulai").optional(),
    endTime: overtimeTimeSchema("Jam selesai").optional(),
    reason: z.string().trim().min(1, "Alasan lembur harus diisi").max(1000, "Alasan lembur maksimal 1000 karakter").optional(),
    approvedHours: z.number().min(0.1, "Jam disetujui minimal 0.1 jam").max(12, "Jam disetujui maksimal 12 jam").optional(),
    isHoliday: z.boolean().optional(),
    decisionNote: z.string().trim().max(500, "Catatan keputusan maksimal 500 karakter").nullable().optional(),
}).superRefine((data, context) => {
    const hasIds = Array.isArray(data.ids) && data.ids.length > 0;
    if (data.action === "acknowledge") {
        if (!hasIds && !data.id) {
            context.addIssue({
                code: "custom",
                path: ["id"],
                message: "Pilih data lembur yang ingin ditandai diketahui.",
            });
        }
        return;
    }
    if (hasIds) {
        if (data.status !== "approved" && data.status !== "rejected") {
            context.addIssue({
                code: "custom",
                path: ["status"],
                message: "Status persetujuan massal harus berupa approved atau rejected.",
            });
        }
        return;
    }
    if (!data.id) {
        context.addIssue({
            code: "custom",
            path: ["id"],
            message: "ID pengajuan lembur harus diisi.",
        });
    }
});

export const overtimeDeleteSchema = z.object({
    id: z.string().trim().min(1, "ID pengajuan lembur harus diisi").max(191, "ID pengajuan lembur tidak valid"),
});

export const visitDraftSchema = z.object({
    clientName: z.string().min(1, "Nama klien harus diisi"),
    clientAddress: z.string().min(1, "Alamat klien harus diisi"),
    purpose: z.string().min(1, "Tujuan kunjungan harus diisi"),
    visitLocation: locationSchema,
    visitRadius: z.number().min(50).max(1000).optional().default(300),
    notes: z.string().nullable().optional(),
});

export const visitClockInSchema = z.object({
    id: z.string().min(1, "ID kunjungan harus diisi"),
    location: locationSchema,
    photos: z.array(z.union([
        // Kompatibilitas singkat untuk client/PWA lama; metadata device tidak tersedia.
        z.string().max(MAX_PHOTO_LENGTH, "Ukuran foto terlalu besar (maks 2MB)").transform((dataUrl) => ({
            dataUrl,
            capturedAtDevice: "",
            category: "LAINNYA" as const,
            caption: null,
        })),
        z.object({
            dataUrl: z.string().max(MAX_PHOTO_LENGTH, "Ukuran foto terlalu besar (maks 2MB)"),
            capturedAtDevice: z.string().datetime({ offset: true }),
            category: z.enum(["LOKASI", "AKTIVITAS", "HASIL", "DOKUMEN", "LAINNYA"]),
            caption: z.string().trim().max(200, "Keterangan foto maksimal 200 karakter").nullable().optional(),
        }),
    ])).min(2, "Minimal 2 foto bukti kunjungan").max(5, "Maksimal 5 foto bukti kunjungan"),
});

export const visitClockOutSchema = z.object({
    id: z.string().min(1, "ID kunjungan harus diisi"),
    location: locationSchema,
    photos: z.array(z.union([
        z.string().max(MAX_PHOTO_LENGTH, "Ukuran foto terlalu besar (maks 2MB)").transform((dataUrl) => ({
            dataUrl,
            capturedAtDevice: "",
            category: "LAINNYA" as const,
            caption: null,
        })),
        z.object({
            dataUrl: z.string().max(MAX_PHOTO_LENGTH, "Ukuran foto terlalu besar (maks 2MB)"),
            capturedAtDevice: z.string().datetime({ offset: true }),
            category: z.enum(["LOKASI", "AKTIVITAS", "HASIL", "DOKUMEN", "LAINNYA"]),
            caption: z.string().trim().max(200, "Keterangan foto maksimal 200 karakter").nullable().optional(),
        }),
    ])).min(2, "Minimal 2 foto bukti kunjungan").max(5, "Maksimal 5 foto bukti kunjungan"),
    result: z.string().nullable().optional(),
});

export const visitUpdateDraftSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    clientName: z.string().min(1).optional(),
    clientAddress: z.string().min(1).optional(),
    purpose: z.string().min(1).optional(),
    visitLocation: locationSchema.optional(),
    visitRadius: z.number().min(50).max(1000).optional(),
    notes: z.string().nullable().optional(),
});

export const visitVerifySchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    hrChecked: z.boolean(),
});

/* ───────────────────── News ───────────────────── */

export const newsAudienceSchema = z.enum(["ALL", "SELECTED"]);

const nullableNewsDateSchema = z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? null : val),
    z
        .string()
        .trim()
        .refine(
            (val) => {
                if (!isValidCalendarDate(val)) return false;
                const year = Number(val.slice(0, 4));
                return year >= CALENDAR_MIN_YEAR && year <= CALENDAR_MAX_YEAR;
            },
            `Tanggal agenda harus valid antara tahun ${CALENDAR_MIN_YEAR} dan ${CALENDAR_MAX_YEAR}`,
        )
        .nullable()
        .optional(),
);

export const newsCreateSchema = z.object({
    title: z.string().trim().min(1, "Judul harus diisi"),
    content: z.string().trim().min(1, "Konten harus diisi"),
    category: z.enum(["announcement", "event", "policy", "general"], {
        message: "Kategori tidak valid",
    }),
    isPinned: z.boolean().optional().default(false),
    mediaUrl: z.string().nullable().optional(),
    mediaName: z.string().nullable().optional(),
    audience: newsAudienceSchema.optional().default("ALL"),
    targetEmployeeIds: z.array(z.string().trim().min(1).max(100)).max(1000).nullable().optional(),
    eventStartDate: nullableNewsDateSchema,
    eventEndDate: nullableNewsDateSchema,
}).superRefine((data, ctx) => {
    if (data.audience === "SELECTED" && (!Array.isArray(data.targetEmployeeIds) || data.targetEmployeeIds.length === 0)) {
        ctx.addIssue({
            code: "custom",
            path: ["targetEmployeeIds"],
            message: "Pilih minimal 1 karyawan penerima untuk berita khusus/private.",
        });
    }
    if (data.eventEndDate && !data.eventStartDate) {
        ctx.addIssue({
            code: "custom",
            path: ["eventStartDate"],
            message: "Tanggal mulai agenda wajib diisi jika tanggal selesai diisi.",
        });
    }
    if (data.eventStartDate && data.eventEndDate && data.eventEndDate < data.eventStartDate) {
        ctx.addIssue({
            code: "custom",
            path: ["eventEndDate"],
            message: "Tanggal selesai agenda tidak boleh sebelum tanggal mulai.",
        });
    }
});

export const newsUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    title: z.string().trim().min(1).optional(),
    content: z.string().trim().min(1).optional(),
    category: z.enum(["announcement", "event", "policy", "general"]).optional(),
    isPinned: z.boolean().optional(),
    mediaUrl: z.string().nullable().optional(),
    mediaName: z.string().nullable().optional(),
    audience: newsAudienceSchema.optional(),
    targetEmployeeIds: z.array(z.string().trim().min(1).max(100)).max(1000).nullable().optional(),
    eventStartDate: nullableNewsDateSchema,
    eventEndDate: nullableNewsDateSchema,
    // ⛔ author tidak bisa diubah via update
}).superRefine((data, ctx) => {
    if (data.audience === "SELECTED" && (!Array.isArray(data.targetEmployeeIds) || data.targetEmployeeIds.length === 0)) {
        ctx.addIssue({
            code: "custom",
            path: ["targetEmployeeIds"],
            message: "Pilih minimal 1 karyawan penerima untuk berita khusus/private.",
        });
    }
    if (data.eventStartDate === null && data.eventEndDate) {
        ctx.addIssue({
            code: "custom",
            path: ["eventEndDate"],
            message: "Tanggal selesai agenda harus dikosongkan jika tanggal mulai dihapus.",
        });
    }
    if (data.eventStartDate && data.eventEndDate && data.eventEndDate < data.eventStartDate) {
        ctx.addIssue({
            code: "custom",
            path: ["eventEndDate"],
            message: "Tanggal selesai agenda tidak boleh sebelum tanggal mulai.",
        });
    }
});

/* ───────────────────── Shift ───────────────────── */

const strictShiftTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Waktu harus dalam format HH:mm (00:00-23:59)");
const nonNegativeInteger = z.number().int("Nilai harus berupa bilangan bulat").min(0, "Nilai tidak boleh negatif");

const shiftDaySchema = z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: strictShiftTime,
    endTime: strictShiftTime,
    isOff: z.boolean(),
}).superRefine((day, ctx) => {
    if (!day.isOff && day.startTime === day.endTime) {
        ctx.addIssue({ code: "custom", path: ["endTime"], message: "Jam masuk dan pulang hari kerja tidak boleh sama" });
    }
});

const shiftDaysSchema = z.array(shiftDaySchema)
    .length(7, "Jadwal shift harus mencakup tepat 7 hari")
    .superRefine((days, ctx) => {
        const seen = new Set<number>();
        days.forEach((day, index) => {
            if (seen.has(day.dayOfWeek)) {
                ctx.addIssue({ code: "custom", path: [index, "dayOfWeek"], message: "Hari dalam jadwal shift harus unik" });
            }
            seen.add(day.dayOfWeek);
        });
    });

export const shiftCreateSchema = z.object({
    name: z.string().trim().min(1, "Nama shift harus diisi"),
    isDefault: z.boolean().optional().default(false),
    lateCheckIn: nonNegativeInteger.optional().default(0),
    earlyCheckIn: nonNegativeInteger.optional().default(0),
    lateCheckOut: nonNegativeInteger.optional().default(0),
    earlyCheckOut: nonNegativeInteger.optional().default(0),
    days: shiftDaysSchema,
});

export const shiftUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    name: z.string().trim().min(1).optional(),
    isDefault: z.boolean().optional(),
    lateCheckIn: nonNegativeInteger.optional(),
    earlyCheckIn: nonNegativeInteger.optional(),
    lateCheckOut: nonNegativeInteger.optional(),
    earlyCheckOut: nonNegativeInteger.optional(),
    days: shiftDaysSchema.optional(),
});

/* ───────────────────── Todo ───────────────────── */

export const todoCreateSchema = z.object({
    text: z.string().min(1, "Teks tugas harus diisi"),
});

export const todoUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    text: z.string().min(1).optional(),
    completed: z.boolean().optional(),
    // ⛔ employeeId tidak bisa diubah via update
});

/* ───────────────────── Master Data ───────────────────── */

export const masterCreateSchema = z.object({
    name: z.string().min(1, "Nama harus diisi"),
});

export const masterUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    name: z.string().min(1, "Nama harus diisi"),
});

/* ───────────────────── Payslips ───────────────────── */

export const payslipCreateSchema = z.object({
    employeeId: z.string().min(1, "ID Karyawan wajib diisi"),
    period: z.string().min(1, "Periode wajib diisi"),
    periodStart: z.string().refine(isValidCalendarDate, "Tanggal mulai periode harus berformat YYYY-MM-DD").nullable().optional(),
    periodEnd: z.string().refine(isValidCalendarDate, "Tanggal akhir periode harus berformat YYYY-MM-DD").nullable().optional(),
    workingDays: z.number().int("Jumlah hari kerja harus bilangan bulat").min(0, "Jumlah hari kerja tidak boleh negatif").max(62, "Jumlah hari kerja tidak valid").nullable().optional(),
    basicSalary: z.number().min(0, "Gaji pokok tidak boleh negatif"),
    allowances: z.array(z.object({
        name: z.string(),
        amount: z.number().min(0)
    })).default([]),
    deductions: z.array(z.object({
        name: z.string(),
        amount: z.number().min(0)
    })).default([]),
    overtime: z.number().min(0).default(0),
    netSalary: z.number().min(0, "Gaji bersih tidak boleh negatif").optional(),
    notes: z.string().nullable().optional(),
}).refine((val) => {
    if (val.periodStart && val.periodEnd) {
        return val.periodEnd >= val.periodStart;
    }
    return true;
}, {
    message: "Tanggal akhir periode tidak boleh sebelum tanggal mulai",
    path: ["periodEnd"],
});

/* ───────────────────── Attendance Correction ───────────────────── */

export const attendanceCorrectionCreateSchema = z.object({
    targetDate: z.string().refine(isValidCalendarDate, "Tanggal target harus berformat YYYY-MM-DD yang valid"),
    proposedClockIn: z.string().datetime({ offset: true }).nullable().optional(),
    proposedClockOut: z.string().datetime({ offset: true }).nullable().optional(),
    reason: z.string().trim().min(1, "Alasan harus diisi").max(2000, "Alasan maksimal 2000 karakter"),
    attachmentUrl: z.string().max(1000, "URL lampiran terlalu panjang").nullable().optional()
}).refine((value) => Boolean(value.proposedClockIn || value.proposedClockOut), {
    message: "Minimal salah satu usulan jam masuk atau jam pulang harus diisi",
    path: ["proposedClockIn"],
});

export const attendanceCorrectionUpdateSchema = z.object({
    id: z.string().min(1, "ID harus diisi"),
    status: z.enum(["APPROVED", "REJECTED"]),
});

// ────────────────────────────────────────────────────────────────
// NOTE: PPh 21 and BPJS calculator schemas are defined inline in
// their respective route handlers (src/app/api/pph21/calculate/route.ts
// and src/app/api/bpjs/calculate/route.ts) because they have different
// field names and logic than what a centralized schema would provide.
// ────────────────────────────────────────────────────────────────

/* ───────────────────── Birthday Management ───────────────────── */

export const birthdayPreparationUpdateSchema = z.object({
    employeeId: z.string().min(1, "ID Pegawai wajib diisi"),
    year: z.number().int().min(2000, "Tahun tidak valid"),
    statusId: z.string().nullable().optional(),
    notes: z.string().max(2000, "Catatan maksimal 2000 karakter").nullable().optional(),
});

export const birthdayStatusCreateSchema = z.object({
    name: z.string().min(1, "Nama status wajib diisi").max(100, "Nama status maksimal 100 karakter"),
    color: z.string().min(1).max(50).default("#800020"),
    order: z.number().int().min(0).default(0),
});

export const birthdayStatusUpdateSchema = z.object({
    name: z.string().min(1, "Nama status wajib diisi").max(100).optional(),
    color: z.string().min(1).max(50).optional(),
    order: z.number().int().min(0).optional(),
    isActive: z.boolean().optional(),
});

export const birthdayReminderSettingSchema = z.object({
    isEmailEnabled: z.boolean(),
    recipientEmails: z.string().default(""),
    reminderDays: z.string().default("30,14,7"),
});

export const birthdayTestEmailSchema = z.object({
    recipients: z.string().optional(),
});

/* ───────────────────── Green Meeting ───────────────────── */

export const greenMeetingConfigSchema = z.object({
    defaultRoom: z.string().trim().min(1, "Ruangan default wajib diisi").max(100),
    defaultTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Format jam tidak valid (HH:mm)"),
    maxDeadlineExtensions: z.number().int().min(1).max(10),
    offDaysWeekly: z.string().max(50).default("0,6"),
});

/** PATCH parsial: semua field opsional, minimal 1 field. */
export const greenMeetingConfigUpdateSchema = greenMeetingConfigSchema.partial().refine(
    (data) => Object.keys(data).length > 0,
    { message: "Tidak ada field yang diubah.", path: [] }
);

export const greenMeetingUnitUpdateSchema = z.object({
    isActiveInMeeting: z.boolean().optional(),
    isDefaultRequired: z.boolean().optional(),
});

export const greenMeetingHolidaySchema = z.object({
    date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD")
        .refine((value) => isValidCalendarDate(value), "Tanggal tidak valid."),
    description: z.string().trim().min(2, "Keterangan libur minimal 2 karakter").max(200),
    isRecurring: z.boolean().optional(),
});

export const greenMeetingSessionUpdateSchema = z.object({
    room: z.string().trim().min(1).max(100).optional(),
    startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
    endTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).nullable().optional(),
    notaryName: z.string().trim().max(100).nullable().optional(),
    generalNotes: z.string().max(5000).nullable().optional(),
    isCancelled: z.boolean().optional(),
    cancelReason: z.string().max(1000).nullable().optional(),
});

export const greenMeetingAttendanceUpdateSchema = z.object({
    status: z.enum(["HADIR", "ALPA"]),
});

/** Izin dept-only. Divisi didukung untuk notulen (NoteTarget), bukan untuk izin sesi. */
export const greenMeetingDeptIzinSchema = z
    .object({
        sessionId: z.string().trim().min(1, "Session ID wajib diisi"),
        departmentId: z.string().trim().min(1, "Departemen wajib dipilih"),
        reason: z.string().trim().min(3, "Alasan izin wajib diisi minimal 3 karakter.").max(1000),
    })
    .strict();

export const greenMeetingDeptIzinDeleteSchema = z.object({
    id: z.string().trim().min(1, "Parameter id wajib diisi"),
});

export const greenMeetingTargetItemSchema = z.object({
    targetType: z.enum(["DEPARTMENT", "DIVISION", "EMPLOYEE"]),
    departmentId: z.string().nullable().optional(),
    divisionId: z.string().nullable().optional(),
    employeeId: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
});

const greenMeetingNoteBaseSchema = z.object({
    type: z.enum(["INFORMASI", "TUGAS", "JUST_INFO"]),
    content: z.string().trim().min(3, "Catatan minimal 3 karakter").max(5000),
    originType: z.enum(["DIREKSI", "DEPARTMENT", "DIVISION", "EMPLOYEE", "LAINNYA"]).default("DIREKSI"),
    originName: z.string().trim().min(1).max(150).default("Direksi"),
    isAllTarget: z.boolean().default(true),
    targets: z.array(greenMeetingTargetItemSchema).optional(),
    targetDepartmentIds: z.array(z.string()).optional(),
    initialDeadlineDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD")
        .refine((value) => isValidCalendarDate(value), "Tanggal tidak valid.")
        .optional(),
});

export const greenMeetingNoteCreateSchema = greenMeetingNoteBaseSchema.superRefine((data, ctx) => {
    if (data.type === "INFORMASI") {
        ctx.addIssue({ code: "custom", path: ["type"], message: "Arsip Informasi bersifat read-only." });
    }
    if (data.type === "TUGAS" && !data.initialDeadlineDate) {
        ctx.addIssue({ code: "custom", path: ["initialDeadlineDate"], message: "Catatan baru hanya bertipe Tugas dengan Tenggat waktu awal (Deadline 1). Arsip Informasi bersifat read-only." });
    }
    if (data.type === "JUST_INFO" && data.initialDeadlineDate) {
        ctx.addIssue({ code: "custom", path: ["initialDeadlineDate"], message: "Just Information tidak memakai tenggat waktu." });
    }
});

/** PATCH parsial: semua field opsional kecuali changeReason (Zod v4: partial dari base tanpa refine). */
export const greenMeetingNoteUpdateSchema = greenMeetingNoteBaseSchema.partial().extend({
    changeReason: z.string().trim().min(5, "Alasan perubahan minimal 5 karakter").max(1000),
});

export const greenMeetingTaskStatusUpdateSchema = z.object({
    taskStatus: z.enum(["BELUM_DIMULAI", "SEDANG_BERJALAN", "SELESAI", "DIBATALKAN"]),
});

export const greenMeetingExtendDeadlineSchema = z.object({
    newDeadlineDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD")
        .refine((value) => isValidCalendarDate(value), "Tanggal tidak valid."),
    reason: z.string().trim().min(5, "Alasan perpanjangan minimal 5 karakter").max(1000),
});

/* ───────────────────── Appointment Meeting ───────────────────── */

const appointmentDateSchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Gunakan format tanggal YYYY-MM-DD.")
    .refine((value) => isValidCalendarDate(value), "Tanggal tidak valid. Periksa kembali tanggal (YYYY-MM-DD).");

const appointmentTimeSchema = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Gunakan format jam HH:mm (00:00–23:59).");

const appointmentParticipantSchema = z.object({
    employeeId: z.string().trim().min(1).max(100).optional(),
    guestName: z.string().trim().min(1).max(200).optional(),
});

export const appointmentCreateSchema = z
    .object({
        title: z.string().trim().min(1, "Topik meeting wajib diisi.").max(200, "Topik meeting maksimal 200 karakter."),
        agenda: z.string().trim().max(2000).nullable().optional(),
        roomId: z.string().trim().min(1, "Ruangan wajib dipilih."),
        date: appointmentDateSchema,
        startTime: appointmentTimeSchema.optional(),
        endTime: appointmentTimeSchema.optional(),
        isFullDay: z.boolean().optional(),
        participants: z.array(appointmentParticipantSchema).max(1000).default([]),
        notulisEmployeeId: z.string().trim().min(1, "PIC notulensi wajib dipilih.").max(100, "PIC notulensi maksimal 100 karakter."),
        leaderEmployeeId: z.string().trim().min(1, "Pimpinan rapat wajib dipilih.").max(100, "Pimpinan rapat maksimal 100 karakter."),
        reminderOffsets: z.array(z.number().int().min(15)).min(1).max(5).nullable().optional(),
        force: z.boolean().optional(),
    })
    .superRefine((v, ctx) => {
        if (!v.isFullDay && (!v.startTime || !v.endTime)) {
            ctx.addIssue({ code: "custom", path: ["startTime"], message: "Jam mulai dan selesai wajib diisi." });
        }
        if (v.startTime && v.endTime && v.endTime <= v.startTime) {
            ctx.addIssue({ code: "custom", path: ["endTime"], message: "Jam selesai harus setelah jam mulai." });
        }
    });

export const appointmentRescheduleSchema = z
    .object({
        title: z.string().trim().min(1, "Topik meeting wajib diisi.").max(200, "Topik maksimal 200 karakter.").optional(),
        agenda: z.string().trim().max(2000, "Agenda maksimal 2000 karakter.").nullable().optional(),
        roomId: z.string().trim().min(1, "Ruangan wajib dipilih."),
        date: appointmentDateSchema,
        startTime: appointmentTimeSchema.optional(),
        endTime: appointmentTimeSchema.optional(),
        isFullDay: z.boolean().optional(),
        participants: z.array(appointmentParticipantSchema).max(1000).optional(),
        notulisEmployeeId: z.string().trim().min(1, "PIC notulensi wajib dipilih.").max(100).optional(),
        leaderEmployeeId: z.string().trim().min(1, "Pimpinan rapat wajib dipilih.").max(100).optional(),
        changeReason: z
            .string()
            .trim()
            .max(1000, "Alasan perubahan maksimal 1000 karakter.")
            .refine((val) => val.length === 0 || val.length >= 5, "Alasan perubahan minimal 5 karakter.")
            .optional(),
        force: z.boolean().optional(),
    })
    .superRefine((v, ctx) => {
        if (!v.isFullDay && (!v.startTime || !v.endTime)) {
            ctx.addIssue({ code: "custom", path: ["startTime"], message: "Jam mulai dan jam selesai wajib diisi." });
        }
        if (v.startTime && v.endTime && v.endTime <= v.startTime) {
            ctx.addIssue({ code: "custom", path: ["endTime"], message: "Jam selesai harus setelah jam mulai." });
        }
    });

export const appointmentCancelSchema = z.object({
    reason: z.string().trim().min(5, "Alasan pembatalan minimal 5 karakter.").max(1000, "Alasan pembatalan maksimal 1000 karakter."),
});

export const appointmentInviteResponseSchema = z
    .object({
        action: z.enum(["ACCEPT", "DECLINE"]),
        note: z.string().trim().max(500).nullable().optional(),
    })
    .superRefine((v, ctx) => {
        if (v.action === "DECLINE" && (!v.note || v.note.trim().length < 5)) {
            ctx.addIssue({ code: "custom", path: ["note"], message: "Alasan penolakan minimal 5 karakter." });
        }
    });

export const appointmentAttendanceSchema = z.object({
    marks: z
        .array(
            z.object({
                participantId: z.string().trim().min(1),
                attendance: z.enum(["HADIR", "TIDAK_HADIR"]),
            })
        )
        .min(1)
        .max(100),
});

export const meetingRoomCreateSchema = z.object({
    name: z.string().trim().min(1, "Nama ruangan wajib diisi.").max(200, "Nama ruangan maksimal 200 karakter."),
    capacity: z.number().int().min(1).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    facilities: z.string().trim().max(2000).nullable().optional(),
});

export const meetingRoomUpdateSchema = z.object({
    id: z.string().trim().min(1, "Parameter id wajib diisi"),
    name: z.string().trim().min(1).max(200).optional(),
    capacity: z.number().int().min(1).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    facilities: z.string().trim().max(2000).nullable().optional(),
    isActive: z.boolean().optional(),
});

export const reminderOffsetsSetSchema = z.object({
    offsets: z.array(z.number().int().min(15)).min(1).max(5),
});

export const unavailabilityCreateSchema = z
    .object({
        startDate: appointmentDateSchema,
        endDate: appointmentDateSchema,
        reason: z.string().trim().max(500).nullable().optional(),
    })
    .superRefine((v, ctx) => {
        if (v.endDate < v.startDate) {
            ctx.addIssue({ code: "custom", path: ["endDate"], message: "Tanggal selesai harus setelah tanggal mulai." });
        }
    });

/* ───────────────────── Task Hasil Meeting ───────────────────── */

export const meetingTaskCreateSchema = z.object({
    title: z.string().trim().min(1, "Judul task wajib diisi.").max(200, "Judul task maksimal 200 karakter."),
    detail: z.string().trim().max(5000).nullable().optional(),
    assignerEmployeeId: z.string().trim().min(1, "Pemberi task wajib dipilih.").max(100).nullable().optional(),
    assigneeEmployeeIds: z
        .array(z.string().trim().min(1).max(100))
        .min(1, "Pilih minimal satu penerima task.")
        .max(20, "Penerima task maksimal 20 orang."),
    dueDate: appointmentDateSchema,
    dueTime: appointmentTimeSchema,
});

/* Task Operasional (submodul Tambah Task): pemberi otomatis dari sesi login,
 * jadi skema tidak menerima assignerEmployeeId. */
export const operationalTaskCreateSchema = z.object({
    title: z.string().trim().min(1, "Judul task wajib diisi.").max(200, "Judul task maksimal 200 karakter."),
    detail: z.string().trim().max(5000).nullable().optional(),
    assigneeEmployeeIds: z
        .array(z.string().trim().min(1).max(100))
        .min(1, "Pilih minimal satu penerima task.")
        .max(20, "Penerima task maksimal 20 orang."),
    dueDate: appointmentDateSchema,
    dueTime: appointmentTimeSchema,
});

export const operationalTaskRespondSchema = z
    .object({
        decision: z.enum(["TERIMA", "TOLAK"]),
        reason: z.string().trim().max(1000).nullable().optional(),
    })
    .superRefine((v, ctx) => {
        if (v.decision === "TOLAK" && (!v.reason || v.reason.trim().length < 5)) {
            ctx.addIssue({ code: "custom", path: ["reason"], message: "Alasan penolakan minimal 5 karakter." });
        }
    });

export const meetingTaskExtendSchema = z.object({
    proposedDate: appointmentDateSchema,
    reason: z.string().trim().min(5, "Alasan perpanjangan minimal 5 karakter.").max(1000),
});

export const meetingTaskCancelSchema = z.object({
    reason: z.string().trim().min(5, "Alasan pembatalan minimal 5 karakter.").max(1000),
});

export const meetingTaskEditSchema = z
    .object({
        title: z.string().trim().min(1, "Judul task wajib diisi.").max(200, "Judul task maksimal 200 karakter.").optional(),
        detail: z.string().trim().max(5000).nullable().optional(),
        dueDate: appointmentDateSchema.optional(),
        addAssigneeIds: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
        removeAssigneeIds: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    })
    .refine((v) => v.title !== undefined || v.detail !== undefined || v.dueDate !== undefined || v.addAssigneeIds.length > 0 || v.removeAssigneeIds.length > 0, {
        message: "Tidak ada perubahan.",
    });

export const meetingTaskSubmissionVerifySchema = z
    .object({
        decision: z.enum(["TERIMA", "REVISI"]),
        note: z.string().trim().max(2000).nullable().optional(),
        resubmitDue: appointmentDateSchema.optional(),
    })
    .superRefine((v, ctx) => {
        if (v.decision === "REVISI") {
            if (!v.note || v.note.trim().length < 5) {
                ctx.addIssue({ code: "custom", path: ["note"], message: "Alasan revisi minimal 5 karakter." });
            }
            if (!v.resubmitDue) {
                ctx.addIssue({ code: "custom", path: ["resubmitDue"], message: "Tenggat revisi wajib diisi." });
            }
        }
    });

export const meetingMinutesSchema = z.object({
    minutes: z.string().trim().min(1, "Isi notulensi wajib diisi.").max(20000, "Notulensi maksimal 20000 karakter."),
    changeReason: z
        .string()
        .trim()
        .max(1000, "Alasan perubahan maksimal 1000 karakter.")
        .refine((val) => val.length === 0 || val.length >= 5, "Alasan perubahan minimal 5 karakter.")
        .optional(),
});

export const meetingNotulisSchema = z.object({
    notulisEmployeeId: z.string().trim().min(1, "PIC notulensi wajib dipilih.").max(100),
});

export const meetingLeaderSchema = z.object({
    leaderEmployeeId: z.string().trim().min(1, "Pimpinan rapat wajib dipilih.").max(100),
});

export const meetingMinutesDeleteSchema = z.object({
    changeReason: z
        .string()
        .trim()
        .max(1000, "Alasan perubahan maksimal 1000 karakter.")
        .refine((val) => val.length === 0 || val.length >= 5, "Alasan perubahan minimal 5 karakter.")
        .optional(),
});

/* ───────────────────── Equipment Inspection ───────────────────── */

export const equipmentTemplateCreateSchema = z.object({
    name: z.string().trim().min(1, "Nama template wajib diisi.").max(200),
});

export const equipmentTemplateUpdateSchema = z.object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1).max(200).optional(),
    isActive: z.boolean().optional(),
});

export const equipmentTemplateItemCreateSchema = z.object({
    templateId: z.string().trim().min(1),
    name: z.string().trim().min(1, "Nama item wajib diisi.").max(200),
    requirePhoto: z.boolean().optional(),
});

export const equipmentTemplateItemUpdateSchema = z.object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1).max(200).optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
    requirePhoto: z.boolean().optional(),
    isActive: z.boolean().optional(),
});

export const equipmentTemplateItemDeleteSchema = z.object({
    id: z.string().trim().min(1),
});

export const equipmentCompanySchema = z.enum(["WIG", "MKI"]);

export const equipmentUnitCreateSchema = z.object({
    name: z.string().trim().min(1, "Nama alat wajib diisi.").max(200),
    brand: z.string().trim().max(200).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    templateId: z.string().trim().min(1),
    company: equipmentCompanySchema.nullable().optional(),
    companies: z.array(equipmentCompanySchema).max(2).optional(),
});

export const equipmentUnitUpdateSchema = z.object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1).max(200).optional(),
    brand: z.string().trim().max(200).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    templateId: z.string().trim().min(1).optional(),
    isActive: z.boolean().optional(),
    company: equipmentCompanySchema.nullable().optional(),
    companies: z.array(equipmentCompanySchema).max(2).nullable().optional(),
});

export const equipmentAssignSchema = z
    .object({
        unitId: z.string().trim().min(1).nullable().optional(),
        employeeId: z.string().trim().min(1).max(100).optional(),
        userId: z.string().trim().min(1).max(191).optional(),
        startsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").optional(),
        endsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").nullable().optional(),
    })
    .refine((d) => Boolean(d.employeeId || d.userId), {
        message: "Pilih karyawan atau akun outsource.",
        path: ["employeeId"],
    });

export const equipmentEndAssignSchema = z.object({
    assignmentId: z.string().trim().min(1),
    endsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").optional(),
});

export const equipmentAssignBulkSchema = z
    .object({
        unitIds: z.array(z.string().trim().min(1).max(191)).min(1).max(200),
        employeeId: z.string().trim().min(1).max(100).optional(),
        userId: z.string().trim().min(1).max(191).optional(),
        startsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").optional(),
        endsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").nullable().optional(),
    })
    .refine((d) => Boolean(d.employeeId || d.userId), {
        message: "Pilih karyawan atau akun outsource.",
        path: ["employeeId"],
    });

export const equipmentUpdateAssignSchema = z.object({
    assignmentId: z.string().trim().min(1),
    unitId: z.string().trim().min(1).max(191).nullable().optional(),
    employeeId: z.string().trim().min(1).max(100).optional(),
    userId: z.string().trim().min(1).max(191).optional(),
    startsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").optional(),
    endsOnWibDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal YYYY-MM-DD.").nullable().optional(),
});

export const equipmentEndAssignBulkSchema = z.object({
    assignmentIds: z.array(z.string().trim().min(1).max(191)).min(1).max(200),
});

export const equipmentItemUpdateSchema = z.object({
    isPass: z.boolean(),
    note: z.string().trim().max(2000).nullable().optional(),
});

export const equipmentQcDoneSchema = z.object({
    inspectionId: z.string().trim().min(1),
    note: z.string().trim().max(1000).nullable().optional(),
});

export const equipmentApproveSchema = z.object({
    inspectionId: z.string().trim().min(1),
});

export const equipmentQcMembersSchema = z.object({
    company: equipmentCompanySchema,
    employeeIds: z.array(z.string().trim().min(1).max(100)).max(20),
});

export const equipmentTopViewersSchema = z.object({
    employeeIds: z.array(z.string().trim().min(1).max(100)).max(5),
});

export const meetingTopViewersSchema = z.object({
    employeeIds: z.array(z.string().trim().min(1).max(100)).max(5),
});

export const meetingReceptionistsSchema = z.object({
    employeeIds: z.array(z.string().trim().min(1).max(100)).max(5),
});

export const equipmentApproverSchema = z.object({
    employeeId: z.string().trim().min(1).max(100),
});

export const equipmentApproversSchema = z.object({
    company: equipmentCompanySchema,
    employeeIds: z.array(z.string().trim().min(1).max(100)).max(5),
});

export const equipmentProductCreateSchema = z.object({
    company: equipmentCompanySchema,
    name: z.string().trim().min(1, "Nama produk wajib diisi.").max(200),
});

export const equipmentProductUpdateSchema = z.object({
    name: z.string().trim().min(1, "Nama produk wajib diisi.").max(200),
});

export const equipmentProductToolsSchema = z.object({
    equipmentUnitIds: z.array(z.string().trim().min(1).max(191)).max(200),
});

export const equipmentSettingsScopeSchema = z.enum([
    "templates",
    "units",
    "products",
    "assignments",
    "atasan",
]);

export const equipmentSettingsDelegatesSchema = z.object({
    delegates: z
        .array(
            z.object({
                employeeId: z.string().trim().min(1, "ID karyawan wajib diisi.").max(100),
                scopes: z
                    .array(equipmentSettingsScopeSchema)
                    .min(1, "Pilih minimal satu area pengaturan.")
                    .max(5),
                expiresOnWibDate: z
                    .string()
                    .trim()
                    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal kedaluwarsa harus YYYY-MM-DD.")
                    .nullable()
                    .optional(),
            })
        )
        .max(10, "PIC delegasi maksimal 10 orang."),
});

export const outsourceModuleKeySchema = z.enum([
    "cleaning_execute",
    "cleaning_overview",
    "equipment_execute",
    "equipment_qc",
    "equipment_approve",
    "equipment_overview",
]);

export const createOutsourceUserSchema = z.object({
    username: z
        .string()
        .trim()
        .min(3, "Username minimal 3 karakter.")
        .max(100, "Username maksimal 100 karakter.")
        .regex(/^[A-Za-z0-9._-]+$/, "Username hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung."),
    displayName: z
        .string()
        .trim()
        .min(2, "Nama lengkap minimal 2 karakter.")
        .max(150, "Nama lengkap maksimal 150 karakter."),
    password: z
        .string()
        .min(8, "Kata sandi minimal 8 karakter.")
        .max(128, "Kata sandi maksimal 128 karakter."),
    email: z
        .string()
        .trim()
        .email("Format email belum benar. Periksa kembali alamat email yang dimasukkan.")
        .max(191)
        .optional()
        .or(z.literal("")),
    modules: z.array(outsourceModuleKeySchema).max(6).optional(),
});

export const updateOutsourceUserSchema = z
    .object({
        displayName: z
            .string()
            .trim()
            .min(2, "Nama lengkap minimal 2 karakter.")
            .max(150, "Nama lengkap maksimal 150 karakter.")
            .optional(),
        email: z
            .string()
            .trim()
            .email("Format email belum benar. Periksa kembali alamat email yang dimasukkan.")
            .max(191)
            .optional(),
        isActive: z.boolean().optional(),
        modules: z.array(outsourceModuleKeySchema).max(6).optional(),
    })
    .refine(
        (d) =>
            d.displayName !== undefined ||
            d.email !== undefined ||
            d.isActive !== undefined ||
            d.modules !== undefined,
        { message: "Belum ada perubahan yang dipilih untuk disimpan." }
    );

export const resetOutsourcePasswordSchema = z.object({
    password: z
        .string()
        .min(8, "Kata sandi minimal 8 karakter.")
        .max(128, "Kata sandi maksimal 128 karakter."),
});

/* ───────────────────── Stressmeter & Sharing Anonim ───────────────────── */

const stressmeterDateSchema = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal shift tidak valid.");

export const stressmeterTopicSchema = z.enum([
    "WORKLOAD",
    "TEAM_LEADERSHIP",
    "FACILITIES",
    "PERSONAL",
    "OTHER",
]);

export const anonymousShareStatusSchema = z.enum(["NEW", "READ", "FOLLOWED_UP"]);

export const stressmeterCheckinSchema = z
    .object({
        shiftDate: stressmeterDateSchema,
        skipped: z.boolean().default(false),
        rating: z.number().int().min(1).max(5).nullable().optional(),
        quote: z
            .string()
            .trim()
            .max(500, "Quotes maksimal 500 karakter.")
            .nullable()
            .optional(),
    })
    .superRefine((v, ctx) => {
        if (!v.skipped && (v.rating === undefined || v.rating === null)) {
            ctx.addIssue({
                code: "custom",
                path: ["rating"],
                message: "Pilih penilaian 1 sampai 5 bintang terlebih dahulu.",
            });
        }
    });

export const stressmeterAnonymousShareSchema = z.object({
    topic: stressmeterTopicSchema.default("OTHER"),
    message: z
        .string()
        .trim()
        .min(10, "Pesan minimal 10 karakter agar HR dapat memahami masukan Anda.")
        .max(2000, "Pesan maksimal 2000 karakter."),
    includeSenderName: z.boolean().default(false),
});

export const stressmeterShareUpdateSchema = z.object({
    status: anonymousShareStatusSchema,
    hrNote: z
        .string()
        .trim()
        .max(1000, "Catatan internal HR maksimal 1000 karakter.")
        .nullable()
        .optional(),
});

export const stressmeterSettingSchema = z.object({
    enabled: z.boolean(),
});


