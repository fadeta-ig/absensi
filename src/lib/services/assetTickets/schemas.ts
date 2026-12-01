import { z } from "zod";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const employeeCreateTicketSchema = z.object({
    type: z.enum(["NEW_REQUEST", "DAMAGE_REPORT"]),
    assetId: z.string().trim().max(191).optional().nullable(),
    title: z
        .string()
        .trim()
        .min(3, "Judul tiket minimal 3 karakter.")
        .max(180, "Judul tiket maksimal 180 karakter."),
    description: z
        .string()
        .trim()
        .min(10, "Deskripsi minimal 10 karakter.")
        .max(2000, "Deskripsi maksimal 2000 karakter."),
});

export const gaCreateInternalTicketSchema = z
    .object({
        title: z
            .string()
            .trim()
            .min(3, "Judul tiket minimal 3 karakter.")
            .max(180, "Judul tiket maksimal 180 karakter."),
        description: z
            .string()
            .trim()
            .min(5, "Deskripsi tugas minimal 5 karakter.")
            .max(2000, "Deskripsi tugas maksimal 2000 karakter."),
        assetId: z.string().trim().max(191).optional().nullable(),
        simCardId: z.string().trim().max(191).optional().nullable(),
        delegateToEmployeeId: z.string().trim().max(191).optional().nullable(),
        dueDate: z
            .string()
            .trim()
            .regex(dateRegex, "Format tanggal tenggat harus YYYY-MM-DD.")
            .optional()
            .nullable(),
        dueTime: z
            .string()
            .trim()
            .regex(timeRegex, "Format jam tenggat harus HH:mm (WIB).")
            .optional()
            .nullable(),
        delegationNote: z
            .string()
            .trim()
            .max(1000, "Catatan delegasi maksimal 1000 karakter.")
            .optional()
            .nullable(),
    })
    .superRefine((data, ctx) => {
        if (data.delegateToEmployeeId && (!data.dueDate || !data.dueTime)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["dueDate"],
                message: "Tanggal dan jam tenggat wajib diisi saat langsung mendelegasikan tiket.",
            });
        }
    });

export const gaUpdateTicketSchema = z.object({
    id: z.string().trim().min(1, "ID tiket wajib diisi.").max(191),
    status: z.enum(["PENDING", "IN_PROGRESS", "APPROVED", "REJECTED", "RESOLVED"]),
    gaResponse: z.string().trim().max(2000, "Tanggapan GA maksimal 2000 karakter.").optional(),
    takeOver: z.boolean().optional(),
});

export const gaDelegateTicketSchema = z.object({
    assigneeEmployeeId: z.string().trim().min(1, "Pilih karyawan penerima delegasi.").max(191),
    dueDate: z.string().trim().regex(dateRegex, "Format tanggal tenggat harus YYYY-MM-DD."),
    dueTime: z.string().trim().regex(timeRegex, "Format jam tenggat harus HH:mm (WIB)."),
    delegationNote: z
        .string()
        .trim()
        .max(1000, "Catatan instruksi maksimal 1000 karakter.")
        .optional()
        .nullable(),
});

export const gaExtendTicketDeadlineSchema = z.object({
    proposedDate: z.string().trim().regex(dateRegex, "Format tanggal perpanjangan harus YYYY-MM-DD."),
    reason: z
        .string()
        .trim()
        .min(5, "Alasan perpanjangan minimal 5 karakter.")
        .max(500, "Alasan perpanjangan maksimal 500 karakter."),
});

export type EmployeeCreateTicketInput = z.infer<typeof employeeCreateTicketSchema>;
export type GaCreateInternalTicketInput = z.infer<typeof gaCreateInternalTicketSchema>;
export type GaUpdateTicketInput = z.infer<typeof gaUpdateTicketSchema>;
export type GaDelegateTicketInput = z.infer<typeof gaDelegateTicketSchema>;
export type GaExtendTicketDeadlineInput = z.infer<typeof gaExtendTicketDeadlineSchema>;
