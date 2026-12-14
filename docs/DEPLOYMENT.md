# Production Deployment & VPS Operations (`sshwig`) — WITS

> **Purpose**: Prosedur deployment produksi ke VPS via `sshwig`, manajemen proses PM2, backup database/env, dan penjadwal cron produksi.  
> **Source of Truth**: Konfigurasi runtime produksi VPS (`nginx`, `pm2`, `crontab`, `/usr/local/bin/hris-cron.sh`), `package.json`, dan aturan operasional `sshwig`.  
> **Last Verified**: 2026-12-14  

Dokumen ini memisahkan seluruh prosedur operasional server produksi (**VPS `sshwig`**) dari alur pengembangan lokal agar panduan lokal di [WORKFLOWS.md](./WORKFLOWS.md) tetap ringkas dan aman.

---

## 1. Aturan Akses SSH Produksi (`sshwig`) — Wajib bagi Semua AI Agent

Akses SSH dari environment Windows lokal ke VPS produksi aplikasi menggunakan pintasan **`sshwig`** (`C:\Windows\System32\sshwig.bat`). Seluruh AI coding agent dan model wajib mematuhi aturan berikut tanpa pengecualian:

1. **Wajib Konfirmasi User**: Selalu minta konfirmasi eksplisit kepada user sebelum membuka koneksi atau menjalankan perintah apa pun melalui `sshwig`.
2. **Default Mode READ ONLY**: Selama belum ada perintah eksplisit dari user, akses `sshwig` **hanya boleh** dipakai dalam mode **READ ONLY** (audit status, cek log, cek konfigurasi).
3. **Dilarang Tindakan Mutasi / Destruktif**: Dilarang menjalankan deploy, `git pull`, `db:push`, `pm2 restart/delete`, `kill`, modifikasi database, atau perubahan file server sebelum mendapat perintah eksplisit dari user.

---

## 2. Peta Port & Layanan VPS

> **Peta port VPS (audit `ss` + `nginx -T`, 2026-10-06):** `hris` → **`3002`** (Nginx `hris.wijayainovasi.co.id` proxy ke `127.0.0.1:3002`), `dashboard-infra` → **`3000`** (pemilik sah, jangan direbut/dimatikan). Start `hris` **SELALU** dengan port eksplisit `-p 3002` seperti di bawah.  
> **Prinsip utama:** **audit dulu** (`ss`, `nginx`, `pm2 show`), **eksekusi kemudian** — jangan `kill`, `reset`, `seed`, atau `reload` tanpa bukti.

---

## 3. Prosedur Deployment Produksi (VPS `sshwig`)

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
   Pastikan tree bersih, tahu app apa di port berapa, dan vhost Nginx mengarah ke mana. Port `3002` harus kosong (atau ditempati `hris` sendiri yang memang mau di-restart). Pastikan `timedatectl` = `Asia/Jakarta (WIB, +0700)` dan NTP aktif (lihat [CONSTRAINTS.md](./CONSTRAINTS.md) §5).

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
   > Lint dan typecheck (`npm run lint`, `npx tsc --noEmit`) adalah kewajiban di environment lokal sebelum push ke `master`, bukan langkah deploy VPS.

4. **Skema database (preview dulu, tanpa `--force-reset` selamanya):**
   ```bash
   npx prisma validate
   export DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' .env | sed -e 's/^"//' -e 's/"$//' -e 's/\r$//')"
   npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script > /tmp/db-diff.sql
   cat /tmp/db-diff.sql
   ```
   Catatan `.env` berquote: nilai terbungkus `"..."`, jadi export mentah menghasilkan URL invalid (`P1013`). Selalu strip kutip seperti di atas.  
   Lanjut `db:push` **HANYA** bila diff aditif (`ADD COLUMN NULL`, `CREATE TABLE/INDEX`, `ALTER ... DEFAULT`). Bila ada `DROP`, hentikan.
   ```bash
   npm run db:push
   npx prisma generate
   ```
   Bila `db:push` memberi peringatan data-loss, jawab `N` dulu lalu verifikasi read-only (contoh: `SELECT DISTINCT` kolom yang di-cast; cek duplikat via `GROUP BY ... HAVING COUNT(*)>1`). Baru ulangi dan jawab `y`.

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

   Pakai `restart`/`delete+start` (bukan `reload`: mode fork + wrapper `npm` rawan race `EADDRINUSE`). Bila `EADDRINUSE`: JANGAN kill membabi buta — identifikasi penghuni (`ss -ltnp`, `ps -o pid,ppid,cmd -p <pid>`, `readlink /proc/<pid>/cwd`, cocokkan `proxy_pass` nginx). Hanya sentuh proses yang terbukti sisa `hris` sendiri.  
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

---

## 4. Larangan Keras di Produksi

Dilarang menjalankan atau menyimpan hal-hal berikut di server produksi:
- `db:seed*`, `db:reset*`, `migrate reset` / `migrate dev`
- `db push --force-reset` / `--accept-data-loss`, `ALLOW_DESTRUCTIVE_SEED=1`
- Update mayor Prisma/Next tanpa panduan resmi
- `kill [-9]` tanpa audit pemilik proses (`ss`, `ps`, `proxy_pass`)
- `pm2 reload` untuk aplikasi ini
- Commit `.env`, `*.sql`, `storage/`, atau `logs/` ke repository

---

## 5. Penjadwal Cron Produksi (VPS, bukan `cron-job.org`)

> Keputusan 2026-10-09: `cron-job.org` **dipensiunkan**. Satu-satunya penjadwal adalah `crontab` root VPS. Jangan membuat job `cron-job.org` baru untuk endpoint `/api/cron/*` — risiko *double-fire* (walau *exactly-once log* menahannya).

- **Wrapper:** `/usr/local/bin/hris-cron.sh` (`root:root`, `700`). Membaca `CRON_SECRET` dari `/var/www/hris/.env` (pola strip-kutip yang sama dengan §3.4), timeout curl 60 detik, log ke `/var/log/hris-cron.log`.
- **Jadwal (`crontab` root, zona `Asia/Jakarta`):**
  ```cron
  */15 * * * * /usr/local/bin/hris-cron.sh /api/cron/appointment-reminder
  0 7 * * * /usr/local/bin/hris-cron.sh /api/cron/daily-greeting
  5 7 * * * /usr/local/bin/hris-cron.sh /api/cron/meeting-task-reminder
  59 23 * * * /usr/local/bin/hris-cron.sh /api/cron/daily-recap
  ```
  `daily-recap` = rekap harian gabungan alat + kebersihan (tanpa foto) ke Top Reviewer SAJA, *exactly-once* per tanggal WIB (`daily_recap_email_logs`). Pratinjau manual: `POST /api/ga/recap/test-email` (WIG002, selalu ke email IT).
- **Audit sebelum menambah job:** `crontab -l`, `crontab -u server-wig -l`, `/etc/cron.d/`, `timedatectl` — VPS ini menampung banyak website, jangan timpa job tetangga (`dashboard-pm2-snapshot`, backup `dashboard-infra` `01:15`).
- **Verifikasi:** `/usr/local/bin/hris-cron.sh /api/cron/appointment-reminder` harus respons `{"success":true,...}`; cek `tail /var/log/hris-cron.log`.
- **Rotasi secret:** cukup ubah `CRON_SECRET` di `/var/www/hris/.env` aplikasi; wrapper otomatis membaca `.env` tiap eksekusi.

---

Untuk setup environment pengembangan lokal, referensi perintah `npm`, dan pengujian lokal, lihat [WORKFLOWS.md](./WORKFLOWS.md).
