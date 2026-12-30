# Security Architecture & Rules — WITS (Wijaya Integrated Talent System)

> **Purpose**: Security architecture and rules.  
> **Source of Truth**: Authentication, authorization, PII encryption, and security middleware in `src/lib/`.  
> **Last Verified**: 2026-12-30

Dokumen ini mendokumentasikan mekanisme keamanan, autentikasi, otorisasi, penanganan rahasia (*secrets handling*), dan praktik yang dilarang pada sistem **WITS (Wijaya Integrated Talent System)**.


---

## 1. Authentication Architecture

- **Token Engine**: Berbasis JSON Web Token (JWT) yang diimplementasikan menggunakan library `jose` (HS256).
- **Penyimpanan Sesi Klien**:
  - Token JWT disimpan di cookie browser bernama `session`.
  - Atribut cookie:
    - `httpOnly: true` (mencegah pencurian token melalui serangan script XSS di browser).
    - `secure: process.env.NODE_ENV === "production"` (hanya ditransmisikan melalui kanal terenkripsi HTTPS di produksi).
    - `sameSite: "strict"` (memitigasi serangan Cross-Site Request Forgery / CSRF).
    - `path: "/"`
  - Masa berlaku token: seragam **24 jam** (`SESSION_EXPIRES_IN = "24h"`, `SESSION_MAX_AGE_SECONDS = 86400`) untuk seluruh metode login (password maupun Passkey), tanpa opsi *Remember Me*.
- **Revokasi Sesi Seketika (Database Session Versioning)**:
  - Model `UserAccount` memiliki kolom integer `sessionVersion`.
  - Fungsi `getActiveSession()` membandingkan klaim `sessionVersion` di JWT dengan nilai aktif di basis data.
  - Jika pengguna logout (`POST /api/auth/logout`), mengganti kata sandi (`POST /api/auth/change-password`), direset passwordnya (`send-password`, `/api/users`, `/api/ga/outsource-users/[id]/reset-password`), dinonaktifkan (`isActive: false`), atau perannya diubah oleh admin, nilai `sessionVersion` dinaikkan secara atomik sehingga seluruh token JWT yang beredar langsung tertolak di server tanpa menunggu masa kedaluwarsa.
  - Perubahan/reset kata sandi maupun penonaktifan akun (`change-password`, `send-password`, `resetAdminUserPassword`, `updateAdminUser`, `resetOutsourceUserPassword`, `updateOutsourceUserAccount`, `employeeStatusService`, `bulk-import`) turut mencabut seluruh `PasskeyCredential`, `PasskeyChallenge`, dan `PushSubscription` secara atomik di dalam `prisma.$transaction`. Reset password berbasis email (`send-password` & `PATCH /api/users`) memverifikasi kelayakan target dan pengiriman SMTP sebelum menulis ke database (`502` jika SMTP gagal, menjaga password lama tetap utuh).
- **Proteksi Terhadap Timing Attack**:
  - Pada saat proses login (`verifyLogin` di `src/lib/auth.ts`), jika username tidak ditemukan, sistem mengeksekusi `await bcrypt.hash("timing-equalizer", 10)` untuk menyamakan waktu respons server dan mencegah enumerasi username.
- **Autentikasi WebAuthn / Passkey (`src/lib/services/passkeyService.ts`)**:
  - Registrasi (`getRegistrationOptions` / `verifyRegistration`) dan login (`getAuthenticationOptions` / `verifyAuthentication`) mewajibkan `residentKey: "required"`, `userVerification: "required"`, dan `requireUserVerification: true` (biometrik/PIN perangkat wajib terverifikasi).
  - Anti-enumerasi `auth-options`: mode username tidak menyertakan `allowCredentials`, sehingga bentuk respons 100% identik antara akun aktif ber-passkey, akun tanpa passkey, akun nonaktif, maupun username tak dikenal (seluruh passkey WITS bersifat discoverable).
  - Challenge single-use (TTL 5 menit) diekstrak persis dari `response.clientDataJSON` (`extractChallengeFromClientData`, tanpa trim) lalu dikonsumsi secara atomik via `prisma.passkeyChallenge.deleteMany({ where: { challenge, type, expiresAt: { gt: now }, ... } })` yang mensyaratkan `deleted.count === 1` sehingga login serentak tidak saling menimpa dan replay paralel selalu ditolak. Race duplikasi kredensial (`P2002`) saat registrasi dipetakan ke HTTP `409`.
  - Di sisi klien (`PasskeyLoginButton.tsx`), conditional autofill baru aktif setelah persetujuan Kebijakan Mutu dan dibatalkan bersih melalui `WebAuthnAbortService.cancelCeremony()` (+ guard in-flight ref) saat tombol manual diklik atau komponen unmount.
  - Batas challenge aktif per IP untuk mode discoverable/anonim adalah `MAX_ACTIVE_CHALLENGES_PER_IP = 100` (ramah NAT kantor).
- **Rate Limiting & Ekstraksi IP Proxy (`src/lib/middleware/rateLimit.ts`)**:
  - `getClientIp()` hanya mempercayai `cf-connecting-ip` bila `process.env.TRUST_CF_CONNECTING_IP === "true"`. Secara default (Nginx produksi tanpa Cloudflare), fungsi memprioritaskan `x-real-ip` (di-overwrite `$remote_addr` oleh Nginx), lalu fallback ke hop paling kanan `x-forwarded-for`, sehingga header spoofing klien tidak dapat membypass rate limit.
  - Bucket login (`checkLoginRateLimit`): `login:ip` (60/menit/IP) + `login:ip-account:<ip>:<username>` (5/menit per kombinasi IP & akun; direset lewat `resetLoginAccountRateLimit()` saat login sukses) sehingga penyerang dari IP luar tidak dapat memblokir akun karyawan lain.
  - Bucket ganti password (`POST /api/auth/change-password`): `change-password:ip` (30/menit/IP) + `change-password` per `(ip, userId)` (5/menit) untuk mencegah brute-force `currentPassword`.
  - Bucket passkey terpisah dari bucket password login: `passkey-auth-options-ip` (60/menit), `passkey-auth-options-acct` (15/menit per IP+akun), `passkey-anon-options` (60/menit), dan `passkey-anon-verify` (30/menit).
- **Pengecualian Sanitasi Kredensial & WebAuthn (`sanitize.ts` & `apiGuard.ts`)**:
  - `sanitizeObject()` mengecualikan `DEFAULT_UNSANITIZED_KEYS` (`password`, `currentPassword`, `newPassword`, `confirmPassword`) agar karakter simbol `<...>` dan spasi pada kata sandi tidak dipotong/di-trim diam-diam. `validateBody()` juga mendukung `options.skipSanitizeKeys` yang dipakai endpoint `passkeys/register-verify` dan `passkeys/auth-verify` untuk menjaga payload `response` WebAuthn tetap utuh.

---

## 2. Authorization (Granular RBAC)

Aplikasi mengadopsi kontrol akses berbasis peran (*Role-Based Access Control* / RBAC):

- **Struktur Tabel**: `UserAccount` ── `UserRoleAssignment` ── `Role` ── `RolePermission` ── `Permission`.
- **Peran Sistem Utama**:
  - `SUPER_ADMIN`: Seluruh hak akses (`user.manage`, `hr.manage`, `ga.manage`, `employee.self`, `asset.read`).
  - `HR_ADMIN`: Hak akses HR, portal mandiri, dan baca aset (`hr.manage`, `employee.self`, `asset.read`).
  - `GA_ADMIN`: Hak akses GA, portal mandiri, dan baca aset (`ga.manage`, `employee.self`, `asset.read`).
  - `EMPLOYEE_USER`: Hak akses portal karyawan mandiri (`employee.self`).
  - `CLEANING_WORKER`: Hak akses operasional inspeksi kebersihan (`cleaning.execute`). Untuk karyawan internal dikelola otomatis berdasarkan penetapan aktif; untuk akun outsource ber-`OUTSOURCE_USER` dikelola eksplisit oleh `WIG002`.
  - `OUTSOURCE_USER` & Role Modul E-Checklist (ADR-023): `OUTSOURCE_USER` (`outsource.portal`) membuka portal terisolasi `/outsource/*` bagi akun OS (`employeeId = null`), dipadukan multi-role oleh `WIG002` di `/ga/outsource-users` dengan `CLEANING_WORKER` (`cleaning.execute`), `CLEANING_VIEWER` (`cleaning.overview`), `EQUIPMENT_OPERATOR` (`equipment.execute`), `EQUIPMENT_QC` (`equipment.qc`), `EQUIPMENT_APPROVER` (`equipment.approve`), dan `EQUIPMENT_VIEWER` (`equipment.overview`). HR `/api/users` (`updateAdminUser` & `resetAdminUserPassword`) menolak target non-admin sehingga akun OS terisolasi eksklusif di bawah `WIG002`.
- **Pemeriksaan Izin API & Isolasi Akun Admin**:
  - API handler memeriksa keberadaan kode izin spesifik: `session.permissions.includes("hr.manage")`.
  - Bidang `session.role` (string "hr" | "ga" | "employee") telah ditandai `@deprecated` dan hanya dipertahankan untuk kompatibilitas ke belakang (*backward compatibility*).
  - **Proteksi Mutasi Akun Admin (`hasAdminRole` di `src/lib/permissions.ts` & `userService.ts`)**: Akun karyawan yang turut memegang role administratif (`SUPER_ADMIN`, `HR_ADMIN`, `GA_ADMIN`) dilindungi dari jalur manajemen karyawan biasa: `POST /api/auth/send-password` menolak `403` (reset password admin wajib lewat `/api/users`), `employeeStatusService.changeEmployeeStatus()` menolak `403` bila pelaksana tidak memiliki `user.manage` (tetap mempertahankan `409` untuk super admin aktif terakhir), dan `bulk-import/executor.ts` melempar `BulkImportPermissionError` (`403`) bila impor massal mencoba mengubah status akun admin. Di dalam `/api/users`, `assertResettableAdminUser()` & `resetAdminUserPassword()` menolak reset password terhadap `SUPER_ADMIN` (`409`) maupun akun sendiri (`409`), dan tombol Reset Password di `/dashboard/users` dinonaktifkan untuk `SUPER_ADMIN` serta akun nonaktif.
- **Boundary Koreksi Presensi**:
  - List semua dan approve/reject koreksi hanya untuk username `WIG001` + permission `hr.manage` (`canManageCorrections` di `src/app/api/attendance/correction/route.ts`).
  - Karyawan hanya dapat melihat/mengajukan koreksi miliknya sendiri; row lama dengan `assignedManagerId = NULL` tetap kompatibel.
  - Staf HR lapangan tetap `EMPLOYEE_USER` tanpa role HR tambahan; tidak ada elevasi berbasis nama/departemen/ID.
- **Boundary Green Meeting**:
  - Kepemilikan operasional berada pada General Affairs; `picRole` dikunci ke `GA` dan tidak ada workflow transfer PIC.
  - Endpoint baca `/api/green-meeting/*` memerlukan autentikasi dan mendukung transparansi internal bagi GA, HR, dan karyawan (arsip `INFORMASI` tetap terbaca).
  - Endpoint mutasi memanggil `canManageGreenMeeting()` dan hanya menerima permission `ga.manage`, role `GA_ADMIN`, atau override role `SUPER_ADMIN`. Writer notulen baru khusus `TUGAS` ber-deadline; `INFORMASI` ditolak (arsip read-only).
  - Portal `/dashboard/green-meeting` dan `/employee/green-meeting` tidak menyediakan kontrol mutasi; seluruh pengelolaan operasional ada pada portal GA multi-page.
- **Boundary Inspeksi Harian (Core Cleaning Loop)**:
  - Portal `/cleaning` memerlukan **role `CLEANING_WORKER` DAN permission `cleaning.execute`** melalui predikat tunggal `canAccessCleaningPortal()` di `src/lib/permissions.ts`, yang dipakai bersama oleh `getLandingPath()`, route guard Edge `src/proxy.ts`, `src/app/cleaning/layout.tsx`, dan `src/app/outsource/layout.tsx`, serta pemeriksaan `requireAuth()` di setiap API route.
  - Petugas hanya dapat melihat ruangan dengan penetapan aktif dan mengubah item hanya pada tanggal WIB hari ini. Pencabutan penetapan segera menghilangkan akses termasuk riwayat.
  - Administrasi di `/ga/cleaning/*` memerlukan username `WIG002` DAN permission `ga.manage`. Tidak ada fallback role atau akun lain.
  - Atasan tertinggi (pemantau, max 5, karyawan internal aktif): read-only lintas ruangan tanpa paraf/TTD; kelola daftar hanya via WIG002 (`GET/POST/DELETE settings/top-viewers`); key tunggal lama sebagai fallback baca.
  - Akun outsource dibuat tanpa relasi employee dan wajib menggunakan password 8–128 karakter. Jalur modern `/api/ga/outsource-users` (eksklusif `WIG002`, ADR-023) langsung menetapkan `OUTSOURCE_USER` (`outsource.portal`) beserta matriks RBAC modul E-Checklist; sedangkan jalur legacy `/api/ga/cleaning/outsource-users` tidak memberikan role saat pembuatan awal dan membatasi kepemilikan via `createdByUserId`.
  - Penetapan petugas (`CleaningWorkerAssignment`) menyinkronkan role `CLEANING_WORKER` secara transaksional bersama mutasi assignment (tanpa mencabut `CLEANING_WORKER` dari akun ber-`OUTSOURCE_USER` yang dikelola manual oleh `WIG002`). Assignment terjadwal dapat memberikan role lebih awal, tetapi service petugas tetap menolak ruangan sebelum `startsOnWibDate` efektif.
  - `src/proxy.ts` mengimpor predikat akses, `getLandingPath()`, dan `resolveSafeRedirectPath()` langsung dari `@/lib/permissions` (hanya tipe `SessionPayload` yang diduplikasi secara lokal agar tetap kompatibel dengan Edge Runtime tanpa mengimpor `src/lib/auth.ts` atau Prisma). Parameter `?redirect=` pada `/` divalidasi oleh `resolveSafeRedirectPath()` (menolak open redirect, URL eksternal, `/api`, serta lintas portal/izin tidak sah termasuk `/dashboard/users` tanpa `user.manage`).
- **Boundary Inspeksi Alat (Equipment)**:
  - Single source of truth otorisasi Equipment berada di `src/lib/services/equipmentAuth.ts` (`isEquipmentMasterAdmin`, `hasEmployeePortalAccess`, `EQUIPMENT_SETTINGS_SCOPES`) dan `src/lib/middleware/equipmentGuard.ts` (`requireGaEquipmentAdminAuth`, `requireEquipmentSettingsAuth`, `requireEmployeeEquipmentAuth`).
  - Master (template, item template, unit, produk & pemetaan alat, penugasan, daftar QC, daftar approver, daftar top viewer) dikelola oleh username `WIG002` + `ga.manage` **atau** karyawan internal aktif yang ditunjuk WIG002 di `AppSetting` `equipment.settingsDelegates` (maks 10, per-tab scope `templates|units|products|assignments|atasan`, opsional `expiresOnWibDate` WIB inklusif, dievaluasi live tanpa cache agar pencabutan/penonaktifan langsung berlaku). Pengelolaan daftar PIC delegasi (`/api/ga/equipment/settings/delegates` dan tab `Delegasi PIC`) tetap **ketat `WIG002`-only** untuk mencegah delegasi transitif.
  - Pengamanan *Separation of Duties* (SoD): preset default delegasi mengecualikan tab `atasan` (Top Reviewer & Approver Final). Anggota QC berada pada tab & scope `assignments`; baik PIC scope `assignments` (untuk `qcMembers`) maupun PIC scope `atasan` (untuk `approvers` dan `topViewers`) tetap diblokir (`403`) untuk menambahkan `employeeId`-nya sendiri.
  - Route GA sengaja tidak mensyaratkan `employeeId` karena WIG002 belum tentu punya entitas employee. Di UI `src/app/ga/layout.tsx`, menu `/ga/equipment/settings` hanya tampil untuk `WIG002` (dan dilindungi Server Component guard), `/ga/equipment/recap` tampil untuk `WIG002` atau GA user yang juga Top Viewer, sementara PIC delegasi mengakses `/employee/equipment/settings` (dilindungi Server Component guard dan hanya menampilkan tab sesuai scope-nya).
  - Seluruh 19 route `/api/employee/equipment/*` dilindungi `requireEquipmentPortalAuth` yang menerima karyawan internal (`session.employeeId` + `employee.self`) **atau** akun OS (`outsource.portal` + permission modul Equipment terkait).
  - QC pool per perusahaan via setting `equipment.qcMembers.{WIG|MKI}` (maks 20/perusahaan, cache 60 detik, mendukung karyawan internal aktif maupun akun OS aktif ber-izin `equipment.qc` dengan token `"user:<userId>"`). Semua anggota QC melihat antrean `SUBMITTED` perusahaannya (unit shared `WIG+MKI` dapat diproses QC salah satu perusahaan); `saveQcEvidence` & `checkEquipmentDone` menegakkan keanggotaan QC di service, tanpa paraf/TTD.
  - Approver final per perusahaan via setting `equipment.approvers.{WIG|MKI}` (maks 5/perusahaan, kuorum 1, mendukung internal aktif & OS aktif ber-izin `equipment.approve` dengan token `"user:<userId>"`): mengeksekusi `DONE → APPROVED` secara satu arah dengan optimistic lock (`updateMany` bersyarat `status` di dalam `$transaction`, sama seperti `submit`, `cancel`, dan `checkEquipmentDone`).
  - Top viewer via setting `equipment.topViewers` (maks 5 global, karyawan internal aktif) atau akun OS ber-izin `equipment.overview`: read-only rekap, master unit, dan bukti foto. Tidak ada hak mutasi.
  - Baca detail inspeksi & bukti foto selain WIG002/top viewer dibatasi hanya untuk pihak terlibat (assignee efektif, pemulai, anggota QC perusahaan unit, atau approver perusahaan unit); `getUnitInspectionHistory` dibatasi untuk WIG002, top viewer, assignee efektif, QC, atau approver perusahaan unit; di luar itu `403`.
  - Bukti foto JPEG-only (append-only, tanpa endpoint `DELETE`): klaim MIME + magic-byte (SOI `FFD8` … EOI `FFD9`), batas ukuran dari setting `upload.equipmentEvidence.maxMb` (default `10` MB, pre-check `Content-Length` → `413`), maks 5 foto inspeksi (`OPEN`) + 5 foto QC (`SUBMITTED`).
  - Path traversal guard: `path.resolve` + pemeriksaan prefix direktori storage (`storage/equipment-evidence`, `storage/equipment-qc-evidence`); berkas hilang (`ENOENT`) dipetakan seragam ke `404` di service; penyajian berkas memakai header `Cache-Control: private, no-store` + `X-Content-Type-Options: nosniff`.
  - Halaman equipment menumpang guard portal yang ada (`/ga/*`, `/employee/*` di `proxy.ts`); setiap API route tetap menegakkan `requireAuth()` dan otorisasi sendiri.
- **Boundary Sapaan Beranda & Kurasi Quotes Karyawan**:
  - Aturan sapaan aktif dan quotes `APPROVED` dibaca semua karyawan lewat `GET /api/employee/greeting` (`employee.self`); payload hanya menyertakan field tampilan (termasuk `authorName` yang disetujui untuk tayang) tanpa `employeeId`, NIP, atau quotes berstatus `PENDING`/`REJECTED`.
  - CRUD aturan sapaan (`/api/ga/greeting-settings*`) dan kurasi quotes karyawan (`/api/ga/greeting-settings/quotes*`) hanya untuk 3 peran (`canManageGreeting`): `WIG001` (`hr.manage`), `WIG002` (`ga.manage`), atau satu karyawan internal aktif yang ditunjuk di `AppSetting` `greeting.editorEmployeeId` (guard mengecek `Employee.isActive` secara live agar penunjukan basi mati sendiri).
  - Penunjukan editor tetap eksklusif `WIG002` (`GET/PUT /api/ga/greeting-settings/editor`); `WIG001` maupun karyawan editor terpilih menerima `403`.
  - **Isolasi Privasi Stressmeter**: Daftar kurasi quotes menampilkan identitas pengirim (`submitterName`, `employeeId`, `departmentName`, `shiftDate`) tetapi secara struktural tidak memiliki FK maupun akses ke skor bintang `StressmeterCheckin`, sehingga `WIG002` (GA) dan karyawan `editor` tidak pernah melihat skor Stressmeter rekan kerjanya.
  - Input aturan dan kurasi quotes divalidasi via `validateBody` (`sanitizeObject` + Zod) dan service: batas panjang teks (`authorName` maks 120, `quote` maks 500), format jam `HH:MM`, minimal satu hari atau satu tanggal, prioritas 0–9999.
  - Portal per peran dengan Server Component guard: `/dashboard/greeting-settings` khusus `WIG001`, `/ga/greeting-settings` khusus `WIG002`, dan `/employee/greeting-settings` untuk karyawan editor terpilih.
- **Boundary Delegasi Tiket Aset GA (`ASSET_TICKET`)**:
  - Seluruh mutasi tiket GA (`POST`/`PUT /api/ga/tickets`, `POST`/`PATCH /api/ga/tickets/[id]/delegate`, `DELETE /api/ga/tickets/[id]`) dikunci ke `isGaOperator(session)` (`ga.manage` tanpa `hr.manage`, yakni `WIG002`), sementara HR hanya baca (`GET`).
  - Karyawan penerima delegasi tetap `EMPLOYEE_USER` (`employee.self` saja, tidak pernah diberi `ga.manage`), sehingga tidak dapat membuka portal `/ga/*` maupun memutasi master aset/SIM. Akses modul `/employee/asset-tasks` dilindungi Server Component guard (`hasAccess` berbasis riwayat delegasi `ASSET_TICKET`) dan seluruh endpoint `/api/employee/asset-tasks/*` hanya mengembalikan tiket milik `session.employeeId`.
  - Aset berstatus/pemegang `COMPANY_OWNED` diblokir keras (`403`) saat delegasi dan disaring dari DTO karyawan; seluruh tampilan aset delegasi mengecualikan data finansial (`purchasePrice`, `cost`, `vendorName`).
  - `MeetingTask.assignerEmployeeId` bersifat nullable agar `WIG002` (`employeeId: null`) dapat menjadi pemberi tugas `ASSET_TICKET` melalui `createdByUserId` tanpa membuat entitas `Employee` palsu; struktur task `ASSET_TICKET` dikunci agar hanya `WIG002` yang dapat memperpanjang/membatalkan atau mengunduh lampiran selain penerima.
- **Boundary CAPA Internal (`CAPA_INTERNAL`)**:
  - **Pemisahan Peran (*Separation of Duties*)**: Daftar **Tim QA/APJ** (`AppSetting` `capa.qaOfficers`, maks 20) terpisah secara struktural dari daftar **Kepala Bagian Quality** (`AppSetting` `capa.qualityHeads`, maks 10). QA/APJ memverifikasi awal & merilis Nomor CAPA serta menerbitkan CAPA Ulang, namun **ditolak `403`** jika mencoba menandatangani verifikasi akhir Halaman 2 kecuali terdaftar pula di `capa.qualityHeads`. Penunjukan kedua daftar peran dibatasi eksklusif untuk `WIG001` (`hr.manage`), `WIG002` (`ga.manage`), atau `SUPER_ADMIN`.
  - **Integritas Auditor–PIC**: `Auditee` tidak dapat menunjuk `Auditor` dokumen menjadi `PIC` pelaksana (`422`) maupun melebihi batas 30 HK dokumen (`422`), sehingga Auditor tidak memverifikasi hasil pekerjaannya sendiri.
  - **Tanda Tangan & Lampiran**: Tanda tangan akhir Kepala Bagian Quality diverifikasi PNG magic-byte, ukuran ≤ 512 KB, dan disimpan dengan path traversal guard di `storage/capa-signatures/`; akses dokumen & lampiran `CAPA_INTERNAL` dibatasi hanya kepada Maker, Auditor, Auditee, Mengetahui, PIC terkait, Tim QA/APJ, Kepala Bagian Quality, Pemantau Tugas (`meeting.topViewers`), dan admin pengaturan.
- **Boundary Surat Perintah Tugas / SPT (`/dashboard/surat-tugas` & `/api/surat-tugas/**`)**:
  - **Eksklusif `WIG001`**: Seluruh 8 endpoint `/api/surat-tugas/**` dan tampilan UI/sidebar `/dashboard/surat-tugas` hanya mengizinkan `session.username === "WIG001"` **dan** `session.permissions.includes("hr.manage")` (`isSptManager` di `src/lib/services/spt/types.ts`). Akun `HR_ADMIN`/`SUPER_ADMIN` lain maupun karyawan menerima `403 Forbidden`.
  - **Penyimpanan Privat Scan TTD Basah**: Berkas pindaian SPT bertanda tangan basah disimpan di luar `public/` pada `storage/spt-scans/<sptId>/scan-<uuid>.<ext>`, dijaga pre-check `Content-Length` (`413`) sebelum parsing multipart, diverifikasi ukuran ≤ 10 MB & magic-byte via `@/lib/fileMagic` (`hasExpectedSignature`: PDF/JPG/PNG/WEBP), dilindungi path traversal guard (`resolveSptScanPath`) dengan pemetaan `ENOENT → 404`, dan disajikan melalui `GET /api/surat-tugas/[id]/scan` ber-header `Content-Disposition` aman RFC 5987, `Cache-Control: private, no-store`, serta `X-Content-Type-Options: nosniff`.
  - **Integritas Audit Nomor Surat & Konkurensi**: Penghapusan permanen (`DELETE`) hanya diizinkan pada dokumen `DRAFT`; dokumen `ISSUED`/`COMPLETED`/`CANCELLED` ditolak `409` agar nomor surat yang pernah diterbitkan tetap terjaga untuk audit; penerbitan ulang (`action: "ISSUE"` ganda) ditolak `409 ALREADY_ISSUED`, pengosongan `letterNumber` pada surat terbit ditolak `400`, dan bentrok konkurensi `P2002` dipetakan deterministik ke `409`. Cache pengaturan kop `spt.companySettings` di memori ber-TTL 60 detik dan langsung diinvalidasi saat `updateSptSettings`.

---

## 3. Sensitive Data Protection & PII Encryption

- **Standar Enkripsi**: `AES-256-GCM` dua arah dengan authenticated encryption untuk data identitas sensitif (`nationalId`, `familyCardNumber`, `bpjsEmploymentNumber`, `bpjsHealthNumber`), nomor rekening bank (`accountNumber`), serta biodata keluarga sensitif opsional (`motherName` / Nama Ibu Kandung & `fatherName` / Nama Ayah Kandung pada `EmployeePrivateProfile`).
- **Format Payload**: `enc:v1:{iv}:{authTag}:{ciphertext}` (seluruh komponen di-encode menggunakan `base64url`).
- **Derivasi Kunci**: Menggunakan SHA-256 dari string rahasia: `hris-pii-encryption:v1:${PII_ENCRYPTION_KEY ?? JWT_SECRET}`.
- **Blind Index Hashing**:
  - Data identitas sensitif (NIK, No KK, BPJS Kesehatan, BPJS Ketenagakerjaan, Nomor Rekening Bank) memiliki kolom pasangan hash deterministik (`*_hash`).
  - Dihasilkan via `HMAC-SHA256` dari teks yang dinormalisasi (huruf kapital, spasi dihilangkan).
  - Memungkinkan penegakan constraint unik (`@unique`) dan pencarian data tanpa harus mendekripsi seluruh basis data.
- **Penyuntingan / Masking Tampilan**:
  - Fungsi `maskPii()` menyembunyikan sebagian besar karakter dan hanya menampilkan 4 digit terakhir (contoh: `************1234`).

---

## 4. Anti-Fraud & Foto Kunjungan Dinas

- Foto pelaporan kunjungan klien diproses langsung di backend melalui `visitPhotoService.ts`:
  1. Hash SHA-256 dihitung dari berkas asli mentah (`sha256Original`).
  2. Server menghitung jarak antara koordinat GPS perangkat dengan titik lokasi target kunjungan.
  3. Menggunakan library `sharp` untuk menempelkan watermark permanen (stempel resmi bertuliskan tanggal server, koordinat, dan deviasi jarak).
  4. Berkas stempel (`stampedPath`) disimpan ke disk server yang tidak dapat dimanipulasi oleh klien.

---

## 5. Network Security & HTTP Headers

File `next.config.ts` menerapkan header keamanan HTTP standar industri pada seluruh rute:
- `X-Content-Type-Options: nosniff` (mencegah MIME-sniffing)
- `X-Frame-Options: SAMEORIGIN` (membatasi framing ke origin yang sama)
- `X-XSS-Protection: 1; mode=block`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=*, geolocation=*, microphone=()` (mengizinkan kamera dan GPS untuk presensi, memblokir mikrofon)
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` (HSTS)

### Proteksi Cache Auth & RBAC (PWA Workbox & `no-store`)
- `next.config.ts` mengonfigurasi Workbox `runtimeCaching` berstrategi `NetworkOnly` untuk seluruh `GET /api/auth*` (`auth-live`) serta `/api/users*`, `/api/ga/outsource-users*`, `/api/outsource/capabilities*`, dan `*capabilities` (`rbac-live`) agar aturan default `NetworkFirst` 24 jam `@ducanh2912/next-pwa` tidak pernah menyimpan data sesi/identitas/RBAC ke CacheStorage.
- Endpoint sensitif (`GET /api/auth/me`, `/api/auth/profile`, `/api/auth/passkeys`, `/api/auth/avatar/[filename]`, `/api/users`, `/api/ga/outsource-users`, `/api/outsource/capabilities`) mengirim header `Cache-Control: private, no-store`, klien memanggil dengan `cache: "no-store"`, dan seluruh jalur logout memanggil `clearAuthApiCaches()` (`src/lib/authEvents.ts`) untuk membersihkan residu cache auth/RBAC dari browser.

---

## 6. Prohibited Practices (Praktik yang Dilarang Keras)

1. **Dilarang Menyimpan Secrets**: Jangan pernah melakukan commit file `.env` asli atau menuliskan kata sandi, token JWT, VAPID key, atau connection string riil ke dalam file repositori atau dokumentasi.
2. **Dilarang Bypass Sanitasi Input**: Jangan pernah memproses request body langsung tanpa melalui `validateBody()` atau `sanitizeObject()` untuk mencegah injeksi script XSS.
3. **Dilarang Mengekspos Plaintext Error ke Client**: Jangan mengirimkan objek exception mentah atau stack trace database ke respons HTTP klien; selalu gunakan `serverErrorResponse()` yang mengisolasi detail error ke logger Winston internal.
4. **Dilarang Menyimpan Kredensial Asli Tanpa Hashing**: Kata sandi wajib selalu di-hash menggunakan `bcryptjs` dengan salt rounds minimal 12 sebelum disimpan ke `user_accounts`.
