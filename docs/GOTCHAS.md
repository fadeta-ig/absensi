# Gotchas & Pitfalls — WITS (Wijaya Integrated Talent System)

> **Purpose**: Things that are easy to get wrong or surprising.  
> **Source of Truth**: Verified technical gotchas, Edge runtime peculiarities, and historical migration artifacts.  
> **Last Verified**: 2026-12-23

Dokumen ini mencatat perilaku tidak terduga, kesalahan umum, area rentan (*fragile areas*), dan hal-hal yang wajib dihindari oleh developer maupun AI agent saat memodifikasi codebase ini.


---

## 1. Next.js 16 Proxy Route Guard (`src/proxy.ts` vs `middleware.ts`)

- **Gotcha**: Di Next.js 16, route guard sistem ini didefinisikan di `src/proxy.ts` yang mengekspor fungsi `proxy(request: NextRequest)`. Jangan mengubah nama file ini menjadi `middleware.ts` atau memindahkan fungsinya ke file middleware biasa, karena routing guard akan berhenti berfungsi.
- **Edge Runtime Pitfall**: `src/proxy.ts` berjalan di Edge Runtime. Mengimpor pustaka Node.js murni (seperti `crypto`, `fs`, `bcryptjs`, atau `@/lib/prisma`) di dalam `proxy.ts` akan menyebabkan error kompilasi fatal di build Next.js.

---

## 2. Face Recognition Legacy Artifacts

- **Gotcha**: Fitur pengenalan wajah (*face recognition*) telah resmi dihapus dari alur presensi pada komit `65d125e` dan digantikan oleh validasi 3-faktor (Wi-Fi + GPS + Selfie).
- **Pitfall**:
  - Kolom `faceDescriptor` masih ada di tabel `employees` di `prisma/schema.prisma`.
  - Variabel `NEXT_PUBLIC_FACE_THRESHOLD` masih tercantum di `.env.example`.
- **Perhatian untuk AI Agent**: Jangan mencoba membangun kembali atau menambahkan pemanggilan model deteksi wajah client-side tanpa instruksi eksplisit dari user.

---

## 3. Database Push vs Migrations (`_prisma_migrations`)

- **Gotcha**: Workflow historis memakai `prisma db push`, tetapi database lokal hasil restore telah dibaseline ke 11 migration. Production snapshot memiliki `_prisma_migrations` 10 baris sementara struktur off-day sudah ada fisik.
- **Pitfall**:
  - Menjalankan `prisma migrate deploy` di environment yang menggunakan `db:push` dapat memicu konflik atau kegagalan migrasi karena Prisma mengira database masih kosong dari migrasi.
  - Jangan menghapus folder `prisma/migrations/` karena folder tersebut memuat rekam jejak evolusi skema sebelumnya.
- **Production drift (terverifikasi 2026-09-28)**: database production justru MEMILIKI `_prisma_migrations` (10 baris) sementara kolom `is_off_day`/`off_day_reason` sudah ada fisik tanpa row migration `20260917090000_add_off_day_attendance`. Jangan `migrate deploy` langsung; baseline dulu via `prisma migrate resolve --applied <name>` setelah `migrate diff` kosong, dengan backup + dry-run.
- **Kontrak date-key**: `attendance_records.date` adalah kunci kalender UTC-midnight (`YYYY-MM-DDT00:00:00.000Z`), sedangkan `clockIn/clockOut` adalah instant kejadian. Jangan konversi massal tanggal lama; helper `toUTCDateKey()` di `src/lib/timezone.ts` adalah satu-satunya konversi yang diizinkan.

---

## 4. Prasyarat Pengujian API (`tests/api/`)

- **Gotcha**: Menjalankan `npm test` atau `npx vitest run tests/api/` saat server lokal offline akan menyebabkan **7 suite live-HTTP** di `tests/api/` (`appointments`, `assets`, `attendance`, `auth`, `birthdaysDirect`, `master`, `users`) gagal dengan error `ECONNREFUSED ::1:3000`.
- **Alasan**: Ke-7 suite tersebut menggunakan `tests/utils/apiTestHelper.ts` yang melakukan panggilan `fetch()` nyata ke `http://localhost:3000/api`, sedangkan 36 suite lainnya di `tests/api/` menggunakan mock in-process (`vi.mock`).
- **Solusi**: Jika ingin menjalankan seluruh test suite termasuk live-HTTP API tests, pastikan server dev `npm run dev` sudah aktif di port 3000 terlebih dahulu. Untuk unit/mock test backend tanpa server, jalankan `npx vitest run tests/services/` atau `npx vitest run tests/utils/`.

---

## 5. Password Random Seeding vs Test Helper Hardcoded Password

- **Gotcha**: Script `prisma/seed.ts` menghasilkan kata sandi acak `randomBytes(12).toString("base64url")` untuk akun `WIG001` dan `WIG002`.
- **Pitfall**: File pengujian `tests/utils/apiTestHelper.ts` mengasumsikan kata sandi pengujian dev tetap. Jika database di-reset dengan `npm run db:reset`, test API akan gagal login (401) kecuali akun diisi menggunakan `npm run db:seed:dev` yang menyediakan kredensial pengujian deterministik.
- **Gotcha**: `prisma/seed.ts` dan `prisma/seedCompanyStructure.ts` adalah seed destruktif (wipe): menghapus karyawan, akun, presensi, dan seluruh modul cleaning sebelum membuat ulang. Terbukti pada simulasi 2026-10-05 (61 karyawan + 710 presensi habis dalam hitungan detik, lalu crash P2003).
- **Aturan**: kedua file dijaga `prisma/seedSafety.ts` — ditolak bila `NODE_ENV=production`, ditolak bila DB berisi data kecuali env `ALLOW_DESTRUCTIVE_SEED=1`. Alur setup awal (`db push` → DB kosong → `db seed`) tetap jalan. Di VPS production HANYA `prisma db push` (aditif, tanpa seed).

---

## 6. Parsing Tanggal & Serialisasi Prisma DateTime

- **Gotcha**: Pada versi awal sistem, kolom tanggal (`date`, `clockIn`, `clockOut`) disimpan sebagai string. Setelah migrasi, kolom tersebut diubah menjadi `DateTime` di Prisma.
- **Pitfall**: Query pencarian kehadiran satu hari harus menggunakan range jam (`dayRange(dateString)` di `attendanceService.ts`), bukan perbandingan string langsung `where: { date: "2026-09-10" }` karena pergeseran zona waktu UTC/WIB.
- Selalu gunakan helper dari `@/lib/timezone` (`toUTCDateKey`, `toWIBDateString`, `getWIBHoursMinutes`) atau `@/lib/utils` (`toDateDisplay`, `toTimeString`) untuk memanipulasi tanggal presensi. Lookup satu hari memakai compound key exact `(employeeId,date)`, bukan range lokal.
- Saat membuat boundary query Prisma dari string input tanggal, selalu sertakan offset WIB eksplisit: `${startDateStr}T00:00:00+07:00` dan `${endDateStr}T23:59:59.999+07:00` agar rentang waktu query konsisten di server mana pun (lokal maupun cloud UTC).

---

## 7. Pencarian Data PII yang Terenkripsi

- **Gotcha**: Kolom identitas `nationalId` (NIK), `familyCardNumber` (No KK), `bpjsEmploymentNumber`, `bpjsHealthNumber`, dan `accountNumber` dienkripsi dengan format `enc:v1:...`.
- **Pitfall**:
  - Menjalankan query SQL atau Prisma `where: { nationalId: { contains: "123" } }` akan gagal karena ciphertext selalu berbeda (menggunakan IV acak 12-byte).
  - Untuk pencarian eksak, *wajib* menggunakan kolom hash yang sesuai: `where: { nationalIdHash: hashPii(input) }`.

---

## 8. Pergeseran Tanggal Laporan Matriks (`toISOString()` Pitfall)

- **Gotcha**: Pembuatan daftar tanggal matriks laporan (`dateList`) di `src/app/api/export/route.ts` sebelumnya menggunakan `curr.toISOString().split("T")[0]`.
- **Pitfall**:
  - Di environment UTC+7 (WIB), parsing `new Date("2026-09-15T00:00:00")` menghasilkan objek waktu lokal `00:00:00 WIB`.
  - Memanggil `.toISOString()` mengubah waktu tersebut ke UTC: `2026-09-14T17:00:00.000Z`.
  - Mengambil `.split("T")[0]` menghasilkan tanggal H-1 (`"2026-09-14"` bukannya `"2026-09-15"`).
  - Kolom matriks menjadi `"09-14"` dan mencocokkan data presensi tanggal 14 September.
- **Solusi**: Selalu lakukan iterasi tanggal kalender menggunakan UTC midday (`Date.UTC(y, m - 1, d, 12, 0, 0)`) dengan `getUTCFullYear()`, `getUTCMonth()`, dan `getUTCDate()` agar kebal terhadap pergeseran jam lokal maupun UTC.

---

## 9. Inspeksi Alat Produksi (`src/lib/services/equipmentService.ts`)

- **Gotcha**: Inspeksi yang sudah dikirim (`SUBMITTED`) tidak dapat diubah lagi — edit item checklist dan tambah foto pelaksana hanya diizinkan saat status `OPEN` (409 bila dilanggar). Foto QC sebaliknya HANYA dapat ditambah saat `SUBMITTED`.
- **Pitfall**: Hapus item template tidak menghapus riwayat (relasi `SetNull`, snapshot `itemNameSnapshot` dipertahankan), tetapi nonaktifkan template/unit diblokir (409) selama masih dipakai unit aktif atau inspeksi berjalan (`OPEN`/`SUBMITTED`).
- **Gotcha**: Validasi foto bukan sekadar MIME — `saveEquipmentEvidence()`/`saveQcEvidence()` memeriksa magic-byte JPEG (`FF D8 ... FF D9`), sehingga berkas non-kamera (mis. PNG rename `.jpg`) ditolak dengan 400.
- **Gotcha**: Antrean QC adalah pool tanpa klaim/lock — anggota QC mana pun dapat menekan DONE pada `SUBMITTED` mana pun; QC kedua mendapat 409 karena status sudah `DONE`.
- **Gotcha**: Keanggotaan `topViewer` dan PIC delegasi pengaturan alat mensyaratkan karyawan internal aktif berakun aktif, sedangkan pelaksana (`equipment.execute`), QC (`equipment.qcMembers.{WIG|MKI}` + `equipment.qc`), dan approver (`equipment.approvers.{WIG|MKI}` + `equipment.approve`) mendukung karyawan internal aktif maupun akun OS aktif yang sudah diberi izin modul terkait (akun OS tanpa izin modul ditolak `422`). Daftar QC di-cache 60 detik (`qcMembersCache`) — perubahan via WIG002 butuh hingga 1 menit untuk terlihat.
- **Gotcha**: Atasan murni (`canTopView === true`, `canReview !== true`) disembunyikan dari menu pekerja dan diarahkan ke `/employee/equipment/overview`; jangan "memperbaiki" ini sebagai bug.

---

## 10. Database Menyimpan UTC; UI Selalu WIB (Wajib Dikonversi)

- **Kontrak**: semua kolom `DateTime` (`signed_at`, `created_at`, `start_at`, dst.) disimpan dalam **UTC**. Seluruh tampilan ke pengguna memakai **WIB (UTC+7)** via helper `@/lib/timezone` (`formatWIBDateTime`, `toWIBDateString`, `getWIBHoursMinutes`) atau `@/lib/utils` (`toDateDisplay`, `toTimeString`). Jangan pernah mencetak nilai DB mentah sebagai jam lokal.
- **Bukti nyata (terverifikasi 2026-10-27, `hris_local.cleaning_daily_parafs`, Resepsionis, `wib_date='2026-10-26'`)**: `signed_at` = `11:43:16 UTC` tampil di UI sebagai `26 Okt 2026, 18.43 WIB`; `17:22:28 UTC` tampil sebagai `27 Okt 2026, 00.22 WIB` (lewat tengah malam, sehingga status TERLAMBAT benar).
- **Pitfall untuk AI agent & query manual**: `SELECT signed_at ...` tanpa konversi menampilkan jam UTC — selisih tepat 7 jam dari UI dan bisa beda tanggal (kasus 17:22 UTC = 00:22 WIB keesokan harinya). Saat membaca DB langsung, konversi secara eksplisit (`CONVERT_TZ(col,'+00:00','+07:00')`) atau labeli jelas sebagai UTC. Jangan menyimpulkan UI salah hanya karena angka mentah berbeda.
- **Aturan kode**: boundary query Prisma dari string tanggal wajib ber-offset WIB eksplisit (`...T00:00:00+07:00`); baca aturan lengkap di `docs/CONVENTIONS.md` §4.

---

## 11. Roster: `effectiveTo` Eksklusif di DB/API, Inklusif di UI

- **Kontrak**: `shift_assignments.effective_to` adalah batas **eksklusif** (`[effectiveFrom, effectiveTo)`), dan seluruh API roster (`GET`/`POST`/`PATCH`/`DELETE`, timeline) memakai konvensi yang sama. UI roster (`/dashboard/shifts/roster`) menampilkan dan meminta **"Hari terakhir (ikut termasuk)"**, lalu mengonversi ±1 hari kalender (`addCalendarDays`) di batas client.
- **Pitfall**: membandingkan `effectiveTo` API langsung dengan tanggal kalender hari terakhir tanpa mengurangi 1 hari menghasilkan off-by-one (jadwal terlihat "bocor" sehari). Pratinjau dry-run dan modal Kelola selalu menampilkan interval inklusif agar HR tidak salah baca.
- **Pitfall**: `cancelAssignment`/`updateAssignmentEnd` memakai kunci unik `(employeeId, effectiveFrom)` — kirim `effectiveFrom` persis (bukan tanggal di tengah interval), atau API menjawab `404 NOT_FOUND`.

---

## 12. Tailwind Hanya Mengenal `primary` dan `accent`

- **Kontrak**: `tailwind.config.js` hanya menambahkan `primary` (palet hex lengkap) dan `accent` ke `theme.extend.colors`, serta memindai `./src/features/**` selain `./src/app/**` dan `./src/components/**`. Token semantik lain (`--destructive`, `--success`, `--warning`, `--info`, `--muted`, `--secondary`, `--card`, `--border`) hanya ada sebagai CSS variable di `src/app/globals.css`.
- **Pitfall**: kelas seperti `text-destructive`, `bg-success/10`, `border-warning`, atau `hover:text-destructive/80` **tidak menghasilkan aturan CSS sama sekali** — build tetap sukses, tetapi teks/permukaan tidak berwarna. Ini sudah terbukti dari bundle `.next/static/css/*.css` (tidak ada `.text-destructive`).
- **Aturan kode**: tulis token non-`primary` sebagai arbitrary value (`text-[var(--destructive-text)]`, `bg-[var(--success-bg)]`, `border-[var(--warning-border)]`), dan alpha lewat `color-mix` (`bg-[color-mix(in_srgb,var(--x)_10%,transparent)]`). `primary` boleh memakai sintaks biasa (`bg-primary/10`, `hover:bg-primary/90`).
- **Catatan**: `/employee` dan modul aset inti `/ga` (dasbor, kategori, aset, tiket, SIM, pindai QR, cetak label, `src/features/ga/**`) sudah bersih; sisa pemakaian di submodul lain (`/cleaning`, `/dashboard`, atau submodul `/ga` non-aset) tetap perlu diperiksa bila tersentuh.

---

## 13. CAPA Internal Dikunci Sementara di `master` (`CAPA_INTERNAL_ENABLED = false`)

- **Gotcha**: Seluruh implementasi **CAPA Internal** (5 tabel Prisma, 11 route `/api/capa/**`, UI 4 tahap, cetak PDF `MKI/QA/R/011` & `WIG/QA/R/011`, integrasi `Tugas Saya`, cron, dan notifikasi) **sudah ada utuh di codebase `master`**, namun tombol/tab `CAPA Internal` tampil terkunci dengan badge **`Segera Hadir`** dan seluruh endpoint `/api/capa/**` mengembalikan HTTP `503` (`CAPA_COMING_SOON`) (kecuali `/api/capa/capabilities` yang mengembalikan `200` `{ enabled: false, ... }`).
- **Alasan (Disengaja, Bukan Bug)**: Per `2026-12-22`, fitur di-merge ke `master` agar kode tidak tercecer saat tim mengerjakan prioritas mendesak lain, tetapi **sengaja dikunci** lewat satu sakelar tunggal `CAPA_INTERNAL_ENABLED = false` di `src/lib/constants/capaFeature.ts` agar belum dapat dipakai pengguna dan tidak mengeksekusi query ke 5 tabel `capa_*` sebelum jadwal rilis resmi + `db:push` produksi.
- **Aturan Keras bagi AI Agent & Developer**:
  - **Jangan** menganggap tombol terkunci / respons `503 CAPA_COMING_SOON` sebagai bug dan **jangan** mengubah `CAPA_INTERNAL_ENABLED` menjadi `true` tanpa instruksi eksplisit dari user.
  - **Jangan** menghapus kode, model Prisma, maupun test suite CAPA Internal (`tests/capa-*.test.ts`).
  - Baca panduan lengkap peta kunci & checklist aktivasi di [docs/specs/CAPA_INTERNAL_STATUS.md](./specs/CAPA_INTERNAL_STATUS.md).

---

## 14. Proxy IP Rate Limit & Workbox PWA Caching untuk Endpoint Auth/RBAC

- **Gotcha Proxy IP (`src/lib/middleware/rateLimit.ts`)**: Produksi (`hris.wijayainovasi.co.id`) berjalan langsung di belakang Nginx + Certbot **tanpa Cloudflare**; Nginx menimpa `X-Real-IP` dengan `$remote_addr`, tetapi menggunakan `X-Forwarded-For $proxy_add_x_forwarded_for` (append kanan) dan tidak men-strip `CF-Connecting-IP`. Karena itu, `getClientIp()` **mengabaikan `CF-Connecting-IP` secara default** kecuali `TRUST_CF_CONNECTING_IP=true`, memprioritaskan `X-Real-IP`, dan fallback ke hop **paling kanan** `X-Forwarded-For`. Jangan mengembalikan prioritas ke `x-forwarded-for[0]` atau mempercayai `cf-connecting-ip` tanpa proxy Cloudflare aktif.
- **Gotcha PWA Workbox (`next.config.ts`)**: `@ducanh2912/next-pwa` dengan `extendDefaultRuntimeCaching: true` membawa aturan bawaan `"apis"` (`NetworkFirst`, `maxAgeSeconds: 86400`) untuk seluruh `GET /api/*` (kecuali `/api/auth/callback`). Setiap endpoint `GET` baru yang mengembalikan data sesi, identitas, atau kapabilitas RBAC **wajib** termasuk dalam aturan `NetworkOnly` di `next.config.ts` (`/api/auth*`, `/api/users*`, `/api/ga/outsource-users*`, `/api/outsource/capabilities*`, `*capabilities`) dan mengirim `Cache-Control: private, no-store` agar tidak tersaji basi lintas akun pada perangkat bersama.

