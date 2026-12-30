# End-to-End System Flows — WITS (Wijaya Integrated Talent System)

> **Purpose**: Alur sistem end-to-end utama (Data & Request Flows).  
> **Source of Truth**: Alur navigasi UI, route handler API, dan service bisnis terpadu.  
> **Last Verified**: 2026-12-30

Dokumen ini memetakan alur kerja utama (*end-to-end user & data flows*) yang melintasi berbagai lapisan arsitektur platform dari interaksi pengguna, transport API, logika bisnis, hingga persistensi database.

---

## 1. Flow: Autentikasi, Route Guard, & Sesi Pengguna

Alur otentikasi memastikan integritas akses ke masing-masing portal aplikasi:

```text
[ Browser / PWA ]                     [ Edge Runtime (src/proxy.ts) ]              [ API / Services ]
       │                                            │                                     │
       │─── 1. Navigasi ke rute portal ────────────>│                                     │
       │    (misal: /dashboard atau /employee)      │                                     │
       │                                            │── 2. Periksa cookie 'session' ─────>│
       │                                            │   - Verifikasi JWT via 'jose'       │
       │                                            │   - Cek role/permissions rute       │
       │<── 3. [Jika Belum Login] Redirect ke / ────│                                     │
       │                                            │                                     │
       │─── 4. POST /api/auth/login (Kredensial) ────────────────────────────────────────>│
       │                                                                                  │── 5. Cek username/email
       │                                                                                  │── 6. Timing-safe verify pass
       │                                                                                  │── 7. Buat JWT signed token
       │<── 8. Set-Cookie: session (httpOnly, secure) ────────────────────────────────────│
       │                                            │                                     │
       │─── 9. Akses ulang rute terproteksi ───────>│                                     │
       │                                            │── 10. Lolos validasi ──────────────>│ (Render Server Page)
```

1. **Pengecekan di Gerbang Pertama (Edge Proxy)**: Setiap request HTTP halaman diperiksa oleh `src/proxy.ts` di Edge Runtime sebelum komponen React diproses, memakai predikat akses, `getLandingPath()`, dan `resolveSafeRedirectPath()` tunggal dari `src/lib/permissions.ts` (termasuk `canAccessCleaningPortal()` yang mensyaratkan role `CLEANING_WORKER` + `cleaning.execute`). Jika token tidak valid, pengguna dialihkan ke `/?redirect=<pathname>`; bila login berhasil atau sesi sudah aktif, `?redirect=` hanya dihormati apabila lolos validasi anti open-redirect & RBAC portal terkait. Seluruh 5 layout portal (`dashboard`, `ga`, `employee`, `outsource`, `cleaning`) memakai `getLandingPath()` yang sama untuk redirect mismatch, dan helper pesan redirect (`authRedirectMessage.ts`) membungkus akses `sessionStorage` dalam `try/catch`.
2. **Otentikasi Kredensial & Passkey**: `POST /api/auth/login` memverifikasi kata sandi (tanpa pemotongan `<...>`/trim) secara timing-safe dengan rate limit `(ip, username)` yang direset saat login sukses. Login Passkey (`PasskeyLoginButton` & `PasskeyCard`) mendukung perangkat lintas-perangkat/QR/USB di browser WebAuthn modern tanpa mewajibkan platform authenticator lokal, menunda conditional autofill hingga pengguna menyetujui `QualityPolicyModal`, membatalkan conditional ceremony via `WebAuthnAbortService.cancelCeremony()` sebelum klik tombol manual, menerima opsi anti-enumerasi tanpa `allowCredentials`, mengekstrak challenge dari `clientDataJSON`, mengonsumsinya secara atomik (`deleteMany.count === 1`), dan menegakkan `userVerification: "required"` / `requireUserVerification: true`. Baik login password maupun Passkey menerbitkan cookie sesi tunggal berdurasi seragam **24 jam** (`Cache-Control: private, no-store`, tanpa opsi *Ingat Saya*).
3. **Penyimpanan Sesi Kriptografis & Guard Akun Tanpa Portal**: Token JWT yang memuat identitas pengguna, hak akses atomik, dan integer `sessionVersion` disimpan dalam cookie `httpOnly`. Semua pengecekan `GET /api/auth/me` memakai `cache: "no-store"` dan `NetworkOnly` Workbox. Bila sesi valid namun `getLandingPath()` menghasilkan `"/"` (akun belum memiliki akses portal aktif), halaman `/` segera memanggil `POST /api/auth/logout`, membersihkan CacheStorage via `clearAuthApiCaches()`, dan menampilkan pesan galat tanpa terjebak spinner/loop.
4. **Pencabutan Sesi Seketika, Urutan Push & Pembersihan Logout**: `POST /api/auth/logout` menaikkan `session_version` dan menghapus challenge passkey aktif di server sebelum menghapus cookie `session` sehingga token JWT lama tidak dapat diputar ulang. Di seluruh portal (`dashboard`, `ga`, `employee`, `outsource`, `cleaning`), klien menunggu `await unsubscribePush()` (mengirim `DELETE /api/push/subscribe` sebelum `sub.unsubscribe()`, dibatasi timeout 3 detik) terlebih dulu sebelum memanggil `POST /api/auth/logout`, lalu membersihkan draft (`employee` & `outsource`) serta `clearAuthApiCaches()` sebelum menyiarkan `notifyAuthChanged("logout")`. Pada `ChangePasswordCard`, server mencabut sesi/passkey/push secara atomik dan klien langsung menyiarkan `notifyAuthChanged("logout", { otherTabsOnly: true })` agar tab lain langsung logout tanpa menunggu hitung mundur 3 detik.

---

## 2. Flow: Presensi Harian 3-Faktor (Clock-In / Clock-Out)

Alur validasi kehadiran memastikan karyawan benar-benar berada di lingkungan fisik kantor.
Jam server WIB adalah satu-satunya acuan bisnis; jam HP hanya untuk tampilan.

```text
[ Karyawan (PWA) ]                           [ API: /api/attendance ]                    [ attendanceService.ts ]
        │                                                │                                            │
        │── 0. GET /api/attendance/network ─────────────>│── hitung konteks server ─────────────────>│
        │<── serverWibNow/shiftDate/activeMode ──────────│<── shiftDate + mode + jadwal ─────────────│
        │── 1. Ambil koordinat GPS perangkat             │                                            │
        │── 2. Ambil foto selfie kamera (downsampled)    │                                            │
        │── 3. Kirim action+shiftDate yang diharapkan ──>│                                            │
        │                                                │── 4. Ekstrak IP klien pengirim             │
        │                                                │── 5. Delegasikan validasi ────────────────>│
        │                                                │                                            │── 6. Cek employee.bypassLocation
        │                                                │                                            │── 7. Verifikasi IP (Wi-Fi/Citranet)
        │                                                │                                            │── 8. Hitung deviasi jarak GPS
        │                                                │                                            │── 9. Hitung ulang target dari jam server
        │                                                │                                            │── 10. Transaksi atomik + lock per karyawan
        │<── 11a. Sukses: record + konteks server ───────│<── Hasil catatan presensi ─────────────────│
        │<── 11b. Konflik 409: refresh konteks ──────────│<── action/tanggal sudah berubah ──────────│
```

1. **Konteks Server Dulu**: Sebelum tombol aktif, PWA mengambil `GET /api/attendance/network` (`cache: no-store`, NetworkOnly di service worker) berisi `serverWibNow`, `serverWibDate`, `shiftDate`, `activeMode`, `isOvernight`, dan jadwal. Saat offline/gagal sinkron, tombol dinonaktifkan dan hanya jam server terakhir yang ditampilkan jujur (tidak memakai jam HP diam-diam).
2. **Pengambilan Bukti Instan di Klien**: Saat karyawan membuka halaman presensi, aplikasi PWA langsung menyalakan kamera (kamera depan atau belakang) dan menginisialisasi verifikasi Wi-Fi serta GPS di latar belakang dalam satu layar (*single-screen HUD*). Karyawan dapat langsung menjepret foto kehadiran (selfie atau foto lokasi meja kerja), yang dikompresi ringan di peramban ke dimensi maksimal 480px untuk menghemat bandwidth. Double-tap dikunci via `ref` agar maksimal satu POST.
3. **Validasi Jaringan (Faktor 1)**: Kecuali karyawan memiliki bendera `bypass_location: true`, IP publik pengirim dicocokkan dengan IP statis ISP Citranet (`202.152.141.27`) atau subnet lokal router kantor WIG (`192.168.20.0/24`).
4. **Validasi Geofence (Faktor 2)**: Koordinat GPS pengguna dihitung deviasinya terhadap koordinat titik kantor menggunakan rumus Haversine. Jarak harus berada di dalam batas toleransi radius lokasi kantor (default 100 meter).
5. **Mutasi Atomik Anti-Ganda**: Server mengunci baris karyawan (`SELECT ... FOR UPDATE`), baru me-resolve roster ber-tanggal H-1/hari ini di dalam transaksi yang sama, membaca tepat kunci attendance H-1 dan hari ini, menghitung ulang target dari jam server, lalu create/update kondisional. Mutasi roster memakai lock karyawan yang sama, sehingga presensi menunggu commit roster konkuren dan tidak memakai shift basi. Request basi/ganda mendapat `409` ("sudah tercatat"), bukan `500`. Kunci tanggal `date` tetap UTC-midnight agar cocok dengan data historis.
6. **Evaluasi Shift & Presensi Hari Libur**: Waktu server dicocokkan dengan jadwal kerja aktif karyawan (`WorkShiftDay`). Jika hari ini adalah jadwal libur (`isOff = true`):
   - Karyawan wajib menyertakan alasan penugasan/dinas (`offDayReason` minimal 3 karakter, ditegakkan di schema Zod).
   - Validasi toleransi jam masuk (`earlyCheckIn`) dan jam pulang (`earlyCheckOut`, `lateCheckOut`) dilewati.
   - Status kehadiran otomatis diset `present` (tanpa vonis terlambat).
   - Catatan disimpan dengan flag `is_off_day = true` untuk verifikasi audit HR.
   Pada hari kerja reguler, sistem mengevaluasi apakah jam clock-in memenuhi toleransi keterlambatan (`lateCheckIn`). Clock-out **selalu diterima** setelah record terbuka yang tepat ditemukan — tidak ada penolakan terlalu awal/terlambat dan tidak ada pembuatan lembur otomatis (lembur lewat pengajuan terpisah). Entri disimpan secara permanen pada tabel `attendance_records`.
7. **Resolusi Presensi Shift Lintas Hari (Overnight / Cross-Day)**:
   - Pada shift malam (`23:00 – 07:00`), karyawan melakukan Clock-In pada malam hari tanggal $D$ dan Clock-Out pada pagi hari $D+1$.
   - Record terbuka H-1 dapat ditutup kapan pun **sampai jendela clock-in shift berikutnya dimulai** (`startTime - earlyCheckIn`); tidak ada batas 14:00.
   - Setelah jendela shift berikutnya dimulai, tombol dianggap Clock-In shift baru dan record H-1 tetap terbuka untuk koreksi HR. Sistem tidak pernah mencari/menutup H-2 atau record historis.
   - Waktu jam kepulangan dinormalisasi dengan offset $+1440$ menit (misal: 07:00 WIB dinormalisasi menjadi menit ke-$1860$) sehingga toleransi dievaluasi secara akurat tanpa kesalahan perhitungan selisih negatif.
8. **Koreksi Presensi**: Karyawan mengajukan koreksi tanggal lampau dengan timestamp eksplisit `+07:00` dan opsi clock-out H+1; jam masuk H+1 diterima otomatis bila jadwal tanggal target adalah shift lintas hari yang aktif dan jam masih dalam jendela (`00:00` s/d `endTime + lateCheckOut`). Maksimal satu PENDING per karyawan+tanggal; tanggal yang sudah ada cuti/sakit disetujui atau menunggu persetujuan ditolak dengan pesan jelas (`409 LEAVE_CONFLICT`). Approval atomik **hanya oleh `WIG001` + `hr.manage`**; staf HR lapangan tetap employee biasa. Row lama dengan `assigned_manager_id = NULL` tetap kompatibel. Saat APPROVED, sistem menulis jam usulan sekaligus menghitung ulang status `present/late` dari jam masuk usulan + jadwal/toleransi shift aktif (aturan batas identik dengan clock-in normal); koreksi jam-pulang saja dan record off-day/cuti tidak mengubah status.
9. **Foto Lazy-Load HR**: Daftar `GET /api/attendance` tidak lagi membawa base64 foto massal (hanya flag `hasClockInPhoto/hasClockOutPhoto`); HR memuat satu foto via `GET /api/attendance/photos/[id]?phase=clockIn|clockOut`.

---

## 3. Flow: Penggajian Bulanan (Payroll Calculation & Issuance)

Alur pemrosesan penggajian mengintegrasikan kehadiran, lembur, pemotongan iuran, dan pajak:

```text
[ HR Admin / Cron ]                          [ API: /api/payslips ]                      [ Service Layer ]
       │                                                │                                       │
       │── 1. Pemicu: Generate payroll bulan X ────────>│                                       │
       │                                                │── 2. Ambil master pegawai aktif ─────>│
       │                                                │                                       │── 3. Hitung lembur (overtimeCalcService)
       │                                                │                                       │      - Filter request lembur APPROVED
       │                                                │                                       │      - Rumus PP 35/2021 (1/173 gaji)
       │                                                │                                       │── 4. Hitung iuran (bpjsService)
       │                                                │                                       │      - BPJS Kesehatan & Ketenagakerjaan
       │                                                │                                       │── 5. Hitung pajak (pph21Service)
       │                                                │                                       │      - Formula TER 2024 (Kat A/B/C)
       │                                                │                                       │── 6. Hitung THP (Take Home Pay)
       │                                                │                                       │── 7. Generate PDF slip gaji digital
       │                                                │                                       │── 8. Persistensi ke database
       │<── 9. Response: Rekapitulasi penggajian selesai─│<── Status batch selesai ──────────────│
```

1. **Pengumpulan Komponen Gaji, Rentang Periode, & Potongan Kehadiran**: Mengambil gaji pokok (`Employee.basicSalary`) dan komponen tunjangan/potongan tetap per karyawan (`EmployeePayrollComponent` yang kini dikelola terpusat di `/dashboard/master-payroll` Tab *Gaji Karyawan*), rentang `Periode Penggajian` (`periodStart..periodEnd`, default cut-off tanggal 29 bulan sebelumnya s.d. 28 bulan periode), serta ringkasan kehadiran batch (`payrollAttendanceService.ts`) untuk menghitung `Jumlah Hari Kerja` efektif (`scheduledWorkDays - absentDays`) dan `Potongan Kehadiran` otomatis sesuai aturan `AppSetting` `payroll.attendance_penalty` (`fixed` IDR/hari, `prorata` Gapok÷HK, atau `disabled`/manual + override per karyawan; mengecualikan libur shift, libur nasional, cuti disetujui terpilih, dan tanggal mendatang, serta anti-double-count dengan komponen tetap).
2. **Kalkulasi Lembur Otomatis & Alur 3-Jalur Lembur (`overtime_requests`)**: Mengumpulkan seluruh data lembur berstatus `approved` pada rentang periode terkait (baik perintah lembur atasan `manager_assigned`, pengajuan mandiri yang disetujui atasan, maupun fallback persetujuan HR) dan menjumlahkan kolom `overtimePay` (rumus PP 35/2021) ke `PayslipRecord.overtime`. Alur lembur mengikuti 3 jalur: (a) Default Perintah Atasan (`POST /api/employee/overtime-approvals`, batch bawahan langsung -> langsung `approved` + notifikasi ke karyawan -> HR Mengetahui `PUT /api/overtime` `action: "acknowledge"`), (b) Mandiri ber-Atasan (`POST /api/overtime` `pending` -> Atasan ACC/Tolak -> HR Mengetahui), dan (c) Fallback tanpa Atasan (`assignedManagerId = null` -> HR ACC/Tolak dengan auto-ack).
3. **Kalkulasi Iuran BPJS & PPh 21 TER**: Pada jalur UI/Bulk (`/api/payslips`, `/api/payslips/bulk`), potongan BPJS dan PPh 21 mengikuti komponen yang dikonfigurasi pada karyawan/form (HR dapat mensimulasikannya lewat Kalkulator BPJS & PPh 21). Pada jalur Cron otomatis (`/api/cron/generate-payroll`), sistem memanggil `bpjsService` dan `pph21Service` (TER 2024) lalu menyisipkan hasilnya sebagai item `DEDUCTION`.
4. **Penerbitan & Cetak PDF Resmi PT WIG**: Menyimpan snapshot slip (`payslip_records` + `payslip_items`) dengan `netSalary` dihitung ulang secara otoritatif di server. Berkas PDF slip gaji dibuat *on-the-fly* di browser via `src/lib/exportPayslipPdf.ts` (format resmi 2 kolom PT WIG dengan logo `logo_wig.png`, NIP tanpa prefiks `ID-`, `POTONGAN LAIN`, dan kotak kerahasiaan merah) baik dari HR `/dashboard/payroll` (tunggal/kolektif) maupun portal karyawan `/employee/payslip`.

---

## 4. Flow: Kunjungan Lapangan & Watermarking Anti-Fraud (Field Visits)

Alur pelaporan aktivitas dinas luar kantor dengan jaminan keaslian data:

```text
[ Staf Lapangan ]                            [ API: /api/visits ]                        [ visitService & Sharp ]
       │                                                │                                           │
       │── 1. Input nama klien & koordinat tujuan       │                                           │
       │── 2. Ambil foto di lokasi klien                │                                           │
       │── 3. Kirim pelaporan kunjungan (Clock-In) ────>│                                           │
       │                                                │── 4. Delegasikan pemrosesan foto ────────>│
       │                                                │                                           │── 5. Hitung SHA-256 berkas asli
       │                                                │                                           │── 6. Hitung deviasi jarak ke klien
       │                                                │                                           │── 7. Engine Sharp: Cetak watermark
       │                                                │                                           │      (Waktu, GPS, & Status Deviasi)
       │                                                │                                           │── 8. Simpan foto ke disk & persistensi DB
       │<── 9. Response: Kunjungan tercatat aktif ──────│<── Data visit record tersimpan ───────────│
       │                                                │                                           │
       │── 10. Selesai: Input hasil pertemuan (Clock-Out)──────────────────────────────────────────>│ (Tutup siklus kunjungan)
```

1. **Pencatatan Awal di Lokasi**: Karyawan tiba di lokasi klien, membuka formulir kunjungan, mengambil foto langsung dari kamera perangkat, dan melakukan submit.
2. **Audit Integritas Citra**: Server menghitung nilai hash `sha256Original` dari berkas biner foto asli untuk menjamin berkas belum dimanipulasi.
3. **Verifikasi Koordinat Target**: Menghitung deviasi jarak antara lokasi fisik GPS perangkat saat pengunggahan dengan koordinat target alamat klien.
4. **Pencetakan Watermark Forensik**: Modul `sharp` menempelkan stempel permanen berupa teks waktu server resmi, koordinat latitude/longitude, dan jarak deviasi langsung ke atas gambar foto sebelum disimpan ke folder `/storage/visit-photos/`.
5. **Penutupan Kunjungan**: Setelah pertemuan selesai, karyawan melakukan clock-out dengan mencatat rangkuman hasil pembicaraan dinas.

---

## 5. Flow: Green Meeting Harian

```text
[ GA / SUPER_ADMIN ]          [ API /api/green-meeting/* ]       [ greenMeetingService ]
          │                                 │                              │
          │── Pilih tanggal / buka sesi ───>│── requireAuth ──────────────>│
          │                                 │                              │── Cek kalender libur
          │                                 │                              │── Ambil/buat sesi harian
          │                                 │                              │── Buat presensi unit aktif = ALPA
          │<── Sesi + presensi + notulen ───│<─────────────────────────────│
          │                                 │                              │
          │── Catat DARI → KEPADA ─────────>│── Validasi payload ─────────>│
          │                                 │                              │── Simpan informasi/tugas
          │                                 │                              │── Simpan target polymorphic
          │                                 │                              │── Buat Deadline 1 jika tugas
          │                                 │                              │
          │── Hadir/Izin/Alpa atau bulk ───>│─────────────────────────────>│
          │── Perpanjang deadline + alasan >│─────────────────────────────>│
          │<── Data mutakhir ───────────────│<─────────────────────────────│

[ HR / Karyawan ] ── GET read-only ────────> sesi, notulen, tugas relevan, presensi, rekap
```

1. **Pemilihan Tanggal & Sesi**: GA membuat sesi via `POST sessions` (idempoten, tangkap P2002); `GET sessions` read-only 404 bila belum ada. HR/employee read-only tanpa auto-create.
2. **Hari Libur**: Hari yang terdapat dalam daftar mingguan `offDaysWeekly` atau `GreenMeetingHoliday` ditandai sebagai off-day. Konfigurasi kalender dikelola GA.
3. **Inisialisasi Presensi**: Hanya karyawan aktif dari `GreenMeetingUnit` aktif yang dibuatkan baris (1 baris = 1 karyawan). Setiap baris dimulai sebagai `ALPA`; GA mengubah per orang menjadi `HADIR`/`ALPA` via editor/bulk/quick, izin dicatat per dept via `excuses` dengan alasan wajib. Baris legacy arsip tidak dihapus.
4. **Sinkronisasi Partisipasi**: Menonaktifkan unit = soft-exclude (hentikan baris baru, riwayat tetap); tidak ada backfill/delete destruktif.
5. **Notulen DARI → KEPADA**: Writer baru khusus `TUGAS`. Sumber dapat berupa direksi/pimpinan, departemen, divisi, karyawan, atau pihak lainnya. Sasaran dapat berupa seluruh perusahaan atau kombinasi multi-departemen, multi-divisi, dan multi-karyawan. Arsip `INFORMASI` read-only tetap terbaca sesuai scope. Pencarian orang membaca master `Employee` berdasarkan nama/ID beserta jabatan dan struktur organisasi.
6. **Tugas & Multi-Deadline**: Catatan baru khusus `TUGAS` wajib memiliki Deadline 1. Setiap perpanjangan membuat `GreenMeetingDeadlineHistory` baru dengan nomor urut dan alasan; kuota mengikuti `maxDeadlineExtensions`.
7. **Koreksi Terlacak**: Edit notulensi `TUGAS` oleh GA mewajibkan alasan dan berjalan atomik: snapshot lama disimpan ke `GreenMeetingNoteRevision`, target diganti, note diperbarui, lalu audit log dibuat. Konversi menjadi Informasi ditolak; arsip `INFORMASI` hanya bisa direvisi isinya tanpa ganti jenis. Tugas yang sudah berjalan/selesai/dibatalkan atau pernah diperpanjang tidak dapat dikonversi menjadi informasi; deadline awal tidak dapat diganti setelah ada perpanjangan.
8. **Akses & Smart Filter**: Mutasi memerlukan `ga.manage`, role `GA_ADMIN`, atau override `SUPER_ADMIN`. HR pemantau boleh baca penuh (sessions/revisions/employees/recap); karyawan read-only scope sendiri (`GET sessions` filter attendances/notes ke dept/employee sendiri; `GET notes` tanpa filter dipaksa scope sendiri). Daftar tugas relevan tetap mencakup seluruh waktu.
9. **Navigasi GA**: Modul GA terdiri dari rute presensi, notulensi, tindak lanjut, pengaturan, dan rekap di bawah sub-dropdown Green Meeting. Root `/ga/green-meeting` mengarah ke presensi.

---

## 6. Flow: Penyerahan & BAST Aset General Affairs

Alur serah terima aset korporat dari GA ke karyawan beserta unggah dokumen BAST:

```text
[ Admin GA ]                       [ API: /api/assets/assign & /bast ]          [ Service / DB & Storage ]
       │                                          │                                        │
       │── 1. Pilih aset (AVAILABLE) & penerima   │                                        │
       │── 2. POST /api/assets/assign (JSON) ────>│── validasi assignSchema ──────────────>│── Tx: status IN_USE + AssetHistory
       │<── 3. Response: historyId mutasi ────────│<───────────────────────────────────────│
       │                                          │                                        │
       │── 4. POST /api/assets/bast (multipart) ─>│── validasi magic-byte & maxMb ────────>│── Simpan ke storage/bast-documents/
       │      (file PDF/JPG/PNG/WEBP + historyId) │                                        │── Catat AssetBastDocument (file_path)
       │<── 5. Response: BAST tersimpan ──────────│<───────────────────────────────────────│
```

1. **Pemilihan Aset & Serah Terima**: Tim GA memilih aset yang berada di pool inventaris (`AVAILABLE`), lalu `POST /api/assets/assign` memvalidasi payload JSON (`assignSchema`) dan memperbarui status aset menjadi `IN_USE` (`holderType: EMPLOYEE`, dll.) sekaligus mencatat `AssetHistory` secara atomik dalam transaksi.
2. **Pengunggahan Dokumen BAST Terpisah**: Berkas pindaian Berita Acara Serah Terima (BAST) bertanda tangan diunggah ke `POST /api/assets/bast` (`multipart/form-data` berisi `file` dan `historyId`).
3. **Validasi & Persistensi Disk**: Server memvalidasi format file (PDF/JPG/PNG/WEBP) via `assertAllowedFile()` dan batas ukuran dinamis `upload.bast.maxMb` (default 5MB), lalu menyimpan file ke direktori disk lokal `storage/bast-documents/` dan mencatat `file_path` di `asset_bast_documents` (unduhan `GET /api/assets/bast/[id]` tetap mendukung fallback baca kolom `file_data` `MediumBlob` untuk arsip lama).
4. **Visibilitas Mandiri**: Aset yang diserahkan langsung muncul di daftar inventaris mandiri karyawan terkait pada `/employee/assets`.

---

## 7. Flow: Inspeksi Harian, Penugasan, dan Persetujuan Bulanan

```text
[ WIG002 + ga.manage ]             [ API /api/ga/cleaning/* ]          [ cleaningService ]
          │                                      │                              │
          │── Buat akun outsource ──────────────>│── validasi + hash password ─>│── UserAccount tanpa employee/role
          │── Jadwalkan penugasan ruangan ─────>│─────────────────────────────>│── Assignment interval WIB + sync role
          │<── Jadwal terbuka/aktif ────────────│<─────────────────────────────│

[ Petugas CLEANING_WORKER ]        [ API /api/cleaning/* ]             [ Checklist snapshot ]
          │── Buka ruangan hari ini ───────────>│── cek assignment efektif ───>│
          │── Ubah item checklist ─────────────>│─────────────────────────────>│── satu record/ruangan/tanggal WIB

[ GA ] ── tetapkan INSPECTED_BY + KNOWN_BY ──> persetujuan bulanan
[ Employee reviewer ] ── tanda tangan ───────> signature berversi; reopen wajib alasan dan audit
```

1. **Akun Outsource**: WIG002 membuat akun tanpa relasi employee melalui `/api/ga/cleaning/outsource-users`. Password wajib 8–128 karakter dan role petugas belum diberikan saat akun dibuat.
2. **Penugasan Berinterval**: Assignment dapat berlaku hari ini atau dijadwalkan mulai tanggal WIB berikutnya. Assignment yang belum berakhir menyinkronkan role `CLEANING_WORKER`, tetapi daftar ruangan petugas hanya membaca assignment yang sudah efektif. Jadwal yang belum mulai dapat dibatalkan; assignment berjalan diakhiri dengan alasan.
3. **Checklist Harian**: Saat petugas membuka ruangan yang ditugaskan, sistem membuat maksimal satu snapshot checklist per ruangan/tanggal WIB. Perubahan template berikutnya tidak mengubah snapshot yang sudah dibuat.
4. **Persetujuan Bulanan**: GA menetapkan dua reviewer employee. Masing-masing reviewer hanya dapat menandatangani role yang ditugaskan; reopen membuat versi baru, menyimpan alasan, dan mempertahankan histori tanda tangan.

---

## 8. Flow: Inspeksi Alat (Checklist → Submit → QC DONE → Approval → Pantau Atasan)

```text
[ Pelaksana (Internal / OS) ]        [ API /api/employee/equipment/* ]        [ equipmentService.ts ]
           │                                       │                                   │
           │── Mulai inspeksi unit aktif ─────────>│── requireEquipmentPortalAuth ────>│── assertAssignee → snapshot item (OPEN)
           │── Nilai tiap item (isPass) ──────────>│── tolak bila bukan OPEN (409) ───>│── updateEquipmentInspectionItem
           │── Upload foto (maks 5, ≥1 wajib) ────>│── JPEG kamera + batas ukuran ────>│── saveEquipmentEvidence (OPEN saja)
           │── Submit ───────────────────────────>│── semua item dinilai + foto OK ──>│── OPEN → SUBMITTED + audit log

[ Anggota QC ({WIG|MKI}) ] ── antrean ───>│── requireQcMember ────────────────>│── getPendingEquipmentApprovals (terbaru di atas)
           │── DONE + catatan opsional ──────────>│── hanya dari SUBMITTED (409) ───>│── SUBMITTED → DONE + snapshot nama QC + audit log

[ Approver ({WIG|MKI}) ] ── DONE ────────>│── requireApprover (kuorum 1) ────>│── DONE → APPROVED + snapshot nama + audit log

[ WIG002 / topViewer / OS ] ── rekap ────>│── /api/ga/equipment/recap &       │
                                           │   /api/employee/equipment/overview─>│── getEquipmentRecap (open/submitted/done/approved)
```

1. **Mulai checklist (wajib penugasan)**: Karyawan internal aktif atau akun OS aktif ber-izin `equipment.execute` yang ditugaskan pada unit tersebut (atau global `unitId` null) memilih perusahaan & produk lalu memulai inspeksi unit aktif; sistem membuat snapshot item dari template aktif saat itu (perubahan template berikutnya tidak mengubah inspeksi berjalan). Tanpa penugasan efektif pada hari WIB ini = 403. Unit nonaktif, template nonaktif, atau template tanpa item aktif ditolak.
2. **Penilaian + foto**: Pelaksana menilai tiap item (`isPass` + catatan opsional) dan mengunggah foto dokumentasi ke satu tempat per inspeksi (mewakili semua item, maks 5). Perubahan item/foto ditolak setelah inspeksi dikirim.
3. **Submit**: Lolos bila semua item aktif sudah dinilai dan (bila ada item `requirePhoto`) minimal 1 foto ada. Status menjadi `SUBMITTED`; tidak ada jalan kembali ke `OPEN`. Pemulai dapat membatalkan yang masih `OPEN` (`CANCELLED`, via konfirmasi).
4. **Antrean QC pool per perusahaan**: Anggota QC (`equipment.qcMembers.{WIG|MKI}`, internal aktif maupun OS `equipment.qc`) melihat antrean `SUBMITTED` perusahaannya, terbaru di atas. QC boleh menambah foto QC opsional (maks 5) selama menunggu.
5. **QC DONE**: Anggota QC menyelesaikan dengan klik DONE + catatan opsional (tanpa paraf/tanda tangan); nama pemeriksa disimpan sebagai snapshot. Hanya dari `SUBMITTED`; tidak ada reject.
5b. **Approval final per perusahaan**: Siapa pun dalam daftar approver perusahaan terkait (`equipment.approvers.{WIG|MKI}`, maks 5/perusahaan, kuorum 1, internal aktif maupun OS `equipment.approve`) menyetujui `DONE → APPROVED` + snapshot nama + audit; satu arah tanpa reject. DONE lama di-grandfather final.
6. **Pantau & Master**: `WIG002`, `topViewer` (`equipment.topViewers`), dan OS `equipment.overview` memantau read-only via rekap berfilter (`/ga/equipment/recap` atau `/employee|/outsource/equipment/overview`). Pengaturan master dikelola `WIG002` (`/ga/equipment/settings`) atau PIC delegasi (`/employee/equipment/settings`). Menu pelaksana/QC/atasan/approval digerbang via `getEmployeeEquipmentCapabilities` (employee) dan `/api/outsource/capabilities` (OS).

Rujukan: `src/lib/services/equipmentService.ts`, `tests/services/equipmentService.test.ts`.

## 9. Flow: Verifikasi Task Meeting (OPEN → Submit → TERIMA/REVISI → DONE)

```text
[ Penerima B ]                              [ API tasks/*/submissions ]         [ meetingTaskService.ts ]
            │── Kumpulkan + lampiran 1–5 ──>│── multipart + allowlist ────────>│── submitTaskWork: OPEN → ON_PROGRESS + revisi + audit
            │                                              (JPG/PNG/WEBP/PDF, magic-byte, AppSetting MB)
[ Pemberi A ] ── antrean PENDING ──>│── GET meeting-task-verifications ──>│── getTasksAwaitingMyVerification + cron nudge VERIFY-*
            │── TERIMA ───────────────────>│── PATCH verify TERIMA ──────────>│── ON_PROGRESS → SELESAI + completedAt + audit (push ke B)
            │── REVISI + tenggat revisi ──>│── PATCH verify REVISI ──────────>│── ON_PROGRESS → OPEN + DIREVISI + resubmitDueAt + audit (push ke B, revisi unlimited)
```

1. **Buat (pemberi, HANYA selama meeting berjalan)**: meeting `SCHEDULED` + now di dalam `[startAt, endAt)`; belum mulai / sudah lewat jam / `COMPLETED` / `CANCELLED` → 409. Deadline wajib diisi (tanpa default).
2. **Submit (penerima, HANYA setelah meeting selesai)**: berstatus `OPEN` mengunggah 1–5 file + catatan opsional; status menjadi `ON_PROGRESS` (menunggu verifikasi); push "Perlu Verifikasi" ke pemberi. Submit saat meeting masih berjalan → 409.
2. **Verifikasi (pemberi/GA, HANYA setelah meeting selesai)**: hanya pemberi/GA. TERIMA menutup dengan `SELESAI` (kunci permanen, cap `OVERDUE (DONE)` bila submit pertama lewat tenggat awal). REVISI wajib alasan ≥5 + tenggat revisi, mengembalikan ke `OPEN`.
3. **Deadline**: maks 2 sekuens (tiket 2 per penerima, terkonsumsi saat idle lewat deadline); revisi tidak makan tiket. Overdue sticky per penerima, patokan submit.
4. **Pengajuan perpanjangan penerima**: dihapus (keputusan pemilik 2026-10-26).
5. **Riwayat & reminder**: event `task_submitted/submission_approved/revision_requested/task_done_late`; cron harian mengingatkan OPEN + nudge verifikator `VERIFY-*`.

Rujukan: `src/lib/services/meetingTaskService.ts`, `tests/services/meetingTaskService.test.ts`.

---

## 10. Flow: Penetapan Roster Shift (Bulk + Dry-Run + Kelola)

```text
[ HR roster page ]                        [ API shifts/assignments ]              [ shiftAssignmentService.ts ]
              │── pilih karyawan di matriks ────>│                                         │
              │── modal Tetapkan: periode ──────>│                                         │
              │   + shift + replaceFuture       │                                         │
              │── POST dryRun (debounced) ───>│── lock karyawan ──────────────────────>│── hitung plan truncate/split/
              │<── plan + konflik + after ────│<── rollback sentinel ───────────────────│   replace/trim per item
              │── konfirmasi useConfirm       │                                         │
              │── POST apply ────────────────>│── lock + tulis atomik + audit ────────>│── 409 kolektif bila ada konflik
              │<── applied + toast ───────────│                                         │
[ Modal Kelola ]── PATCH akhir / DELETE ──>│── guard ≥ hari ini + audit ────────────>│── merge penerus se-shift
```

1. **Pratinjau server dulu**: setiap perubahan input di modal Tetapkan Roster memicu `POST {dryRun: true}` (debounced 180ms). Service menjalankan logika transaksi yang sama, menghitung rencana per item (`truncate`/`split`/`replace`/`trimStart`/`conflict` + shift `after` periode), lalu rollback via sentinel error — pratinjau dijamin identik dengan hasil apply.
2. **Apply atomik**: `POST` tanpa `dryRun` mengunci baris karyawan berurutan (`FOR UPDATE`), menerapkan rencana per item berurutan tanggal, dan menolak seluruh batch (`409 OVERLAP` + `details` berisi semua konflik) bila ada satu konflik — tidak pernah tersimpan sebagian. Sukses → `201` + audit `ROSTER_ASSIGN_BULK`.
3. **Kelola per karyawan**: modal Kelola memanggil `PATCH` (ubah akhir, guard tidak < hari ini dan tidak melewati awal penerus) atau `DELETE` (batalkan jadwal ≥ hari ini; baris sebelumnya dibuka kembali dan penerus se-shift yang bersambung digabung). Keduanya beraudit (`ROSTER_UPDATE_END`/`ROSTER_CANCEL`).
4. **Riwayat dilindungi**: baris yang dimulai < hari ini tidak pernah dihapus/digeser oleh operasi apa pun — konflik `HISTORY` memaksa HR memajukan tanggal mulai.

Rujukan: `src/lib/services/shiftAssignmentService.ts`, `src/app/dashboard/shifts/roster/page.tsx`, `tests/services/shiftAssignmentService.test.ts`, `tests/components/ShiftRosterPage.test.tsx`.

---

## 11. Flow: Stressmeter Pasca Clock In & Ruang Sharing Anonim

```text
[ Karyawan ]                         [ /employee/attendance/success ]           [ stressmeterService.ts ]
     │── Clock In sukses ──────────>│── GET /api/employee/stressmeter/today ──>│── cek enabled + clockIn + belum isi
     │                              │<── shouldPrompt + timePeriodLabel ───────│
     │── Auto-buka ResponsiveSheet  │                                          │
     │── Pilih 1–5★ + quotes (opt)─>│── POST /api/employee/stressmeter/checkin>│── simpan 1x/shift (+ PENDING quote)
     │   atau klik Lewati           │                                          │
     │<── Layar After Pengisian ────│                                          │
     │── Share secara anonim ──────>│── POST .../anonymous-share ─────────────>│── simpan TANPA employeeId/userId
[ HR (hr.manage) ] ── /dashboard/stressmeter ──> KPI, Tren, Deteksi Dini, Kotak Curhat Anonim, Toggle Aktif/Jeda
[ WIG001 / WIG002 / Editor ] ── /dashboard|/ga|/employee/greeting-settings?tab=quotes ──> Kurasi PENDING → APPROVED/REJECTED ──> Rotasi harian WIB di /employee
```

1. **Pemicu Pasca Clock In**: Setelah `POST /api/attendance` sukses pada mode `CLOCK_IN`, halaman sukses memeriksa status hari ini. Bila `stressmeter.enabled` aktif, karyawan sudah `clockIn`, dan belum ada baris pada `(employeeId, shiftDate)`, `ResponsiveSheet` terbuka otomatis 1× per shift.
2. **Rating + Quotes Opsional vs Lewati (`[SKIP]`)**: Step 1 menampilkan grid atas-bawah: 5 bintang di atas dan input teks quotes/sapaan penyemangat opsional di bawah. Kedua aksi (`Kirim` & `Lewati`) tercatat di `stressmeter_checkins` (dengan `rating: null` saat `skipped: true`) sehingga refresh tidak memunculkan pop-up lagi dan HR mendapatkan rasio partisipasi terhadap total Clock In. Bila karyawan mengisi bintang sekaligus menuliskan quotes, `submitEmployeeCheckin` menyimpan quotes terpisah ke `employee_greeting_quotes` berstatus `PENDING` dengan `authorName` otomatis dari nama karyawan (tanpa gelar) — tanpa membawa skor bintang ke tabel kurasi.
3. **Kurasi & Rotasi Beranda**: `WIG001` (`/dashboard/greeting-settings?tab=quotes`), `WIG002` (`/ga/greeting-settings?tab=quotes`), dan karyawan editor (`/employee/greeting-settings?tab=quotes`) meninjau daftar quotes + identitas pengirimnya, dapat mengedit teks/judul/nama tampil dan menetapkan slot waktu (`ALL`/`PAGI`/`SIANG`/`SORE`/`MALAM`) serta status (`APPROVED`/`REJECTED`). Beranda `/employee` merotasi quotes `APPROVED` sesuai slot WIB secara deterministik tiap hari bila tidak ada `GreetingRule` khusus yang aktif.
4. **Anonimitas Struktural & Opt-In Nama Lengkap**: Secara bawaan pengiriman curhat (baik dari sheet maupun dari halaman `/employee/anonymous-sharing`) tidak menjalankan kueri identitas dan menyimpan `senderName: null` tanpa `employeeId`/`userId` maupun relasi ke check-in. Jika karyawan secara eksplisit mencentang **"Sertakan nama lengkap saya (tidak anonim)"** (`includeSenderName: true`), server mengambil snapshot nama lengkap otoritatif dari `Employee` (`getEmployeeFullNameForShare`) agar tidak dapat dipalsukan klien. Semua pesan tetap diurutkan per `[submittedWibDate desc, id desc]` tanpa jam presisi dan dibatasi anti-spam 5×/jam murni di RAM.

Rujukan: `src/lib/services/stressmeterService.ts`, `src/lib/services/greetingSettingsService.ts`, `src/lib/greeting.ts`, `src/components/employee/StressmeterCheckinSheet.tsx`, `src/components/employee/AnonymousShareForm.tsx`, `src/components/greeting/GreetingSettingsPanel.tsx`, `src/components/greeting/GreetingQuotesTab.tsx`, `src/app/dashboard/stressmeter/page.tsx`, `tests/services/stressmeterService.test.ts`, `tests/services/greetingSettings.test.ts`, `tests/api/greetingSettingsRoutes.test.ts`, `tests/components/StressmeterCheckinSheet.test.tsx`, `tests/api/stressmeterAnonymousShareRoute.test.ts`.

---

## 12. Flow: CAPA Internal (4 Tahap + 30 HK + CAPA Ulang)

```text
[ Maker / Auditor ]       [ Tim QA/APJ ]        [ Auditee & PIC ]         [ Kepala Bag. Quality ]
       │                        │                       │                          │
       │── 1. Request + Temuan >│                       │                          │
       │                        │── 2. Rilis BIGINT ───>│ (Kode MKI/QA/R/YYYYMMDD/00001 + 30 HK)
       │                        │   (atau Return Maker) │                          │
       │                        │                       │── 3a. Isi Matriks (RCA/CA/PA/PIC)
       │<───────────────────────┴───────────────────────│                          │
       │── 3a. Review Matriks ─>│ (Setujui -> Spawn MeetingTask OPEN per PIC)      │
       │                        │                       │── 3b. PIC Submit Bukti ─>│
       │── 3b. Verifikasi Bukti (TERIMA/REVISI) ────────┤    (note >=5 + 0-5 file) │
       │   (semua COMPLETED -> AWAITING_QA_FINAL)       │                          │
       │                        │                       │                          │── 4. TTD SignaturePad -> CLOSED
       │                        │== Bila Overdue >30 HK => Terbitkan CAPA Ulang ===│
```

1. **Tahap 1 (Pengajuan via Pusat Tugas Satu Pintu)**: Karyawan internal membuka menu tunggal `Tugas Saya` (`/employee/my-tasks`), memilih `+ Tambah Tugas` (atau langsung dari tab `CAPA Internal` di `?view=capa`) menuju `/employee/my-tasks/create?category=capa-internal`, wajib memilih perusahaan kop (**MKI** atau **WIG**), mengisi tujuan audit, tanggal audit, Auditor, Auditee, Mengetahui (opsional), dan 1..30 temuan lengkap dengan kategori serta dasar persyaratan (ISO/CPKB/CPOBAB/CPMB/PERKA BPOM). QA Officer bisa memilih opsi langsung terbitkan nomor saat buat; tautan lama `/employee/capa` dialihkan otomatis ke `/employee/my-tasks?view=capa`.
2. **Tahap 2 (Verifikasi Awal & Penerbitan Nomor)**: Anggota `capa.qaOfficers` meninjau pengajuan (`POST /api/capa/[id]/qa-review`). Bila disetujui, server mengunci `CapaSequence`, menaikkan `lastValue` (`BIGINT`) secara atomik, membentuk kode `<MKI|WIG>/QA/R/YYYYMMDD/00001`, dan menetapkan batas 30 Hari Kerja (Senin–Sabtu di luar Minggu & libur nasional WITS).
3. **Tahap 3a & 3b (Matriks Auditee → Verifikasi Auditor → Eksekusi PIC)**: Auditee mengisi RCA, CA, PA, PIC (`!== auditor`), dan tenggat item (`<= dueDateWib`), lalu Auditor meninjau matriks. Saat disetujui Auditor, tiap temuan menerbitkan 1 `MeetingTask` (`CAPA_INTERNAL`, langsung `OPEN`) di `Tugas Saya`. PIC mengunggah catatan wajib ≥5 karakter (+ 0–5 lampiran opsional) dan Auditor memverifikasi (`TERIMA`/`REVISI`). Item CAPA juga masuk ke `Pantau Tugas` dan cron pengingat harian.
4. **Tahap 4 (Verifikasi Akhir Kepala Quality & Ekspor PDF)**: Ketika semua item selesai, anggota `capa.qualityHeads` mengesahkan dokumen dengan tanda tangan digital (tersimpan di `storage/capa-signatures/`) untuk menutup dokumen (`CLOSED`), lalu dokumen resmi ≥2 halaman format `MKI/QA/R/011` atau `WIG/QA/R/011` dapat diunduh melalui `exportCapaPdf.ts`. Apabila dokumen aktif melewati 30 HK, QA mengklik **Terbitkan CAPA Ulang** (`POST /api/capa/[id]/reissue`).

Rujukan: `src/lib/services/capa/`, `src/lib/exportCapaPdf.ts`, `src/app/employee/capa/`, `src/features/employee/components/capa/`, `tests/capa-working-days.test.ts`, `tests/capa-workflow-service.test.ts`, `tests/capa-pdf.test.ts`.

---

## 13. Flow: Surat Perintah Tugas (SPT), Cetak PDF TTD Basah, & Arsip Scan (`WIG001`-only)

```text
[ WIG001 (HR) ]                   [ /dashboard/surat-tugas ]              [ /api/surat-tugas/* & service.ts ]
       │                                      │                                        │
       │── 1. Buka /create ──────────────────>│── GET /api/surat-tugas/bootstrap ─────>│── Auto-seed tier default + master karyawan/jabatan
       │── 2. Pilih PT (WIG/MKI), penerima,  │                                        │
       │      tanggal, & rincian biaya harian │                                        │
       │── 3. Simpan Draft / Terbitkan ──────>│── POST /api/surat-tugas ──────────────>│── Validasi Zod + lock SptSequence (jika ISSUED)
       │                                      │                                        │── Hitung ulang total server + simpan snapshot
       │<── 4. Detail SPT (/surat-tugas/[id])─│<── Detail DTO + columnTotals ──────────│
       │── 5. Klik "Unduh PDF Siap Cetak" ───>│── exportSptPdf.ts (client jsPDF) ─────>│── PDF A4 2+ Hal. (Kop + SPT + Paraf + Lampiran)
       │── 6. Cetak fisik & TTD/Paraf basah   │                                        │
       │── 7. Unggah Scan TTD Basah (ops.) ──>│── POST /api/surat-tugas/[id]/scan ────>│── Cek magic-byte (≤10MB) -> storage/spt-scans/
       │                                      │                                        │── Status otomatis ISSUED -> COMPLETED + AuditLog
```

1. **Inisialisasi & Auto-Mapping Master Data**: Saat `WIG001` membuka `/dashboard/surat-tugas/create`, endpoint `bootstrap` memastikan 7 golongan tarif bawaan & pemetaan jabatan awal tersedia (`ensureDefaultSptTiers`) lalu menyuplai karyawan aktif, jabatan, profil kop `WIG`/`MKI`, dan nomor urut berikutnya.
2. **Penyusunan & Kalkulasi Biaya Harian**: Pemilihan karyawan otomatis mengisi nama lengkap, nama ringkas (`stripGelar`), jabatan, label komponen, serta tarif golongan; rentang tanggal surat otomatis menghasilkan matriks harian (`Insentif`, `Makan Pagi`, `Siang`, `Malam`) yang dapat dicentang/diubah per baris atau dinonaktifkan seluruhnya (`includeCostAttachment: false`).
3. **Penerbitan Atomik & Cetak PDF Fisik**: Menyimpan sebagai `ISSUED` (langsung saat buat atau via `PATCH action: "ISSUE"` dari `DRAFT`) mengunci baris `SptSequence` dengan `SELECT ... FOR UPDATE`, menerbitkan nomor `<SEQ2>/SPT/HR/<WIG|MKI>/<ROMAWI>/<TAHUN>`, dan menyimpan seluruh snapshot & total otoritatif server. Dari halaman detail atau daftar, `exportSptPdf.ts` mencetak PDF A4 Portrait siap tanda tangan basah (ruang TTD kosong + tabel Kotak Paraf berbingkai di Hal. 1, Lampiran Biaya + Rekapitulasi di Hal. 2+).
4. **Arsip Scan TTD Basah & Audit Trail**: Setelah surat dicetak dan ditandatangani secara fisik, `WIG001` dapat mengunggah hasil pindaian (PDF/JPG/PNG/WEBP ≤10MB) melalui `POST /api/surat-tugas/[id]/scan` untuk menyimpannya di `storage/spt-scans/` dan menaikkan status menjadi `COMPLETED`. Pembatalan surat terbit wajib menyertakan alasan (`CANCELLED`), tanpa penghapusan fisik agar riwayat penomoran tetap utuh.

Rujukan: `src/lib/services/spt/`, `src/lib/validations/sptSchemas.ts`, `src/lib/exportSptPdf.ts`, `src/app/api/surat-tugas/`, `src/app/dashboard/surat-tugas/`, `tests/services/sptService.test.ts`, `tests/api/sptRoutesRbac.test.ts`, `tests/spt-pdf.test.ts`.
