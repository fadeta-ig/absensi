# Coding Conventions — WITS (Wijaya Integrated Talent System)

> **Purpose**: How code is normally written.  
> **Source of Truth**: Established patterns in `src/` and project styling.  
> **Last Verified**: 2026-12-14  

Dokumen ini memuat standar konvensi koding, struktur file, pola error handling, dan pola implementasi yang sudah mapan dalam codebase ini.


---

## 1. Naming Conventions

### File & Direktori
- **API Routes**: Mengikuti standar Next.js App Router: `src/app/api/[module]/route.ts` atau `src/app/api/[module]/[id]/route.ts`.
- **Halaman & Layout**: `page.tsx`, `layout.tsx`, `loading.tsx`.
- **Domain Services**: CamelCase dengan akhiran `Service.ts` (contoh: `attendanceService.ts`, `birthdayService.ts`, `bpjsService.ts`).
- **Komponen React**: PascalCase (contoh: `Employee360View.tsx`, `ConfirmModal.tsx`, `CompanyCalendarFull.tsx`).
- **Hooks Kustom**: CamelCase diawali `use` (contoh: `useAuth.ts`, `useToast.ts`).
- **Modul Utilitas**: CamelCase (contoh: `timezone.ts`, `networkValidator.ts`, `datePresets.ts`).

### Basis Data & Prisma
- **Model Prisma**: PascalCase (contoh: `Employee`, `UserAccount`, `AttendanceRecord`).
- **Tabel Basis Data**: Snake_case dalam bentuk jamak melalui anotasi `@@map` (contoh: `employees`, `user_accounts`, `attendance_records`).
- **Field Model**: CamelCase pada skema Prisma, di-map ke snake_case pada basis data melalui `@map` (contoh: `employeeId String @map("employee_id")`, `passwordHash String @map("password_hash")`).
- **Foreign Keys**: Anotasi eksplisit nama index/constraint `map: "idx_..."` atau `map: "..._fkey"`.

### Variabel & Fungsi
- **Fungsi & Variabel**: camelCase (contoh: `calculateDistance`, `isOfficeWifiNetwork`, `activeSession`).
- **Konstanta Global & Enums**: UPPER_SNAKE_CASE (contoh: `OFFICE_ALLOWED_IPS`, `SYSTEM_ROLES`, `PERMISSIONS`).
- **Tipe & Interface**: PascalCase (contoh: `SessionPayload`, `UserPrincipal`, `AttendanceRecord`).

---

## 2. Project Structure Conventions

Kode sumber diorganisasikan dalam folder `src/` dengan pembagian peran yang tegas:

```
src/
├── app/                  # Next.js App Router (Halaman, Layout, dan API Endpoints)
│   ├── page.tsx          # Halaman utama login & redirect sesuai portal
│   ├── dashboard/        # HR Admin Portal UI (/dashboard/*)
│   ├── ga/               # General Affairs Portal UI (/ga/*)
│   ├── employee/         # Employee Mobile PWA Portal UI (/employee/*)
│   ├── outsource/        # Portal terisolasi akun Outsource (/outsource/*)
│   ├── cleaning/         # Portal operasional petugas inspeksi kebersihan (/cleaning/*)
│   └── api/              # 37 modul REST API backend (246 route handler)
├── components/           # Komponen UI bersama (React)
│   ├── dashboard/        # Komponen khusus dashboard HR
│   ├── ui/               # Primitif shadcn / Radix UI
│   └── ...               # Komponen modal, form, dan kartu
├── features/             # Fitur mandiri dengan scoped components & styles (`features/employee`, `features/ga`)
├── hooks/                # Kumpulan kustom React hooks
├── lib/                  # Backend utilities, security, service layer, dan client helpers
│   ├── constants/        # Nilai konstan aplikasi
│   ├── middleware/       # API guard, sanitasi, rate limit, dan guard equipment
│   ├── security/         # Enkripsi AES-256-GCM dan hashing PII (`pii.ts`)
│   ├── services/         # 70+ Domain Services (termasuk `assets/`, `assetTickets/`, `bulk-import/`)
│   ├── validations/      # Skema validasi Zod (`validationSchemas.ts`)
│   ├── auth.ts           # Logika sesi dan enkripsi JWT (jose)
│   ├── logger.ts         # Logger Winston terpusat
│   └── prisma.ts         # Singleton client Prisma
├── proxy.ts              # Route guard Edge Runtime (Next.js 16)
└── types/                # Definisi tipe TypeScript global
```

---

## 3. Error Handling Patterns

Aplikasi mewajibkan pola penanganan error yang konsisten di semua API route:

### Pola Standar API Route Handler
```typescript
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, unauthorizedResponse, forbiddenResponse, validateBody, serverErrorResponse } from "@/lib/middleware/apiGuard";
import { mySchema } from "@/lib/validations/validationSchemas";
import { doSomethingService } from "@/lib/services/myService";

export async function POST(request: NextRequest) {
    // 1. Verifikasi Sesi
    const session = await requireAuth();
    if (!session) return unauthorizedResponse();

    // 2. Otorisasi Peran / Izin
    if (!session.permissions.includes("hr.manage")) {
        return forbiddenResponse();
    }

    try {
        // 3. Sanitasi & Validasi Input (Zod)
        const result = await validateBody(request, mySchema);
        if ("error" in result) return result.error;
        const body = result.data;

        // 4. Eksekusi Logika Bisnis di Service Layer
        const data = await doSomethingService(body, session);

        // 5. Respons Berhasil
        return NextResponse.json({ success: true, data });
    } catch (err) {
        // 6. Tangani Error Server dengan Logging Terpusat
        return serverErrorResponse("MyModulePOST", err, { userId: session.userId });
    }
}
```

### Karakteristik Respons Error:
- **400 Bad Request**: `{ error: "Data tidak valid", details: ["pesan error 1", "pesan error 2"] }`
- **401 Unauthorized**: `{ error: "Sesi Anda telah berakhir. Silakan login kembali." }` (menghapus cookie `session`).
- **403 Forbidden**: `{ error: "Anda tidak memiliki akses untuk melakukan tindakan ini." }`
- **500 Internal Server Error**: `{ error: "Terjadi kesalahan pada server. Silakan coba lagi." }` (stack trace dan detail internal dicatat ke Winston, *tidak pernah* dikirim ke browser).

### Pemetaan Domain Error (contoh: `EquipmentError` di `src/lib/services/equipmentService.ts`):
- Service melempar typed error `new EquipmentError(pesan, statusCode)` untuk kegagalan domain yang boleh dilihat klien (404 data tidak ada, 409 konflik status, 422 prasyarat tidak terpenuhi, 403 otorisasi).
- Route menangkapnya sebelum fallback: `if (err instanceof EquipmentError) return NextResponse.json({ error: err.message }, { status: err.statusCode });`, lalu `serverErrorResponse()` hanya untuk error tak terduga.
- Respons sukses memakai envelope `{ success: true, data }`; pembuatan resource memakai status `201` (contoh: `POST .../equipment/evidence`).

---

## 4. Established Implementation Patterns

- **Tanggal/jam di UI**: gunakan `formatDisplayDate`, `formatDisplayTime`, atau `formatDisplayDateTime` dari `@/lib/utils` untuk tampilan tanggal Indonesia dan jam WIB. `formatDisplayTime` menerima instant ISO maupun jam legacy `HH:mm`; timestamp tampil dengan label WIB. Helper transport/storage (`toISOOrNull`, date-key) tetap dipertahankan. Jangan mencetak instant ISO mentah ke antarmuka pengguna.
- **Kontrak penyimpanan UTC (wajib)**: semua kolom `DateTime` di database disimpan dalam **UTC**; konversi ke WIB hanya terjadi di lapisan tampil via helper `@/lib/timezone` atau `@/lib/utils` di atas. Lihat gotcha + bukti terverifikasi di `docs/GOTCHAS.md` §10 (kasus paraf cleaning: `11:43 UTC` = `18:43 WIB`). Query SQL manual wajib `CONVERT_TZ(col,'+00:00','+07:00')` atau dilabeli UTC.

1. **Pemisahan Antara Akun Pengguna (`UserAccount`) dan Profil Pegawai (`Employee`)**:
   - Akun admin dapat berdiri sendiri di `UserAccount` tanpa keharusan memiliki entitas `Employee`.
   - Pegawai memiliki relasi 1-ke-1 opsional dengan `UserAccount` untuk login portal mandiri.

2. **Sanitasi Otomatis Sebelum Validasi (XSS Prevention)**:
   - Fungsi `validateBody()` secara otomatis memanggil `sanitizeObject()` yang menyaring tag HTML dari string sebelum di-parse oleh skema Zod.

3. **Enkripsi PII Dua Lapis (Encryption + Blind Index)**:
   - Data identitas sensitif (NIK, BPJS, No Rekening) dienkripsi dengan AES-256-GCM (`enc:v1:...`).
   - Nilai hash HMAC-SHA256 (`*_hash`) disimpan di kolom terpisah untuk menjamin keunikan (*unique constraint*) dan pencarian cepat.

4. **Edge Runtime Proxy**:
   - Next.js 16 menggunakan file `src/proxy.ts` yang mengekspor fungsi `proxy()`. File ini ringan dan tidak menggunakan Node module yang tidak kompatibel dengan Edge Runtime.

5. **Standarisasi Shared UI Table Primitives (`src/components/ui/table.tsx`)**:
   - Seluruh tabel di modul HR Dashboard, General Affairs (GA), dan Shared Components wajib menggunakan primitif tabel terpadu (`Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableRow`, `TableCell`, `TableCaption`).
   - Dilarang menulis tag mentah `<table>`, `<th>` dengan kelas terisolasi atau hardcoded hex (seperti `#F9FAFB`) pada halaman fitur baru; seluruh styling tabel mengacu pada CSS variables token (`var(--secondary)`, `var(--border)`, `var(--text-muted)`).

6. **Standarisasi Manajemen Status Tabel & Pagination (`useTablePagination`)**:
   - Komponen tabel data wajib mempertahankan posisi pagination dan preferensi pengguna (`pageSize`) menggunakan hook terpusat `@/hooks/useTablePagination`.
   - **URL Query Synchronization**: Posisi halaman diselaraskan ke parameter URL (`?page=...&limit=...`) sehingga aman saat refresh (F5), navigasi *back/forward*, dan dapat di-bookmark/dishare.
   - **Persistent User Preference**: Nilai `pageSize` disimpan di `localStorage` per modul (`hris_pagesize_<key>`), dan nilai `page` terakhir diingat via `sessionStorage`.
   - **Smart Clamping**: Berkurangnya baris data karena penghapusan/koreksi dibatasi dengan cerdas (`Math.min(currentPage, totalPages)`), dilarang melempar paksa pengguna ke halaman 1 kecuali pada perubahan kata kunci pencarian atau filter utama.
   - **Jump-to-Page Navigation**: Komponen `DataTablePagination` menyediakan input lompat halaman otomatis ketika total halaman melebihi 5.

7. **Standarisasi Aksi Massal Antarmuka Data (`BulkActionBar` & Status-Aware Mutation)**:
   - **Status Eligibility Breakdown**: Komponen `BulkActionBar` (`@/components/ui/BulkActionBar`) wajib menyertakan prop `subtitle` untuk membedakan jumlah baris yang memenuhi syarat (*eligible*) vs yang dilewati (*skipped/ineligible*).
   - **Dynamic Action Counts & Disabled State**: Tombol aksi massal wajib menampilkan jumlah pasti data yang akan diproses (contoh: `Setujui (X Pending)`, `Kirim Password (X)`, `Generate Terpilih (X Belum)`) dan dinonaktifkan (`disabled`) jika data eligible adalah 0.
   - **Double-Submit Prevention & Confirmation Dialog**: Seluruh aksi mutasi massal wajib dilindungi dialog konfirmasi terpadu (`useConfirm`) dan guard eksekusi awal (`if (processing) return;`) untuk mencegah *race conditions*.
   - **Partial-Failure Resilience**: Pada pemrosesan loop/batch asinkron, hanya ID baris yang sukses yang dihapus dari `selectedIds`; ID yang gagal tetap berstatus terpilih (*selected*) sehingga pengguna dapat mencoba kembali (*retry*) tanpa harus mengulang seleksi manual dari awal.
   - **Silent Execution Mode**: Handler aksi induk yang dipanggil berulang dalam loop mutasi massal wajib mendukung opsi `{ silent: true }` untuk mencegah banjir notifikasi (*toast storm*) dan mengembalikan boolean status keberhasilan pemrosesan.

8. **Standarisasi Konfigurasi Tema (Default Light Mode & Preferensi Pengguna)**:
   - **Default Light Mode**: Aplikasi secara default menggunakan Mode Terang (`defaultTheme="light"`, `enableSystem={false}` pada `ThemeProvider` di `src/app/layout.tsx`) untuk seluruh pengunjung baru.
   - **Penyimpanan Preferensi Persisten**: Ketika pengguna beralih ke Mode Gelap (*Dark Mode*) melalui tombol `ThemeToggle`, preferensi tersebut otomatis disimpan di `localStorage` peramban dengan kunci `"theme"`.
   - **Pemulihan Otomatis**: Pada kunjungan/muat ulang berikutnya, `next-themes` secara otomatis memulihkan mode gelap yang dipilih pengguna tanpa kedipan (*anti-FOUC* via script inline di `<head>`).

9. **Standarisasi Kalender Global (1 Core Engine, Provider Plug-in, Multi-View UI)**:
   - Jangan membuat komponen kalender bulanan informasi baru dari nol. Seluruh kalender informasi lintas portal wajib memakai core engine bersama di `src/lib/calendar/` (`types.ts`, `monthGrid.ts`), hook `useCompanyCalendar`, dan endpoint `GET /api/calendar/events`.
   - **Cara mendaftarkan modul baru ke Kalender Global**:
     1. Tambahkan identifier sumber di `CALENDAR_EVENT_SOURCES` / `CALENDAR_DB_SOURCES` (`src/lib/calendar/types.ts`).
     2. Buat file provider yang mengimplementasikan `CalendarEventProvider` di `src/lib/calendar/providers/<modul>CalendarProvider.ts` dengan aturan privasi per `ctx.scope` (`employee`, `hr`, dll.).
     3. Daftarkan provider di `CALENDAR_PROVIDERS` pada `src/lib/services/companyCalendarService.ts`.
   - Seluruh varian UI (`CompanyCalendarCompact` untuk mobile/widget dan `CompanyCalendarFull` untuk desktop) otomatis menampilkan sumber baru melalui renderer standar + fallback generik, dengan isolasi error `Promise.allSettled` dan otorisasi ketat di server.
   - **CSS Variables Mapping**: Seluruh komponen antarmuka wajib mengacu pada token variabel CSS di `src/app/globals.css` (`:root` untuk mode terang dan `.dark` untuk mode gelap) dengan konfigurasi Tailwind `darkMode: "class"`.

10. **Standarisasi Komponen Scoped per Domain Dipakai Lintas Portal (contoh: `src/components/equipment/`)**:
    - Komponen domain (`EquipmentEvidencePanel`, `EquipmentStatusBadge`) dan primitif pencarian bersama di `src/components/ui/` (`EmployeeSearchPicker`, `EquipmentSearchField`) ditulis sekali dan dipakai ulang lintas portal (`/ga`, `/employee`, `/outsource`); dilarang menduplikasi panel/badge per portal.
    - Styling memakai token CSS (`var(--border)`, `var(--secondary)`, `var(--text-muted)`, atau utilitas `text-muted-foreground`); notifikasi memakai `useToast` dari `@/components/Toast`.

11. **Standarisasi Upload Multipart Bukti Foto (contoh: equipment evidence)**:
    - Route memakai `parseFormData()` dari `apiGuard.ts`; sebelum body dibaca, `Content-Length` dibandingkan dengan batas dari setting (`upload.equipmentEvidence.maxMb`, toleransi overhead multipart) dan ditolak `413` bila melebihi.
    - Klaim MIME klien tidak dipercaya: service memvalidasi magic-byte JPEG (SOI `FFD8` … EOI `FFD9`) dan batas ukuran, menyimpan dengan nama acak `randomUUID().jpg` memakai flag `wx`, dan mencatat hash SHA-256.

12. **Standarisasi Primitif Visual Portal Employee (`src/components/ui/`)**:
    - Halaman `/employee/**` wajib memakai `PageHeader` untuk judul halaman, `StatusBadge` untuk badge status, `EmptyState` untuk keadaan kosong, `StateCard` untuk loading/error satu blok, `ListSkeleton` untuk placeholder daftar, dan `SectionCard` untuk section berkartu. Jangan menulis ulang header, badge, skeleton, atau empty state per halaman. Pengecualian terdaftar: judul yang menyatu di dalam kartu detail alat (`equipment`, `equipment/approvals/[id]`, `equipment/overview/[id]`) tetap memakai markup kartu karena membawa badge perusahaan.
    - `StatusBadge` hanya menerima tone semantik (`neutral`, `info`, `progress`, `success`, `warning`, `danger`) yang dipetakan ke token `var(--…)`; palet Tailwind mentah tidak dipakai untuk status di halaman fitur. Teks `danger` memakai `var(--destructive-text)` karena `var(--destructive)` dipakai sebagai warna fill solid.
    - Peta status per domain tetap dimiliki halaman (`STATUS_MAP`, `STATUS_CONFIG`, `getStatusInfo`) dan hanya menerjemahkan status domain ke tone; jangan menduplikasi kelas warna di peta tersebut. Peta yang dipakai lebih dari satu komponen tinggal di modul domain (contoh `visits/visitTypes.ts`).
    - **Alpha pada token wajib memakai `color-mix`.** Tailwind 3.4 tidak menghasilkan CSS untuk `bg-[var(--x)]/10`; gunakan `bg-[color-mix(in_srgb,var(--x)_10%,transparent)]`. Varian `hover:`/`focus:` ikut bekerja dengan bentuk ini.
    - **Hanya `primary` dan `accent` terdaftar di `tailwind.config.js`.** Kelas seperti `text-destructive`, `bg-success/10`, atau `border-warning` tidak menghasilkan CSS; token semantik lain wajib ditulis sebagai arbitrary value `text-[var(--destructive-text)]`, `bg-[var(--success-bg)]`, dan seterusnya.
    - Seluruh rute `src/app/employee/**` sudah memakai primitif ini; rute baru wajib mengikuti pola beranda (`src/app/employee/page.tsx`) sebagai acuan visual.

13. **Standarisasi Form Persistence Portal Employee (`src/lib/formPersistence.ts`, `src/hooks/useEmployeeDraft.ts`)**:
    - Seluruh form input relevan di `/employee/**` wajib memakai `useEmployeeDraft` dengan owner scope dari `EmployeeDraftProvider` (dipasang di `src/app/employee/layout.tsx`) dan indikator inline ringan `DraftNotice` (`@/components/ui/DraftNotice`). Komponen bersama lintas portal (contoh: `GreetingSettingsPanel`, `AppointmentFormModal`, `EquipmentEvidencePanel`) secara otomatis menonaktifkan persistensi saat `useEmployeeDraftOwner()` bernilai `null` di luar portal employee.
    - **Isolasi Akun & Kunci**: Setiap draf disimpan pada `localStorage` dengan prefiks `wits:emp-draft:v1:` yang menyertakan `owner` (`userId::employeeId`) baik di kunci maupun di amplop JSON, dibersihkan lintas akun via `syncActiveDraftOwner()` saat sesi aktif berubah, dan dihapus seluruhnya via `clearAllEmployeeDrafts()` pada logout eksplisit (`useEmployeeLogout`, `ChangePasswordCard`, event `logout` di `EmployeeLayout`).
    - **Perlindungan Data Basi (Edit Forms)**: Form pengubahan data resmi wajib mengirim `baseline` (snapshot server saat edit dimulai) agar draf lokal basi tidak pernah menimpa data server yang lebih baru.
    - **Pengecualian Keamanan & Integritas**: Dilarang menyimpan kata sandi (`ChangePasswordCard`), telemetri anti-fraud live (kamera/GPS/Wi-Fi presensi & GPS/foto mentah kunjungan), tanda tangan biometrik + persetujuan hukum (`SignaturePad` / `cleaning/approvals`), serta biner/base64 file unggahan. Untuk form berlampiran, simpan hanya metadata ringan nama/jumlah file guna menampilkan pengingat pilih ulang.
