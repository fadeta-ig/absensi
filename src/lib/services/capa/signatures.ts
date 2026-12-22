import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { hasExpectedSignature } from "@/lib/fileMagic";
import { CapaError } from "@/lib/services/capa/types";

export const CAPA_SIGNATURE_STORAGE_ROOT = path.resolve(process.cwd(), "storage", "capa-signatures");
const CAPA_SIGNATURE_RELATIVE_PATTERN = /^[A-Za-z0-9_-]+\/quality-head-[A-Za-z0-9-]+\.png$/;
const MAX_SIGNATURE_BYTES = 512 * 1024;

export function resolveCapaSignaturePath(relativePath: string): string | null {
    if (typeof relativePath !== "string" || !CAPA_SIGNATURE_RELATIVE_PATTERN.test(relativePath)) {
        return null;
    }
    const resolved = path.resolve(CAPA_SIGNATURE_STORAGE_ROOT, relativePath);
    if (!resolved.startsWith(`${CAPA_SIGNATURE_STORAGE_ROOT}${path.sep}`)) {
        return null;
    }
    return resolved;
}

export function validateCapaPngSignature(dataUrl: string): Buffer {
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) {
        throw new CapaError("Tanda tangan digital wajib berupa gambar PNG yang valid.", 400);
    }
    const base64Data = dataUrl.slice("data:image/png;base64,".length);
    if (!base64Data || !/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
        throw new CapaError("Format base64 tanda tangan tidak valid.", 400);
    }
    const buffer = Buffer.from(base64Data, "base64");
    if (buffer.length < 100) {
        throw new CapaError("Tanda tangan kosong. Silakan bubuhkan tanda tangan terlebih dahulu.", 400);
    }
    if (buffer.length > MAX_SIGNATURE_BYTES) {
        throw new CapaError("Ukuran gambar tanda tangan melebihi batas 512 KB.", 413);
    }
    if (!hasExpectedSignature("image/png", buffer)) {
        throw new CapaError("File tanda tangan bukan gambar PNG yang sah.", 400);
    }
    return buffer;
}

/** Simpan PNG tanda tangan Kepala Bagian Quality ke disk dan kembalikan relative path aman. */
export async function saveCapaQualitySignature(capaId: string, dataUrl: string): Promise<string> {
    if (!/^[A-Za-z0-9_-]+$/.test(capaId)) {
        throw new CapaError("ID dokumen CAPA tidak valid untuk penyimpanan tanda tangan.", 400);
    }
    const buffer = validateCapaPngSignature(dataUrl);
    const relativePath = `${capaId}/quality-head-${randomUUID()}.png`;
    const absolutePath = resolveCapaSignaturePath(relativePath);
    if (!absolutePath) {
        throw new CapaError("Lokasi penyimpanan tanda tangan CAPA tidak valid.", 500);
    }
    await mkdir(path.dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, buffer, { flag: "wx" });
    return relativePath;
}

export async function readCapaQualitySignatureAsDataUrl(
    relativePath: string | null | undefined
): Promise<string | null> {
    if (!relativePath) return null;
    const absolutePath = resolveCapaSignaturePath(relativePath);
    if (!absolutePath) return null;
    try {
        const buffer = await readFile(absolutePath);
        if (buffer.length === 0) return null;
        return `data:image/png;base64,${buffer.toString("base64")}`;
    } catch {
        return null;
    }
}
