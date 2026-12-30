# Codebase Map — WITS (Wijaya Integrated Talent System)

> **Purpose**: Peta repository dan lokasi implementation penting.  
> **Source of Truth**: Struktur file dan direktori aktual repository.  
> **Last Verified**: 2026-12-30

Dokumen ini menyediakan peta mental komprehensif mengenai struktur repository, batas-batas modul, tanggung jawab layer, dan lokasi file implementasi penting bagi AI agent dan pengembang.

---

## 1. Overview Struktur Direktori

```text
hriswig/
├── prisma/                    # Schema database Prisma & script seeding
├── public/                    # Aset statis browser (icons, manifest, logo, uploads)
├── src/                       # Kode sumber aplikasi utama
│   ├── app/                   # Next.js 16 App Router (halaman, layout, & API routes)
│   │   ├── api/               # Endpoint backend API RESTful (39 submodul, 265 route.ts)
│   │   ├── cleaning/          # Portal operasional petugas inspeksi kebersihan
│   │   ├── dashboard/         # Portal manajemen HR & Super Admin
│   │   ├── employee/          # Portal mandiri karyawan (Employee Self-Service)
│   │   ├── ga/                # Portal operasional General Affairs & Aset
│   │   ├── outsource/         # Portal terisolasi akun Outsource (E-Checklist Cleaning & Equipment)
│   │   ├── scan/              # Halaman publik info aset hasil pindai QR (`/scan/[id]`)
│   │   ├── uploads/           # Route penyajian berkas unggahan lokal
│   │   ├── layout.tsx         # Root layout aplikasi (HTML shell, ThemeProvider, Toast)
│   │   └── page.tsx           # Entry point halaman login & redirect portal sesuai role
│   ├── components/            # Komponen antarmuka React
│   │   ├── appointments/      # Komponen E-Meeting, ruang rapat, dan picker peserta
│   │   ├── calendar/          # Kalender Global (Compact, Full, NationalHolidayBadge)
│   │   ├── cleaning/          # Komponen inspeksi kebersihan bersama (evidence panel)
│   │   ├── dashboard/         # Komponen spesifik portal HR
│   │   ├── employee/          # Context & komponen portal employee (`EmployeeDraftContext`, Stressmeter)
│   │   ├── employee-form/     # Form multi-step profil dan data karyawan
│   │   ├── equipment/         # Komponen inspeksi alat produksi (badge, evidence, settings)
│   │   ├── ga/                # Komponen manajemen GA (termasuk `OutsourceUsersPanel`)
│   │   ├── green-meeting/     # Badges & rekap Green Meeting
│   │   ├── greeting/          # Panel pengaturan sapaan & kurasi quotes karyawan
│   │   ├── layout/            # Komponen shell (`AppShell`, `EmployeeNotificationPanel`)
│   │   ├── monitoring/        # Panel pemantauan cuti & lembur tim atasan
│   │   ├── news/              # Sheet & context pembaca berita WITS News
│   │   ├── stressmeter/       # Tab analitik & kotak curhat Stressmeter HR
│   │   └── ui/                # UI primitives (Radix UI / Tailwind styled, Table, Modal, Sheet)
│   ├── features/              # Modul fitur terisolasi (`features/employee`, `features/ga`)
│   ├── hooks/                 # Custom React hooks (calendar, draft, pagination, debounced search, dll.)
│   ├── lib/                   # Utilitas backend, middleware guard, keamanan, & services
│   │   ├── calendar/          # Engine kalender murni TS (`types.ts`, `monthGrid.ts`, `providers/`)
│   │   ├── constants/         # Nilai konstan aplikasi & sistem
│   │   ├── middleware/        # Helper otentikasi & guard (`apiGuard.ts`, `equipmentGuard.ts`, `rateLimit.ts`, `sanitize.ts`)
│   │   ├── security/          # Enkripsi PII & blind index (`pii.ts`)
│   │   ├── services/          # Layer logika bisnis dan domain database (70 file + 5 submodul)
│   │   ├── types/             # Definisi tipe domain (`asset.ts`)
│   │   ├── utils/             # Utilitas formatters & generator template Excel
│   │   ├── validations/       # Skema validasi Zod (`validationSchemas.ts`)
│   │   ├── auth.ts            # Logika JWT session Node runtime & pencabutan sesi
│   │   ├── clientErrors.ts    # Helper parse & pelaporan error HTTP di sisi klien
│   │   ├── fileMagic.ts       # Validasi magic-byte berkas unggahan
│   │   ├── formPersistence.ts # Engine draf form portal employee (owner-scoped, TTL, baseline)
│   │   ├── gpsValidator.ts    # Validasi koordinat dan geofencing Haversine
│   │   ├── networkValidator.ts# Validasi IP Citranet dan subnet Wi-Fi kantor
│   │   ├── permissions.ts     # Definisi permission atomik dan role RBAC
│   │   ├── prisma.ts          # Singleton PrismaClient database client
│   │   └── timezone.ts        # Utilitas normalisasi tanggal & zona waktu WIB
│   ├── proxy.ts               # Next.js 16 Edge Runtime Route Guard
│   └── types/                 # Definisi TypeScript global & deklarasi modul
├── storage/                   # Penyimpanan file lokal (`visit-photos`, `bast-documents`, `cleaning-evidence`, `equipment-evidence`, `equipment-qc-evidence`, `task-submissions`, `attendance-photos`, `avatars`, `leave-attachments`, `signatures`, `capa-signatures`, `spt-scans`)
└── tests/                     # Suite pengujian otomatis Vitest
    ├── api/                   # Integration tests endpoint API
    ├── services/              # Unit tests service logika bisnis
    └── utils/                 # Helper pengujian dan mock data
```

---

## 2. Application Entry Points

### A. Edge Runtime Route Guard
- **File**: `src/proxy.ts`
- **Purpose**: Menjaga seluruh rute halaman sebelum request mencapai React Server Component.
- **Responsibility**: Mengekstrak cookie `session`, memverifikasi tanda tangan JWT via library `jose`, memeriksa kecocokan permission/role rute, dan mengarahkan pengguna yang tidak berhak ke halaman login atau unauthorized.
- **Relationships**: Dipanggil oleh engine Next.js 16 pada setiap request halaman publik/terproteksi.

### B. Root Layout & UI Shell
- **Files**: `src/app/layout.tsx`, `src/app/page.tsx`, `src/components/LoginPageView.tsx`, `src/components/QualityPolicyModal.tsx`, `src/components/PasskeyLoginButton.tsx`, `src/components/LoginOfficeShowcase.tsx`, `src/components/ChristmasDecorations.tsx`, `src/components/SeasonalPortalEffects.tsx`, `src/components/layout/AppShell.tsx`, `src/lib/constants/seasonalTheme.ts`, `public/assets/login-office-2d.webp`, `public/assets/login-office-christmas-2d.webp`, `public/assets/login-mobile-christmas-wreath.webp`, `public/assets/login-mobile-christmas-horizon.webp`
- **Purpose**: Membungkus seluruh aplikasi web Next.js, gerbang masuk utama WITS, dan shell portal bersama.
- **Responsibility**: Mengatur HTML shell, viewport PWA, metadata judul, font, dan context providers (`ThemeProvider`, `ConfirmModal`, `ToastContainer`). Halaman `/` (`src/app/page.tsx` → `LoginPageView.tsx`) menggunakan tata letak **Swiss International Style** mobile-first (`min-h-[100dvh]` satu layar penuh tanpa scroll vertikal pada seluler `< lg`, split-grid asimetris 12 kolom pada desktop `lg:` dengan `LoginOfficeShowcase` + `SwissWibClock` jam analog WIB live dan emblem WIG & MKI tanpa teks pengisi), dikendalikan oleh saklar tema musiman tunggal `ACTIVE_SEASONAL_THEME` di `src/lib/constants/seasonalTheme.ts` (`"default"` memakai `login-office-2d.webp` di desktop; `"christmas"` sementara memakai `login-office-christmas-2d.webp` khusus panel desktop, sementara mobile `< lg` tidak memuat ilustrasi kantor agar bebas scroll vertikal dan dihiasi `ChristmasGarlandLights` overlay di bawah header, `ChristmasSantaSleigh` melintas di atas, `MobileChristmasWreath` memakai `login-mobile-christmas-wreath.webp` di samping judul form dengan tambahan tinggi `0px`, `MobileChristmasHorizon` memakai `login-mobile-christmas-horizon.webp` menempel di atas footer ringkas, `ChristmasCornerScene` khusus desktop, serta `ChristmasSnowfall` 3-layer tanpa teks ucapan). Komponen global reusable `SeasonalPortalEffects` terpasang opsional pada `AppShell` lewat prop `seasonalTheme` (`print:hidden`, `pointer-events-none`) dan saat ini diaktifkan khusus pada portal karyawan (`src/app/employee/layout.tsx`), sekaligus menghiasi tepi atas `MobileBottomNav` dengan selimut salju custom SVG `ChristmasBottomNavSnow` (salju 3D + es gantung, pohon Natal & kado, daun holly, manusia salju melambai & permen tongkat, serta kilau bintang salju — otomatis nonaktif bila `ACTIVE_SEASONAL_THEME = "default"`), sedangkan portal admin/GA/outsource/cleaning (`WIG001`/`WIG002`) tetap polos. Gerbang persetujuan wajib formal `QualityPolicyModal` (berbasis `AccessibleModal` dengan reference-counted background scroll lock pada `html`/`body` + `overscroll-contain`) tampil sebagai sheet layar penuh satu-kontainer scroll di mobile (`< 640px`, seluruh area layar bebas digulir tanpa jebakan kotak dalam, dilengkapi progres baca, tombol `Ke bawah`, & `IntersectionObserver`) dan modal terpusat di desktop (`sm:`), mendukung mode baca ulang `reviewOnly`, validasi inline berbahasa Indonesia, dan `PasskeyLoginButton` (pemisah `atau` kondisional `showDivider`).

---

## 3. UI & Application Layers

### A. Portal Manajemen HR (`src/app/dashboard/`)
- **Purpose**: Panel kendali untuk Super Admin dan Admin HR.
- **Responsibility**: Pengelolaan data master pegawai, persetujuan cuti & lembur, monitoring presensi harian, kalkulator penggajian (payroll), penghitungan pajak PPh 21 TER, rekapitulasi iuran BPJS, dan manajemen akun pengguna.
- **Important Files**:
  - `src/app/dashboard/employees/page.tsx`: Katalog dan tabel direktori karyawan.
  - `src/app/dashboard/attendance/page.tsx` & `exportAttendance.ts`: Monitoring presensi harian, rekap kehadiran, dan helper ekspor Excel/PDF lazy-loaded terpusat (termasuk bulk export `BulkActionBar` di tab Log, Belum Hadir, dan Koreksi).
  - `src/app/dashboard/overtime/page.tsx` & `exportOvertime.ts`: Manajemen perintah/pengajuan lembur HR (3 alur + `StepperTimeline` + Tandai Diketahui HR, filter Karyawan, Per Bulan, & Rentang Tanggal, peringatan non-blocking Pasal 26) serta helper ekspor **PDF & Excel per karyawan berformat identik** (A4 Landscape, 1 karyawan = 1 halaman PDF / 1 worksheet `ExcelJS` dengan blok `Nama`/`Jabatan`/`Skema Kerja`, merge vertikal `Upah per Bulan`/`Upah per Jam`, sub-kolom `Perhitungan Lembur Hari Kerja` `1`/`2-dst` & `Hari Libur` adaptif 6 hari `1-7`/`8`/`9-dst` atau 5 hari `1-8`/`9`/`10-dst` termasuk hari terpendek, `TOTAL JAM LEMBUR`, pengisian otomatis nominal Rp PP 35/2021 jika gaji master > 0 atau dikosongkan jika gaji = 0, serta rumus Excel aktif PP 35/2021 siap edit manual) secara lazy-loaded melalui tombol header maupun `BulkActionBar` (seleksi tersinkron dengan filter aktif).
  - `src/app/dashboard/overtime-calculator/page.tsx`: Simulasi kalkulator lembur penuh PP No. 35 Tahun 2021 (Pasal 26–33: upah bulanan + aturan lantai 75% tunjangan tidak tetap, upah harian ×25/×21, satuan hasil vs UMK/UMP, hari kerja terpendek 6 hari, serta breakdown per tier & per jam) berbagi engine tunggal `overtimeCalcService.ts`.
  - `src/app/dashboard/master-payroll/` (`page.tsx`, `types.ts`, `components/{PayrollComponentsTab,EmployeePayrollTab,AttendancePenaltyTab}.tsx`): Pusat Pengaturan Payroll 3 tab (Komponen Gaji, Gaji Karyawan pindahan dari `EmployeeForm`, serta Aturan Potongan Kehadiran custom IDR/hari, prorata, pengecualian cuti/libur nasional, & override per karyawan).
  - `src/app/dashboard/payroll/page.tsx`: Pemrosesan dan penerbitan slip gaji bulanan (Tab Rekap dengan estimasi potongan kehadiran batch, Buat Slip Gaji dengan rentang `Periode Penggajian` default cut-off 29–28, `Jumlah Hari Kerja` efektif & auto-isi potongan kehadiran yang tetap editable, Riwayat + cetak PDF tunggal/kolektif format resmi PT WIG via `src/lib/exportPayslipPdf.ts` dan helper format `src/lib/payslipFormat.ts`).
  - `src/app/dashboard/users/page.tsx`: Manajemen akun login sistem dan role RBAC.
  - `src/app/dashboard/capa-settings/page.tsx`: Pengaturan daftar akun Tim QA/APJ & Kepala Bagian Quality untuk modul CAPA Internal (`WIG001` / `user.manage`) — saat ini terkunci (`CapaComingSoonCard`) oleh `CAPA_INTERNAL_ENABLED = false`.
  - `src/app/dashboard/surat-tugas/` (`page.tsx`, `create/page.tsx`, `[id]/page.tsx`, `exportSptRecap.ts`, `components/{SptFormEditor,SptTiersTab,SptSettingsTab}.tsx`): Modul **Surat Perintah Tugas (SPT) & Lampiran Biaya Perjalanan Dinas** eksklusif `WIG001` (daftar + KPI + `BulkActionBar` Excel/PDF, form buat/edit, detail pratinjau Hal. 1 & Hal. 2 + cetak PDF TTD basah + unggah scan basah, Master Golongan Tarif & pemetaan jabatan, serta pengaturan kop WIG/MKI & nomor awal tahunan).

### B. Portal Mandiri Karyawan (`src/app/employee/`)
- **Purpose**: Aplikasi antarmuka responsif (PWA) untuk staf dan karyawan umum.
- **Responsibility**: Presensi harian 3-faktor (Wi-Fi/GPS/Selfie), pengajuan cuti, pengajuan koreksi presensi, pelaporan kunjungan dinas luar (visit), akses slip gaji mandiri, dan monitoring tim subordinat.
- **Important Files**:
  - `src/app/employee/attendance/page.tsx`: Halaman clock-in / clock-out terpadu dengan kamera selfie.
  - `src/app/employee/visits/page.tsx`: Formulir pelaporan kunjungan klien dan unggah foto bukti.
  - `src/app/employee/leave/page.tsx`: Pengajuan dan riwayat saldo cuti tahunan.
  - `src/app/employee/payslip/page.tsx`: Daftar, detail, dan unduh PDF slip gaji format resmi PT WIG milik karyawan sendiri.
  - `src/app/employee/news/page.tsx`: Papan pengumuman dan berita internal perusahaan dengan filter kategori + `Khusus Anda` (`SELECTED`), pemisahan bagian `Disematkan oleh HR` vs `Berita Terbaru` (`src/lib/newsSort.ts`), dan sheet detail `NewsDetailSheet`.
  - `src/app/employee/schedule/page.tsx`: Jadwal shift kerja karyawan 14 hari ke depan.
  - `src/app/employee/my-tasks/` (`page.tsx`, `create/page.tsx`, `[id]/page.tsx`, `monitoring/page.tsx`): Pusat Tugas Satu Pintu (tab `Daftar Tugas` untuk sumber `APPOINTMENTS`/`OPERASIONAL`/`ASSET_TICKET`/`CAPA_INTERNAL` + tab `CAPA Internal` di `?view=capa` yang memuat `CapaWorkspaceSection`), pembuatan terpusat (`Operasional`, `CAPA Internal`, placeholder `CAPA Eksternal`), ruang kerja detail, dan Pantau Tugas.
  - `src/app/employee/capa/` (`page.tsx` redirect ke `/employee/my-tasks?view=capa`, `[id]/page.tsx` detail dokumen) & `src/features/employee/components/capa/` (`CapaWorkspaceSection.tsx`, `CapaRequestForm.tsx`, `CapaEmployeePicker.tsx`, `CapaSettingsCard.tsx`, `CapaComingSoonCard.tsx`): Ruang kerja & komponen CAPA Internal kop dinamis `MKI` / `WIG` (`MKI/QA/R/011` & `WIG/QA/R/011`), dikendalikan satu feature gate di `src/lib/constants/capaFeature.ts` (`CAPA_INTERNAL_ENABLED = false` — terkunci "Segera Hadir", guard server di `src/lib/services/capa/featureGuard.ts`, panduan di `docs/specs/CAPA_INTERNAL_STATUS.md`). Highlight sidebar tunggal `Tugas Saya` didukung `alsoMatchPaths` + `excludeMatchPaths` di `src/components/layout/AppShell.tsx`.
  - `src/app/employee/asset-tasks/page.tsx`: Penanganan delegasi tiket aset/SIM oleh karyawan penerima delegasi.
  - `src/app/employee/anonymous-sharing/page.tsx`: Ruang berbagi/curhat anonim Stressmeter ke HR.
  - `src/app/employee/green-meeting/page.tsx`: Pemantauan notulensi rapat, tindak lanjut tugas pribadi/departemen, dan transparansi presensi unit dengan antarmuka mobile-first responsif (zero-leak).
  - `src/app/employee/equipment/page.tsx`: Daftar unit alat produksi (drilldown perusahaan → produk → alat) dan entry inspeksi harian karyawan.
  - `src/app/employee/equipment/overview/`: Ringkasan status inspeksi per unit (`page.tsx` + `overview/[id]/page.tsx` sekaligus detail aksi final approval).
  - `src/app/employee/equipment/approvals/`: Antrean dan detail verifikasi QC (`page.tsx` + `approvals/[id]/page.tsx`).
  - `src/app/employee/equipment/approval-queue/page.tsx`: Antrean persetujuan final approver (`DONE/APPROVED/ALL`) menuju `overview/[id]?from=approval-queue`.
  - `src/app/employee/equipment/settings/page.tsx`: Panel Pengaturan Peralatan berbasis scope untuk karyawan PIC delegasi yang ditunjuk WIG002 (Server Component guard + shared `EquipmentSettingsPanel`).
  - `src/app/employee/greeting-settings/page.tsx`: Editor aturan sapaan & kurasi quotes karyawan (tab `Aturan Sapaan` | `Quotes Karyawan`) untuk karyawan yang ditunjuk WIG002.

### C. Portal General Affairs (`src/app/ga/`)
- **Purpose**: Panel operasional tim GA untuk pengelolaan aset korporat, Green Meeting, dan Inspeksi Harian.
- **Responsibility**: Registrasi aset, mutasi/BAST, inspeksi, servis, tiket, pengelolaan penuh kalender, presensi, notulen, tindak lanjut, dan laporan Green Meeting, serta pengaturan ruangan, template, akun outsource, penetapan petugas, rekap, dan persetujuan bulanan Inspeksi Harian.
- **Important Files**:
  - `src/app/ga/assets/page.tsx`: Katalog seluruh aset korporat dengan filter kategori & status.
  - `src/app/ga/tickets/page.tsx`: Manajemen tiket keluhan kerusakan dari karyawan.
  - `src/app/ga/scan/page.tsx`: Scanner kamera web untuk membaca barcode/QR inventaris.
  - `src/app/ga/layout.tsx`: Sidebar GA; menu Green Meeting memakai sub-dropdown lima halaman.
  - `src/app/ga/green-meeting/page.tsx`: Entry route yang mengarahkan ke halaman presensi.
  - `src/app/ga/green-meeting/attendance/page.tsx`: Presensi per-orang, ringkasan, aksi cepat/quick-mark, izin dept, dan pemilihan tanggal/jam.
  - `src/app/ga/green-meeting/notes/page.tsx`: Pencatatan Tugas (writer TUGAS-only) dan daftar notulen + arsip Informasi read-only.
  - `src/app/ga/green-meeting/tasks/page.tsx`: Pelacak tindak lanjut dan riwayat multi-deadline.
  - `src/app/ga/green-meeting/settings/page.tsx`: Kalender operasional, konfigurasi, dan partisipasi departemen.
  - `src/app/ga/green-meeting/recap/page.tsx`: Rekap rentang tanggal serta ekspor Excel/PDF.
  - `src/app/ga/green-meeting/components/`: Komponen native bersama untuk header, navigasi submodul, presensi, notulen, tugas, pengaturan, dan rekap.
  - `src/app/ga/cleaning/settings/page.tsx`: Pengaturan ruangan, template, item, akun outsource, penetapan petugas inspeksi, dan daftar atasan tertinggi max 5 (`TopViewerCard` + `GET/POST/DELETE settings/top-viewers`).
  - `src/app/ga/greeting-settings/page.tsx`: CRUD aturan sapaan beranda, sub-menu kurasi quotes karyawan (`?tab=quotes`), dan penunjukan satu karyawan editor (khusus WIG002); halaman paralel `src/app/dashboard/greeting-settings/page.tsx` melayani `WIG001` (tanpa penunjukan editor), berbagi `src/components/greeting/GreetingSettingsPanel.tsx` & `GreetingQuotesTab.tsx`.
  - `src/app/ga/cleaning/recap/page.tsx`: Rekap matriks bulanan inspeksi per ruangan.
  - `src/app/ga/cleaning/approvals/page.tsx`: Penetapan reviewer, pemantauan tanda tangan, reopen, detail, dan ekspor persetujuan bulanan.
  - `src/app/ga/inspections/page.tsx`: Pusat ringkasan terpadu inspeksi ruangan, peralatan, dan cakupan akun outsource.
  - `src/app/ga/outsource-users/page.tsx`: Manajemen CRUD + matriks RBAC E-Checklist akun Outsource oleh `WIG002`.
  - `src/app/ga/equipment/settings/page.tsx`: Server Component guard WIG002 yang merender shared `EquipmentSettingsPanel` (Template, Unit, Produk, Penugasan, Atasan, dan Delegasi PIC).
  - `src/app/ga/equipment/recap/page.tsx`: Rekap inspeksi alat produksi.
  - `src/components/equipment/`: Komponen bersama inspeksi alat (`EquipmentStatusBadge`, `EquipmentEvidencePanel`) serta modul shared pengaturan di `src/components/equipment/settings/` (`EquipmentSettingsPanel`, `DelegatesTab`, dll.). Pencarian bersama (`EquipmentSearchField`, `EmployeeSearchPicker`) berada di `src/components/ui/`.
  - `src/components/calendar/`: `NationalHolidayBadge` (penanda "Tanggal Merah" global, dipakai header/session Green Meeting) + hook `src/hooks/useGlobalHolidays.ts` (fetch cache `/api/calendar/holidays`).

### D. Portal Inspeksi Harian (`src/app/cleaning/`)
- **Purpose**: Portal operasional terbatas untuk petugas inspeksi.
- **Responsibility**: Menampilkan ruangan yang ditetapkan, membuat atau membaca checklist harian, dan mengubah status item aktif pada tanggal WIB hari ini.
- **Important Files**:
  - `src/app/cleaning/layout.tsx`: Layout portal inspeksi dengan AppShell dan auth check.
  - `src/app/cleaning/page.tsx`: Halaman checklist harian petugas.

### E. Portal Outsource (`src/app/outsource/`)
- **Purpose**: Portal terisolasi untuk akun Outsource (`OUTSOURCE_USER` / `outsource.portal`) tanpa akses ke `/employee/*` maupun data HR.
- **Responsibility**: Menampilkan beranda, inspeksi & rekap kebersihan, serta inspeksi/QC/approval/pantau alat produksi secara dinamis sesuai permission modul yang diberikan `WIG002`.
- **Important Files**:
  - `src/app/outsource/layout.tsx` & `src/app/outsource/page.tsx`: Shell & beranda dinamis portal outsource berbasis `/api/outsource/capabilities`.
  - `src/app/outsource/cleaning/`: Checklist harian (`page.tsx`) & rekap pemantauan kebersihan (`overview/page.tsx`).
  - `src/app/outsource/equipment/`: Eksekusi inspeksi alat (`page.tsx`), antrean QC (`approvals/`), antrean approval final (`approval-queue/`), dan rekap pemantauan (`overview/`).

---

## 4. API Layer (`src/app/api/`)

- **Purpose**: Menyediakan RESTful API endpoints untuk portal web, PWA mobile, dan script cron.
- **Responsibility**: Validasi format payload, autentikasi sesi, verifikasi permission RBAC via `apiGuard.ts`, pemanggilan service bisnis, dan pengembalian respons JSON standar.
- **Important Files**:
  - `src/app/api/auth/[...]/route.ts`: Login, logout, me, refresh profil, dan reset password.
  - `src/app/api/attendance/route.ts`: Handler presensi harian (clock-in & clock-out).
  - `src/app/api/visits/route.ts`: Pelaporan dan verifikasi foto kunjungan lapangan.
  - `src/app/api/payslips/` (`route.ts`, `bulk/route.ts`, `working-days/route.ts`, `attendance-summary/route.ts`) & `src/app/api/master/` (`payroll-components/route.ts`, `employee-payroll/route.ts`, `payroll-settings/route.ts`): Handler penerbitan slip gaji satuan/massal (`canManageHr`), pengayaan profil & fallback hari kerja, kalkulasi batch potongan kehadiran tanpa N+1, serta pengelolaan gaji karyawan & aturan penalti kehadiran.
  - `src/app/api/cron/[...]/route.ts`: 7 endpoint terjadwal (`appointment-reminder`, `cleanup-photos`, `daily-greeting`, `daily-recap`, `generate-payroll`, `meeting-task-reminder`, `reset-leave`) yang diamankan dengan header `Authorization: Bearer <CRON_SECRET>`.
  - `src/app/api/green-meeting/`: 13 route handler untuk config, units, sessions, attendance (+quick), excuses, notes (+revisions), deadlines, holidays, employees, dan recap.
  - `src/app/api/cleaning/`: 7 route handler untuk petugas inspeksi: `rooms`, `checklists`, `checklist-items/[id]`, `evidence`, `evidence/[id]`, `paraf`, dan `holidays`.
  - `src/app/api/ga/cleaning/`: 19 route handler untuk WIG002: master ruangan/template/item, assignment (+bulk) dan kandidat user, akun outsource, checklist/recap/overview, unavailable-candidates, default-reviewers/top-viewers, serta persetujuan bulanan, open-all, reopen, reviewer, dan ekspor PDF.
  - `src/app/api/employee/cleaning/`: 3 route handler bagi reviewer employee (`approvals`, `approvals/sign`, `capabilities`).
  - `src/app/api/employee/equipment/`: 19 route handler inspeksi alat sisi operasional (dilindungi `requireEquipmentPortalAuth`, melayani karyawan `/employee` & OS `/outsource`): capabilities, products (+[id]/tools), units (+[unitId]/history), inspections (+[id], +submit, +cancel), items/[itemId], evidence (+[id]), qc-evidence (+[id]), overview, dan approvals (+done, +pending-approval, +approve).
  - `src/app/api/ga/equipment/`: 18 route handler inspeksi alat sisi GA (`requireGaEquipmentAdminAuth` untuk delegasi; `requireEquipmentSettingsAuth` untuk settings & `eligible-outsource`; `requireWig002OrTopViewer` untuk rekap/drill-down): templates, template-items, units, products (+[id], +[id]/tools), assignments, eligible-outsource, inspections/[id], evidence (+[id]), qc-members, qc-evidence (+[id]), recap, settings/approver, settings/delegates, dan settings/top-viewers.
  - `src/app/api/ga/outsource-users/` & `src/app/api/outsource/capabilities/`: Manajemen CRUD + RBAC akun OS oleh WIG002 (`GET/POST`, `PATCH/DELETE` per `[id]`, `POST` reset-password) dan kapabilitas portal terisolasi `/outsource/*`.
  - `src/app/api/ga/greeting-settings/`: Route handler CRUD aturan sapaan (`GET`/`POST`, `PUT`/`DELETE` per id), kurasi quotes karyawan (`quotes/route.ts`, `quotes/[id]/route.ts`, 3 peran WIG001/WIG002/editor), dan penunjukan editor (`GET`/`PUT`, WIG002-only).
  - `src/app/api/employee/greeting/route.ts`: Baca aturan sapaan aktif + quotes karyawan disetujui + `canEditGreeting` untuk beranda employee.
  - `src/app/api/employee/stressmeter/` & `src/app/api/stressmeter/`: 7 route handler Stressmeter (cek status pop-up harian, simpan check-in/skip, kirim curhat anonim tanpa identitas, analitik & deteksi dini HR, kotak curhat anonim + tindak lanjut HR, dan toggle aktif/nonaktif).
  - `src/app/api/capa/`: 11 route handler CAPA Internal (daftar & buat request, kapabilitas & antrean peran, pengaturan `capa.qaOfficers` / `capa.qualityHeads`, detail dokumen, Ajukan Ulang Maker, Verifikasi Awal & Rilis QA, Matriks Auditee, Verifikasi Matriks Auditor, Verifikasi Akhir Kepala Quality, Terbitkan CAPA Ulang, dan Pembatalan).
  - `src/app/api/surat-tugas/`: 8 route handler SPT eksklusif `WIG001` (`hr.manage`) untuk daftar/buat SPT, bootstrap master, pengaturan kop & counter tahunan, CRUD golongan tarif & pemetaan jabatan, detail/update/terbitkan/batal/hapus draft, duplikat, serta unggah/sajikan/hapus scan TTD basah privat.

---

## 5. Service & Business Logic Layer (`src/lib/services/`)

- **Purpose**: Mengisolasi aturan bisnis dari HTTP transport layer (Next.js Route Handlers).
- **Responsibility**: Perhitungan rumus domain (overtime PP 35/2021, TER PPh 21, BPJS), manipulasi data di database, pemrosesan citra (Sharp), dan orkestrasi integrasi email/notifikasi.
- **Important Files**:
  - `attendanceService.ts`: Validasi presensi 3-faktor dan persistensi `AttendanceRecord`.
  - `attendanceAbsentResolver.ts`: Klasifikasi status ketidakhadiran karyawan (cuti, libur shift, libur nasional, dan alpa/belum hadir).
  - `overtimeCalcService.ts` & `overtimeService.ts`: Engine murni PP No. 35 Tahun 2021 (Pasal 26–33: dasar upah bulanan/75%/harian/satuan hasil, deteksi shift 5 vs 6 hari kerja & hari kerja terpendek, tarif & tier breakdown, peringatan non-blocking Pasal 26) serta layanan persistensi lembur 3 alur dengan batch shift resolver (zero N+1) dan pembatasan privasi `monthlySalaryBasis` khusus HR.
  - `payslipService.ts`, `payrollSettingsService.ts`, `payrollAttendanceService.ts`, `src/lib/payrollPenalty.ts`, `src/lib/payslipFormat.ts`, & `src/lib/exportPayslipPdf.ts`: Persistensi slip gaji dengan kalkulasi `netSalary` otoritatif server, konfigurasi aturan potongan kehadiran di `AppSetting` (`payroll.attendance_penalty`), mesin batch perhitungan hari kerja efektif & penalti ketidakhadiran (mengecualikan libur shift, libur nasional, cuti disetujui sesuai centang, & tanggal mendatang tanpa N+1; anti-double-count), helper cut-off 29–28 & pemetaan baris resmi PT WIG (mereuse WIB helper `@/lib/timezone`), serta generator PDF A4 Portrait resmi PT WIG (single & batch, re-exported via `src/lib/export.ts`).
  - `pph21Service.ts`: Perhitungan pajak bulanan berbasis tabel TER Kategori A, B, C.
  - `bpjsService.ts`: Perhitungan pemotongan iuran BPJS Kesehatan dan Ketenagakerjaan.
  - `assetService.ts`: Siklus hidup aset, mutasi, inspeksi, dan dokumen BAST.
  - `visitService.ts` & `visitPhotoService.ts`: Audit trail kunjungan dan watermarking citra via Sharp.
  - `emailService.ts`: Pengiriman email transaksional kredensial dan pengingat via SMTP Nodemailer.
  - `greenMeetingService.ts`: Otorisasi pengelola, lifecycle sesi, kalender, presensi per-orang + izin dept + arsip legacy, notulen DARI → KEPADA, multi-deadline, pencarian target, dan rekap ringan Green Meeting.
  - `cleaningService.ts`: Domain service inspeksi harian: CRUD ruangan/template/item, akun outsource, penetapan petugas, sinkronisasi role CLEANING_WORKER, snapshot checklist harian, perubahan item, dan rekap bulanan.
  - `cleaningApprovalService.ts`: Lifecycle reviewer, tanda tangan berversi, reopen, idempotensi, dan data ekspor persetujuan inspeksi bulanan.
  - `equipmentAuth.ts` & `src/lib/middleware/equipmentGuard.ts`: Single source of truth predikat otorisasi Equipment (`isEquipmentMasterAdmin`, `hasEmployeePortalAccess`, `hasEquipmentPortalAccess`, `EQUIPMENT_SETTINGS_SCOPES`, `normalizeEquipmentName`) dan wrapper guard HTTP (`requireGaEquipmentAdminAuth`, `requireEquipmentSettingsAuth`, `requireEmployeeEquipmentAuth`, `requireEquipmentPortalAuth`).
  - `equipmentService.ts` & `equipmentProductService.ts`: Domain service inspeksi alat produksi (template/unit/produk/penugasan, lifecycle inspeksi dengan optimistic lock transisi status, evidence foto operator & QC, pool QC/approver per perusahaan, top viewers, capabilities, approvals, dan rekap).
  - `greetingSettingsService.ts`: CRUD `GreetingRule` (termasuk `authorName`), CRUD & kurasi `EmployeeGreetingQuote`, `AppSetting` `greeting.editorEmployeeId`, cache 60 detik (aturan, quotes disetujui, editor), dan guard 3 peran WIG001/WIG002/editor aktif.
  - `stressmeterService.ts`: Check-in perasaan pasca Clock In (1×/shift, idempoten), penyimpanan curhat anonim struktural tanpa identitas, analitik HR, deteksi dini 14 hari, tindak lanjut curhat, dan toggle `stressmeter.enabled`.
  - `capa/` (`types.ts`, `workingDays.ts`, `settings.ts`, `signatures.ts`, `service.ts`) & `src/lib/exportCapaPdf.ts`: Domain service CAPA Internal 4 tahap (`MKI` & `WIG` only), alokasi sequence global `BIGINT` (`CapaSequence`), kalkulator 30 Hari Kerja Senin–Sabtu, penyimpanan PNG tanda tangan Kepala Quality, reminder cron 30 HK, label riwayat/status ramah pengguna, dan generator PDF `MKI/QA/R/011` / `WIG/QA/R/011`.
  - `spt/` (`types.ts`, `settings.ts`, `scanStorage.ts`, `service.ts`), `src/lib/validations/sptSchemas.ts`, & `src/lib/exportSptPdf.ts`: Domain service Surat Perintah Tugas (eksklusif `WIG001`), auto-seed 7 golongan tarif + pemetaan `Position`, alokasi nomor tahunan atomik per perusahaan (`SptSequence`), kalkulasi biaya otoritatif server, penyimpanan privat scan TTD basah (`storage/spt-scans/`), dan generator PDF A4 Portrait 2+ halaman siap TTD manual/basah.
  - `holidayService.ts`: Kalender libur global (logic kalenderbali.com) — normalisasi payload nasional/cuti bersama, loader vendored `data/holidays/` + fallback upstream, cache memori, `findHolidaysInDates` untuk blocker cuti.

---

## 6. Data Layer (`prisma/`)

- **Purpose**: Definisi skema basis data relasional dan koneksi ORM.
- **Responsibility**: Menentukan 116 model entitas dan 38 enum aktual, indeks unik, foreign keys, serta penyediaan singleton client database.
- **Important Files**:
  - `prisma/schema.prisma`: Skema canonical untuk MariaDB 10.11 / MySQL.
  - `src/lib/prisma.ts`: Inisialisasi singleton `PrismaClient` dengan manajemen pool koneksi.
  - `prisma/seed.ts` & `prisma/seedDev.ts`: Script pengisian data master awal (roles, permissions, divisi, departemen, admin) dan dataset dev deterministik.
  - `prisma/seedEquipment.ts`: Seed non-destruktif template "Inspeksi Alat Produksi" dan unit alat awal (upsert saja, aman dijalankan ulang).

---

## 7. Shared Libraries & Security (`src/lib/`)

- **Purpose**: Utilitas transversal yang digunakan di seluruh aplikasi.
- **Important Files**:
  - `src/lib/middleware/apiGuard.ts`: Helper otentikasi, parsing body, sanitasi XSS, dan error envelope di endpoint API (`requireAuth`, `validateBody`).
  - `src/lib/middleware/rateLimit.ts`: Pembatas frekuensi request in-memory (`checkRateLimit`, `checkLoginRateLimit`, `getClientIp`).
  - `src/lib/security/pii.ts`: Enkripsi data sensitif (NIK, Rekening) menggunakan AES-256-GCM dan Blind Index HMAC-SHA256.
  - `src/lib/fileMagic.ts`: Validasi magic-byte isi file unggahan sebelum disimpan.
  - `src/lib/networkValidator.ts`: Helper pengecekan IP subnet lokal dan IP publik Citranet.
  - `src/lib/gpsValidator.ts`: Formula Haversine penghitung deviasi meter lokasi fisik.
  - `src/lib/timezone.ts`: Utilitas normalisasi tanggal dan waktu ke zona WIB (UTC+7).

---

## 8. Testing Suite (`tests/`)

- **Purpose**: Verifikasi otomatis kebenaran kode dan pencegahan regresi.
- **Responsibility**: Menjalankan pengujian endpoint API dan fungsi service bisnis melalui framework Vitest.
- **Important Files**:
  - `tests/services/`: Unit test service bisnis (overtime, BPJS, PPh 21, timezone).
  - `tests/capa-working-days.test.ts`, `tests/capa-workflow-service.test.ts`, `tests/capa-pdf.test.ts`: Unit & workflow test CAPA Internal (kode `BIGINT` 5-digit+ untuk `MKI`/`WIG`, penolakan `WITS`, 30 HK Senin–Sabtu, alur 4 tahap, integrasi `MeetingTask`, PDF `MKI/QA/R/011` & `WIG/QA/R/011`).
  - `tests/services/sptService.test.ts`, `tests/api/sptRoutesRbac.test.ts`, `tests/spt-pdf.test.ts`: Unit, RBAC eksklusif `WIG001`, kalkulasi biaya otoritatif, alokasi nomor atomik, & pengujian PDF 2+ halaman Surat Perintah Tugas (SPT).
  - `tests/services/equipmentService.test.ts`: Unit test service inspeksi alat produksi (mock Prisma).
  - `tests/api/`: Integration test endpoint API yang melakukan HTTP fetch ke server lokal.
  - `tests/utils/apiTestHelper.ts`: Helper autentikasi pengujian dan penyediaan header sesi.
