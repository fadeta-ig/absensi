import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { extensionForMime, hasExpectedSignature } from "@/lib/fileMagic";
import { SptError } from "@/lib/services/spt/types";

/** Root privat penyimpanan berkas scan TTD basah SPT (di luar public/ agar wajib ber-auth WIG001). */
export const SPT_SCAN_STORAGE_ROOT = path.resolve(process.cwd(), "storage", "spt-scans");

const ALLOWED_SCAN_MIMES = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
]);

const SPT_SCAN_RELATIVE_PATTERN = /^[A-Za-z0-9_-]+\/scan-[A-Za-z0-9-]+\.(pdf|jpg|png|webp)$/;
export const MAX_SPT_SCAN_BYTES = 10 * 1024 * 1024; // 10 MB
/** Batas Content-Length multipart (10 MB berkas + 256 KB overhead header form-data). */
export const MAX_SPT_SCAN_MULTIPART_BYTES = MAX_SPT_SCAN_BYTES + 256 * 1024;

export function resolveSptScanPath(relativePath: string): string | null {
    if (typeof relativePath !== "string" || !SPT_SCAN_RELATIVE_PATTERN.test(relativePath)) {
        return null;
    }
    const resolved = path.resolve(SPT_SCAN_STORAGE_ROOT, relativePath);
    if (!resolved.startsWith(`${SPT_SCAN_STORAGE_ROOT}${path.sep}`)) {
        return null;
    }
    return resolved;
}

export async function saveSptScanFile(
    sptId: string,
    bytes: Buffer,
    claimedMime: string
): Promise<{ relativePath: string; mimeType: string; extension: string }> {
    if (!/^[A-Za-z0-9_-]+$/.test(sptId)) {
        throw new SptError("Dokumen surat tugas tidak valid.", 400);
    }
    if (bytes.length === 0) {
        throw new SptError("Berkas yang dipilih kosong atau rusak. Pilih berkas lain.", 400);
    }
    if (bytes.length > MAX_SPT_SCAN_BYTES) {
        throw new SptError("Ukuran berkas melebihi 10 MB. Perkecil ukuran berkas lalu unggah lagi.", 413);
    }
    if (!ALLOWED_SCAN_MIMES.has(claimedMime)) {
        throw new SptError("Format berkas belum didukung. Gunakan PDF, JPG, PNG, atau WEBP.", 400);
    }
    if (!hasExpectedSignature(claimedMime, bytes)) {
        throw new SptError("Isi berkas tidak cocok dengan formatnya. Pastikan berkas tidak rusak lalu coba lagi.", 400);
    }
    const ext = extensionForMime(claimedMime);
    if (!ext) {
        throw new SptError("Format berkas belum didukung. Gunakan PDF, JPG, PNG, atau WEBP.", 400);
    }
    const relativePath = `${sptId}/scan-${randomUUID()}${ext}`;
    const absolutePath = resolveSptScanPath(relativePath);
    if (!absolutePath) {
        throw new SptError("Gagal menyimpan berkas scan. Coba unggah ulang.", 500);
    }
    await mkdir(path.dirname(absolutePath), { recursive: true });
    try {
        await writeFile(absolutePath, bytes, { flag: "wx" });
    } catch (error) {
        await unlink(absolutePath).catch(() => undefined);
        throw error;
    }
    return { relativePath, mimeType: claimedMime, extension: ext };
}

export async function readSptScanFile(relativePath: string): Promise<Buffer> {
    const absolutePath = resolveSptScanPath(relativePath);
    if (!absolutePath) {
        throw new SptError("Berkas scan tidak ditemukan.", 404);
    }
    try {
        return await readFile(absolutePath);
    } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
            throw new SptError("Berkas scan tidak ditemukan. Coba unggah ulang berkasnya.", 404);
        }
        throw err;
    }
}

export async function deleteSptScanFile(relativePath: string | null | undefined): Promise<void> {
    if (!relativePath) return;
    const absolutePath = resolveSptScanPath(relativePath);
    if (!absolutePath) return;
    await unlink(absolutePath).catch(() => undefined);
}
