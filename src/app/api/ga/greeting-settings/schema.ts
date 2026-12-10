import { z } from "zod";
import {
    MAX_GREETING_AUTHOR_LENGTH,
    MAX_GREETING_BULK_IDS,
    MAX_GREETING_LENGTH,
    MAX_GREETING_NAME_LENGTH,
    MAX_GREETING_PRIORITY,
    MAX_GREETING_QUOTE_LENGTH,
    MAX_ROLLING_DAYS_PER_QUOTE,
    MAX_SUB_GREETING_LENGTH,
    isValidWibDateString,
} from "@/lib/greeting";

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam harus HH:MM (00:00–23:59).");

const optionalTimeSchema = timeSchema.nullable().optional();

const calendarDateSchema = z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD.")
    .refine(isValidWibDateString, "Tanggal kalender tidak valid.");

const optionalCalendarDateSchema = calendarDateSchema.nullable().optional();

function refineTimePair(
    value: { startTime?: string | null; endTime?: string | null },
    ctx: z.RefinementCtx
) {
    const hasStart = Boolean(value.startTime);
    const hasEnd = Boolean(value.endTime);
    if (hasStart !== hasEnd) {
        ctx.addIssue({
            code: "custom",
            message: "Jam mulai dan jam selesai harus diisi berpasangan.",
            path: [hasStart ? "endTime" : "startTime"],
        });
        return;
    }
    if (value.startTime && value.endTime && value.startTime === value.endTime) {
        ctx.addIssue({
            code: "custom",
            message: "Jam mulai dan jam selesai tidak boleh sama.",
            path: ["endTime"],
        });
    }
}

function refineDatePair(
    value: { displayStartDate?: string | null; displayEndDate?: string | null },
    ctx: z.RefinementCtx
) {
    if (
        value.displayStartDate &&
        value.displayEndDate &&
        value.displayStartDate > value.displayEndDate
    ) {
        ctx.addIssue({
            code: "custom",
            message: "Tanggal selesai tayang harus sama atau setelah tanggal mulai.",
            path: ["displayEndDate"],
        });
    }
}

export const greetingRuleSchema = z.object({
    name: z.string().trim().min(1).max(MAX_GREETING_NAME_LENGTH),
    greeting: z.string().trim().min(1).max(MAX_GREETING_LENGTH),
    subGreeting: z.string().trim().min(1).max(MAX_SUB_GREETING_LENGTH),
    authorName: z.string().trim().max(MAX_GREETING_AUTHOR_LENGTH).nullable().optional(),
    startTime: timeSchema,
    endTime: timeSchema,
    repeatWeekly: z.boolean(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7),
    specificDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    priority: z.number().int().min(0).max(MAX_GREETING_PRIORITY),
    isActive: z.boolean(),
}).superRefine((value, ctx) => {
    if (value.startTime === value.endTime) {
        ctx.addIssue({ code: "custom", message: "Jam mulai dan jam selesai tidak boleh sama.", path: ["endTime"] });
    }
    if (value.repeatWeekly && value.daysOfWeek.length === 0) {
        ctx.addIssue({ code: "custom", message: "Pilih minimal satu hari.", path: ["daysOfWeek"] });
    }
    if (!value.repeatWeekly && !value.specificDate) {
        ctx.addIssue({ code: "custom", message: "Tanggal khusus wajib diisi.", path: ["specificDate"] });
    }
});

export const greetingRuleIdSchema = z.string().trim().min(1).max(100);

export const greetingQuoteSlotSchema = z.enum(["ALL", "PAGI", "SIANG", "SORE", "MALAM"]);

export const greetingQuoteStatusSchema = z.enum(["PENDING", "APPROVED", "REJECTED"]);

export const rollingSkipDaysModeSchema = z.enum(["NONE", "SUNDAY", "WEEKEND"]);

export const greetingQuoteUpdateSchema = z
    .object({
        quote: z.string().trim().min(1, "Teks quotes wajib diisi.").max(MAX_GREETING_QUOTE_LENGTH),
        greeting: z.string().trim().max(MAX_GREETING_LENGTH).nullable().optional(),
        authorName: z.string().trim().max(MAX_GREETING_AUTHOR_LENGTH).nullable().optional(),
        slot: greetingQuoteSlotSchema,
        startTime: optionalTimeSchema,
        endTime: optionalTimeSchema,
        displayStartDate: optionalCalendarDateSchema,
        displayEndDate: optionalCalendarDateSchema,
        status: greetingQuoteStatusSchema,
    })
    .superRefine((value, ctx) => {
        refineTimePair(value, ctx);
        refineDatePair(value, ctx);
    });

const bulkIdsSchema = z
    .array(greetingRuleIdSchema)
    .min(1, "Pilih minimal satu quotes.")
    .max(MAX_GREETING_BULK_IDS, `Maksimal ${MAX_GREETING_BULK_IDS} quotes dalam satu aksi massal.`)
    .refine((ids) => new Set(ids).size === ids.length, "Daftar ID quotes mengandung duplikat.");

const bulkRollingSchema = z
    .object({
        mode: z.literal("rolling"),
        ids: bulkIdsSchema,
        startDate: calendarDateSchema,
        daysPerQuote: z.number().int().min(1).max(MAX_ROLLING_DAYS_PER_QUOTE),
        skipDaysMode: rollingSkipDaysModeSchema.optional().default("NONE"),
        slot: greetingQuoteSlotSchema,
        startTime: optionalTimeSchema,
        endTime: optionalTimeSchema,
    })
    .superRefine((value, ctx) => {
        refineTimePair(value, ctx);
    });

const bulkUniformSchema = z
    .object({
        mode: z.literal("uniform"),
        ids: bulkIdsSchema,
        status: greetingQuoteStatusSchema,
        slot: greetingQuoteSlotSchema,
        startTime: optionalTimeSchema,
        endTime: optionalTimeSchema,
        displayStartDate: optionalCalendarDateSchema,
        displayEndDate: optionalCalendarDateSchema,
    })
    .superRefine((value, ctx) => {
        refineTimePair(value, ctx);
        refineDatePair(value, ctx);
    });

const bulkStatusOnlySchema = z.object({
    mode: z.literal("status_only"),
    ids: bulkIdsSchema,
    status: greetingQuoteStatusSchema,
});

export const greetingQuoteBulkUpdateSchema = z.discriminatedUnion("mode", [
    bulkRollingSchema,
    bulkUniformSchema,
    bulkStatusOnlySchema,
]);

export const greetingQuoteBulkDeleteSchema = z.object({
    ids: bulkIdsSchema,
});
