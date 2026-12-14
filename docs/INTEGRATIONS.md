# Integrations & External Services — WITS (Wijaya Integrated Talent System)

> **Purpose**: External and internal integrations.  
> **Source of Truth**: Integration implementations (`nodemailer`, `web-push`, network validator, and cron endpoints).  
> **Last Verified**: 2026-12-14  

Dokumen ini mendokumentasikan integrasi layanan eksternal, layanan internal, mekanisme otentikasi, batasan integrasi, dan mitigasi kegagalan.


---

## 1. External Services

### A. SMTP Gateway (Nodemailer)
- **Tujuan**: Mengirimkan slip gaji digital, kredensial akun baru, tautan reset kata sandi, dan notifikasi pengingat ulang tahun karyawan.
- **Konfigurasi (`.env`)**:
  - `SMTP_HOST`: Host server email SMTP (contoh: `smtp.gmail.com` atau SMTP internal).
  - `SMTP_PORT`: Port SMTP (default: `587` untuk TLS).
  - `SMTP_USER`: Nama pengguna otentikasi.
  - `SMTP_PASS`: Kata sandi / App Password.
  - `SMTP_FROM`: Alamat pengirim (contoh: `"WITS <noreply@example.com>"`).
- **Failure Considerations**:
  - Jika variabel SMTP tidak dikonfigurasi, `emailService.ts` akan mencatat warning ke Winston dan gagal secara halus tanpa menyebabkan crash pada request HTTP utama.

### B. Web Push Notification Gateway (VAPID / Web-Push)
- **Tujuan**: Mengirimkan notifikasi push real-time ke browser seluler (PWA) karyawan untuk pengingat jam presensi dan pembaruan status pengajuan (cuti/lembur).
- **Konfigurasi (`.env`)**:
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`: Kunci publik VAPID yang diakses browser untuk meminta izin notifikasi.
  - `VAPID_PRIVATE_KEY`: Kunci privat VAPID yang digunakan server untuk menandatangani payload push.
  - `VAPID_MAILTO` (opsional): Kontak operasional RFC 8292; default `mailto:it.wijayainovasigemilang@gmail.com`.
  - Dev dan produksi wajib memakai pasangan key berbeda.
- **Service Worker Handler**: `worker/index.js` meng-intercept event `push` (fallback teks bila non-JSON), memunculkan notifikasi sistem dengan getaran `[200, 100, 200]`, tag unik per pesan, dan merutekan klik notifikasi ke URL payload (default `/employee`). Rotasi kunci browser (`pushsubscriptionchange`) daftar ulang + `POST /api/push/subscribe` otomatis.
- **Langganan**: Tombol "Aktifkan Notifikasi" (gesture pengguna) di portal employee/HR/GA; unsubscribe otomatis saat logout + tombol nonaktif bila diblokir browser.
- **Failure Considerations**:
  - Jika subscription endpoint sudah kedaluwarsa atau browser pengguna mencabut izin (error 410 Gone / 404 Not Found), backend secara otomatis menghapus record dari tabel `push_subscriptions`.

### C. Jaringan Wi-Fi Kantor (MikroTik RB4011 & Citranet ISP)
- **Tujuan**: Validasi faktor jaringan kehadiran fisik karyawan.
- **Identifikasi Jaringan**:
  - `192.168.20.1`: IP Gateway MikroTik RB4011 untuk interface jaringan kantor (Hairpin NAT).
  - `192.168.20.0/24`: Subnet perangkat Wi-Fi lokal kantor.
  - `202.152.141.27`: IP publik statis ISP Citranet kantor WIG.
- **Mekanisme Deteksi**: Ekstraksi IP klien melalui `x-forwarded-for` (IP pertama) dengan fallback ke `x-real-ip` via `networkValidator.ts`.
- **Failure Considerations**:
  - Jika reverse proxy Nginx di depan aplikasi salah mengonfigurasi header `x-forwarded-for`, IP klien dapat terbaca sebagai `127.0.0.1` atau IP internal docker, sehingga menyebabkan presensi ditolak.

### D. Sumber Data Libur Nasional (kalenderbali.com via api-harilibur, vendored)
- **Tujuan**: Satu sumber kalender libur global (nasional + cuti bersama) yang di-reuse seluruh kalender WITS (`CompanyCalendarCompact`/`CompanyCalendarFull`, grid cuti employee, grid meeting, blocker pengajuan cuti).
- **Logika asal** (repo komunitas `tmp/api-harilibur`, tidak ikut di-commit — `tmp/` ter-ignore): scrape `https://kalenderbali.com?bl={1..12}&th={tahun}`, parse `div.waralist[1]`, item merah (`color:#FF0000`) = libur nasional, item biasa ber-keyword Galungan/Kuningan/Siwa Ratri/Saraswati = hari Bali (`is_national_holiday: false`).
- **Bentuk di WITS**: file mentah disalin byte-identik ke `data/holidays/{tahun}.json` (1995, 2015–2028); normalisasi + filter berjalan di service saat load (`normalizeKalenderBaliPayload`: zero-pad tanggal, buang `is_national_holiday: false`/Bali, klasifikasi `joint-leave` via `/cuti bersama/i`, dedupe, sort ascending).
- **Runtime**: `getGlobalHolidays(tahun, bulan?)` — primer vendored (cache memori 6 jam), fallback best-effort ke `https://api-hari-libur.vercel.app/api?year=` bila file lokal absen (timeout 8 detik; gagal → `[]`, bukan error). Diekspos via `GET /api/calendar/holidays` (auth apa pun, tanpa gate HR) dan hook `useGlobalHolidays`.
- **Freshness**: tiap awal tahun tarik ulang JSON upstream ke `data/holidays/` (contoh: `curl -fsSL "https://api-hari-libur.vercel.app/api?year=2027" -o data/holidays/2027.json`, lalu validasi array JSON non-kosong); dijalankan manual.
- **Failure Considerations**:
  - File tahun belum ada + upstream mati → endpoint mengembalikan `data: []` dengan `source: "upstream"`; blocker cuti menjadi no-op (fail-open) agar pengajuan tidak macet total, dan grid menampilkan tanpa penanda libur.

---

## 2. Internal Services & API Boundaries

### A. REST API Layer (`/api/*`)
- Terdapat 37 submodul API terisolasi (246 route handler) di bawah `src/app/api/`.
- Seluruh komunikasi data antar UI dan backend menggunakan format JSON murni (`application/json`) atau `multipart/form-data` untuk unggahan berkas.

### B. Cron & Background Schedulers (`/api/cron/*`)

> Penjadwal = crontab root VPS via `/usr/local/bin/hris-cron.sh` (lihat
> `DEPLOYMENT.md` §5). cron-job.org dipensiunkan 2026-10-09 — jangan buat job baru di sana.
- Menyediakan 7 endpoint tugas berkala (cron `birthday-reminder` dihapus 2026-10-06; modul/fungsi birthday tetap ada, hanya pemicu otomatisnya yang dimatikan):
  1. `/api/cron/cleanup-photos` (pembersihan berkas sementara/usang).
  2. `/api/cron/daily-greeting` (broadcast sapaan pagi + agenda meeting hari ini per employee yang terlibat).
  3. `/api/cron/generate-payroll` (agregasi otomatis gaji bulanan).
  4. `/api/cron/reset-leave` (pembaharuan kuota cuti tahunan).
  5. `/api/cron/appointment-reminder` (pengingat appointment per offset dinamis bawaan yang diatur WIG002, tiap 15 menit; exactly-once via `AppointmentReminderLog`).
  6. `/api/cron/meeting-task-reminder` (satu push per hari jam 07:00 WIB per penerima task terbuka, termasuk overdue; exactly-once via `MeetingTaskReminderLog`).
  7. `/api/cron/daily-recap` (rekap harian gabungan alat+kebersihan jam 23:59 WIB ke Top Reviewer SAJA via email; exactly-once via `daily_recap_email_logs`; pratinjau manual `POST /api/ga/recap/test-email` selalu ke email IT).
- **Otentikasi Cron**:
  - Dilindungi menggunakan header `Authorization: Bearer <CRON_SECRET>` (dibaca wrapper `hris-cron.sh` dari `/var/www/hris/.env` tiap eksekusi). Tidak ada cabang sesi HR — seluruh route `/api/cron/*` hanya menerima Bearer tersebut.
  - > **Last Verified**: 2026-10-22 (audit `crontab -l` + `hris-cron.sh` + log `/var/log/hris-cron.log`).

---

## 3. Failure Handling & Resilience

| Komponen Integrasi | Skenario Kegagalan | Dampak | Penanganan Sistem |
|---|---|---|---|
| **MariaDB** | Koneksi database terputus | API gagal memproses transaksi | Prisma melempar exception; `serverErrorResponse()` menangkap, mencatat error ke Winston, dan mengirim JSON 500 generik |
| **SMTP Server** | Timeout / Kredensial salah | Email gagal terkirim | Log error via Winston; alur bisnis utama (misal import pegawai atau buat user) tetap selesai |
| **Web Push** | Endpoint VAPID expired/revoked | Notifikasi push gagal | Backend menangkap error 410/404 dan menghapus subscription yang invalid dari database |
| **Reverse Proxy Nginx** | Header IP tidak diteruskan | Presensi ditolak (dianggap IP luar) | Log peringatan di `logger.warn` mencatat IP yang terbaca; karyawan dapat diberikan bypass sementara jika darurat |
