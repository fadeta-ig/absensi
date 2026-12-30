# Data Model & Storage — WITS (Wijaya Integrated Talent System)

> **Purpose**: Persistent data and schema knowledge.  
> **Source of Truth**: `prisma/schema.prisma` and live database tables.  
> **Last Verified**: 2026-12-30

Dokumen ini mendokumentasikan teknologi penyimpanan, skema basis data MariaDB/Prisma, model entitas, relasi antar tabel, dan strategi migrasi. Skema aktual memuat **116 model Prisma** dan **38 enum**; setiap model dipetakan ke tabel fisik.


---

## 1. Storage Technology

- **Database Engine**: MariaDB 10.11+ / MySQL 8.0+
- **ORM / Schema Tool**: Prisma ORM 6.19.2 (`provider = "mysql"`)
- **Connection URI**: Dikonfigurasi via environment variable `DATABASE_URL` (`mysql://USER:PASSWORD@HOST:3306/DATABASE`).
- **Penyimpanan Berkas BAST (Disk + Fallback MediumBlob)**: Upload BAST baru disimpan ke disk lokal `/storage/bast-documents/` melalui kolom `file_path` (batas default 5MB via `AppSetting` `upload.bast.maxMb`), sementara data historis pada kolom `file_data` (`MediumBlob`, maksimal 16MB) di tabel `asset_bast_documents` tetap didukung sebagai fallback baca.
- **Penyimpanan Berkas Disk Fisik**: Seluruh unggahan file modern disimpan di direktori filesystem lokal `/storage/` (`visit-photos/`, `bast-documents/`, `cleaning-evidence/`, `equipment-evidence/`, `equipment-qc-evidence/`, `task-submissions/`, `attendance-photos/`, `avatars/`, `leave-attachments/`, `signatures/`, `capa-signatures/`, `spt-scans/`) dan berkas unggahan umum di `/public/uploads/`.

---

## 2. Comprehensive Model & Table Catalog

Basis data terdiri dari **116 model Prisma** yang dipetakan ke tabel fisik melalui deklarasi `@@map` pada schema Prisma:

### A. Autentikasi & RBAC (7 Model)
1. `UserAccount` (`user_accounts`): Akun pengguna aplikasi. Kolom penting: `id`, `username`, `email`, `password_hash`, `session_version`, `is_active`, `employee_id`, `home_quick_actions` (JSON array ID modul kustom 1–7 item untuk Menu Cepat `/employee`; `NULL` = bawaan sistem).
2. `Role` (`roles`): 11 peran sistem — `SUPER_ADMIN`, `HR_ADMIN`, `GA_ADMIN`, `EMPLOYEE_USER`, `CLEANING_WORKER`, `OUTSOURCE_USER`, `CLEANING_VIEWER`, `EQUIPMENT_OPERATOR`, `EQUIPMENT_QC`, `EQUIPMENT_APPROVER`, `EQUIPMENT_VIEWER` (`code`, `name`, `is_system`).
3. `Permission` (`permissions`): 12 hak akses atomik — `user.manage`, `hr.manage`, `ga.manage`, `employee.self`, `asset.read`, `cleaning.execute`, `cleaning.overview`, `outsource.portal`, `equipment.execute`, `equipment.qc`, `equipment.approve`, `equipment.overview`.
4. `UserRoleAssignment` (`user_role_assignments`): Pemetaan akun ke peran dengan audit pembuat (`assigned_by_user_id`).
5. `RolePermission` (`role_permissions`): Pemetaan peran ke izin.
6. `PasskeyCredential` (`passkey_credentials`): Kredensial WebAuthn per akun (login sidik jari/Face ID). Kolom penting: `credential_id` unik, `public_key`, `counter` anti-replay, `label`, `last_used_at`. Cascade dari `UserAccount`.
7. `PasskeyChallenge` (`passkey_challenges`): Tantangan sekali pakai antar-request options→verify (pengganti session server, sesi stateless). Kolom penting: `challenge` unik, `type`, `client_ip` (cap anti-spam), `expires_at` 5 menit. Dihapus saat dipakai/kedaluwarsa.

### B. Kepegawaian & Master Data (11 Model)
6. `Employee` (`employees`): Entitas induk karyawan. Kolom penting: `employee_id`, `name`, `email`, `department_id`, `division_id`, `position_id`, `employment_type`, `manager_id`, `total_leave`, `used_leave`, `bypass_location`, `is_active`.
7. `Division` (`divisions`): Divisi perusahaan. Kolom penting: `name`, `is_active`.
8. `Department` (`departments`): Departemen kerja di bawah divisi.
9. `Position` (`positions`): Jabatan/posisi kerja.
10. `Location` (`locations`): Titik koordinat kantor untuk geofencing (`latitude`, `longitude`, `radius`).
11. `WorkShift` (`work_shifts`): Master shift kerja dengan ambang toleransi waktu.
12. `WorkShiftDay` (`work_shift_days`): Jadwal shift per hari dalam sepekan (`day_of_week`, `start_time`, `end_time`, `is_off`).
12b. `ShiftAssignment` (`shift_assignments`): Roster ber-tanggal (`employee_id`, `shift_id`, `effective_from` inklusif, `effective_to` eksklusif/null). Unik `[employee_id, effective_from]`. `employees.shiftId` tetap sebagai fallback.
13. `EmployeeStatusHistory` (`employee_status_histories`): Riwayat perubahan status aktif/non-aktif pegawai.
14. `EmployeeImportJob` (`employee_import_jobs`): Log dan status proses batch import data karyawan via Excel.
15. `EmployeeDocument` (`employee_documents`): Berkas arsip karyawan (KTP, NPWP, BPJS, Ijazah, Kontrak) dengan tanggal kedaluwarsa.

### C. Data Privat & Sensitif Karyawan (PII) (7 Model)
16. `EmployeePrivateProfile` (`employee_private_profiles`): Data pribadi (tempat/tgl lahir, status pernikahan, golongan darah, agama, pendidikan).
17. `EmployeeIdentity` (`employee_identities`): NIK, No KK, BPJS Kesehatan, BPJS Ketenagakerjaan tersimpan terenkripsi, dilengkapi blind index hash (`national_id_hash`, `family_card_number_hash`, `bpjs_employment_hash`, `bpjs_health_hash`).
18. `EmployeeAddress` (`employee_addresses`): Alamat KTP (`ID_CARD`) dan domisili (`DOMICILE`).
19. `EmployeeEmergencyContact` (`employee_emergency_contacts`): Kontak darurat keluarga dengan flag `is_primary`.
20. `EmployeeBankAccount` (`employee_bank_accounts`): Rekening payroll dengan hash `account_number_hash` untuk verifikasi unik.
21. `EmployeeTaxProfile` (`employee_tax_profiles`): Status PTKP perpajakan dan tanggal efektif.
22. `EmployeeTaxHistory` (`employee_tax_histories`): Riwayat audit perubahan PTKP karyawan.

### D. Presensi & Kunjungan Lapangan (5 Model)
23. `AttendanceRecord` (`attendance_records`): Kehadiran harian (`date`, `clock_in`, `clock_out`, `clock_in_location`, `clock_out_location`, `clock_in_photo`, `clock_out_photo`, `status`, `is_off_day`, `off_day_reason`). Constraint unik: `[employeeId, date]`. Indeks: `[is_off_day]`.
24. `AttendanceCorrection` (`attendance_corrections`): Permohonan koreksi presensi (`target_date`, `proposed_clock_in`, `proposed_clock_out`, `status`, `assigned_manager_id`).
25. `VisitReport` (`visit_reports`): Laporan kunjungan dinas luar (`client_name`, `client_address`, `visit_location`, `clock_in_location`, `clock_out_location`, `status`).
26. `VisitPhoto` (`visit_photos`): Foto kunjungan dengan hash `sha256_original`, deviasi jarak `distance_to_target_meters`, dan path gambar watermark `stamped_path`.
27. `Location` ── `Employee` (`_employeelocations`): Tabel pivot many-to-many lokasi kerja yang ditugaskan ke karyawan.

### E. GA & Aset Perusahaan (9 Model)
28. `AssetCategory` (`asset_categories`): Kategori aset dan awalan kode inventaris (`prefix`).
29. `Asset` (`assets`): Master aset fisik (`asset_code`, `serial_number`, `imei`, `kondisi`, `status`, `holder_type`, `assigned_to_id`). Dilengkapi indeks `FULLTEXT` pada `(name, assetCode, serialNumber)`.
30. `AssetHistory` (`asset_histories`): Mutasi pemegang dan kondisi aset.
31. `AssetBastDocument` (`asset_bast_documents`): Berkas Berita Acara Serah Terima dengan path file disk (`file_path`, unggahan baru di `storage/bast-documents/`) dan kolom biner `file_data` (`MediumBlob`, fallback baca historis).
32. `AssetInspection` (`asset_inspections`): Sesi inspeksi periodik tim GA.
33. `InspectionChecklistItem` (`inspection_checklist_items`): Butir checklist inspeksi (`is_pass`, `notes`).
34. `AssetMaintenance` (`asset_maintenances`): Log perbaikan aset, vendor servis, biaya, dan nota invoice.
35. `AssetTicket` (`asset_tickets`): Tiket permintaan/laporan kerusakan aset dari karyawan (`NEW_REQUEST`, `DAMAGE_REPORT`) maupun tugas internal GA (`GA_TASK`, `employeeId` nullable, opsional tertaut ke `assetId` atau `simCardId`), dilengkapi kolom delegasi (`delegatedToEmployeeId`, `delegatedAt`, `delegationNote`, `activeTaskId` unik → `MeetingTask.id`) serta pelacakan pembuat & penyelesai (`createdByUserId`, `resolvedByUserId`, `resolvedAt`).
36. `SimCard` (`sim_cards`): Nomor kartu SIM perusahaan dan masa aktif.

### F. Payroll, Cuti, Lembur, & Pengumuman (11 Model)
37. `PayrollComponent` (`payroll_components`): Komponen gaji dasar (Tunjangan/Potongan).
38. `EmployeePayrollComponent` (`employee_payroll_components`): Komponen gaji spesifik karyawan.
39. `PayslipRecord` (`payslip_records`): Master slip gaji bulanan per karyawan (`@@unique([employeeId, period])`), menyimpan `period` (`YYYY-MM`), rentang tanggal `periodStart`/`periodEnd` (`period_start`/`period_end`, `VarChar(10)` `YYYY-MM-DD`, default cut-off 29 bulan sebelumnya s.d. 28 bulan periode), `workingDays` (`working_days`, jumlah hari kerja efektif dari master shift atau override manual HR), `basicSalary`, `overtime`, `netSalary`, `issuedDate`, dan `notes`.
40. `PayslipItem` (`payslip_items`): Rincian baris slip gaji (`type`, `name`, `amount`).
41. `LeaveRequest` (`leave_requests`): Permohonan cuti karyawan (`updatedAt` untuk sortir keputusan terbaru; kolom `workingDays` menyimpan snapshot hari kerja efektif saat pengajuan/persetujuan agar perubahan shift di kemudian hari tidak mengubah histori perhitungan kuota; kolom alur persetujuan atasan langsung: `assignedManagerId` FK opsional ke `employees.employee_id` (`onDelete: SetNull`), `decidedByEmployeeId`, `decidedByUserId`, `decidedByNameSnapshot`, `decidedAt`, `decisionNote`, serta kolom status HR mengetahui: `hrAcknowledgedAt`, `hrAcknowledgedByUserId`, `hrAcknowledgedByName`; indeks komposit `idx_leave_requests_emp_status_type` pada `[employeeId, status, type]` dan `idx_leave_requests_manager_status` pada `[assignedManagerId, status]`).
41b. `LeaveBalanceLedger` (`leave_balance_ledgers`): Buku besar mutasi saldo cuti tahunan (*append-only* audit ledger) dengan enum `LeaveLedgerEntryType` (`OPENING_BALANCE`, `ENTITLEMENT_UPDATE`, `LEAVE_APPROVED`, `LEAVE_REJECTED`, `LEAVE_DELETED`, `LEAVE_ADJUSTED`, `ANNUAL_RESET`, `MANUAL_ADJUSTMENT`). Mencatat `periodYear`, `entitlementBefore`, `entitlementAfter`, `usedBefore`, `usedAfter`, `deltaDays`, relasi `employee` (`onDelete: Restrict`), relasi opsional `leaveRequest` (`onDelete: SetNull`), `note`, `actorUserId`, dan `actorIdentifier`. Backfill awal idempoten melalui `prisma/backfillLeaveBalanceLedger.ts`.
42. `OvertimeRequest` (`overtime_requests`): Pengajuan & perintah lembur karyawan (`source`: `"manager_assigned"` untuk perintah lembur atasan atau `"employee_request"` untuk pengajuan mandiri; `assignedManagerId` FK opsional ke `employees.employee_id` (`onDelete: SetNull`); metadata pembuat & keputusan `createdByEmployeeId`, `createdByUserId`, `createdByNameSnapshot`, `decidedByEmployeeId`, `decidedByUserId`, `decidedByNameSnapshot`, `decidedAt`, `decisionNote`; status HR Mengetahui `hrAcknowledgedAt`, `hrAcknowledgedByUserId`, `hrAcknowledgedByName`; `approvedHours`, `isHoliday`, `overtimePay`, `updatedAt`; indeks komposit `idx_overtime_requests_manager_status` pada `[assignedManagerId, status]` dan `idx_overtime_requests_status_hr_ack` pada `[status, hrAcknowledgedAt]`).
43. `LetterRequest` (`letter_requests`): Permohonan surat keterangan resmi.
44. `NewsItem` (`news_items`): Pengumuman dan berita internal perusahaan. Kolom `audience` (`"ALL"` default = seluruh karyawan, `"SELECTED"` = khusus/private) + `targetEmployeeIds` (JSON array `employeeId` penerima, `NULL` bila `ALL`); berita lama otomatis `ALL`. Mendukung sematan agenda ke Kalender Global melalui kolom opsional `eventStartDate` (`event_start_date`, `@db.Date`) dan `eventEndDate` (`event_end_date`, `@db.Date`) dengan indeks komposit `news_items_event_dates_idx`.
45. `TodoItem` (`todo_items`): Daftar tugas personal karyawan.
46. `AuditLog` (`audit_logs`): Catatan audit sistem terpusat (`action`, `entity`, `details` JSON, metadata aktor).
47. `PushSubscription` (`push_subscriptions`): Langganan Web Push VAPID browser.
48. `NotificationRead` (`notification_reads`): Status baca notifikasi in-app per user per item (`userId` FK Cascade, `key` VarChar 191, unik `[userId, key]`). Bell = belum dibaca; riwayat = semua + flag.
49. `BirthdayReminderSetting` (`birthday_reminder_settings`): Konfigurasi pengingat email ulang tahun.
50. `BirthdayPreparationStatus` (`birthday_preparation_statuses`): Status alur persiapan ulang tahun.
51. `EmployeeBirthdayPreparation` (`employee_birthday_preparations`): Rekap persiapan per karyawan per tahun.

> Penomoran katalog lama di atas bersifat indeks domain historis dan memasukkan tabel pivot sebagai item tersendiri. Jumlah canonical skema tetap mengikuti deklarasi `model` aktual di `prisma/schema.prisma`.

### G. Green Meeting (10 Model)
- `GreenMeetingConfig` (`green_meeting_configs`): Konfigurasi tunggal modul (`id = "default"`) yang mengunci `picRole = "GA"`, ruangan dan jam default, daftar hari libur mingguan, serta kuota maksimum perpanjangan deadline.
- `GreenMeetingUnit` (`green_meeting_units`): Pemetaan satu-ke-satu ke `Department`; menentukan apakah departemen aktif sebagai peserta rapat dan apakah kehadirannya diwajibkan secara default.
- `GreenMeetingHoliday` (`green_meeting_holidays`): Tanggal libur khusus beserta deskripsi dan flag pengulangan.
- `GreenMeetingSession` (`green_meeting_sessions`): Satu sesi per `meetingDate`, menyimpan ruangan, jam mulai, status, notulis, serta relasi presensi dan notulen.
- `GreenMeetingAttendance` (`green_meeting_attendances`): Presensi unik per kombinasi sesi dan karyawan (`[sessionId, employeeId]`, warisan `[sessionId, unitId]` untuk arsip), berstatus `HADIR` atau `ALPA`; nilai awal adalah `ALPA`. Nilai enum `IZIN` serta kolom `representativeName`/`permitReason` adalah LEGACY arsip lama (izin kini dicatat di level dept via `GreenMeetingDeptIzin`, dept-only).
- `GreenMeetingDeptIzin` (`green_meeting_dept_izin`): Catatan izin resmi level departemen per sesi rapat (`[sessionId, departmentId]` unik) beserta alasan wajib `reason` dan pencatat `createdBy`.
- `GreenMeetingNote` (`green_meeting_notes`): Butir tugas (writer baru khusus `TUGAS` + arsip `INFORMASI` read-only). `originType` mendukung `DIREKSI`, `DEPARTMENT`, `DIVISION`, `EMPLOYEE`, dan `LAINNYA`; `originName` menyimpan label sumber yang human-readable, sedangkan `lastEditedAt` dan `lastEditedBy` menandai koreksi terakhir. Indeks `(type, createdAt)` mempercepat filter tracker. Default `type` = `TUGAS`; enum `INFORMASI` dipertahankan untuk arsip (tanpa migrasi hapus).
- `GreenMeetingNoteRevision` (`green_meeting_note_revisions`): Riwayat revisi append-only berisi nomor revisi, alasan wajib, aktor, timestamp, dan snapshot JSON notulensi sebelum perubahan.
- `GreenMeetingNoteTarget` (`green_meeting_note_targets`): Sasaran many-to-one untuk notulen. Setiap baris bertipe enum `GreenMeetingTargetType` (`DEPARTMENT`, `DIVISION`, atau `EMPLOYEE`) dan menyimpan foreign key terkait serta label tampilan. Sasaran seluruh perusahaan direpresentasikan oleh `GreenMeetingNote.isAllTarget = true` tanpa baris target.
- `GreenMeetingDeadlineHistory` (`green_meeting_deadline_histories`): Riwayat Deadline 1 dan setiap perpanjangan tugas secara berurutan (`sequence`, unik per `(noteId, sequence)`), lengkap dengan alasan dan pembuat. Riwayat lama tidak ditimpa.

Relasi inti Green Meeting:

1. `Department` 1 ── 0..1 `GreenMeetingUnit`.
2. `GreenMeetingSession` 1 ── * `GreenMeetingAttendance`; setiap sesi/karyawan unik (warisan sesi/unit untuk arsip lama).
3. `GreenMeetingSession` 1 ── * `GreenMeetingNote`.
4. `GreenMeetingNote` 1 ── * `GreenMeetingNoteTarget`.
5. `GreenMeetingNote` 1 ── * `GreenMeetingDeadlineHistory`.
6. `Division`, `Department`, dan `Employee` menjadi sumber master HR bagi target notulen; data organisasi tidak diduplikasi ke master baru Green Meeting.

### H. Inspeksi Harian / Core Cleaning Loop (12 Model)
- `CleaningRoom` (`cleaning_rooms`): Ruangan yang dikelola inspeksi hariannya. Kolom penting: `id`, `name`, `normalizedName` (unik), `templateId` (FK ke `CleaningTemplate`), `isActive`, timestamps.
- `CleaningTemplate` (`cleaning_templates`): Template item checklist yang dapat dipakai ulang oleh banyak ruangan. Kolom penting: `id`, `name`, `normalizedName` (unik), `isActive`, timestamps. Tidak dapat dinonaktifkan selama masih dipakai ruangan aktif.
- `CleaningTemplateItem` (`cleaning_template_items`): Item checklist di dalam template. Kolom penting: `id`, `templateId`, `name`, `normalizedName` (unik per template), `sortOrder`, `isActive`, timestamps.
- `CleaningWorkerAssignment` (`cleaning_worker_assignments`): Penetapan petugas internal/outsource ke ruangan dengan interval tanggal WIB. Kolom penting: `id`, `roomId`, `userId`, `workerType`, `startsOnWibDate`, `endsOnWibDate` (nullable), timestamps. Assignment yang belum berakhir mempertahankan role `CLEANING_WORKER`, sedangkan interval tanggal menentukan akses ruangan aktual.
- `CleaningDailyChecklist` (`cleaning_daily_checklists`): Satu record per ruangan dan tanggal WIB. Kolom penting: `id`, `roomId`, `wibDate`, `roomNameSnapshot`, timestamps. Unik: `[roomId, wibDate]`.
- `CleaningDailyChecklistItem` (`cleaning_daily_checklist_items`): Snapshot item checklist harian. Kolom penting: `id`, `checklistId`, `templateItemId` (nullable), `itemNameSnapshot`, `sortOrder`, `isActive`, `isComplete`, `isUnavailable` (klaim tidak ada di ruangan, default false; siapa+jam reuse `lastChangedBy*` + audit log), `lastChangedByUserId` (nullable), `lastChangedAt` (nullable), timestamps. Item yang belum disentuh tidak memiliki aktor atau waktu. Diputuskan = `isComplete OR isUnavailable`; persen paraf = selesai ÷ (aktif − tidakAda).
- `CleaningMonthlyApproval` (`cleaning_monthly_approvals`): Konfigurasi reviewer bulanan per ruangan dan bulan WIB, dengan snapshot nama ruangan serta employee `INSPECTED_BY` dan `KNOWN_BY`. Unik: `[roomId, monthWib]`.
- `CleaningMonthlyApprovalSignature` (`cleaning_monthly_approval_signatures`): Tanda tangan berversi per approval/role. Menyimpan snapshot penanda tangan, payload tanda tangan, waktu, status `SIGNED`/`REOPENED`, alasan reopen, pelaku reopen, dan hubungan versi pengganti.
- Pengaturan non-tabel (`app_settings`): `cleaning.topViewers` = JSON array max 5 `employeeId` atasan tertinggi (pemantau read-only; key tunggal `cleaning.topViewer.employeeId` sebagai fallback baca LEGACY), `cleaning.defaultReviewers` = JSON pasangan reviewer.
- `CleaningApprovalIdempotency` (`cleaning_approval_idempotency`): Penyimpanan respons idempotent bertenggat waktu berdasarkan aktor, scope endpoint, dan idempotency key.
- `CleaningDailyParaf` (`cleaning_daily_parafs`): Paraf harian inspeksi ruangan per `(roomId, wibDate, signerRole)` dengan `signerEmployeeId`, `signerNameSnapshot`, `signedAt`, dan status `CleaningDailyParafStatus`.
- `CleaningEvidencePhoto` (`cleaning_evidence_photos`): Bukti foto inspeksi kebersihan per item checklist harian (`checklistItemId`, `roomId`, `wibDate`, `filePath` unik, `mimeType`, `size`, `sha256`, `capturedAt`, `uploadedByUserId`, `note`).
- `CleaningHoliday` (`cleaning_holidays`): Daftar tanggal libur khusus modul kebersihan (`wibDate` unik, `description`, `createdByUserId`).

Relasi inti Cleaning:

1. `CleaningRoom` * ── 1 `CleaningTemplate` (wajib saat aktif).
2. `CleaningRoom` 1 ── * `CleaningWorkerAssignment`.
3. `CleaningRoom` 1 ── * `CleaningDailyChecklist`.
4. `CleaningDailyChecklist` 1 ── * `CleaningDailyChecklistItem`.
5. `CleaningRoom` 1 ── * `CleaningMonthlyApproval`.
6. `CleaningMonthlyApproval` 1 ── * `CleaningMonthlyApprovalSignature`.
7. `UserAccount` 1 ── * `CleaningWorkerAssignment` (petugas).
8. `UserAccount` 1 ── * `CleaningDailyChecklistItem` via `lastChangedByUserId` (aktor perubahan).
9. `Employee` 1 ── * `CleaningMonthlyApproval` untuk masing-masing peran reviewer dan 1 ── * `CleaningMonthlyApprovalSignature` sebagai penanda tangan.
10. Enum: `CleaningWorkerType` (`INTERNAL`, `OUTSOURCE`), `CleaningApprovalRole` (`INSPECTED_BY`, `KNOWN_BY`), dan `CleaningApprovalSignatureStatus` (`SIGNED`, `REOPENED`).

RBAC: Role `CLEANING_WORKER` (`cleaning.execute`), `CLEANING_VIEWER` (`cleaning.overview`), serta `OUTSOURCE_USER` (`outsource.portal`) di `prisma/seedRbac.ts` (lihat ADR-023). Akun outsource memakai `UserAccount.employeeId = null` dan `createdByUserId` untuk membatasi kepemilikan administratif akun; tidak ada model outsource terpisah.

### I. Sapaan Beranda Employee (`GreetingRule` + `EmployeeGreetingQuote` + `AppSetting`)
- `GreetingRule` (`greeting_rules`) menyimpan aturan sapaan CRUD: `name`, `greeting`, `subGreeting`, `authorName` (`VarChar(120)` nullable — nama pengirim/penulis opsional), `startTime`/`endTime` (`HH:MM`, `endTime < startTime` berarti lintas hari), `repeatWeekly` + `daysOfWeek` (JSON array 0–6) atau `specificDate` (`YYYY-MM-DD`), `priority` (0–9999), `isActive`, dan aktor `createdByUserId`/`updatedByUserId`. Index `[isActive, priority]`.
- `EmployeeGreetingQuote` (`employee_greeting_quotes`) menyimpan quotes opsional kiriman karyawan dari langkah Stressmeter: FK ke `Employee` (`employeeId`, Restrict/Cascade), unik `[employeeId, shiftDate]`, `greeting` (`VarChar(120)?`), `quote` (`Text`), `authorName` (`VarChar(120)?`, terisi otomatis dari nama karyawan tanpa gelar via `stripGelar`, dapat diedit/dikosongkan saat kurasi), `slot` (`GreetingQuoteSlot`: `ALL|PAGI|SIANG|SORE|MALAM`, default `ALL`), `startTime`/`endTime` (`VarChar(5)?`, jendela jam WIB custom `HH:MM` opsional termasuk lintas hari bila `endTime < startTime`), `displayStartDate`/`displayEndDate` (`VarChar(10)?`, rentang tanggal WIB inklusif `YYYY-MM-DD`; `NULL` = selamanya), `status` (`GreetingQuoteStatus`: `PENDING|APPROVED|REJECTED`, default `PENDING`; tetap `APPROVED` setelah lewat `displayEndDate` agar riwayat utuh), `reviewedByUserId`, `reviewedAt`. Indeks `[status, slot]`, `[status, displayStartDate, displayEndDate]`, dan `[createdAt]`. Sengaja **tanpa** FK ke `StressmeterCheckin` maupun kolom `rating` agar privasi skor Stressmeter tetap eksklusif HR.
- `AppSetting` `greeting.editorEmployeeId` menyimpan satu `employeeId` karyawan internal aktif yang boleh ikut mengelola aturan & mengkurasi quotes (dikelola eksklusif WIG002).
- Resolusi (`src/lib/greeting.ts`): (1) **Prioritas tertinggi**: quotes `APPROVED` yang aktif pada tanggal & jam WIB saat ini (mendukung jam custom/lintas hari + preset slot + rentang tanggal inklusif; jadwal tanggal/jam spesifik menang atas Selamanya/Semua Waktu; tumpukan selevel berotasi deterministik harian); (2) **Prioritas menengah**: aturan aktif `GreetingRule` prioritas tertinggi yang cocok jam/hari/tanggal WIB; (3) **Fallback**: teks bawaan per jam (`DEFAULT_GREETING_COPY`). Saat jam server belum tersedia, kartu memakai sapaan netral non-editable `Selamat Datang!` dan banner peringatan waktu terpisah.

## 4. Appointment Meeting + Ruangan (2026-10-07)

1. `MeetingRoom` 1 ── * `MeetingAppointment` (`roomId` wajib untuk appointment baru/berubah sejak ADR-015; kolom `meetingLink` hanya warisan historis read-only, tidak lagi diisi jalur baru).
2. `MeetingAppointment` 1 ── * `MeetingAppointmentParticipant` (unik `[appointmentId, employeeId]` + unik `[appointmentId, guestName]`; NULL lolos di MySQL sehingga baris employee (`guestName` null) dan tamu (`employeeId` null) saling lepas; tamu eksternal `employeeId null + guestName`, tanpa akun/accept; duplikat tamu juga dicegah di service + transaksi `Serializable`).
3. `MeetingAppointment` 1 ── * `MeetingAppointmentRevision` (unik `[appointmentId, revisionNumber]`, snapshot `previousData` + `changeReason` wajib).
4. `MeetingAppointment` 1 ── * `AppointmentReminderLog` (unik `[appointmentId, offsetMin]`, exactly-once cron).
5. `Employee` 1 ── * `MeetingAppointment` sebagai pemohon (`requesterEmployeeId`, Restrict) dan 1 ── * `MeetingAppointmentParticipant` (Restrict).
6. `EmployeeUnavailability` (`employee_unavailabilities`): Penanda ketidaktersediaan mandiri karyawan (`employeeId`, `startAt`, `endAt`, `reason?`) untuk deteksi bentrok jadwal rapat.
7. Enum: `MeetingAppointmentStatus` (`SCHEDULED`, `COMPLETED`, `CANCELLED` — tanpa approval; lifecycle tampil `IN_PROGRESS` dihitung dari jam: mulai ≤ kini < selesai), `MeetingAttendanceMark` (`BELUM`, `HADIR`, `TIDAK_HADIR`), `MeetingInviteResponse` (`PENDING`, `ACCEPTED`, `DECLINED`; `TENTATIVE` legacy di DB, API/UI hanya ACCEPT/DECLINE + alasan tolak wajib min 5 dan dibaca penyelenggara via select/bell).
8. Config: `AppSetting` `appointment.reminder.offsets` (JSON menit, default `[1440]`, pengaturan bawaan yang diatur WIG002), `meeting.topViewers` (JSON array max 5 employeeId pemantau), `meeting.receptionists` (JSON array max 5 employeeId resepsionis = penyelenggara semua meeting via modul employee, tanpa force/master).

RBAC: tanpa permission baru. Master memakai `ga.manage` + `username WIG002`; employee memakai `employee.self`; resepsionis/pemantau via daftar `AppSetting` + guard service.

## 5. Task Hasil Meeting + Notulensi + Verifikasi (2026-10-08; verifikasi 2026-10-26)

1. `MeetingAppointment` 1 ── * `MeetingTask` (`appointmentId` **nullable**, Cascade bila terisi; task Operasional dan Tiket Aset GA lahir di luar meeting sehingga `appointmentId` NULL; `assignerEmployeeId` **nullable** agar akun admin tanpa relasi employee seperti `WIG002` dapat menjadi pemberi tugas via `createdByUserId`; notulensi via kolom `notulisEmployeeId/minutes/minutesUpdatedBy/minutesUpdatedAt` + `MeetingAppointmentRevision`). `MeetingAppointment.leaderEmployeeId` (FK Employee `SetNull`, terindeks) adalah pimpinan rapat — peserta internal atau penyelenggara/pembuat meeting itu sendiri (boleh merangkap, penyelenggara tidak masuk tabel peserta); wajib diisi untuk meeting baru bersama `notulisEmployeeId` (PIC, aturan sama), keduanya nullable di skema demi baris historis. Untuk modul Tugas Saya, `MeetingTask` juga memiliki penanda sumber `sourceType` (default `APPOINTMENTS`, ditambah `OPERASIONAL`, `ASSET_TICKET`, dan `CAPA_INTERNAL`) + `sourceId` (= `appointmentId` untuk sumber E-Meeting, = id task untuk `OPERASIONAL`, = `assetTicket.id` untuk `ASSET_TICKET`, = `capaDocument.id` untuk `CAPA_INTERNAL`, terindeks `[sourceType, sourceId]`); tabel fisik task tidak dipindah/diubah namanya agar data historis, reminder log, dan riwayat tetap utuh — sumber lain di masa depan masuk lewat penanda ini tanpa menyalin data lama.
2. `MeetingTask` 1 ── * `MeetingTaskAssignee` (unik `[taskId, employeeId]`; status per-orang `OPEN/BELUM_DIKERJAKAN(legacy)/ON_PROGRESS(menunggu verifikasi)/SELESAI/DIBATALKAN` + khusus Operasional `MENUNGGU_PERSETUJUAN/DITOLAK` dengan `acceptanceRespondedAt` + `rejectionReason`; kolom `deadlineTicketsUsed` default 0 maks 2 per penerima; overdue = derived `now > dueAt` ATAU sticky-overdue, bukan kolom).
3. `MeetingTask` 1 ── * `MeetingTaskDeadlineHistory` (unik `[taskId, sequence]`; deadline aktif = sequence max; maks 2 sekuens: awal + 1 perpanjangan; tiket terkonsumsi penerima idle saat deadline baru ditambah).
4. `MeetingTask` 1 ── * `MeetingTaskRevision` (unik `[taskId, revisionNumber]`, snapshot `previousData` + `changeReason` wajib).
5. `MeetingTask` 1 ── * `MeetingTaskSubmission` (unik `[taskId, employeeId, attemptNo]`; verdict `PENDING/DIREVISI/DITERIMA`; `resubmitDueAt` untuk tenggat revisi; tanpa batas jumlah revisi).
6. `MeetingTaskSubmission` 1 ── * `MeetingTaskAttachment` (`filePath` UNIQUE, `mimeType/size/sha256`, max 5 file per submit, allowlist JPG/PNG/WEBP/PDF, root `storage/task-submissions/`).
7. `MeetingTask` 1 ── * `MeetingTaskReminderLog` (unik `[taskId, employeeId, kind]`; kind `DAILY-YYYY-MM-DD` WIB + `SUBMITTED` + `VERIFY-YYYY-MM-DD` untuk nudge verifikator; exactly-once cron; `employeeId` FK Restrict — orphan ditolak DB).
8. Alur pengajuan perpanjangan penerima (`MeetingTaskExtensionRequest`) DIHAPUS total (keputusan pemilik 2026-10-26); tabel di-drop via `db push`.

Aturan: pembuat task = peserta meeting mana pun (opsional, dinamis antar-peserta); penerima harus peserta internal aktif; penerima mengumpulkan hasil + lampiran wajib (submit → `ON_PROGRESS`); verifikasi hanya oleh pemberi/GA (`TERIMA` = `SELESAI`, `REVISI` = balik `OPEN` + tenggat revisi, unlimited); patokan overdue = SUBMIT (sticky bila tanpa submit sebelum tenggat awal, atau submit-ulang revisi lewat tenggatnya); deadline maks 2 sekuens; tiket deadline 2 per penerima; giver CRUD penuh (edit/kansel, tanpa hard delete); overdue derived, badge kembali normal hanya bila submit tepat waktu (riwayat tercatat).

RBAC: tanpa permission baru. Akses meeting = peserta/requester atau WIG002 (`ga.manage`).

## 6. Inspeksi Alat Produksi (10 Model + `DailyRecapEmailLog`)

1. `EquipmentTemplate` 1 ── * `EquipmentTemplateItem` (unik `[templateId, nameNormalized]`; flag `requirePhoto` per item).
2. `EquipmentTemplate` 1 ── * `EquipmentUnit` (nama unik global; `brand`, `location`; cakupan perusahaan mendukung 1 atau 2 perusahaan sekaligus via `company` + `isSharedBoth` / `companies: ["WIG"] | ["MKI"] | ["WIG", "MKI"]`, sehingga satu alat seperti Spatula Silicon dapat dipakai bersama oleh WIG & MKI dan dipetakan ke banyak produk di kedua perusahaan via `EquipmentProductTool`).
3. `EquipmentProduct` (`equipment_products`) & `EquipmentProductTool` (`equipment_product_tools`): Master produk per perusahaan (`company`, `name`, `nameNormalized`, unik `[company, nameNormalized]`, `isActive`) dan tabel pemetaan many-to-many ke unit alat produksi (`[productId, equipmentUnitId]`).
4. `EquipmentUnit` 1 ── * `EquipmentAssignment` (`userId` + interval WIB; `unitId` null = global semua unit; mendukung karyawan internal aktif maupun akun OS aktif ber-izin `equipment.execute`).
5. `EquipmentUnit` 1 ── * `EquipmentInspection` (`OPEN/SUBMITTED/DONE/APPROVED/CANCELLED`; snapshot nama unit; tanpa jadwal — dibuat saat dipakai; kolom pemulai `startedByEmployeeId?`/`startedByUserId?`/`startedByNameSnapshot?`; kolom QC `checkedByEmployeeId?`/`checkedByUserId?`/`checkedByNameSnapshot?`/`checkedAt`/`qcNote`; kolom approval `approvedByEmployeeId?`/`approvedByUserId?`/`approvedByNameSnapshot?`/`approvedAt`).
6. `EquipmentInspection` 1 ── * `EquipmentInspectionItem` (snapshot nama + `requirePhoto`; hasil `isPass` null = belum dinilai).
7. `EquipmentInspection` 1 ── * `EquipmentInspectionEvidence` (`equipment_inspection_evidence`; FK `inspectionId` per inspeksi, bukan per item; maks 5 JPEG, mewakili semua item; gate submit ≥1 bila ada item `requirePhoto`).
8. `EquipmentInspection` 1 ── * `EquipmentQcEvidence` (`equipment_qc_evidence`; foto QC opsional per inspeksi via `inspectionId`, maks 5; hanya saat `SUBMITTED`).
9. `DailyRecapEmailLog` (`daily_recap_email_logs`): Pencatatan idempotensi pengiriman email rekap harian gabungan peralatan + kebersihan per tanggal WIB (`wibDate` unik, `status`, `detail`).
10. Config: `AppSetting` `equipment.qcMembers.{WIG|MKI}` (pool QC per perusahaan, maks 20/perusahaan, cache 60 detik; mendukung `employeeId` internal maupun token `"user:<userId>"` untuk OS ber-izin `equipment.qc`), `equipment.approvers.{WIG|MKI}` (daftar approver final per perusahaan, maks 5/perusahaan, kuorum 1, mendukung internal & token `"user:<userId>"` untuk OS ber-izin `equipment.approve`), `equipment.topViewers` (maks 5 global, baca rekap/monitor), `equipment.settingsDelegates` (daftar PIC delegasi pengaturan alat, maks 10 karyawan internal aktif, per-tab scope `templates|units|products|assignments|atasan` + opsional `expiresOnWibDate`, tanpa cache agar pencabutan instan, dikelola eksklusif WIG002); limit `upload.equipmentEvidence.maxMb` (default 10 MB, clamp 0.5–50 MB via `/api/settings/uploads` oleh WIG001 + `hr.manage`, dipakai foto dokumentasi + QC).

Aturan: master + penugasan = WIG002 / PIC delegasi (hanya pelaksana yang ditugaskan yang melihat modul dan boleh checklist); QC = anggota pool per perusahaan (DONE + catatan/foto opsional, tanpa paraf/tanda tangan); Approver = daftar approver final per perusahaan (`DONE → APPROVED`, kuorum 1); foto wajib ditegakkan di server sebelum submit; menu QC/approval/pantau sesuai peran.

RBAC (lihat ADR-023): Master = WIG002 (`ga.manage`); karyawan internal mengakses lewat `/employee/*` (`employeeId` + `employee.self`), sedangkan akun Outsource mengakses lewat portal terisolasi `/outsource/*` (`outsource.portal` + permission modul `equipment.execute` / `equipment.qc` / `equipment.approve` / `equipment.overview` yang diatur WIG002 di `/ga/outsource-users`); antrean QC = `equipment.qcMembers.{WIG|MKI}`; approval final = `equipment.approvers.{WIG|MKI}`; rekap/monitor = WIG002, `equipment.topViewers`, atau OS ber-izin `equipment.overview`.

## 7. Stressmeter & Ruang Sharing Anonim (2026-11-23)

1. `Employee` 1 ── * `StressmeterCheckin` (`stressmeter_checkins`; unik `[employeeId, shiftDate]`; `rating` 1..5 nullable saat `skipped = true`). Digunakan untuk pencatatan rating harian pasca Clock In, pencegahan pop-up ganda per shift, perhitungan rasio partisipasi, dan deteksi dini karyawan berisiko kelelahan.
2. `StressmeterAnonymousShare` (`stressmeter_anonymous_shares`; berdiri sendiri **tanpa** `employeeId`, **tanpa** `userId`, **tanpa** `checkinId`). Menyimpan `submittedWibDate` (`YYYY-MM-DD`), `topic` (`StressmeterTopic`: `WORKLOAD|TEAM_LEADERSHIP|FACILITIES|PERSONAL|OTHER`), `message`, `senderName` (`VarChar(150)` nullable — `null` secara bawaan untuk pesan anonim; hanya terisi snapshot nama lengkap otoritatif dari `Employee` bila karyawan mencentang opt-in), `status` (`AnonymousShareStatus`: `NEW|READ|FOLLOWED_UP`), `hrNote`, `reviewedAt`, `reviewedByUserId`. Anonimitas pesan bawaan dijaga secara struktural; tampilan HR hanya memperlihatkan tanggal WIB dan mengurutkan berdasarkan `[submittedWibDate desc, id desc]` tanpa jam presisi.
3. Config: `AppSetting` key `stressmeter.enabled` (`"true"` / `"false"`, default aktif bila belum ada) untuk menjeda/mengaktifkan pop-up pasca Clock In oleh HR (`hr.manage`).

RBAC: tanpa permission baru. Karyawan internal memakai `employee.self` + `employeeId`; dashboard & pengaturan HR memakai `hr.manage`.

## 8. CAPA Internal (5 Model + 4 Enum, 2026-12-15; Status Runtime: DIKUNCI SEMENTARA `CAPA_INTERNAL_ENABLED = false`)

> **Catatan Deployment Aman (`2026-12-22`)**: Ke-5 tabel CAPA di bawah ini bersifat **100% aditif** (tidak menambah kolom fisik baru ke tabel `employees` maupun `meeting_tasks`). Selama `CAPA_INTERNAL_ENABLED === false` (`src/lib/constants/capaFeature.ts`), tidak ada jalur runtime (API, UI, notifikasi, cron) yang melakukan query ke tabel `capa_*`, sehingga branch `master` tetap aman di-deploy ke produksi sebelum `db:push` CAPA dijalankan. Sebelum mengubah flag menjadi `true`, wajib menjalankan `prisma migrate diff` + `npm run db:push` (lihat [specs/CAPA_INTERNAL_STATUS.md](./specs/CAPA_INTERNAL_STATUS.md)).

1. `CapaSequence` (`capa_sequences`): Counter tunggal global berbasis **`BIGINT`** (`scope` PK `CAPA_GLOBAL`, `lastValue BigInt`) tanpa reset tanggal/tahun, dikunci transaksional via `SELECT ... FOR UPDATE` + atomic `increment: 1`.
2. `CapaDocument` (`capa_documents`): Dokumen induk CAPA (`kind: CapaKind`, `companyCode`, `docDepartmentCode`, `docCategoryCode`, `sequenceNumber BigInt? @unique`, `capaCode? @unique` format `<COMPANY>/<DEPT>/<CAT>/<YYYYMMDD>/<SEQ5+>`, metadata form `formDocNumber`/`formRevision`/`formEffectiveDate`, `purpose`, `auditDate`/`auditDateWib`, `status: CapaDocumentStatus`, aktor `makerEmployeeId`/`auditorEmployeeId`/`auditeeEmployeeId`/`knownByEmployeeId?` ke `Employee.employeeId`, metadata rilis QA `releasedDateWib`/`dueDateWib`/`dueAt`, verifikasi akhir `finalVerifiedBy*`/`finalVerifiedAt`/`finalVerifyNote`/`finalSignaturePath`, rantai self-relation `CapaReissueChain` via `reissuedFromId? @unique` + `reissueCount`).
3. `CapaItem` (`capa_items`): Baris temuan per dokumen CAPA (`[capaId, itemNo]` unik): `finding`, `category: CapaFindingCategory`, `requirement`, isian matriks Auditee (`rootCauseAnalysis`, `correctiveAction`, `preventiveAction`, `picEmployeeId`, `dueDateWib`, `dueAt`), `status: CapaItemStatus`, serta relasi 1:1 ke `MeetingTask` melalui `meetingTaskId? @unique` (`CapaItemActiveTask`, `onDelete: SetNull`).
4. `CapaHistory` (`capa_histories`): Log audit alur CAPA per dokumen (`action`, `fromStatus`, `toStatus`, `actorEmployeeId`, `actorName`, `note`, `createdAt`).
5. `CapaReminderLog` (`capa_reminder_logs`): Idempotensi reminder cron 30 HK per `(capaId, employeeId, milestone)` (`H-7`, `H-3`, `H-1`, `H-0`, `OVERDUE-YYYY-MM-DD`).
6. Enum: `CapaKind` (`INTERNAL`, `EXTERNAL`), `CapaDocumentStatus` (`PENDING_QA_RELEASE`, `RETURNED_TO_MAKER`, `AWAITING_MATRIX`, `MATRIX_UNDER_REVIEW`, `MATRIX_REVISION`, `IN_PROGRESS`, `AWAITING_QA_FINAL`, `CLOSED`, `REISSUED`, `CANCELLED`), `CapaFindingCategory` (`OBSERVASI`, `MINOR`, `MAJOR`, `KRITIKAL`), `CapaItemStatus` (`PENDING_MATRIX`, `MATRIX_SUBMITTED`, `IN_PROGRESS`, `SUBMITTED`, `COMPLETED`, `CANCELLED`).
7. Config & Storage: `AppSetting` `capa.qaOfficers` (JSON array maks 20 `employeeId`) dan `capa.qualityHeads` (JSON array maks 10 `employeeId`, cache 60 detik); tanda tangan pengesahan akhir disimpan sebagai berkas PNG tervalidasi magic-byte di `storage/capa-signatures/<capaId>/quality-head-<uuid>.png` (maks 512 KB).

## 9. Surat Perintah Tugas / SPT & Lampiran Biaya Perjalanan Dinas (6 Model + 1 Enum, 2026-12-22)

> **Catatan Skema Aditif**: Keenam tabel SPT di bawah ini 100% aditif (tidak mengubah kolom fisik pada `employees` maupun `positions`; relasi balik di Prisma bersifat virtual).

1. `SptAllowanceTier` (`spt_allowance_tiers`): Master golongan tarif harian perjalanan dinas (`name` unik, `shortLabel`, `incentiveAmount`, `mealBreakfast`, `mealLunch`, `mealDinner`, `sortOrder`, `isActive`). Diisi otomatis (idempoten) oleh `ensureDefaultSptTiers()` pada pemakaian pertama (7 golongan default sesuai tabel tarif fisik WIG: Direksi, General Manager `275k/75k×3`, Deputy General Manager `200k/50k×3`, Manager, Assistant Manager, Supervisor `140k/40k×3`, Staff/Pelaksana).
2. `SptPositionTierMapping` (`spt_position_tier_mappings`): Pemetaan 1:1 `positionId` (`@unique`, FK ke `Position.id` `onDelete: Cascade`) → `tierId` (FK ke `SptAllowanceTier.id` `onDelete: Cascade`). Memisahkan struktur tarif SPT dari tabel `positions` (yang tidak memiliki kolom grade/level).
3. `SptSequence` (`spt_sequences`): Counter nomor surat tahunan per perusahaan (`[companyCode, year]` unik; `lastValue Int`), dikunci atomik via `INSERT IGNORE` + `SELECT ... FOR UPDATE` + `increment: 1` saat penerbitan SPT, dan nilai awalnya dapat dikonfigurasi oleh `WIG001` agar meneruskan nomor arsip kertas manual.
4. `SptDocument` (`spt_documents`): Dokumen induk SPT (`companyCode`: `"WIG"` | `"MKI"`, `sequenceNumber?`, `letterNumber? @unique` format `<SEQ2>/SPT/HR/<WIG|MKI>/<ROMAWI>/<TAHUN>`, `isManualNumber`, `status: SptStatus`, `issueCity`, `issueDateWib`, `consideringText`, `purpose`, `destination`, `startDateWib`, `endDateWib`, `purposeDisplayText?`, snapshot penanda tangan `signerEmployeeId?`/`signerNameFull`/`signerNameSignature`/`signerNip`/`signerPosition`, pengaturan kotak paraf `showParafBox`/`parafRolesJson`, opsi lampiran biaya `includeCostAttachment`/`attachmentTitle?`/`grandTotal`, metadata scan TTD basah `signedScanPath?`/`signedScanFileName?`/`signedScanMimeType?`/`signedScanUploadedAt?`, `issuedAt?`/`completedAt?`/`cancelledAt?`/`cancelReason?`/`notes?`, `createdByUserId`).
5. `SptAssignee` (`spt_assignees`): Daftar penerima tugas per dokumen (`[sptId, employeeId]` unik; `sortOrder`, snapshot `displayName`, `shortName`, `positionName`, `componentRoleLabel`, `tierId?`, `tierNameSnapshot?`, `subtotal`). Nilai snapshot tidak berubah saat master `Employee`/`Position` atau golongan tarif diubah di kemudian hari.
6. `SptDailyCost` (`spt_daily_costs`): Rincian biaya harian per penerima per tanggal WIB (`[sptId, assigneeId, costDateWib]` unik; `incentive`, `mealBreakfast`, `mealLunch`, `mealDinner`, `rowTotal` — seluruh `rowTotal`, `assignee.subtotal`, dan `document.grandTotal` dihitung ulang secara otoritatif di server).
7. Enum: `SptStatus` (`DRAFT`, `ISSUED`, `COMPLETED`, `CANCELLED`).
8. Config & Storage: `AppSetting` `spt.companySettings` (JSON konfigurasi per perusahaan `WIG` & `MKI`: nama perusahaan, alamat kop, telepon, kota default, kalimat `Menimbang`, default penanda tangan, dan default daftar jabatan Kotak Paraf); scan berkas TTD basah tersimpan privat di `storage/spt-scans/<sptId>/scan-<uuid>.<ext>` (PDF/JPG/PNG/WEBP, maks 10 MB, tervalidasi magic-byte via `@/lib/fileMagic`).

---

## 3. Migration & Synchronization Strategy

- **Development Mode**: Sinkronisasi skema langsung ke MariaDB menggunakan `prisma db push` (`npm run db:push` atau `npm run db:reset:dev`).
- **Catatan Operasional**: Tabel internal Prisma `_prisma_migrations` tidak dibuat saat menjalankan `db:push`. Jika lingkungan produksi ingin berpindah ke workflow migrasi terkelola (`prisma migrate deploy`), baseline migrasi awal harus diterapkan secara hati-hati agar tidak menimpa data yang sudah ada.
