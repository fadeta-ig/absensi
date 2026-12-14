# Technical & Business Constraints — WITS (Wijaya Integrated Talent System)

> **Purpose**: What must or must not be done.  
> **Source of Truth**: Framework constraints, Edge runtime, security policies, and business rules.  
> **Last Verified**: 2026-12-14  

Dokumen ini mendefinisikan batasan teknis, aturan bisnis, batas kompatibilitas, keamanan, dan deployment yang terbukti aktif dalam codebase ini.


---

## 1. Technical Constraints

- **Edge Runtime Isolation (`src/proxy.ts`)**:
  - Route guard berjalan pada Edge Runtime. Dilarang mengimpor modul bawaan Node.js seperti `crypto`, `fs`, `path`, `os`, atau client `@/lib/prisma`.
  - Pustaka kriptografi yang diperbolehkan di Edge hanya yang berbasis Web Crypto API standar (seperti `jose`).
- **Next.js Webpack Bundler Mandate**:
  - Script build dan dev harus menggunakan flag `--webpack` (`next dev --webpack`, `next build --webpack`).
  - Pemaksaan Webpack disebabkan modul `@ducanh2912/next-pwa` dan dependensi native backend seperti `sharp` tidak sepenuhnya kompatibel dengan Turbopack pada Next.js 16.
- **Penyimpanan Berkas di Disk Lokal**:
  - Berkas foto kunjungan disimpan secara lokal di filesystem server (`storage/visit-photos/`), dan file unggahan umum di `public/uploads/`.
  - Bukti foto inspeksi alat disimpan di `storage/equipment-evidence/` (pelaksana) dan `storage/equipment-qc-evidence/` (QC), masing-masing maks 5 berkas JPEG per inspeksi.
  - Sistem saat ini belum menggunakan object storage cloud (seperti S3 atau GCS), sehingga arsitektur scaling horizontal multi-instance memerlukan shared NFS atau modifikasi storage driver.
- **Batasan Ukuran Berkas & Stream Logging**:
  - Dokumen BAST disimpan ke disk lokal (`storage/bast-documents/`, batas ukuran default `5MB` melalui `AppSetting` `upload.bast.maxMb`) dengan kompatibilitas baca mundur ke kolom `MediumBlob` lama di database.
  - Aplikasi tidak menulis file log ke direktori lokal `/logs/`; Winston (`src/lib/logger.ts`) hanya menulis ke stream `stdout` (`info`/`warn`/`debug`) dan `stderr` (`error` via `stderrLevels: ["error"]`, berformat single-line JSON tanpa ANSI di production). Persistensi (`~/.pm2/logs/hris-out.log` dan `hris-error.log`) serta rotasi ukuran/retensi wajib ditangani oleh PM2 (`pm2-logrotate` / `logrotate` sistem).

---

## 2. Business & Domain Constraints

- **Aturan Presensi 3-Faktor**:
  - Karyawan tidak dapat melakukan clock-in jika tidak terhubung ke subnet Wi-Fi kantor WIG atau jika perangkat berada di luar radius lokasi GPS kantor yang ditugaskan, *kecuali* profil pegawai memiliki atribut `bypassLocation: true`.
- **Koreksi Kehadiran Bertingkat**:
  - Karyawan tidak dapat mengubah catatan kehadiran secara sepihak. Koreksi kehadiran berstatus `PENDING` dan hanya dapat disetujui (`APPROVED`) oleh atasan langsung (`assignedManagerId`) atau Admin HR.
- **Indonesian Labor Regulations**:
  - Perhitungan lembur wajib mengacu pada formula Kepmenak / PP No. 35 Tahun 2021.
  - Perhitungan pajak penghasilan wajib mematuhi skema Tarif Efektif Rata-rata (TER) PPh 21 tahun 2024 dan penggolongan status PTKP.
  - Pemotongan BPJS Kesehatan dibatasi plafon upah tertinggi sesuai peraturan perundang-undangan.
- **Zona Waktu Wajib WIB (+07:00 Asia/Jakarta) — Single Office**:
  - Seluruh logika tanggal/jam bisnis wajib memakai WIB eksplisit (`Asia/Jakarta`, `+07:00`) via helper `@/lib/timezone` (`wibDateTimeToDate`, `toWIBDateString`, `toDateString`). Dilarang mengandalkan jam lokal perangkat/browser (`getHours()`, `toLocaleString()` tanpa `timeZone`) atau zona host (`getDay()`) untuk keputusan bisnis.
  - Alasan: kantor hanya 1 (on-premise, tanpa cabang luar negeri); seluruh employee tidak bepergian ke luar negeri (kapabilitas belum ada, horizon ~10 tahun). WIB adalah satu-satunya kunci waktu.
  - Penyimpanan tetap instant UTC (`DateTime` Prisma); konversi WIB hanya di boundary baca/tulis.

---

## 3. Compatibility Constraints

- **Versi Node.js & TypeScript**:
  - Memerlukan Node.js LTS (v20+) dan TypeScript 5+.
- **Database Engine**:
  - Memerlukan MariaDB versi 10.5+ atau MySQL versi 8.0+ yang mendukung tipe data `JSON`, `MediumBlob`, dan `FULLTEXT` index pada tabel `assets`.
- **PWA Mobile Browser Support**:
  - Fitur kamera dan geolokasi mengharuskan protokol aman HTTPS pada environment produksi (atau `localhost` pada development).
  - Fitur Web Push Notifications bergantung pada dukungan browser terhadap Service Worker dan Push API (iOS Safari 16.4+ / Android Chrome).

---

## 4. Security Constraints

- **Kerahasiaan Kunci JWT & PII**:
  - `JWT_SECRET` wajib memiliki panjang minimal 16 karakter (sangat disarankan 32+ karakter acak). Jika tidak ada atau kurang dari 16 karakter, aplikasi akan melempar error saat booting dan menolak semua sesi.
- **Revokasi Sesi Seketika**:
  - Setiap perubahan kredensial atau penonaktifan user akan menaikkan `sessionVersion` di database. Sesi aktif pengguna akan langsung tidak valid pada request berikutnya tanpa menunggu masa kedaluwarsa JWT berakhir.
- **Sanitasi Tag HTML (Anti-XSS)**:
  - Seluruh payload request yang dikirim melalui `validateBody()` wajib dibersihkan dari tag HTML menggunakan `sanitizeObject()`.
- **Proteksi Cron Endpoint**:
  - Endpoint di `/api/cron/*` tidak boleh dapat diakses publik tanpa header `Authorization: Bearer <CRON_SECRET>`. Tidak ada bypass sesi pengguna pada seluruh route cron.
- **Otorisasi Inspeksi Alat & Portal Outsource (ADR-023)**:
  - Karyawan internal tidak memakai permission equipment baru: akses tetap memakai `employee.self`, identitas `WIG002` + `ga.manage` untuk master, dan daftar `AppSetting` (`equipment.qcMembers.{WIG|MKI}` maks 20/perusahaan, `equipment.approvers.{WIG|MKI}` maks 5/perusahaan, `equipment.topViewers` maks 5 global, `equipment.settingsDelegates` maks 10 internal).
  - Khusus akun Outsource (`OUTSOURCE_USER`), `src/lib/permissions.ts` menyediakan permission modular (`outsource.portal`, `cleaning.overview`, `equipment.execute`, `equipment.qc`, `equipment.approve`, `equipment.overview`) untuk mengisolasi akses di portal `/outsource/*` dan mengatur hak penugasan oleh `WIG002` di `/ga/outsource-users`. Jangan mencampur akun OS ke `/employee/*`.

---

## 5. Deployment Constraints

- **Proses Tunggal Node.js**:
  - Aplikasi dirancang untuk dijalankan melalui Node process (`npm run start`, `npm run start:host -p 3000`, atau `npm run prod:start` via PM2 di port `3002`).
  - Tidak ada konfigurasi containerisasi Docker (`Dockerfile` / `docker-compose.yml`) di dalam repositori.
- **Sinkronisasi Skema Basis Data**:
  - Skema operasional disinkronkan melalui `prisma db push` (di production VPS hanya perubahan aditif, tanpa `--force-reset`). Jangan menjalankan `prisma migrate deploy` langsung di atas database `db push` / snapshot lama tanpa memeriksa dan menyelaraskan baseline `_prisma_migrations` terlebih dahulu (lihat `docs/GOTCHAS.md` §3).
- **Zona Produksi On-Premise WIB (terverifikasi 2026-10-22)**:
  - Server utama hris berjalan on-premise di kantor (Ubuntu 22.04.5 LTS). `timedatectl`: `Local time: Kam 2026-10-22 14:49:19 WIB`, `Universal time: 07:49:19 UTC`, `Time zone: Asia/Jakarta (WIB, +0700)`, `System clock synchronized: yes`, `NTP service: active`.
  - Jangan ubah zona sistem dari `Asia/Jakarta`. Cron VPS (`crontab root`) berjalan di zona ini. Kode tetap wajib memakai WIB eksplisit, bukan mengandalkan zona host.
