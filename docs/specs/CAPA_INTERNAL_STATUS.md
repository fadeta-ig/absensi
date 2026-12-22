# CAPA Internal — Status Implementasi, Kunci Sementara (`Segera Hadir`), & Panduan Aktivasi

> **Status Operasional**: **DIKUNCI SEMENTARA (`LOCKED / COMING SOON`)** melalui `CAPA_INTERNAL_ENABLED = false`  
> **Tanggal Penguncian & Merge ke `master`**: `2026-12-22`  
> **Single Source of Truth Switch**: [`src/lib/constants/capaFeature.ts`](../../src/lib/constants/capaFeature.ts)  
> **Guard API Server**: [`src/lib/services/capa/featureGuard.ts`](../../src/lib/services/capa/featureGuard.ts)  
> **Keputusan Arsitektur**: [ADR-024 & ADR-025](../DECISIONS.md)

---

## 1. Ringkasan Eksekutif (Wajib Dibaca AI Agent & Developer Lain)

Modul **CAPA Internal** (*Corrective and Preventive Action* — kop dinamis `MKI/QA/R/011` dan `WIG/QA/R/011`) **sudah selesai dibangun end-to-end** (skema Prisma, alur 4 tahap, 11 API route, integrasi `Tugas Saya` & `Pantau Tugas`, cron pengingat 30 Hari Kerja, tanda tangan digital, cetak PDF resmi multi-halaman, UI lengkap, dan unit/service tests).

Namun pada `2026-12-22`, fitur ini **SENGAJA DIKUNCI SEMENTARA (`CAPA_INTERNAL_ENABLED = false`)** saat di-merge ke `master` dengan alasan:

1. **Prioritas bisnis mendesak lainnya**: pemilik/tim perlu segera mengerjakan fitur/tugas mendesak lain di atas `master` yang bersih tanpa membiarkan branch `feat/capa-internal` terpisah terlalu lama dan berisiko konflik merge.
2. **Kode tetap dipertahankan utuh di `master`**: seluruh logika bisnis, skema Prisma, UI, PDF, dan test tetap berada di repository dan terus dijaga oleh CI/typecheck/lint/test.
3. **Pengguna belum boleh memakai fitur ini dulu**: seluruh tombol, tab, formulir, pengaturan peran, notifikasi in-app, cron pengingat, dan endpoint `/api/capa/**` dikunci dan menampilkan tanda ramah pengguna **`Segera Hadir`** agar tidak ada data CAPA yang tercipta sebelum rilis resmi.
4. **Aman untuk deployment `master` ke produksi sebelum migrasi DB CAPA**: karena 5 tabel CAPA di `prisma/schema.prisma` bersifat 100% aditif (tanpa menambah kolom fisik baru pada tabel `employees` maupun `meeting_tasks`) dan seluruh path runtime (UI, API, notifikasi, cron) di-short-circuit saat `CAPA_INTERNAL_ENABLED === false`, **tidak ada satu pun query Prisma yang menyentuh tabel `capa_*`** selama fitur terkunci.

> [!CAUTION]
> **Aturan Keras bagi AI Coding Agent & Developer:**
> - **JANGAN "memperbaiki" tombol/tab CAPA yang terkunci (`disabled` / `Segera Hadir`)** — penguncian ini **disengaja**, bukan bug!
> - **JANGAN menghapus kode, halaman, service, API, test, atau model Prisma CAPA Internal** saat membersihkan kode atau mengerjakan fitur lain.
> - **JANGAN mengubah `CAPA_INTERNAL_ENABLED` menjadi `true`** tanpa perintah eksplisit dari pemilik/user.
> - **JAGA test suite CAPA tetap hijau** (`tests/capa-*.test.ts` dan `tests/api/capaFeatureLock.test.ts`) setiap kali mengubah modul terkait (`meetingTaskService`, `workTaskService`, `my-tasks`, `notifications`, `cron`).

---

## 2. Mekanisme Kunci Tunggal (`CAPA_INTERNAL_ENABLED`)

Seluruh gerbang penguncian dikendalikan oleh **satu konstanta tunggal**:

- File: `src/lib/constants/capaFeature.ts`
- Konstanta: `export const CAPA_INTERNAL_ENABLED = false;`
- Helper server API: `capaLockedResponse()` di `src/lib/services/capa/featureGuard.ts` → mengembalikan HTTP `503 Service Unavailable` dengan body `{ error, code: "CAPA_COMING_SOON", comingSoon: true }`.
- Komponen UI fallback: `CapaComingSoonCard` di `src/features/employee/components/capa/CapaComingSoonCard.tsx`.

### Peta Lengkap Seluruh Titik Kunci

| Layer | File | Perilaku Saat `CAPA_INTERNAL_ENABLED === false` | Perilaku Saat `true` |
|---|---|---|---|
| **Flag Tunggal** | `src/lib/constants/capaFeature.ts` | `false` + konstanta teks ramah pengguna `"Segera Hadir"` | `true` (seluruh jalur aktif serentak) |
| **API Guard** | `src/lib/services/capa/featureGuard.ts` | Mengembalikan HTTP `503` (`CAPA_COMING_SOON`) sebelum query DB | Mengembalikan `null` (lanjut ke handler) |
| **API Capabilities** | `src/app/api/capa/capabilities/route.ts` | HTTP `200` `{ success: true, data: { enabled: false, ...counts: 0 } }` **tanpa query DB** | Menjalankan `getCapaCapabilities(session)` (`enabled: true`) |
| **10 API CAPA Lainnya** | `src/app/api/capa/route.ts`, `settings/route.ts`, `[id]/route.ts`, `[id]/qa-review/route.ts`, `[id]/resubmit/route.ts`, `[id]/matrix/route.ts`, `[id]/auditor-review/route.ts`, `[id]/final-verify/route.ts`, `[id]/reissue/route.ts`, `[id]/cancel/route.ts` | Autentikasi tetap jalan (`401` bila belum login), lalu **langsung ditolak HTTP `503` (`CAPA_COMING_SOON`)** sebelum validasi/DB | Handler penuh 4 tahap aktif |
| **Notifikasi In-App** | `src/app/api/notifications/employee/route.ts` | Blok query `prisma.capaDocument` & `app_settings` CAPA **dilewati total** | Memuat notifikasi CAPA sesuai peran |
| **Cron Harian 07:00 WIB** | `src/app/api/cron/meeting-task-reminder/route.ts` | Melewati `runCapaDeadlineReminders(now)` (`{ notified: 0, overdueDocs: 0, locked: true }`) dan mengecualikan `CAPA_INTERNAL` dari query `OR` | Menjalankan pengingat 30 HK (`H-7`, `H-3`, `H-1`, `H-0`, `OVERDUE`) |
| **Push Verifikasi Task** | `src/app/api/my-tasks/submissions/[submissionId]/verify/route.ts` | Melewati lookup `prisma.capaDocument` & push ke `capa.qualityHeads` | Mengirim push ke `capa.qualityHeads` saat semua item selesai |
| **UI Pusat Tugas** | `src/app/employee/my-tasks/page.tsx` | Tab **`CAPA Internal`** terkunci (`disabled`, ikon gembok, badge `Segera Hadir`); tidak memanggil `/api/capa/capabilities`; URL langsung `?view=capa` menampilkan `CapaComingSoonCard` | Tab aktif + badge `counts.myAction` + `CapaWorkspaceSection` |
| **UI Tambah Tugas** | `src/app/employee/my-tasks/create/page.tsx` | Kartu kategori **`CAPA Internal`** terkunci (`disabled`, ikon gembok, `(Segera Hadir)`); query `?category=capa-internal` diabaikan; tidak memanggil `/api/capa/capabilities` | Kartu aktif + membuka `CapaRequestForm` |
| **UI Redirect & Detail** | `src/app/employee/capa/page.tsx`, `src/app/employee/capa/[id]/page.tsx` | `/employee/capa` redirect ke `/employee/my-tasks?view=capa` (`CapaComingSoonCard`); `/employee/capa/[id]` menampilkan `CapaComingSoonCard` tanpa fetch `/api/capa/[id]` | Membuka workspace / halaman detail 4 tahap penuh |
| **UI Pantau Tugas** | `src/app/employee/my-tasks/monitoring/page.tsx` | Tab filter sumber `CAPA Internal` disembunyikan agar tidak ada tab kosong | Tab filter `CAPA Internal` tampil |
| **UI Settings HR** | `src/app/dashboard/layout.tsx`, `src/app/dashboard/capa-settings/page.tsx` | Sidebar berlabel `Peran CAPA (Segera)`; halaman menampilkan `CapaComingSoonCard` tanpa memanggil `/api/capa/settings` | Sidebar `Peran CAPA` + `CapaSettingsCard` aktif |
| **UI Settings GA** | `src/app/ga/appointments/settings/page.tsx` | Tab `Peran CAPA` terkunci (`disabled`, ikon gembok, badge `Segera`) | Tab aktif + `CapaSettingsCard` aktif |
| **Katalog Quick Actions** | `src/lib/constants/employeeQuickActions.ts` | Deskripsi `Tugas Saya` tidak menjanjikan CAPA aktif | Deskripsi menyertakan CAPA |

> **Catatan tentang Service & Unit Test:** Lapisan service murni (`src/lib/services/capa/service.ts`, `workingDays.ts`, `settings.ts`, `signatures.ts`, `src/lib/exportCapaPdf.ts`) **sengaja tidak di-hard-block** di dalam fungsi service-nya agar seluruh unit/service test (`tests/capa-working-days.test.ts`, `tests/capa-workflow-service.test.ts`, `tests/capa-pdf.test.ts`) tetap berjalan penuh dan melindungi logika bisnis CAPA dari regresi selama masa kunci. Pemblokiran runtime ditegakkan di seluruh gerbang HTTP/API, Cron, Notifikasi, dan UI.

---

## 3. Inventaris Lengkap Kode CAPA Internal yang Dipertahankan

### A. Skema Database (`prisma/schema.prisma`)
- **4 Enum**: `CapaKind` (`INTERNAL`, `EXTERNAL`), `CapaDocumentStatus` (10 status siklus hidup), `CapaFindingCategory` (`OBSERVASI`, `MINOR`, `MAJOR`, `KRITIKAL`), `CapaItemStatus` (6 status per temuan).
- **5 Model (100% Aditif — Tidak Menambah Kolom Fisik pada Tabel Eksisting)**:
  - `CapaSequence` (`capa_sequences`): counter global `BIGINT` tunggal (`last_value`) tanpa reset harian/tahunan.
  - `CapaDocument` (`capa_documents`): header dokumen CAPA (kop `MKI`/`WIG`, nomor dinamis `<MKI|WIG>/QA/R/YYYYMMDD/00001`, 30 HK, rantai reissue, metadata pengesahan & path TTD).
  - `CapaItem` (`capa_items`): 1..30 temuan per dokumen, relasi 1:0..1 ke `MeetingTask` (`meeting_task_id`).
  - `CapaHistory` (`capa_histories`): log kronologis seluruh transisi tahapan.
  - `CapaReminderLog` (`capa_reminder_logs`): idempotensi pengingat cron harian (`H-7`, `H-3`, `H-1`, `H-0`, `OVERDUE-YYYY-MM-DD`).
- **Relasi Virtual**: invers relasi pada `Employee` dan `MeetingTask` (`capaItem`). Kolom `meeting_tasks.source_type` (`VARCHAR(50)`) sudah ada sebelumnya sehingga nilai `"CAPA_INTERNAL"` tidak memerlukan perubahan kolom.

### B. Business Logic, Validasi, & PDF Exporter
- `src/lib/services/capa/types.ts`: tipe DTO, metadata label Bahasa Indonesia ramah pengguna, profil kop 2 perusahaan (`MKI` — `PT. Mahakarya Kosmetika Indonesia` & `WIG` — `PT. Wijaya Inovasi Gemilang`; menolak `WITS`).
- `src/lib/services/capa/workingDays.ts`: kalkulasi 30 Hari Kerja (Senin–Sabtu, mengecualikan Minggu & libur nasional/cuti bersama dari `holidayService.getGlobalHolidays`) serta formatter kode `<COMPANY>/<DEPT>/<CAT>/<YYYYMMDD>/<SEQ5+>` berbasis `BIGINT`.
- `src/lib/services/capa/settings.ts`: pengelolaan `AppSetting` terpisah `capa.qaOfficers` (maks 20) & `capa.qualityHeads` (maks 10) — dikelola eksklusif oleh `WIG001`, `WIG002`, atau `SUPER_ADMIN`.
- `src/lib/services/capa/signatures.ts`: validasi magic-byte PNG ≤512 KB + penyimpanan privat di `storage/capa-signatures/` dengan proteksi path traversal.
- `src/lib/services/capa/service.ts`: state machine lengkap 4 tahap (Create/Resubmit → QA Release/Return → Auditee Matrix → Auditor Review & spawn `MeetingTask` `OPEN` → PIC submit 0–5 lampiran + catatan ≥5 karakter → Auditor Verify → Kepala Bagian Quality TTD Akhir → Close/Reject → Overdue Reissue → Cancel) + `runCapaDeadlineReminders`.
- `src/lib/validations/capaSchemas.ts`: seluruh skema Zod validasi input CAPA (wajib pilih `companyCode` `"MKI"` atau `"WIG"`).
- `src/lib/exportCapaPdf.ts`: generator PDF resmi A4 Landscape ≥2 halaman mengikuti format `MKI/QA/R/011` / `WIG/QA/R/011` (Halaman 1+ tabel matriks 10 kolom, halaman terakhir kotak pengesahan & TTD Kepala Bagian Quality).

### C. Integrasi Lintas Modul
- `src/lib/services/meetingTaskService.ts` & `src/lib/services/workTaskService.ts`: dukungan `sourceType: "CAPA_INTERNAL"`, aturan lampiran opsional `0–5` file + catatan wajib ≥5 karakter, sinkronisasi status `CapaItem` & auto-advance dokumen ke `AWAITING_QA_FINAL` saat seluruh temuan selesai, blokir edit/cancel struktur langsung (`409`), akses lampiran untuk pihak CAPA, serta agregasi KPI di `Pantau Tugas` (`getKinerjaPantau`).
- `src/app/api/my-tasks/submissions/[submissionId]/verify/route.ts`: Web Push otomatis ke `capa.qualityHeads` saat semua item selesai (dijaga `CAPA_INTERNAL_ENABLED`).
- `src/app/api/notifications/employee/route.ts` & `src/components/layout/EmployeeNotificationPanel.tsx`: notifikasi in-app bertipe `"capa"` (dijaga `CAPA_INTERNAL_ENABLED`).
- `src/app/api/cron/meeting-task-reminder/route.ts`: pengingat harian 07:00 WIB untuk 30 HK (dijaga `CAPA_INTERNAL_ENABLED`).

### D. Antarmuka (UI)
- `src/features/employee/components/capa/CapaWorkspaceSection.tsx` (daftar/filter/tab/pengaturan CAPA di dalam `/employee/my-tasks?view=capa`)
- `src/features/employee/components/capa/CapaRequestForm.tsx` (form pengajuan multi-temuan + pemilih kop MKI/WIG)
- `src/features/employee/components/capa/CapaEmployeePicker.tsx` (picker karyawan tunggal tanpa duplikasi input)
- `src/features/employee/components/capa/CapaSettingsCard.tsx` (pengaturan `capa.qaOfficers` & `capa.qualityHeads`)
- `src/features/employee/components/capa/CapaComingSoonCard.tsx` (tampilan terkunci ramah pengguna)
- `src/app/employee/capa/page.tsx` & `src/app/employee/capa/[id]/page.tsx`
- `src/app/dashboard/capa-settings/page.tsx`
- Integrasi di `/employee/my-tasks`, `/employee/my-tasks/create`, `/employee/my-tasks/[id]`, `/employee/my-tasks/monitoring`, `/employee/layout.tsx`, `/dashboard/layout.tsx`, `/ga/appointments/settings`, `src/components/layout/AppShell.tsx`.

### E. Automated Tests
- `tests/capa-working-days.test.ts`: uji format kode `BIGINT` & kalender 30 Hari Kerja.
- `tests/capa-workflow-service.test.ts`: uji state machine 4 tahap, validasi MKI/WIG, integrasi `MeetingTask`, & CAPA Ulang.
- `tests/capa-pdf.test.ts`: uji generator PDF resmi multi-halaman `MKI/QA/R/011` & `WIG/QA/R/011`.
- `tests/api/capaFeatureLock.test.ts`: uji bahwa kunci `CAPA_INTERNAL_ENABLED = false` memblokir endpoint API (`503 CAPA_COMING_SOON` + `/capabilities` `enabled: false`) tanpa menyentuh Prisma dan mengunci tombol UI `Segera Hadir`.

---

## 4. Checklist Aktivasi Penuh (Re-Activation Playbook)

Ketika pemilik/user memberi instruksi eksplisit untuk membuka CAPA Internal ke pengguna:

1. **Sinkronisasi Skema Database (Lokal & Produksi)**:
   - Ikuti prosedur [DEPLOYMENT.md](../DEPLOYMENT.md) §3.4: jalankan backup DB + `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script` dan pastikan diff hanya memuat 5 tabel aditif (`capa_sequences`, `capa_documents`, `capa_items`, `capa_histories`, `capa_reminder_logs`) tanpa `DROP`.
   - Jalankan `npm run db:push` dan `npx prisma generate`.
   - Pastikan direktori privat `storage/capa-signatures/` dapat ditulis oleh proses Node/PM2 (dibuat otomatis saat tanda tangan pertama disimpan).
2. **Buka Kunci Tunggal**:
   - Ubah `CAPA_INTERNAL_ENABLED` dari `false` menjadi `true` di [`src/lib/constants/capaFeature.ts`](../../src/lib/constants/capaFeature.ts).
3. **Sesuaikan Test Kunci**:
   - Perbarui `tests/api/capaFeatureLock.test.ts` (atau ubah menjadi pengujian perilaku aktif / mock toggle `false` eksplisit).
4. **Verifikasi Lokal**:
   - Jalankan `npx vitest run tests/capa-working-days.test.ts tests/capa-workflow-service.test.ts tests/capa-pdf.test.ts tests/api/capaFeatureLock.test.ts tests/components/employeeFormPersistence.test.tsx`.
   - Jalankan `npx tsc --noEmit`, `npm run lint`, dan `npm run build`.
5. **Konfigurasi Peran Awal Pasca-Deploy**:
   - Login sebagai `WIG001` (`/dashboard/capa-settings`) atau `WIG002` (`/ga/appointments/settings` tab **Peran CAPA**) untuk menunjuk minimal 1 **Tim QA / APJ** (`capa.qaOfficers`) dan minimal 1 **Kepala Bagian Quality** (`capa.qualityHeads`).
6. **Perbarui Project Brain**:
   - Ubah status di dokumen ini (`docs/specs/CAPA_INTERNAL_STATUS.md`), `docs/FEATURES.md`, `docs/API.md`, `docs/DECISIONS.md` (ADR-025), dan `docs/GOTCHAS.md` dari `DIKUNCI SEMENTARA` menjadi `AKTIF / LIVE`.
