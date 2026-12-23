export type SeasonalTheme = "default" | "christmas";

/**
 * Saklar tunggal tema visual musiman WITS (berlaku seragam untuk `/` dan portal `/employee/*`).
 *
 * - `"default"`   : Tampilan Swiss standar (ilustrasi kantor default `login-office-2d.webp`, tanpa dekorasi musiman).
 * - `"christmas"` : Tema Natal sementara — ilustrasi kantor Natal di `/`, lampu Natal gantung & hujan salju penuh
 *                   di `/` dan seluruh portal `/employee/*` (WIG001 `/dashboard` & WIG002 `/ga` tetap bersih;
 *                   otomatis disembunyikan saat cetak/PDF via `print:hidden`).
 *
 * Untuk mengembalikan ke tampilan standar setelah periode Natal selesai, cukup ubah nilai di bawah ke `"default"`.
 */
export const ACTIVE_SEASONAL_THEME: SeasonalTheme = "christmas";
