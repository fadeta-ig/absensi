import { z } from "zod";
import { isValidCalendarDate } from "@/lib/timezone";

const wibDateSchema = z
    .string()
    .trim()
    .refine((v) => isValidCalendarDate(v), "Pilih tanggal yang valid.");

const employeeIdSchema = z.string().trim().min(1, "Pilih karyawan terlebih dahulu.").max(100);

export const capaFindingCategorySchema = z.enum(["OBSERVASI", "MINOR", "MAJOR", "KRITIKAL"]);

export const capaCompanyCodeSchema = z.enum(["MKI", "WIG"], {
    message: "Pilih perusahaan MKI atau WIG.",
});

export const capaRequestItemSchema = z.object({
    finding: z.string().trim().min(5, "Uraian temuan minimal 5 karakter.").max(4000),
    category: capaFindingCategorySchema,
    requirement: z.string().trim().min(2, "Dasar persyaratan wajib diisi.").max(2000),
});

export const createCapaInternalSchema = z.object({
    companyCode: capaCompanyCodeSchema,
    docDepartmentCode: z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/, "Kode bagian dokumen tidak valid.").optional().default("QA"),
    docCategoryCode: z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/, "Kode kategori dokumen tidak valid.").optional().default("R"),
    purpose: z.string().trim().min(3, "Tujuan audit minimal 3 karakter.").max(300),
    auditDateWib: wibDateSchema,
    auditorEmployeeId: employeeIdSchema,
    auditeeEmployeeId: employeeIdSchema,
    knownByEmployeeId: z.string().trim().max(100).nullable().optional(),
    releaseImmediately: z.boolean().optional().default(false),
    qaReleaseNote: z.string().trim().max(2000).nullable().optional(),
    items: z
        .array(capaRequestItemSchema)
        .min(1, "Minimal 1 baris temuan harus diisi.")
        .max(30, "Maksimal 30 temuan dalam satu dokumen CAPA."),
});

export const resubmitCapaRequestSchema = z.object({
    companyCode: capaCompanyCodeSchema.optional(),
    purpose: z.string().trim().min(3, "Tujuan audit minimal 3 karakter.").max(300),
    auditDateWib: wibDateSchema,
    auditorEmployeeId: employeeIdSchema,
    auditeeEmployeeId: employeeIdSchema,
    knownByEmployeeId: z.string().trim().max(100).nullable().optional(),
    items: z
        .array(capaRequestItemSchema)
        .min(1, "Minimal 1 baris temuan harus diisi.")
        .max(30, "Maksimal 30 temuan dalam satu dokumen CAPA."),
});

export const qaReviewCapaSchema = z.discriminatedUnion("decision", [
    z.object({
        decision: z.literal("RELEASE"),
        note: z.string().trim().max(2000).nullable().optional(),
    }),
    z.object({
        decision: z.literal("RETURN"),
        note: z.string().trim().min(5, "Alasan pengembalian minimal 5 karakter.").max(2000),
    }),
]);

export const capaMatrixRowSchema = z.object({
    itemId: z.string().trim().min(1).max(191),
    rootCauseAnalysis: z.string().trim().min(5, "Analisis akar penyebab minimal 5 karakter.").max(4000),
    correctiveAction: z.string().trim().min(5, "Tindakan perbaikan minimal 5 karakter.").max(4000),
    preventiveAction: z.string().trim().min(5, "Tindakan pencegahan minimal 5 karakter.").max(4000),
    picEmployeeId: employeeIdSchema,
    dueDateWib: wibDateSchema,
});

export const submitCapaMatrixSchema = z.object({
    items: z.array(capaMatrixRowSchema).min(1, "Isi rencana perbaikan minimal 1 temuan.").max(30),
});

export const auditorReviewMatrixSchema = z.discriminatedUnion("decision", [
    z.object({
        decision: z.literal("APPROVE"),
        note: z.string().trim().max(2000).nullable().optional(),
    }),
    z.object({
        decision: z.literal("REVISE"),
        note: z.string().trim().min(5, "Catatan revisi minimal 5 karakter.").max(2000),
    }),
]);

export const qualityHeadFinalVerifySchema = z.discriminatedUnion("decision", [
    z.object({
        decision: z.literal("APPROVE"),
        signatureDataUrl: z
            .string()
            .trim()
            .min(50, "Tanda tangan Kepala Bagian Quality wajib dibubuhkan.")
            .refine((v) => v.startsWith("data:image/png;base64,"), "Format tanda tangan tidak valid. Silakan tanda tangani ulang."),
        note: z.string().trim().max(2000).nullable().optional(),
    }),
    z.object({
        decision: z.literal("REJECT"),
        note: z.string().trim().min(5, "Alasan pengembalian minimal 5 karakter.").max(2000),
        itemIds: z.array(z.string().trim().min(1).max(191)).max(30).optional(),
    }),
]);

export const reissueCapaSchema = z.object({
    reason: z.string().trim().min(5, "Alasan penerbitan ulang minimal 5 karakter.").max(2000),
});

export const cancelCapaSchema = z.object({
    reason: z.string().trim().min(5, "Alasan pembatalan minimal 5 karakter.").max(2000),
});

export const updateCapaSettingsSchema = z.object({
    qaOfficerEmployeeIds: z.array(employeeIdSchema).max(20).optional(),
    qualityHeadEmployeeIds: z.array(employeeIdSchema).max(10).optional(),
});
