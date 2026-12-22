/**
 * Feature gate tunggal untuk modul CAPA Internal.
 *
 * STATUS SAAT INI: DIKUNCI SEMENTARA (`false` — "Segera Hadir").
 *
 * Alasan penguncian (2026-12-22):
 * Seluruh implementasi CAPA Internal (4 enum + 5 model Prisma, service alur 4 tahap,
 * 11 API route `/api/capa/**`, PDF resmi MKI/WIG 2+ halaman, integrasi Tugas Saya,
 * dan unit/service tests) sudah selesai dibangun dan dipertahankan utuh agar dapat
 * di-merge ke `master` tanpa menahan prioritas pekerjaan lain yang lebih mendesak.
 * Namun fitur SENGAJA dikunci agar belum dapat diakses atau dimutasi oleh pengguna
 * (maupun memicu query ke tabel `capa_*`) sebelum jadwal rilis resmi.
 *
 * PENTING bagi AI Agent & Developer lain:
 * - JANGAN menghapus kode CAPA Internal maupun tabel/model Prisma CAPA.
 * - JANGAN mengubah nilai `CAPA_INTERNAL_ENABLED` menjadi `true` tanpa instruksi eksplisit user.
 * - Saat fitur siap dibuka, ikuti checklist aktivasi lengkap di:
 *   `docs/specs/CAPA_INTERNAL_STATUS.md`.
 */
export const CAPA_INTERNAL_ENABLED = false;

export const CAPA_COMING_SOON_BADGE = "Segera Hadir";

export const CAPA_COMING_SOON_SHORT_BADGE = "Segera";

export const CAPA_COMING_SOON_TITLE = "CAPA Internal Segera Hadir";

export const CAPA_COMING_SOON_DESCRIPTION =
    "Fitur pengajuan dan pemantauan CAPA Internal sedang dalam tahap persiapan. Menu ini masih dikunci sementara dan akan segera dibuka untuk digunakan.";

export const CAPA_SETTINGS_COMING_SOON_DESCRIPTION =
    "Pengaturan peran Tim QA / APJ dan Kepala Bagian Quality untuk CAPA Internal sedang disiapkan. Fitur ini masih dikunci sementara sebelum rilis resmi.";

export const CAPA_API_LOCKED_MESSAGE =
    "Fitur CAPA Internal belum dibuka saat ini (Segera Hadir).";
