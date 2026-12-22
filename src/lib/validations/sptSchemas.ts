import { z } from "zod";
import { isValidCalendarDate } from "@/lib/timezone";

export const sptCompanyCodeSchema = z.enum(["WIG", "MKI"]);

const wibDateSchema = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal tidak sesuai. Pilih tanggal dari kalender.")
    .refine((val) => isValidCalendarDate(val), "Tanggal yang dipilih tidak valid.");

const nonNegativeRupiahSchema = z.coerce
    .number()
    .int("Nominal harus berupa bilangan bulat.")
    .min(0, "Nominal tidak boleh negatif.")
    .max(500_000_000, "Nominal melebihi batas wajar.");

export const sptAssigneeInputSchema = z.object({
    employeeId: z.string().trim().min(1, "Pilih karyawan terlebih dahulu.").max(100),
    displayName: z.string().trim().min(2, "Nama karyawan wajib diisi.").max(255),
    shortName: z.string().trim().min(1, "Nama di rincian biaya wajib diisi.").max(150),
    positionName: z.string().trim().min(1, "Jabatan wajib diisi.").max(191),
    componentRoleLabel: z.string().trim().min(1, "Jabatan singkat di rincian biaya wajib diisi.").max(120),
    tierId: z.string().trim().max(100).nullable().optional(),
    tierNameSnapshot: z.string().trim().max(120).nullable().optional(),
});

export const sptDailyCostInputSchema = z.object({
    employeeId: z.string().trim().min(1).max(100),
    costDateWib: wibDateSchema,
    incentive: nonNegativeRupiahSchema.default(0),
    mealBreakfast: nonNegativeRupiahSchema.default(0),
    mealLunch: nonNegativeRupiahSchema.default(0),
    mealDinner: nonNegativeRupiahSchema.default(0),
});

const sptBasePayloadSchema = z.object({
    companyCode: sptCompanyCodeSchema.default("WIG"),
    letterNumber: z.string().trim().max(100).nullable().optional(),
    isManualNumber: z.boolean().optional().default(false),
    issueCity: z.string().trim().min(2, "Kota terbit wajib diisi.").max(80).default("Sleman"),
    issueDateWib: wibDateSchema,
    consideringText: z.string().trim().min(10, "Redaksi Menimbang wajib diisi minimal 10 karakter.").max(2000),
    purpose: z.string().trim().min(3, "Keperluan perjalanan dinas wajib diisi.").max(1000),
    destination: z.string().trim().min(2, "Kota/tujuan perjalanan dinas wajib diisi.").max(150),
    startDateWib: wibDateSchema,
    endDateWib: wibDateSchema,
    purposeDisplayText: z.string().trim().max(1500).nullable().optional(),
    signerEmployeeId: z.string().trim().max(100).nullable().optional(),
    signerNameFull: z.string().trim().min(2, "Nama penandatangan wajib diisi.").max(255),
    signerNameSignature: z.string().trim().min(2, "Nama di bawah tanda tangan wajib diisi.").max(255),
    signerNip: z.string().trim().min(1, "NIP penandatangan wajib diisi.").max(50),
    signerPosition: z.string().trim().min(2, "Jabatan penandatangan wajib diisi.").max(191),
    showParafBox: z.boolean().default(true),
    parafRoles: z.array(z.string().trim().min(1).max(150)).max(8).default([]),
    includeCostAttachment: z.boolean().default(true),
    attachmentTitle: z.string().trim().max(255).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    assignees: z.array(sptAssigneeInputSchema).min(1, "Pilih minimal 1 karyawan yang ditugaskan.").max(50),
    dailyCosts: z.array(sptDailyCostInputSchema).max(1500).default([]),
});

export const createSptSchema = sptBasePayloadSchema
    .extend({
        publishImmediately: z.boolean().optional().default(false),
    })
    .superRefine((data, ctx) => {
        if (data.startDateWib > data.endDateWib) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["endDateWib"],
                message: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.",
            });
        }
        const empIds = new Set<string>();
        for (const a of data.assignees) {
            if (empIds.has(a.employeeId)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["assignees"],
                    message: `${a.displayName} sudah ada di daftar penerima. Hapus salah satu agar tidak ganda.`,
                });
                break;
            }
            empIds.add(a.employeeId);
        }
        if (data.isManualNumber && data.publishImmediately && !data.letterNumber?.trim()) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["letterNumber"],
                message: "Nomor surat wajib diisi bila memilih penomoran manual.",
            });
        }
    });

export const updateSptSchema = sptBasePayloadSchema
    .partial()
    .extend({
        action: z.enum(["SAVE", "ISSUE", "CANCEL"]).optional().default("SAVE"),
        cancelReason: z.string().trim().max(1000).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.action === "CANCEL") {
            if (!data.cancelReason || data.cancelReason.trim().length < 5) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["cancelReason"],
                    message: "Alasan pembatalan wajib diisi minimal 5 karakter.",
                });
            }
            return;
        }
        if (data.startDateWib && data.endDateWib && data.startDateWib > data.endDateWib) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["endDateWib"],
                message: "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.",
            });
        }
        if (data.assignees) {
            const empIds = new Set<string>();
            for (const a of data.assignees) {
                if (empIds.has(a.employeeId)) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        path: ["assignees"],
                        message: `Karyawan ${a.employeeId} tidak boleh dipilih dua kali dalam satu SPT.`,
                    });
                    break;
                }
                empIds.add(a.employeeId);
            }
        }
    });

export const sptTierSchema = z.object({
    name: z.string().trim().min(2, "Nama golongan tarif wajib diisi.").max(120),
    shortLabel: z.string().trim().min(2, "Label jabatan di lampiran wajib diisi.").max(100),
    incentiveAmount: nonNegativeRupiahSchema,
    mealBreakfast: nonNegativeRupiahSchema,
    mealLunch: nonNegativeRupiahSchema,
    mealDinner: nonNegativeRupiahSchema,
    sortOrder: z.coerce.number().int().min(0).max(999).optional().default(0),
    isActive: z.boolean().optional().default(true),
    positionIds: z.array(z.string().trim().min(1)).max(200).optional().default([]),
});

export const sptCompanyProfileSchema = z.object({
    companyCode: sptCompanyCodeSchema,
    companyName: z.string().trim().min(3).max(200),
    companyNameSentence: z.string().trim().min(3).max(200),
    addressLine1: z.string().trim().min(3).max(255),
    addressLine2: z.string().trim().max(255).default(""),
    phone: z.string().trim().max(100).default(""),
    logoPath: z.string().trim().min(1).max(200),
    defaultCity: z.string().trim().min(2).max(80),
    defaultSignerEmployeeId: z.string().trim().max(100).nullable().optional(),
    defaultSignerNameFull: z.string().trim().min(2).max(255),
    defaultSignerNameSignature: z.string().trim().min(2).max(255),
    defaultSignerNip: z.string().trim().min(1).max(50),
    defaultSignerPosition: z.string().trim().min(2).max(191),
    defaultParafRoles: z.array(z.string().trim().min(1).max(150)).max(8),
});

export const updateSptSettingsSchema = z.object({
    companySettings: z
        .object({
            WIG: sptCompanyProfileSchema.optional(),
            MKI: sptCompanyProfileSchema.optional(),
        })
        .optional(),
    sequenceUpdate: z
        .object({
            companyCode: sptCompanyCodeSchema,
            year: z.coerce.number().int().min(2020).max(2100),
            lastValue: z.coerce.number().int().min(0).max(99999),
        })
        .optional(),
});

export type CreateSptInput = z.infer<typeof createSptSchema>;
export type UpdateSptInput = z.infer<typeof updateSptSchema>;
export type SptTierInput = z.infer<typeof sptTierSchema>;
export type UpdateSptSettingsInput = z.infer<typeof updateSptSettingsSchema>;
