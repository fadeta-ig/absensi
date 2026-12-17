# Workflows & Operational Commands — WITS (Wijaya Integrated Talent System)

> **Purpose**: Local development setup, npm scripts, and testing workflows.  
> **Source of Truth**: `package.json` scripts, local dev environment, and Vitest test suites.  
> **Last Verified**: 2026-12-17  

Dokumen ini memuat panduan pengembangan lokal, sinkronisasi & seeding basis data lokal, referensi perintah `npm`, dan pengujian otomatis. Untuk prosedur deployment produksi ke VPS (`sshwig`), manajemen PM2, backup, dan penjadwal cron produksi, lihat [DEPLOYMENT.md](./DEPLOYMENT.md).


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
   > 7 suite live-HTTP di `tests/api/` (`appointments`, `assets`, `attendance`, `auth`, `birthdaysDirect`, `master`, `users`) melakukan panggilan HTTP `fetch` nyata ke `http://localhost:3000/api` (via `apiTestHelper.ts`). Pastikan server Next.js aktif pada terminal terpisah (`npm run dev` atau `npm start`) sebelum mengeksekusi ke-7 suite tersebut; 34 suite lainnya di `tests/api/` menggunakan mock in-process.

---

## 4. Pre-Push Check & Rujukan Deployment Produksi

Sebelum melakukan `push` ke `master`, jalankan verifikasi kualitas dan pengujian di environment lokal:

```bash
npm run lint
npx tsc --noEmit
npm test -- --run
```

> **Catatan**: `npm test -- --run` hanya akan meloloskan 7 suite live-HTTP di `tests/api/` bila server dev/start aktif di port `3000`. Untuk verifikasi service & utilitas tanpa server HTTP, jalankan `npx vitest run tests/services/ tests/utils/`.

Seluruh prosedur operasional server produksi melalui **`sshwig`** (audit read-only pra-deploy, backup DB/env, preview diff skema, build produksi, manajemen PM2 port `3002`, serta penjadwal cron VPS) didokumentasikan terpisah di [DEPLOYMENT.md](./DEPLOYMENT.md).

