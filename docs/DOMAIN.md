# Domain Model & Business Rules — WITS (Wijaya Integrated Talent System)

> **Purpose**: Business/domain knowledge.  
> **Source of Truth**: Business services logic, calculations, and domain workflows.  
> **Last Verified**: 2026-12-22

Dokumen ini memetakan konsep domain, terminologi bisnis, aturan operasional, dan relasi utama dalam ekosistem **WITS (Wijaya Integrated Talent System)**.


---

## 1. Core Domain Concepts

### A. Employee & Organizational Structure
- **Division (`divisions`)**: Unit bisnis atau divisi utama perusahaan (contoh: `HRGA & IT`).
- **Department (`departments`)**: Departemen spesifik yang bernaung di bawah divisi.
- **Position (`positions`)**: Jabatan struktural atau fungsional (contoh: `Manager`, `Staff`).
- **WorkShift (`work_shifts`) & WorkShiftDay (`work_shift_days`)**: Pola jadwal kerja karyawan. Menentukan jam masuk (`startTime`), jam pulang (`endTime`), hari libur (`isOff`), serta toleransi keterlambatan (`lateCheckIn`) dan pulang awal (`earlyCheckOut`).
- **Pola Operasional 24 Jam 3-Shift & Rotasi**: Operasional 24 jam non-stop di WIG dikelola melalui 3 shift kerja terstandarisasi berbasis format `07:00`:
  - **Shift 1 (Pagi)**: `07:00 – 15:00` WIB Senin–Jumat (8 jam), Sabtu `07:00 – 12:00` WIB (5 jam), Minggu Libur.
  - **Shift 2 (Siang)**: `15:00 – 23:00` WIB Senin–Jumat (8 jam), Sabtu `12:00 – 17:00` WIB (5 jam), Minggu Libur.
  - **Shift 3 (Malam / Lintas Hari)**: `23:00 – 07:00` WIB Senin–Jumat (8 jam, melintasi tengah malam ke H+1), Sabtu `17:00 – 22:00` WIB (5 jam, hari yang sama), Minggu Libur.
  - **Mode Rotasi 3-Shift Otomatis (Pilih Shift di Kamera Presensi)**: Khusus karyawan yang terdaftar pada setting `attendance.smartShiftEmployees` (dikelola `WIG001` di halaman terpisah `/dashboard/shifts/smart-rotation`, default `ID-26100110` & `ID-26070101`), rotasi harian yang berubah cepat tidak perlu diubah lewat tabel `shift_assignments`. Saat `CLOCK_IN` pada hari kerja, kamera `/employee/attendance` menampilkan 3 tombol manual `[Shift 1]`, `[Shift 2]`, `[Shift 3]` di mana hanya 1 tombol yang terbuka sesuai jendela jam server WIB (toleransi lapangan: `earlyCheckIn: 120`, `lateCheckIn: 0`, `earlyCheckOut: 0`, `lateCheckOut: 120`) dan dua tombol lain terkunci. Saat `CLOCK_OUT`, sistem otomatis mengikuti shift dari `clockIn` yang terbuka (termasuk memprioritaskan `CLOCK_OUT` Shift 3 malam H-1 pada pagi hari). Pada tab "Belum Hadir" HR untuk tanggal hari ini, peserta Rotasi 3-Shift baru dinilai Belum Hadir (Alpa) setelah jam mulai Shift 3 tiba (`23:00` Sen–Jum / `17:00` Sabtu). Karyawan di luar daftar ini tidak terpengaruh sama sekali.
  - **Shift Lintas Hari (Overnight / Cross-Day)**: Jika `endTime < startTime`, shift diidentifikasi sebagai lintas hari. Rekor presensi diatribusikan ke tanggal mulai shift (`shiftDate = H-1`). Record terbuka H-1 dapat ditutup kapan pun sampai jendela clock-in shift berikutnya dimulai; clock-out selalu diterima dan tidak membuat lembur otomatis. Setelah jendela shift berikutnya dimulai, request menjadi clock-in tanggal shift baru dan record lama diselesaikan via koreksi HR. Perhitungan toleransi dinormalisasi dengan offset +1440 menit (24 jam).
  - **Model Rotasi Karyawan**: Rotasi antar shift dicatat ber-tanggal pada `ShiftAssignment` (`employeeId`, `shiftId`, `effectiveFrom` inklusif, `effectiveTo` eksklusif/null). Kolom `shiftId` pada master `Employee` dipertahankan sebagai fallback bila tidak ada assignment mencakup tanggal. Semua penilaian (presensi, belum-hadir, koreksi, cuti) memakai shift yang berlaku pada tanggal kejadian, bukan shift saat ini. Semantik mutasi (2026-10-28): periode baru memotong baris lama yang mencakup awalnya (truncate) dan menyambung ulang sisa ekornya (split); baris yang dimulai di dalam periode dan < hari ini adalah riwayat yang tidak boleh dihapus (konflik), sedangkan baris ≥ hari ini konflik kecuali `replaceFuture`; pembatalan (≥ hari ini) membuka kembali baris sebelumnya dan menggabungkan penerus bershift sama yang bersambung (merge).
- **Employee (`employees`)**: Data induk karyawan yang memuat biodata, tipe ikatan kerja, kuota cuti tahunan, gaji pokok, serta relasi hierarki atasan-bawahan (`managerId` merujuk ke `employeeId` atasan).
- **EmploymentType**: Status kepegawaian: `PERMANENT`, `CONTRACT`, `PROBATION`, atau `INTERN`.
- **Status Kepegawaian & Riwayat**: Transisi status aktif/non-aktif dicatat ke `employee_status_histories` lengkap dengan tanggal efektif, alasan, dan identitas admin yang mengubah status.

### B. Presensi & Validasi 3-Faktor
- **AttendanceRecord (`attendance_records`)**: Catatan harian jam clock-in, jam clock-out, koordinat lokasi, dan tautan foto selfie pegawai. Unik per kombinasi `(employeeId, date)`.
- **Aturan Jaringan Wi-Fi Kantor**: Memvalidasi IP pengirim terhadap subnet lokal MikroTik RB4011 (`192.168.20.0/24`) dan IP gateway `192.168.20.1` serta IP publik statis Citranet (`202.152.141.27`).
- **Aturan Geofencing**: Menghitung jarak Haversine antara koordinat perangkat saat presensi dengan titik lokasi kantor di tabel `Location` (`radius` default 100 meter).
- **Bypass Location**: Atribut khusus pada pegawai (`bypass_location: true`) yang membebaskan validasi jaringan Wi-Fi dan geofencing (diperuntukkan bagi staf lapangan, kurir, atau level manajemen tertentu).
- **Presensi Hari Libur (`isOffDay = true`)**: Karyawan yang masuk pada hari libur shift diizinkan melakukan presensi masuk dan pulang asalkan tetap memenuhi validasi jaringan Wi-Fi kantor dan GPS (radius ≤ 100m). Karyawan wajib mencantumkan alasan kehadiran (`offDayReason` minimal 3 karakter). Aturan toleransi keterlambatan dan pembatasan jam pulang dilewati, dan status kehadiran tercatat `present`. Kehadiran hari libur tidak secara otomatis mencairkan upah lembur (lembur tetap memerlukan tiket persetujuan resmi `OvertimeRequest` sesuai PP 35/2021).
- **AttendanceCorrection (`attendance_corrections`)**: Permohonan perbaikan jam masuk/keluar oleh karyawan (`PENDING`, `APPROVED`, `REJECTED`); administrasi list/approval hanya oleh `WIG001` + `hr.manage`. Approval menghitung ulang `present/late`; tanggal dengan cuti/sakit pending/approved tidak dapat dikoreksi.

### C. General Affairs (GA) & Asset Management
- **AssetCategory (`asset_categories`)**: Kategori aset dengan prefix kode inventaris (misal: Laptop `LPT-`, Kendaraan `KND-`).
- **Asset (`assets`)**: Fisik aset perusahaan dengan pelacakan nomor seri, IMEI, vendor, tanggal pembelian, dan garansi.
- **AssetKondisi**: Status kondisi fisik: `BAIK`, `KURANG_BAIK`, `RUSAK`.
- **AssetStatus**: Siklus penggunaan aset: `AVAILABLE` (di brankas GA), `IN_USE` (dipegang karyawan/tim), `MAINTENANCE` (servis vendor), `RETIRED` (afkir), atau `COMPANY_OWNED`.
- **HolderType**: Tipe pemegang: `EMPLOYEE`, `FORMER_EMPLOYEE`, `TEAM`, `GA_POOL`, `COMPANY_OWNED`.
- **AssetHistory (`asset_histories`)**: Audit trail setiap mutasi aset (penyerahan, pengembalian, pergantian kondisi).
- **AssetBastDocument (`asset_bast_documents`)**: Dokumen digital Berita Acara Serah Terima (BAST) yang diunggah saat serah terima aset, disimpan ke disk lokal (`storage/bast-documents/` via `file_path`, batas default 5MB) dengan dukungan fallback baca ke biner `MediumBlob` historis (`file_data`).
- **AssetInspection & InspectionChecklistItem**: Audit checklist kondisi fisik aset oleh GA.
- **AssetTicket (`asset_tickets`)**: Tiket keluhan kerusakan atau permintaan perangkat baru dari karyawan ke tim GA (`TicketStatus`: `PENDING`, `IN_PROGRESS`, `APPROVED`, `REJECTED`, `RESOLVED`).
- **SimCard (`sim_cards`)**: Inventaris kartu SIM korporat yang dipinjamkan ke staf tertentu.

### D. Green Meeting
- **Pemilik Operasional**: General Affairs bertanggung jawab permanen atas konfigurasi, sesi, presensi per-orang, notulen, tindak lanjut, dan laporan. HR dan karyawan berperan sebagai pembaca/pemantau; Super Admin memiliki override sistem.
- **Peserta Rapat**: Partisipasi dikelola per `Department` melalui `GreenMeetingUnit` (soft-exclude: nonaktif hentikan baris baru, riwayat tetap). Baris presensi dibuat per karyawan aktif.
- **Status Presensi**: per-orang `HADIR` atau `ALPA` (semua baris baru dimulai sebagai `ALPA`); izin dicatat di level dept, bukan per orang. Keterwakilan dept: `HADIR` bila ≥1 anggotanya hadir, `IZIN` bila ada catatan izin, `ALPA` bila tidak ada keduanya.
- **Jenis Notulen**: `TUGAS` membutuhkan tindak lanjut dan Deadline 1 (writer baru khusus Tugas). `JUST_INFO` = pengumuman global Just Information ke semua karyawan tanpa deadline/status/tindak lanjut (dibuat GA, tampil khusus dengan badge). `INFORMASI` = arsip read-only peninggalan lama: tetap dibaca/difilter dengan badge, tidak bisa dibuat baru atau dikonversi menjadi Informasi.
- **Rute DARI**: Sumber pembahasan dapat berupa direksi/pimpinan, departemen, divisi, seorang karyawan, atau pihak kustom/eksternal.
- **Rute KEPADA**: Sasaran dapat berupa semua karyawan, satu atau beberapa departemen, satu atau beberapa divisi, atau beberapa karyawan lintas struktur organisasi. Scope bersifat eksklusif sesuai `targetType`: target karyawan hanya cocok ke `employeeId`, target departemen hanya ke `departmentId`, dan target divisi hanya ke `divisionId`; metadata organisasi target personal tidak boleh memperluas relevansi.
- **Multi-Deadline**: Deadline awal dan setiap perpanjangan disimpan kronologis. Perpanjangan membutuhkan alasan dan tidak boleh melebihi `maxDeadlineExtensions`.
- **Kalender Operasional**: Hari libur dapat ditentukan secara mingguan dan per tanggal khusus. Ruangan serta jam mulai dapat berubah per sesi.

### E. Payroll, BPJS, & Perpajakan (PPh 21)
- **PayrollComponent (`payroll_components`)**: Master komponen gaji berupa tunjangan (`ALLOWANCE`) atau potongan (`DEDUCTION`).
- **EmployeePayrollComponent**: Nilai spesifik komponen gaji per karyawan.
- **PayslipRecord (`payslip_records`)**: Rekap slip gaji bulanan per pegawai (`period`), terdiri dari gaji pokok, lembur, dan rincian item tunjangan/potongan (`payslip_items`).
- **Formula Lembur PP 35/2021 & Alur Persetujuan 3-Jalur (`overtime_requests`)**:
  - Hari kerja biasa: Jam pertama dikalikan 1.5x upah per jam, jam berikutnya 2x upah per jam.
  - Hari libur: Sistem 5 hari kerja (bawaan runtime) = jam 1–8 dikalikan 2x, jam ke-9 dikalikan 3x, jam ke-10+ dikalikan 4x; sistem 6 hari kerja = jam 1–7 dikalikan 2x, jam ke-8 dikalikan 3x, jam ke-9+ dikalikan 4x.
  - Upah per jam = `1 / 173 * Gaji Pokok`. Durasi pengajuan/perintah lembur maksimal 8 jam per hari (rollover lintas tengah malam didukung).
  - **Alur 1 (Default — Perintah Lembur oleh Atasan)**: Atasan langsung membuat perintah lembur untuk 1 atau banyak bawahan langsung aktif sekaligus (`source = "manager_assigned"`, `employees.manager_id === atasan`, non-self) via `/employee/monitoring/lembur` (`POST /api/employee/overtime-approvals`). Record langsung berstatus `approved` (`approvedHours = hours`, `overtimePay` otomatis dihitung), mengirim notifikasi bell & Web Push ke karyawan terkait, dan masuk antrean **HR Mengetahui** (`hrAcknowledgedAt = null`).
  - **Alur 2 (Pengajuan Mandiri Karyawan ber-Atasan)**: Bila karyawan mengajukan lembur sendiri tanpa perintah atasan (`POST /api/overtime`), server mengisi snapshot `assignedManagerId` dari atasan langsung aktif (`overtimeRoutingService.ts`). Hanya atasan langsung tersebut yang berwenang menyetujui/menolak (`PUT /api/employee/overtime-approvals`, anti self-approval, blokir `403` jika HR mencoba ACC/Tolak); setelah diputuskan, status masuk antrean **HR Mengetahui** (`hrAcknowledgedAt`).
  - **Alur 3 (Fallback tanpa Atasan Langsung)**: Bila `assignedManagerId = null`, pengajuan langsung ditangani HR (`PUT /api/overtime`) dan otomatis menandai `hrAcknowledgedAt = decidedAt`.
  - **Sinkronisasi Atasan & Payroll**: Perubahan `employees.manager_id` dan penonaktifan atasan menyelaraskan `assignedManagerId` pada lembur berstatus `pending` (`syncPendingOvertimeAssignedManager`, `reassignPendingOvertimesFromManager`). Payroll tetap menghitung semua lembur berstatus `approved` menggunakan kolom `overtimePay` yang sudah tersimpan.
- **Formula BPJS**:
  - BPJS Kesehatan: 4% ditanggung pemberi kerja, 1% ditanggung pekerja (dengan batas upah maksimal).
  - BPJS Ketenagakerjaan: JKK (0.24% - 1.74%), JKM (0.3%), JHT (3.7% pemberi kerja, 2% pekerja), JP (2% pemberi kerja, 1% pekerja dengan batas upah).
- **PPh 21 TER 2024**:
  - Status PTKP dikelompokkan ke Kategori TER:
    - Kategori A: TK/0 (54 jt), TK/1 (58.5 jt), K/0 (58.5 jt).
    - Kategori B: TK/2, TK/3, K/1, K/2.
    - Kategori C: K/3.
  - Pajak bulanan dihitung: `Penghasilan Bruto * Tarif Efektif Rata-rata (TER)`.

### F. Pelaporan Kunjungan Dinas (Field Visits)
- **VisitReport (`visit_reports`)**: Pelaporan kunjungan ke lokasi klien dengan jam clock-in/out, nama klien, alamat, tujuan, dan ringkasan hasil.
- **VisitPhoto (`visit_photos`)**: Bukti visual kunjungan. Dilengkapi verifikasi integritas:
  - `sha256Original`: Hash gambar mentah.
  - `distanceToTargetMeters`: Jarak deviasi posisi GPS perangkat terhadap koordinat tujuan klien.
  - `stampedPath`: File gambar yang telah dicetak stempel resmi anti-manipulasi via engine `sharp`.

### G. Layanan Mandiri Karyawan (Self-Service)
- **LeaveRequest (`leave_requests`) & LeaveBalanceLedger (`leave_balance_ledgers`)**: Pengajuan cuti (`annual`, `sick`, `personal`, `maternity`, `paternity`) dengan label Bahasa Indonesia terpusat di `src/lib/constants/leaveLabels.ts` (`paternity` → `"Cuti Ayah"`). **Alur Persetujuan Berjenjang (Manager-First + HR Mengetahui)**: saat pengajuan dibuat, server menetapkan snapshot `assignedManagerId` dari atasan langsung aktif (`employees.manager_id`, `isActive: true`, anti self-reference) via `src/lib/services/leaveRoutingService.ts`. Jika karyawan **memiliki atasan langsung aktif**, wewenang menyetujui, menolak, atau mengubah tanggal realisasi (*partial approval*) berada eksklusif di tangan atasan langsung di dalam hub Monitoring Tim (`/employee/monitoring/[id]` tab Cuti dan tab `/employee/monitoring/cuti`, via `PUT /api/employee/leave-approvals`, dilengkapi guard anti self-approval dan blokir `403` jika HR mencoba ACC/Tolak); HR (`WIG001`) berperan **melihat dan menandai diketahui** (`hrAcknowledgedAt` via tombol *Tandai Diketahui*) serta tetap memegang wewenang koreksi administratif hard delete (`DELETE /api/leave`). Jika karyawan **tidak memiliki atasan langsung**, pengajuan diarahkan **langsung ke HR (`WIG001`)** untuk diputuskan (dan otomatis menandai `hrAcknowledgedAt`). **Sinkronisasi Real-Time Atasan Langsung**: setiap perubahan `employees.manager_id` (melalui Edit Karyawan `/dashboard/employees`, Bulk Import, maupun penonaktifan/reassign atasan di `employeeStatusService`) langsung menyelaraskan `assignedManagerId` seluruh pengajuan berstatus `pending` dalam transaksi yang sama tanpa menyentuh riwayat `approved`/`rejected`. **Single Source of Truth (SSoT)** saldo cuti tahunan berada di `src/lib/services/leaveBalanceService.ts` (`getEmployeeLeaveBalance`, `getEmployeeLeaveSummary`, `getEmployeeLeaveBalancesMap`) yang dipakai lintas portal (Employee Leave, Persetujuan Cuti Tim, Profil, HR Leave, Edit Karyawan, Employee 360 / Monitoring Tim, Export, Cron). Hanya tipe `annual` yang memotong `employees.usedLeave`; cuti non-tahunan (`sick`, `personal`, `maternity`, `paternity`) tidak pernah mengurangi kuota tahunan dan ditampilkan terpisah pada ringkasan (`nonAnnualApprovedDays` / `nonAnnualBreakdown`). Setiap pengajuan menyimpan snapshot `workingDays` (hari kerja efektif sesuai shift/roster saat pengajuan/persetujuan) dan setiap mutasi saldo (`totalLeave` / `usedLeave`) dari pembuatan karyawan, pembaruan kuota, persetujuan/penolakan/edit/hapus cuti, bulk import, maupun cron `ANNUAL_RESET` dicatat secara transaksional ke `leave_balance_ledgers`. Endpoint edit karyawan umum (`PUT /api/employees`) tidak boleh menimpa `usedLeave` secara langsung agar data form basi tidak merusak saldo. Satu rentang pengajuan dibatasi maksimal 366 hari kalender inklusif. Untuk Tahunan, `/employee/leave` memakai kalender bulan/tahun dengan tanggal terpilih pertama sebagai patokan (jendela patokan s/d patokan+29 inklusif lintas bulan/tahun, tanggal sebelumnya terkunci, patokan minimal H+1; `anchorDate` diteruskan ke `POST /api/leave` dan divalidasi di server). Izin Sakit (`sick`) dan Izin Pribadi (`personal`) bebas dari patokan dan dapat diajukan mulai **hari ini (H+0)** tanpa batas jam pengajuan (hanya tolak tanggal lampau `< hari ini` serta ditolak `409 LEAVE_DATE_CONFLICT` jika karyawan sudah tercatat Clock-In/hadir pada tanggal tersebut; SSoT aturan di `allowsSameDayLeaveSubmission`). Batch `dates: string[]` divalidasi di server (`createLeaveRequestsBatch`: 1 tanggal = 1 `LeaveRequest` single-day dengan `workingDays: 1` dalam transaksi, 1 bukti lampiran disimpan sekali di disk untuk seluruh tanggal terpilih), dan jalur range `createLeaveRequest` menegakkan aturan batas tanggal serta anti-bentrok Clock-In yang sama. Melahirkan (Perempuan, ≥90 hari inklusif) dan Cuti Ayah (Laki-Laki, ≤3 hari inklusif) tetap memakai rentang tanggal dan batas durasinya juga divalidasi saat edit tanggal di `updateLeaveRequest`. Libur nasional/cuti bersama dari kalender global (logic kalenderbali.com, `data/holidays/`) menjadi blocker pengajuan `annual`/`sick`/`personal` — tanggal yang jatuh pada hari libur resmi ditolak server (`assertNoNationalHoliday`) dan di-disable di UX kalender cuti; `maternity`/`paternity` dikecualikan. Hari daerah Bali (Galungan, Kuningan, Saraswati, Siwa Ratri, …) bukan hari libur resmi dan tidak memblokir.
- **LetterRequest (`letter_requests`)**: Permohonan surat keterangan resmi: `SK_KERJA`, `KET_PENGHASILAN`, `KET_MASIH_BEKERJA`, `BPJS`.
- **TodoItem (`todo_items`)**: Catatan tugas personal karyawan.

### H. Inspeksi Alat (Equipment)
- **Mode penugasan**: `WIG002` (atau PIC delegasi scope `assignments`) menentukan siapa yang memperoleh modul Inspeksi Alat (per unit atau global `unitId` null); tanpa penugasan efektif = tanpa menu dan tanpa akses checklist. Karyawan internal aktif maupun akun Outsource (OS) aktif ber-izin `equipment.execute` yang ditugaskan boleh mengisi checklist unitnya kapan pun (akun OS tanpa `equipment.execute` ditolak `422` saat penugasan). Klik alat tidak pernah membuat checklist diam-diam: tanpa draf OPEN, user memilih eksplisit `Lihat riwayat unit` vs `Mulai checklist baru`.
- **Siklus satu arah tanpa reject**: `OPEN → SUBMITTED → DONE → APPROVED`. Item hanya dapat diubah saat `OPEN`; submit hanya dari `OPEN`; QC DONE hanya dari `SUBMITTED`; approval final hanya dari `DONE`. Tidak ada transisi mundur atau reject. Unit tidak dapat dinonaktifkan selama masih ada inspeksi `OPEN`/`SUBMITTED`. DONE lama (periode sebelum approval, Okt 2026) di-grandfather sebagai final tanpa approval.
- **Batalkan Berjalan**: Pemulai dapat `OPEN → CANCELLED` (tombol Batalkan + konfirmasi; hanya pemulai; audit `CANCEL_EQUIPMENT_INSPECTION`). Baris dipertahankan sebagai riwayat, disembunyikan dari antrean, rekap, dan "terakhir dicek". Foto di disk tidak dihapus.
- **Syarat submit**: Semua item aktif sudah dinilai (`isPass` terisi semua); bila ada item aktif bertanda `requirePhoto`, wajib ada minimal 1 foto dokumentasi.
- **Foto**: Satu tempat upload per inspeksi yang mewakili semua item — maksimal 5 foto pelaksana (hanya saat `OPEN`) + maksimal 5 foto QC opsional (hanya saat `SUBMITTED`). Foto harus JPEG valid dari kamera dengan batas ukuran dari setting.
- **QC pool**: Anggota QC per perusahaan (`equipment.qcMembers.{WIG|MKI}`, maks 20/perusahaan, cache 60 detik, mendukung karyawan internal aktif maupun akun OS aktif ber-izin `equipment.qc` dengan token `"user:<userId>"`) melihat semua antrean `SUBMITTED` perusahaannya (unit shared `WIG+MKI` dapat diproses QC salah satu perusahaan). Service mengembalikan terbaru-di-atas; UI antrean default mengurut terlama-menunggu-dulu (bisa dibalik). Penyelesaian cukup klik DONE + catatan opsional — tanpa paraf/tanda tangan — dan nama pemeriksa disimpan sebagai snapshot (`checkedByNameSnapshot`) agar riwayat stabil bila nama berubah.
- **Riwayat**: Tab `Riwayat Saya` (inspeksiku semua status, detail read-only + tombol `Lanjutkan mengerjakan` untuk draf OPEN) dan `Riwayat unit` (lintas pelaksana per unit, read-only, untuk yang ditugaskan/QC/approver/atasan).
- **Atasan read-only (topViewer)**: Maks 5 orang global (`equipment.topViewers`), ditetapkan dari karyawan internal aktif, ditambah akun OS aktif ber-izin `equipment.overview`; hanya boleh membaca master unit, rekap, dan bukti foto, tidak dapat mutasi apa pun.
- **Approval final (approver)**: Daftar atasan lapangan per perusahaan (`equipment.approvers.{WIG|MKI}`, maks 5/perusahaan; mendukung karyawan internal aktif maupun akun OS aktif ber-izin `equipment.approve` dengan token `"user:<userId>"`; kunci lama `equipment.approverId` tetap dibaca sebagai fallback). Kuorum 1: siapa pun di daftar perusahaan terkait dapat `DONE → APPROVED` (audit `APPROVE_EQUIPMENT_INSPECTION`, snapshot `approvedByNameSnapshot`). Tombol di detail pantau (`canApprove`) dan menu `Persetujuan Final Alat` (antrean DONE khusus approver, tanpa perlu assignment/QC/topViewer). Email rekap 6 kolom: NO | ALAT | STATUS | INSPEKTOR | VERIFIKATOR | APPROVAL (`Menunggu Verifikasi` / `Menunggu Approval` / `Selesai`; `OPEN` disembunyikan; roster bernomor dengan `(-)` bagi yang belum bertindak).
- **Pengelolaan Master & Delegasi PIC**: `WIG002` (`ga.manage`) mengelola penuh seluruh master maupun daftar akun OS (`/ga/outsource-users`) dan daftar PIC delegasi (`equipment.settingsDelegates`, maks 10 karyawan internal aktif, per-tab scope `templates|units|products|assignments|atasan`, anti self-add pada `qcMembers`/`approvers`/`topViewers`). PIC delegasi mengakses pengaturan terbatas sesuai scope di `/employee/equipment/settings`, tetapi pengelolaan daftar PIC delegasi itu sendiri tetap **eksklusif `WIG002`**.
- **Menu gating**: `getEmployeeEquipmentCapabilities` (karyawan internal) dan `/api/outsource/capabilities` (akun OS) menghasilkan `canExecute`, `canReview`, `canTopView`, `canApprove` untuk menggerbang menu pelaksana / antrean QC / rekap atasan / tombol approval pada portal masing-masing (`/employee/*` vs `/outsource/*`).

### I. Kebijakan Mutu & Kewajiban Baca Tiap Login
- Setiap kunjungan halaman login (`src/app/page.tsx`) menampilkan `QualityPolicyModal` (`src/components/QualityPolicyModal.tsx`) menutupi form password maupun tombol passkey: modal tidak dapat ditutup (`disableClose`, `closeOnBackdrop={false}`), checkbox persetujuan aktif hanya setelah konten di-scroll hingga bawah (`hasReadAll`), tombol "Lanjut ke Login" aktif hanya setelah checkbox dicentang.
- Status persetujuan hanya state React sesaat (`useState(false)`); sengaja tanpa `localStorage`/persistensi agar karyawan wajib membaca ulang setiap login — keputusan pemilik perusahaan.
- Isi: 3 poin Kebijakan Mutu PT Mahakarya Kosmetika Indonesia (Mutu, Kepatuhan, Inovasi Berkelanjutan) + 3 poin PT Wijaya Inovasi Gemilang (Worth Quality, Integrity Compliance, Growth Improvement).
- Intent pemilik (konsep disetujui 2026-10-11, implementasi menyusul — jangan asumsikan sudah berlaku): semua akun otomatis logout tiap 00:00 WIB agar frekuensi baca berlipat; mass logout saat penerapan diizinkan. Passkey mempermudah autentikasi tetapi tidak memangkas kewajiban baca.

### J. Status "Tidak Ada" pada Item Kebersihan (live 2026-10-12)
- Latar: template disamaratakan ke semua ruangan, padahal fasilitas tiap ruangan beda. Kasus Resepsionis 2026-10-12 (audit `hris_local`): 8 dari 18 item template tidak ada di ruangan → 55,6% permanen → paraf reviewer terkunci → topViewer bingung.
- Aturan: pekerja menandai item "Tidak Ada" per checklist harian via tombol (konfirmasi, dapat dibatalkan sebelum paraf). Status tri-state: Belum / Selesai / Tidak ada. Template tidak dipecah per ruangan.
- Hitungan: persen = selesai ÷ (aktif − tidakAda); paraf terbuka bila semua item sudah diputuskan (selesai ATAU tidakAda). Menyelesaikan item bertanda = 409.
- Visibilitas: tiap tanda mencatat siapa + jam (reuse `lastChangedBy*`), masuk audit log `UPDATE_CLEANING_ITEM`, tampil eksplisit di modal paraf, badge pantau (`N tidak ada`), matriks rekap, PDF (sel selesai = kode singkatan petugas + foot note daftar nama [ADR-014], simbol `TA` + legenda), dan email rekap harian — tidak disembunyikan dari 2 checker maupun topViewer.
- Lanjutan: `GET /api/ga/cleaning/unavailable-candidates` + kartu usulan di rekap GA — item yang diklaim ≥ minDays hari diusulkan ke WIG002 untuk dikunci permanen (tindak lanjut manual).
- Batasan: hanya kolom `is_unavailable` default-false; baris riwayat lama tetap valid tanpa migrasi.

### K. Verifikasi Task Meeting (dirombak 2026-10-27: kerja dibuka setelah meeting selesai)
- Jendela buat: task baru HANYA selama meeting berjalan (`SCHEDULED` + now di dalam `[startAt, endAt)`). Belum mulai, sudah lewat jam, `COMPLETED`, atau `CANCELLED` → 409.
- Jendela kerja: submit + verifikasi (`TERIMA`/`REVISI`) HANYA setelah meeting selesai (stored `COMPLETED`, atau jam sudah lewat menunggu flip cron ±15 menit). Meeting masih berjalan → 409.
- Jendela kelola pemberi: buat, ubah isi/deadline/tambah-hapus penerima, perpanjang, batalkan — HANYA selama meeting berjalan. Setelah meeting diselesaikan, struktur task dikunci; yang tetap berjalan hanya pengumpulan + verifikasi.
- Deadline wajib diisi tanpa default; tanpa deadline task tidak dapat dibuat.
- Task selesai = kunci permanen: bila seluruh penerima `SELESAI`/`DIBATALKAN`, perpanjang/ubah/batalkan ditolak 409.
- Peran: pemberi (assigner = verifikator) mutlak atas deadline & revisi; GA/WIG002 override. Penerima hanya mengerjakan + mengumpulkan.
- Status per penerima: `OPEN` (baru) → submit+lampiran wajib 1–5 file → `ON_PROGRESS` (menunggu verifikasi) → `TERIMA` = `SELESAI` / `REVISI` = balik `OPEN` + tenggat revisi (unlimited). Self-claim selesai DILARANG.
- Overdue: patokan SUBMIT, sticky per penerima. Tanpa submit sebelum tenggat awal → OVERDUE permanen (termasuk varian `OVERDUE (DONE)` bila akhirnya disetujui).
- Tiket: 2 deadline per penerima (awal + 1 perpanjangan; terkonsumsi saat idle lewat deadline); revisi gratis tiket.
- Pengajuan perpanjangan penerima DIHAPUS (keputusan pemilik 2026-10-26).
- Giver CRUD: ubah judul/rincian/deadline/tambah-hapus penerima (hapus hanya bila belum ada submit); tanpa hard delete.

### L. Task Operasional (submodul Tambah Task, di luar meeting)
- Pembuatan: semua karyawan aktif dapat membuat task Operasional dari `/employee/my-tasks/create`; pemberi tugas (verifikator) otomatis karyawan yang login (tanpa pilihan pemberi), penerima bebas dari seluruh karyawan AKTIF master HR (1–20 orang, tidak termasuk diri sendiri), deadline wajib tanggal + jam WIB.
- Gate persetujuan: penerima mulai `MENUNGGU_PERSETUJUAN` dan menerima push; `TERIMA` → `OPEN` (dapat mengumpulkan), `TOLAK` (alasan wajib ≥5) → `DITOLAK` final per penerima. Persetujuan bersifat per-penerima pada task multi-penerima.
- Kerja & verifikasi: sama seperti task meeting (submit 1–5 lampiran → `ON_PROGRESS`; pemberi/WIG002 `TERIMA`/`REVISI` unlimited; overdue sticky patokan submit; maks 2 sekuens deadline/2 tiket), tetapi tanpa jendela meeting — kelola pemberi berlaku selama task belum final, bukan selama meeting berjalan.
- Monitoring: Pantau Tugas menghitung task Operasional bersama task E-Meeting (dapat difilter per sumber); penerima berstatus `DITOLAK`/`DIBATALKAN` tidak dinilai, dan status `MENUNGGU_PERSETUJUAN` dinilai sebagai antre/overdue menurut deadline awal seperti task meeting.
- Kategori CAPA Eksternal tetap tampil sebagai penanda "Menyusul" di pemilih kategori dan belum memiliki penyimpanan maupun alur.

### M. CAPA Internal (Kop `MKI` / `WIG`, `sourceType: CAPA_INTERNAL`)
- **Kop Perusahaan & Kode Dokumen Wajib**: Kop perusahaan hanya terdiri atas **MKI** (*PT. Mahakarya Kosmetika Indonesia*, form `MKI/QA/R/011`) dan **WIG** (*PT. Wijaya Inovasi Gemilang*, form `WIG/QA/R/011`) sesuai pilihan pengaju saat membuat CAPA. Setiap dokumen yang diterbitkan QA memperoleh `sequenceNumber` dari counter tunggal global `CapaSequence` bertipe **`BIGINT`** (tanpa reset harian/bulanan/tahunan) dan kode `CAPA` berformat `<COMPANY>/<DEPT>/<CAT>/<YYYYMMDD>/<SEQ5+>` (`MKI/QA/R/YYYYMMDD/00001` atau `WIG/QA/R/YYYYMMDD/00001`; minimal 5 digit nol-kiri, tetap utuh melewati `99999`).
- **Siklus 4 Tahap & Pemisahan Tugas**:
  1. `PENDING_QA_RELEASE` (oleh Pengaju/Maker aktif dengan pilihan perusahaan wajib `MKI`/`WIG`; bisa kembali ke `RETURNED_TO_MAKER` jika dikembalikan QA atau langsung terbit jika Pengaju termasuk `capa.qaOfficers`).
  2. `AWAITING_MATRIX` (setelah QA menerbitkan nomor CAPA; memulai batas **30 Hari Kerja** = Senin s/d Sabtu dikecualikan Minggu serta Libur Nasional & Cuti Bersama Indonesia dari `holidayService.ts`).
  3. `MATRIX_UNDER_REVIEW` / `MATRIX_REVISION` → `IN_PROGRESS` (Auditee mengisi RCA, Corrective Action, Preventive Action, PIC `!== auditorEmployeeId`, dan batas waktu `<= doc.dueDateWib`; setelah disetujui Auditor, tiap temuan melahirkan 1 `MeetingTask` dengan status penerima langsung `OPEN` tanpa gate tolak, pengumpulan bukti wajib catatan ≥5 karakter dengan 0–5 lampiran opsional, dan verifikasi Auditor `TERIMA`/`REVISI`). Setelah seluruh temuan `COMPLETED`, status dokumen otomatis menjadi `AWAITING_QA_FINAL`.
  4. `CLOSED` (Kepala Bagian Quality dari `capa.qualityHeads` menandatangani secara digital, atau mengembalikan ke `IN_PROGRESS` per temuan untuk perbaikan ulang).
- **CAPA Ulang Overdue**: Jika melewati `dueDateWib` (> 30 HK), cron harian mengirim peringatan ke Auditee/Auditor/PIC & QA, dan `Tim QA/APJ` dapat mengklik *Terbitkan CAPA Ulang* untuk membuat dokumen turunan dengan nomor urut baru + tenggat 30 HK baru sambil membatalkan task terbuka pada dokumen lama (`REISSUED`).
- **Monitoring & Integrasi**: Item `CAPA_INTERNAL` otomatis masuk ke *Pantau Tugas* (`/employee/my-tasks/monitoring`) serta reminder harian 07:00 WIB (`/api/cron/meeting-task-reminder`) dan bell notifikasi karyawan (`/api/notifications/employee`).

### N. Surat Perintah Tugas (SPT) & Lampiran Biaya Perjalanan Dinas (`WIG001`-only)
- **Format Penomoran & Counter Tahunan**: Nomor surat resmi berformat `<SEQ2>/SPT/HR/<WIG|MKI>/<ROMAWI>/<TAHUN>` (contoh `22/SPT/HR/WIG/XII/2026`, `<SEQ2>` minimal 2 digit nol-kiri) menggunakan counter atomik `SptSequence` per kombinasi `(companyCode, year)` yang mereset otomatis setiap pergantian tahun. Nilai counter terakhir dapat diatur manual oleh `WIG001` agar meneruskan nomor arsip fisik; opsi nomor manual (`isManualNumber: true`) juga didukung dengan jaminan keunikan global `letterNumber`.
- **Golongan Tarif & Snapshot**: Karena master `positions` tidak memiliki kolom grade/level, pemetaan tarif memakai `SptAllowanceTier` (4 komponen: `incentive`, `mealBreakfast`, `mealLunch`, `mealDinner`) dan `SptPositionTierMapping` (`positionId` → `tierId`). Saat SPT disimpan, seluruh nama tampil, nama ringkas (`stripGelar`), jabatan, label komponen, golongan, dan nominal harian disalin sebagai snapshot ke `SptAssignee` & `SptDailyCost` agar arsip historis tidak berubah saat master data diperbarui.
- **Kalkulasi Biaya Otoritatif**: Server selalu menghitung ulang `rowTotal = incentive + mealBreakfast + mealLunch + mealDinner`, `assignee.subtotal = Σ rowTotal`, `columnTotals`, dan `document.grandTotal = Σ rowTotal` (mencegah ketidaksesuaian jumlah manual antar baris/kolom).
- **Siklus & Integritas Audit**: Status `DRAFT` (boleh diubah/dihapus permanen) → `ISSUED` (memperoleh nomor surat resmi, ruang cetak TTD manual/basah + Kotak Paraf) → `COMPLETED` (otomatis ketika scan TTD basah diunggah ke `storage/spt-scans/`) atau `CANCELLED` (wajib alasan ≥5 karakter). Dokumen selain `DRAFT` tidak pernah dihapus permanen (`409`).

---

## 2. Important Business Relationships & Cardinality

1. `Division` 1 ── * `Department` 1 ── * `Employee`
2. `Position` 1 ── * `Employee`
3. `Employee` (Manager) 1 ── * `Employee` (Subordinates) [Hierarki Self-Relation]
4. `Employee` 1 ── 0..1 `UserAccount` [Akun Login]
5. `Employee` 1 ── * `AttendanceRecord` (Unik per Tanggal)
6. `Employee` 1 ── * `LeaveRequest` / `OvertimeRequest` / `PayslipRecord`
7. `Employee` 1 ── * `Asset` [Aset yang sedang dipegang]
8. `AssetCategory` 1 ── * `Asset` 1 ── * `AssetHistory` 1 ── * `AssetBastDocument`
9. `VisitReport` 1 ── * `VisitPhoto`
10. `UserAccount` * ── * `Role` * ── * `Permission` [RBAC Many-to-Many]
11. `EquipmentTemplate` 1 ── * `EquipmentUnit` 1 ── * `EquipmentInspection` 1 ── * `EquipmentInspectionItem`
12. `CapaDocument` 1 ── * `CapaItem` 1 ── 0..1 `MeetingTask` (`sourceType: "CAPA_INTERNAL"`); `CapaDocument` 0..1 ── 0..1 `CapaDocument` (rantai `REISSUED`)
13. `SptAllowanceTier` 1 ── * `SptPositionTierMapping` 0..1 ── 1 `Position`; `SptDocument` 1 ── * `SptAssignee` 1 ── * `SptDailyCost` (`Employee` sebagai penanda tangan & penerima tugas)
