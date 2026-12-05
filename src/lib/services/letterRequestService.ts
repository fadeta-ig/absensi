import { prisma } from "@/lib/prisma";
import type { LetterStatus, LetterType } from "@/lib/constants/letterLabels";

export interface LetterRequestDTO {
    id: string;
    type: LetterType;
    purpose: string;
    status: LetterStatus;
    notes: string | null;
    employeeId: string;
    employeeName: string | null;
    createdAt: string;
    updatedAt: string;
}

export class LetterRequestNotFoundError extends Error {
    readonly statusCode = 404;

    constructor(message = "Permintaan surat tidak ditemukan.") {
        super(message);
        this.name = "LetterRequestNotFoundError";
    }
}

interface LetterRequestRow {
    id: string;
    employeeId: string;
    type: string;
    purpose: string;
    status: string;
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
}

function toLetterRequestDTO(row: LetterRequestRow, employeeName?: string | null): LetterRequestDTO {
    return {
        id: row.id,
        type: row.type as LetterType,
        purpose: row.purpose,
        status: row.status as LetterStatus,
        notes: row.notes,
        employeeId: row.employeeId,
        employeeName: employeeName ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

/** Daftar seluruh permintaan surat untuk HR (terbaru di atas). */
export async function listAllLetterRequests(): Promise<LetterRequestDTO[]> {
    const rows = await prisma.letterRequest.findMany({
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            employeeId: true,
            type: true,
            purpose: true,
            status: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
            employee: { select: { name: true } },
        },
    });

    return rows.map((row) => toLetterRequestDTO(row, row.employee?.name));
}

/** Daftar permintaan surat milik satu karyawan (terbaru di atas). */
export async function listEmployeeLetterRequests(
    employeeId: string,
): Promise<LetterRequestDTO[]> {
    const rows = await prisma.letterRequest.findMany({
        where: { employeeId },
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            employeeId: true,
            type: true,
            purpose: true,
            status: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
        },
    });

    return rows.map((row) => toLetterRequestDTO(row));
}

/** Buat permintaan surat baru untuk karyawan (status awal PENDING). */
export async function createLetterRequest(
    employeeId: string,
    input: { type: LetterType; purpose: string },
): Promise<LetterRequestDTO> {
    const created = await prisma.letterRequest.create({
        data: {
            employeeId,
            type: input.type,
            purpose: input.purpose.trim(),
            status: "PENDING",
        },
        select: {
            id: true,
            employeeId: true,
            type: true,
            purpose: true,
            status: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
        },
    });

    return toLetterRequestDTO(created);
}

/** Perbarui status dan catatan HR untuk permintaan surat tertentu. */
export async function updateLetterRequestStatus(
    id: string,
    input: { status: Exclude<LetterStatus, "PENDING">; notes?: string | null },
): Promise<LetterRequestDTO> {
    const existing = await prisma.letterRequest.findUnique({
        where: { id },
        select: { id: true, notes: true },
    });
    if (!existing) {
        throw new LetterRequestNotFoundError();
    }

    const normalizedNotes =
        input.notes === undefined
            ? existing.notes
            : input.notes === null
                ? null
                : input.notes.trim() || null;

    const updated = await prisma.letterRequest.update({
        where: { id },
        data: {
            status: input.status,
            notes: normalizedNotes,
        },
        select: {
            id: true,
            employeeId: true,
            type: true,
            purpose: true,
            status: true,
            notes: true,
            createdAt: true,
            updatedAt: true,
        },
    });

    return toLetterRequestDTO(updated);
}
