export type SeasonalTheme = "default" | "christmas" | "new-year-2027";

/**
 * Saklar tunggal tema visual musiman WITS (berlaku seragam untuk `/` dan portal `/employee/*`).
 *
 * - `"default"`       : Tampilan Swiss standar (ilustrasi kantor default `login-office-2d.webp`, tanpa dekorasi musiman).
 * - `"christmas"`     : Tema Natal (nonaktif sementara — seluruh aset & komponen tetap disimpan untuk musim berikutnya).
 * - `"new-year-2027"` : Tema Tahun Baru 2027 bergaya Swiss luxury (burgundy & champagne gold) — ilustrasi kantor
 *                       kembang api 2027 di desktop `/`, crest & horizon 2027 zero-scroll di mobile `/`, kembang api
 *                       custom SVG, konfeti foil emas-burgundy 3-layer, bunting chandelier 2027, diorama pojok desktop,
 *                       serta mahkota `2027` + champagne + party popper pada `MobileBottomNav` di `/employee/*`
 *                       (portal admin `WIG001`/`WIG002` tetap bersih formal; semua efek `print:hidden`).
 *
 * Untuk mengembalikan ke tampilan standar setelah periode Tahun Baru selesai, cukup ubah nilai di bawah ke `"default"`.
 */
export const ACTIVE_SEASONAL_THEME: SeasonalTheme = "new-year-2027";
