# Workflows & Operational Commands — WITS (Wijaya Integrated Talent System)

> **Purpose**: Development, build, test, and deployment procedures.  
> **Source of Truth**: `package.json` scripts, dev environment, and testing tools.  
> **Last Verified**: 2026-12-14  

Dokumen ini memuat panduan langkah demi langkah untuk instalasi, pengembangan lokal, sinkronisasi basis data, testing, build, dan deployment.


---

## 1. Local Development Setup

### Prasyarat Sistem
- **Node.js**: v20.x atau lebih tinggi
- **Database**: MariaDB 10.11+ atau MySQL 8.0+ (dapat menggunakan instalasi lokal, Docker container, atau stack lingkungan seperti Laragon)
- **Package Manager**: `npm`


### Langkah Instalasi Awal
1. **Clone repository dan install dependensi**:
   ```bash
   git clone https://github.com/fadeta-ig/absensi.git
   cd absensi
   npm install
   ```

2. **Konfigurasi Environment**:
   Salin `.env.example` menjadi `.env`:
   ```bash
   cp .env.example .env
   ```
   Pastikan minimal mengisi:
   - `DATABASE_URL`: URI koneksi basis data (contoh: `mysql://root@localhost:3306/hris_local`).
   - `JWT_SECRET`: String acak minimal 16 karakter (disarankan 32+ karakter).

3. **Inisialisasi & Sinkronisasi Skema Basis Data**:
   ```bash
   npm run db:push
   ```

4. **Seeding Data Awal (Master Data & Akun Admin)**:
   ```bash
   npm run db:seed
   ```
   *Catatan: Script ini akan menghasilkan akun admin sistem `WIG001` (Super Admin HR) dan `WIG002` (GA Admin) serta mencetak kata sandi acak sementara di konsol.*

   Untuk environment pengujian lokal/development yang menyertakan data karyawan dummy:
   ```bash
   npm run db:seed:dev
   ```

5. **Menjalankan Server Pengembangan**:
   ```bash
   npm run dev
   ```
   Aplikasi akan berjalan di `http://localhost:3000`.

### Seed Inspeksi Alat Produksi (fitur equipment-inspection)

Modul inspeksi alat produksi memiliki 10 model di `prisma/schema.prisma` (`EquipmentTemplate`, `EquipmentTemplateItem`, `EquipmentUnit`, `EquipmentProduct`, `EquipmentProductTool`, `EquipmentAssignment`, `EquipmentInspection`, `EquipmentInspectionItem`, `EquipmentInspectionEvidence`, `EquipmentQcEvidence`). Urutan sinkronisasi lokal yang akurat:

```bash
npm run db:push
npx prisma generate
npx tsx prisma/seedEquipment.ts
```

- `npm run db:push` = `prisma db push` (terverifikasi di `package.json`); tidak ada script `db:seed:equipment`, jadi seed dipanggil langsung via `npx tsx`.
- **Guard lokal**: `prisma/seedEquipment.ts` menolak eksekusi jika `DATABASE_URL` tidak mengandung `hris_local`, kecuali dijalankan eksplisit dengan `--prod` dan `CONFIRM_PROD_SEED=1`.
- **Non-destructive & aman diulang**: hanya `upsert` template `Inspeksi Alat Produksi` (+ 4 item) dan 64 unit berdasarkan nama ternormalisasi dengan `update: {}` — tidak menimpa data yang sudah ada.
- Urutan `generate` sebelum seed: seed memakai `PrismaClient`, jadi client harus diregenerasi dulu setelah `db:push` menambah model equipment.

> [!NOTE]
> EPERM saat `generate` (UNKNOWN, requires verification): tidak ada bukti EPERM/`query_engine` di repo maupun riwayat git per 2026-10-11. Bila `npx prisma generate` gagal EPERM di Windows, hentikan dev server/proses Node yang mengunci DLL query engine lalu ulangi — prosedur ini belum terverifikasi di file.

---

## 2. Important NPM Commands Reference

Berikut daftar perintah yang terkonfigurasi pada `package.json`:

| Perintah | Deskripsi |
|---|---|
| `npm run dev` | Menjalankan server pengembangan Next.js dengan Webpack (`next dev --webpack`) |
| `npm run dev:host` | Menjalankan server dev dengan binding ke `0.0.0.0` agar dapat diakses dari smartphone dalam satu LAN |
| `npm run build` | Melakukan kompilasi bundle produksi Next.js dengan Webpack |
| `npm run start` | Menjalankan server produksi lokal di port 3000 |
| `npm run start:host` | Menjalankan server produksi terikat ke `0.0.0.0` pada port 3000 |
| `npm run prod:start` | Menjalankan proses PM2 `hris` di `127.0.0.1:3002` (`--max-memory-restart 1G`) |
| `npm run prod:reload` | Melakukan restart proses PM2 `hris` |
| `npm run prod:stop` | Menghentikan proses PM2 `hris` |
| `npm run lint` | Menjalankan pemeriksaan ESLint 9 |
| `npm run db:push` | Mendorong perubahan skema `prisma/schema.prisma` langsung ke MariaDB |
| `npm run db:seed` | Menjalankan script seed utama `prisma/seed.ts` (master data + akun admin) |
| `npm run db:seed:dev` | Menjalankan seed dev dengan dataset karyawan (`prisma/seedDev.ts`) |
| `npm run db:seed:hr` | Menjalankan seed khusus master data HR (`prisma/seedHR.ts`) |
| `npm run db:seed:ga` | Menjalankan seed khusus master data GA & aset (`prisma/seedGA.ts`) |
| `npm run db:seed:employee`| Menjalankan seed khusus profil karyawan (`prisma/seedEmployee.ts`) |
| `npm run db:seed:dummy50` | Menjalankan seed 50 karyawan dummy realistis untuk pengujian UX (`prisma/seedDummy50.ts`) |
| `npm run db:seed:assets` | Menjalankan seed khusus aset fisik (`prisma/seedAssets.ts`) |
| `npm run db:seed:green-meeting` | Menjalankan seed modul Green Meeting (`prisma/seedGreenMeeting.ts`) |
| `npm run db:seed:company` | Menjalankan seed struktur organisasi perusahaan (`prisma/seedCompanyStructure.ts`) |
| `npm run db:seed:shifts` | Menjalankan seed master 3 shift 24 jam (`prisma/seed3Shifts.ts`) |
| `npm run db:seed:shift-roster` | Menjalankan seed assignment roster shift (`prisma/seedShiftAssignments.ts`) |
| `npm run db:reset` | Mereset paksa database dan mengeksekusi seed utama (`prisma db push --force-reset && npm run db:seed`) |
| `npm run db:reset:only` | Hanya mereset tabel database tanpa menjalankan seed |
| `npm run db:reset:dev` | Mereset paksa database dan mengeksekusi seed dev (`prisma db push --force-reset && npm run db:seed:dev`) |
| `npm run db:studio` | Membuka antarmuka grafis Prisma Studio pada browser |
| `npm test` | Menjalankan test suite menggunakan Vitest |
| `npm run test:coverage` | Menjalankan test suite dengan laporan coverage kode |

---

## 3. Testing Workflows

1. **Menjalankan Seluruh Test Suite**:
   ```bash
   npm test -- --run
   ```
2. **Menjalankan Test Khusus Service / Unit (Tanpa Kebutuhan Server HTTP)**:
   ```bash
   npx vitest run tests/services/
   ```
3. **Menjalankan Test API Endpoint (`tests/api/`)**:
   > [!IMPORTANT]
   > 7 suite live-HTTP di `tests/api/` (`appointments`, `assets`, `attendance`, `auth`, `birthdaysDirect`, `master`, `users`) melakukan panggilan HTTP `fetch` nyata ke `http://localhost:3000/api` (via `apiTestHelper.ts`). Pastikan server Next.js aktif pada terminal terpisah (`npm run dev` atau `npm start`) sebelum mengeksekusi ke-7 suite tersebut; 33 suite lainnya di `tests/api/` menggunakan mock in-process.

---

## 4. Production Build & Deployment Workflow (VPS)

> **Peta port VPS (audit `ss` + `nginx -T`, 2026-10-06):** hris → **3002**
> (nginx `hris.wijayainovasi.co.id` proxy ke `127.0.0.1:3002`), dashboard-infra
> → **3000** (pemilik sah, jangan direbut/dimatikan). Start hris SELALU
> dengan port eksplisit `-p 3002` seperti di bawah. Prinsip: **audit dulu
> (`ss`, nginx, `pm2 show`), eksekusi kemudian** — jangan `kill`, `reset`,
> `seed`, atau `reload` tanpa bukti.

1. **Audit pra-deploy (read-only, di VPS):**
   ```bash
   cd /var/www/hris
   git status --short
   git log -1 --oneline
   pm2 list
   ss -ltnp | grep -E "next-server|node"
   grep -rn "proxy_pass" /etc/nginx/sites-enabled/ | head -n 20
   sudo nginx -t
   timedatectl
   ```
   Pastikan tree bersih, tahu app apa di port berapa, dan vhost nginx
   mengarah ke mana. Port 3002 harus kosong (atau ditempati hris sendiri
   yang memang mau di-restart). Pastikan `timedatectl` = `Asia/Jakarta (WIB, +0700)`, NTP active (lihat `CONSTRAINTS.md` §5).

2. **Backup (wajib):**
   ```bash
   mysqldump -u root -p hris_db > ~/backups/hris/hris_db-$(date +%F_%H%M).sql
   cp .env .env.bak-$(date +%F)
   ```

3. **Tarik kode + dependensi:**
   ```bash
   git pull
   npm ci
   ```
   > Lint dan typecheck (`npm run lint`, `npx tsc --noEmit`) adalah kewajiban
   > di environment lokal sebelum push ke `master`, bukan langkah deploy VPS.

4. **Skema database (preview dulu, tanpa `--force-reset` selamanya):**
   ```bash
   npx prisma validate
   export DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' .env | sed -e 's/^"//' -e 's/"$//' -e 's/\r$//')"
   npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script > /tmp/db-diff.sql
   cat /tmp/db-diff.sql
   ```
   Catatan `.env` berquote: nilai terbungkus `"..."`, jadi export mentah
   menghasilkan URL invalid (P1013). Selalu strip kutip seperti di atas.
   Lanjut `db:push` HANYA bila diff aditif (`ADD COLUMN NULL`,
   `CREATE TABLE/INDEX`, `ALTER ... DEFAULT`). Bila ada `DROP`, hentikan.
   ```bash
   npm run db:push
   npx prisma generate
   ```
   Bila `db:push` memberi peringatan data-loss, jawab `N` dulu lalu
   verifikasi read-only (contoh: `SELECT DISTINCT` kolom yang di-cast; cek
   duplikat via `GROUP BY ... HAVING COUNT(*)>1`). Baru ulangi dan jawab `y`.

5. **Build + start + verifikasi (build wajib setiap deploy, termasuk deploy pertama):**
   ```bash
   npm run build
   pm2 delete hris
   pm2 start ./node_modules/next/dist/bin/next --name hris --max-memory-restart 1G -- start -H 127.0.0.1 -p 3002
   pm2 save
   sleep 8
   curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3002
   pm2 logs hris --lines 10 --nostream
   ```
   > **Catatan perintah awal vs update (terverifikasi 2026-10-23):** perintah `pm2 start ... --name hris ... -p 3002` di atas adalah **perintah awal mula prod dijalankan** (mendaftarkan nama `hris` + port + batas memori ke PM2). Untuk deploy update berikutnya **cukup `pm2 restart hris`** (memakai konfigurasi tersimpan yang sama, kode baru tetap terpakai) lalu `pm2 save`. `delete+start` hanya bila ingin memastikan tidak ada sisa proses lama.
   > **Catatan build (2026-10-23):** `npm run build` **wajib dijalankan setiap deploy tanpa kecuali** — termasuk deploy pertama maupun update kecil. Tanpa build, PM2 menyajikan bundle `.next/` lama dan perubahan kode tidak tampil walau `git pull` sudah terbaru. Build memakan waktu 1–3 menit; tunggu sampai selesai tanpa error sebelum lanjut `pm2 delete/restart`.
   Pakai `restart`/`delete+start` (bukan `reload`: mode fork + wrapper `npm`
   rawan race EADDRINUSE). Bila `EADDRINUSE`: JANGAN kill membabi buta —
   identifikasi penghuni (`ss -ltnp`, `ps -o pid,ppid,cmd -p <pid>`,
   `readlink /proc/<pid>/cwd`, cocokkan `proxy_pass` nginx). Hanya sentuh
   proses yang terbukti sisa hris sendiri.
   Smoke test: login + 1 presensi + buka halaman fitur yang di-deploy.

6. **Konfigurasi Auto-Start saat VPS Reboot & Rotasi Log PM2 (`pm2-logrotate`):**
   ```bash
   pm2 startup
   # Jalankan perintah 'sudo env PATH=...' yang direkomendasikan di terminal
   pm2 install pm2-logrotate
   pm2 set pm2-logrotate:max_size 10M
   pm2 set pm2-logrotate:retain 10
   pm2 set pm2-logrotate:compress true
   pm2 save
   ```
   *Catatan: Aplikasi menulis log terstruktur langsung ke `stdout` (`~/.pm2/logs/hris-out.log`) dan `stderr` (`~/.pm2/logs/hris-error.log`) tanpa membuat `/var/www/hris/logs/`, sehingga `pm2-logrotate` wajib aktif agar disk VPS tetap terjaga.*

7. **Larangan production:**
   `db:seed*`, `db:reset*`, `migrate reset/dev`, `db push --force-reset` /
   `--accept-data-loss`, `ALLOW_DESTRUCTIVE_SEED=1`, update mayor
   Prisma/Next tanpa panduan resmi, `kill [-9]` tanpa audit, `pm2 reload`
   untuk app ini, commit `.env`/`*.sql`/`storage`/`logs`.

---

## 5. Penjadwal Cron Produksi (VPS, bukan cron-job.org)

> Keputusan 2026-10-09: cron-job.org **dipensiunkan**. Satu-satunya penjadwal
> adalah crontab root VPS. Jangan membuat job cron-job.org baru untuk endpoint
> `/api/cron/*` — risiko double-fire (walau exactly-once log menahannya).

- **Wrapper:** `/usr/local/bin/hris-cron.sh` (`root:root`, `700`). Membaca
  `CRON_SECRET` dari `/var/www/hris/.env` (pola strip-kutip yang sama dengan
  §4.4), timeout curl 60 detik, log ke `/var/log/hris-cron.log`.
- **Jadwal (crontab root, zona Asia/Jakarta):**
  ```cron
  */15 * * * * /usr/local/bin/hris-cron.sh /api/cron/appointment-reminder
  0 7 * * * /usr/local/bin/hris-cron.sh /api/cron/daily-greeting
  5 7 * * * /usr/local/bin/hris-cron.sh /api/cron/meeting-task-reminder
  59 23 * * * /usr/local/bin/hris-cron.sh /api/cron/daily-recap
  ```
  `daily-recap` = rekap harian gabungan alat+kebersihan (tanpa foto) ke Top Reviewer SAJA, exactly-once per tanggal WIB (`daily_recap_email_logs`). Pratinjau manual: `POST /api/ga/recap/test-email` (WIG002, selalu ke email IT).
- **Audit sebelum menambah job:** `crontab -l`, `crontab -u server-wig -l`,
  `/etc/cron.d/`, `timedatectl` — VPS ini menampung banyak website, jangan
  timpa job tetangga (`dashboard-pm2-snapshot`, backup dashboard-infra 01:15).
- **Verifikasi:** `/usr/local/bin/hris-cron.sh /api/cron/appointment-reminder`
  harus respons `{"success":true,...}`; cek `tail /var/log/hris-cron.log`.
- Rotasi secret = ubah di 2 tempat: `.env` aplikasi + otomatis ikut (wrapper
  baca `.env` tiap eksekusi, jadi cukup `.env` saja).

