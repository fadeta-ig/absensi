# API Map & HTTP Contracts — WITS (Wijaya Integrated Talent System)

> **Purpose**: Peta rute API, struktur endpoint, dan kontrak payload HTTP.  
> **Source of Truth**: Route Handlers di `src/app/api/**/route.ts` dan middleware `src/lib/middleware/apiGuard.ts`.  
> **Last Verified**: 2026-12-30

Dokumen ini mendokumentasikan konvensi antarmuka API RESTful, pola guard otorisasi, struktur envelope data, dan direktori endpoint backend platform **WITS (Wijaya Integrated Talent System)**.

---

## 1. Konvensi & Protokol Envelope API

Endpoint backend memakai pola respons yang terstandarisasi pada helper `src/lib/middleware/apiGuard.ts`. Endpoint baru mengadopsi envelope `{ "success": true, "data": ... }`, sedangkan sejumlah endpoint domain/legacy mengembalikan payload JSON domain secara langsung — pertahankan bentuk respons masing-masing endpoint saat memodifikasi.

### A. Respons Sukses
```json
{
  "success": true,
  "data": {
    "id": "clx...",
    "...": "..."
  }
}
```

### B. Respons Error Standar (`apiGuard.ts`)
- **Validasi Input (`400 Bad Request` dari `validateBody`)**:
```json
{
  "error": "Data tidak valid",
  "details": ["Pesan validasi Zod 1", "Pesan validasi Zod 2"]
}
```
- **Error Umum (`400`/`401`/`403`/`404`/`409`/`422`/`500`)**:
```json
{
  "error": "Deskripsi kegagalan permintaan yang dapat dibaca manusia"
}
```
*(Catatan: beberapa endpoint domain seperti roster shift, koreksi presensi, dan cuti juga menyertakan field `code` opsional, dan `429` dari `rateLimit.ts` menyertakan `retryAfter`.)*

### C. Kode Status HTTP Standar
- `200 OK`: Permintaan berhasil diproses.
- `201 Created`: Entitas baru berhasil dibuat (misal pendaftaran aset atau pembuatan user baru).
- `400 Bad Request`: Format payload tidak valid atau parameter wajib tidak ada.
- `401 Unauthorized`: Cookie sesi tidak ditemukan, tidak aktif, atau tanda tangan JWT tidak valid (helper `unauthorizedResponse()` turut menghapus cookie `session`).
- `403 Forbidden`: Pengguna terautentikasi tetapi tidak memiliki permission yang diperlukan.
- `404 Not Found`: Sumber daya yang diminta tidak ditemukan di database.
- `409 Conflict`: Konflik status/duplikasi data (misal clock-in ganda, overlap roster, atau konflik pengajuan cuti).
- `413 Payload Too Large`: Ukuran body/berkas melebihi batas setting upload.
- `422 Unprocessable Entity`: Prasyarat bisnis/aktor tidak terpenuhi.
- `429 Too Many Requests`: Melampaui batas frekuensi percobaan (`rateLimit.ts`).
- `500 Internal Server Error`: Kesalahan yang tidak tertangani pada layer server atau database (`serverErrorResponse()`).

---

## 2. Mekanisme Proteksi Endpoint (`apiGuard.ts`)

Rute API tidak menggunakan wrapper HOF, melainkan memanggil helper prosedural yang diekspor dari `src/lib/middleware/apiGuard.ts` dan predikat izin dari `src/lib/permissions.ts`:

```typescript
import { NextRequest, NextResponse } from "next/server";
import {
  requireAuth,
  unauthorizedResponse,
  forbiddenResponse,
  validateBody,
  serverErrorResponse,
} from "@/lib/middleware/apiGuard";
import { canManageHr } from "@/lib/permissions";

export async function POST(request: NextRequest) {
  const session = await requireAuth();
  if (!session) return unauthorizedResponse();
  if (!canManageHr(session)) return forbiddenResponse();

  const parsed = await validateBody(request, mySchema);
  if ("error" in parsed) return parsed.error;

  try {
    const result = await myDomainService(parsed.data, session);
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    return serverErrorResponse("MyModulePOST", err, { userId: session.userId });
  }
}
```

- `requireAuth()` memanggil `getActiveSession()` dan mengembalikan `SessionPayload | null` (memuat `userId`, `username`, `employeeId`, `roles`, `permissions`, `sessionVersion`, dll.).
- Untuk request `multipart/form-data`, gunakan `parseFormData(request, context)` sebelum validasi file/field; untuk JSON manual, gunakan `parseJsonBody(request, context)` atau `validateBody(request, schema)`.
- Untuk modul Equipment, guard terkhusus tersedia di `src/lib/middleware/equipmentGuard.ts` (`requireGaEquipmentAdminAuth`, `requireEquipmentSettingsAuth`, `requireEmployeeEquipmentAuth`, `requireEquipmentPortalAuth`).
- Endpoint publik (seperti login atau ringkasan QR aset) tidak memanggil `requireAuth()`, tetapi tetap dapat memanggil `checkLoginRateLimit` / `checkRateLimit` dan `validateBody`.

---

## 3. Direktori & Pemetaan Endpoint API

### A. Autentikasi & Akun Pengguna (`/api/auth`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/auth/login` | `POST` | Publik | Otentikasi username/password (password dikecualikan dari sanitasi `<...>`/trim; rate limit `login:ip` 60/menit + `login:ip-account` 5/menit yang direset saat sukses), menyetel cookie `session` berdurasi seragam **24 jam** (`Cache-Control: private, no-store`), mengembalikan `roles`, `permissions`, `employeeId`, dan `landingPath`. |
| `/api/auth/logout` | `POST` | Publik / Auth | Menaikkan `sessionVersion` & menghapus challenge passkey aktif di server (revokasi JWT server-side), menghapus cookie `session`, dan mengirim `Cache-Control: private, no-store`. |
| `/api/auth/me` | `GET` | Autentikasi | Mengambil identitas sesi, daftar role, dan daftar permissions aktif (`Cache-Control: private, no-store`, Workbox `NetworkOnly`). |
| `/api/auth/profile` | `GET`, `PUT` | Autentikasi | Membaca profil pribadi (`Cache-Control: private, no-store`) dilengkapi `leaveBalance` otoritatif paralel dari `leaveBalanceService`; `PUT` hanya `phone` (foto avatar dikelola HR, kirim field lain → `400`). |
| `/api/auth/change-password` | `POST` | Autentikasi | Mengganti kata sandi (rate limit 5/menit per `(ip, userId)` + 30/menit/IP; password tanpa trim/strip `<...>`) dan secara atomik menaikkan `session_version` + mencabut passkey, challenge, dan push (`Cache-Control: private, no-store`). |
| `/api/auth/send-password` | `POST` | `hr.manage` (`canManageHr`) | Mengirimkan kredensial akun baru via email SMTP ke pegawai non-admin terkait (menolak `403` jika akun memegang role `SUPER_ADMIN`/`HR_ADMIN`/`GA_ADMIN`; gagal SMTP → `502` tanpa menimpa password lama; sukses → update password + `sessionVersion++` + cabut passkey/challenge/push secara atomik). |
| `/api/auth/passkeys/register-options` | `POST` | Autentikasi | Menerbitkan tantangan pendaftaran perangkat passkey (`residentKey: required`, `userVerification: required`). |
| `/api/auth/passkeys/register-verify` | `POST` | Autentikasi | Verifikasi atomik per `clientDataJSON.challenge` (`requireUserVerification: true`, payload `response` dikecualikan dari sanitasi) + simpan kredensial passkey (`CREATE_PASSKEY`, race duplikat `P2002` → `409`). |
| `/api/auth/passkeys` | `GET` | Autentikasi | Daftar perangkat passkey milik sendiri (metadata saja, `Cache-Control: private, no-store`). |
| `/api/auth/passkeys/[id]` | `DELETE` | Autentikasi | Cabut perangkat passkey milik sendiri (`REVOKE_PASSKEY`). |
| `/api/auth/passkeys/auth-options` | `POST` | Publik (rate-limit terpisah) | Tantangan login passkey (`userVerification: required`, anti-enumerasi tanpa `allowCredentials`, `Cache-Control: private, no-store`, bucket terpisah `passkey-auth-options-*` & `passkey-anon-options` 60/menit, cap DB 100/IP); username opsional — kosong = mode discoverable. |
| `/api/auth/passkeys/auth-verify` | `POST` | Publik (rate-limit terpisah) | Verifikasi passkey atomik per `clientDataJSON.challenge` (`requireUserVerification: true`, payload `response` tanpa sanitasi, bucket `login:ip-account` / `passkey-anon-verify` 30/menit) → cookie `session` berdurasi seragam **24 jam** (`LOGIN_PASSKEY`, `Cache-Control: private, no-store`) + `roles`, `permissions`, `employeeId`, `landingPath`. Tanpa username: identifikasi via credentialId + cross-check userHandle. |
| `/api/users` | `GET`, `POST`, `PATCH` | `user.manage` (`canManageUsers`) | Daftar (`GET`, `Cache-Control: private, no-store`, Workbox `NetworkOnly`), pembuatan, pembaruan (nonaktif atomik cabut passkey/challenge/push), dan reset password akun administratif `HR_ADMIN`/`GA_ADMIN` (tolak `SUPER_ADMIN` & self-reset `409`; gagal SMTP → `502` tanpa ubah DB; sukses → atomik cabut passkey/challenge/push). |

### B. Kehadiran & Presensi (`/api/attendance`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/attendance` | `GET` | Employee terkait / `hr.manage` | Mengambil riwayat log kehadiran pegawai atau seluruh kantor. Mendukung filter opsional `?employeeId=` (HR only), `?startDate=YYYY-MM-DD`, dan `?endDate=YYYY-MM-DD` (tanggal kalender tidak valid / `startDate > endDate` → `400`). Setiap record membawa metadata shift efektif pada tanggal record (`shiftDate`, `shiftId`, `shiftName`, jam shift, sumber, `isOvernight`) dari roster ber-tanggal/fallback/default. Tanpa foto base64 massal (flag `hasClockInPhoto/hasClockOutPhoto` membaca `clockInPhotoPath/clockOutPhotoPath` langsung dan membatasi cek sekunder hanya ke baris legacy base64); `Cache-Control: no-store`. |
| `/api/attendance` | `POST` | Employee terkait | Clock-in/out dengan body `{action: CLOCK_IN\|CLOCK_OUT, shiftDate: YYYY-MM-DD, photo, location?, offDayReason?}`. Server menghitung ulang target dari jam WIB; konflik stale/ganda → `409` (`ALREADY_COMPLETED`/`STATE_CHANGED` + konteks server). Clock-out selalu diterima; tanpa overtime otomatis. |
| `/api/attendance/correction` | `GET`, `POST`, `PATCH` | Employee sendiri / `WIG001` + `hr.manage` | Pengajuan koreksi (maks 1 PENDING per karyawan+tanggal; timestamp eksplisit `+07:00`, dukung clock-out H+1). Tanggal yang memiliki leave pending/approved ditolak (`409 LEAVE_CONFLICT`). List/approve semua hanya WIG001; karyawan hanya milik sendiri. Duplikat → `409 PENDING_EXISTS`. |
| `/api/attendance/network` | `GET` | Autentikasi | Konteks server WIB: `serverWibNow`, `serverWibDate`, `timeZone`, `shiftDate`, `activeMode`, `isOvernight`, `todaySchedule`, status Wi-Fi/bypass/shift. Selalu fresh (`NetworkOnly`, `no-store`). |
| `/api/attendance/photos/[id]?phase=clockIn\|clockOut` | `GET` | `hr.manage` | Mengambil satu foto presensi sebagai binary (`image/jpeg|png|webp`, `private, no-store`). ID tidak valid/fase salah → `404`/`400`. |
| `/api/attendance/shift-schedule?date=YYYY-MM-DD` | `GET` | Employee terkait | Jadwal shift milik sendiri pada tanggal tertentu (nama, jam, libur, overnight). Dipakai form koreksi untuk H+1 otomatis. |
| `/api/shifts/assignments?date=YYYY-MM-DD` | `GET` | `hr.manage` | Roster shift efektif per karyawan pada tanggal tertentu. Error membawa `code` (`INVALID_RANGE`). |
| `/api/shifts/assignments/timeline?from=YYYY-MM-DD&days=N` | `GET` | `hr.manage` | Timeline roster N hari (1–31, default 7): sel shift per karyawan per tanggal + daftar assignment berjalan/mendatang. |
| `/api/shifts/assignments` | `POST` | `hr.manage` | Bulk roster (maks 200): `{assignments: [{employeeId, shiftId, effectiveFrom, effectiveTo?}], replaceFuture?, dryRun?}`. Baris lama yang mencakup awal periode dipotong (truncate); sisa ekornya disambung ulang (split). Baris yang dimulai di dalam periode: riwayat (< hari ini) selalu konflik, masa depan konflik kecuali `replaceFuture: true` (diganti/dipangkas awalnya). Semua konflik dikumpulkan lalu ditolak sekaligus `409 OVERLAP` + `details`. `dryRun: true` mengembalikan rencana (`plan` per item + shift `after` periode) tanpa menyimpan (`200`). Sukses apply → `201` + audit `ROSTER_ASSIGN_BULK`. |
| `/api/shifts/assignments` | `PATCH` | `hr.manage` | Ubah tanggal akhir (eksklusif) satu assignment: `{employeeId, effectiveFrom, effectiveTo \| null}`. Akhir lama/baru tidak boleh < hari ini dan tidak boleh melewati awal assignment berikutnya (`409 OVERLAP`). Audit `ROSTER_UPDATE_END`. |
| `/api/shifts/assignments` | `DELETE` | `hr.manage` | Batalkan satu assignment yang dimulai hari ini atau setelahnya:
`{employeeId, effectiveFrom}`. Assignment sebelumnya yang terpotong tepat pada tanggal mulai dibuka kembali hingga akhir assignment yang dibatalkan; bila penerus bershift sama dan bersambung, keduanya digabung (merge). Audit `ROSTER_CANCEL`. |
| `/api/shifts/smart-rotation` | `GET`, `PUT` | `hr.manage` (`PUT` khusus `WIG001`) | Daftar karyawan peserta Rotasi 3-Shift (Pilih Shift di Kamera Presensi, `attendance.smartShiftEmployees`, default `ID-26100110` & `ID-26070101`). `PUT {employeeIds: string[]}` hanya oleh `WIG001` + `hr.manage`; audit `UPDATE_SMART_SHIFT_EMPLOYEES`. |
| `/api/employee/shift-schedule?days=14` | `GET` | `employee.self` | Jadwal shift N hari (1-31, default 14) untuk employee yang login: tanggal, hari, nama/jam shift, libur, lintas-hari, sumber. Param opsional `start=YYYY-MM-DD` (default hari ini WIB) untuk jendela patokan cuti tahunan lintas bulan/tahun. |

### C. Manajemen Karyawan (`/api/employees`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/employees` | `GET`, `POST`, `PUT` | `GET`: Autentikasi (`status !== "active"` wajib `hr.manage`); `POST`, `PUT`: `hr.manage` (`canManageHr`) | Katalog master karyawan, penambahan pegawai baru (mencatat `OPENING_BALANCE` ke `leave_balance_ledgers`), dan pembaruan profil (`PUT` tidak menerima mutasi `usedLeave` agar tidak menimpa saldo cuti dengan nilai basi; perubahan `totalLeave` mencatat `ENTITLEMENT_UPDATE`). |
| `/api/employees/[id]` | `GET` | `hr.manage` (`canManageHr`) | Detail data lengkap 1 karyawan (termasuk ringkasan saldo cuti otoritatif `leaveBalance` dari `getEmployeeLeaveSummary`, aset dipegang, dokumen, dan data privat). |
| `/api/employees/[id]/documents` | `GET`, `POST` | `hr.manage` (`canManageHr`) | Pengelolaan dokumen arsip kepegawaian (KTP, Ijazah, CV); hapus per item melalui `DELETE /api/employees/[id]/documents/[documentId]`. |
| `/api/employees/[id]/status` | `GET`, `PATCH` | `hr.manage` (`canManageHr`) | Membaca riwayat (`GET`) dan mengubah status aktif/nonaktif pegawai (`PATCH`); perubahan status akun ber-role admin (`SUPER_ADMIN`/`HR_ADMIN`/`GA_ADMIN`) mewajibkan izin `user.manage` (`403` bila tidak dimiliki; `409` untuk super admin aktif terakhir). |
| `/api/employees/[id]/avatar` | `PUT` | WIG001 + `hr.manage` | Unggah/hapus PAS foto karyawan (`{avatarUrl: data-URL JPG/PNG/WebP \| null}`); berkas lama tidak dihapus; audit `UPDATE_AVATAR`. |
| `/api/employees/import` | `POST` | `hr.manage` (`canManageHr`) | Batch import data pegawai dari file lembar kerja Excel (menolak `403` bila baris impor mencoba mengubah status aktif/nonaktif akun ber-role admin). |
| `/api/employees/import/template`| `GET` | `hr.manage` (`canManageHr`) | Mengunduh template spreadsheet resmi untuk import data massal. |

### D. General Affairs & Manajemen Aset (`/api/assets`, `/api/ga`)
Seluruh endpoint aset, tiket GA, dan kartu SIM memeriksa izin lewat `@/lib/permissions` dan helper `src/lib/services/assets/access.ts` (`isGaOperator` = `ga.manage` tanpa `hr.manage` untuk mutasi GA & visibilitas `COMPANY_OWNED`; `canReadGaAssets` = `asset.read || ga.manage || hr.manage` untuk akses baca) serta memetakan pelanggaran aturan domain (`AssetDomainError`) ke `400`/`404`/`409` dengan pesan Bahasa Indonesia.

| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/assets` | `GET`, `POST` | `canReadGaAssets` / `isGaOperator` | Katalog seluruh aset korporat (`GET`, menyembunyikan `COMPANY_OWNED` dari HR/non-GA) dan pendaftaran aset baru (`POST`). |
| `/api/assets/[id]` | `GET`, `PUT`, `DELETE` | `canReadGaAssets` / `isGaOperator` | Detail inventaris aset (tolak `COMPANY_OWNED` untuk non-GA), pembaruan data perangkat, dan penghapusan aset beserta berkas BAST fisiknya. |
| `/api/assets/stats` | `GET` | `canReadGaAssets` | Statistik agregat aset, total nilai, rincian kategori, dan peringatan kedaluwarsa berbasis tanggal WIB (`COMPANY_OWNED` disembunyikan dari non-GA). |
| `/api/assets/history` | `GET` | `canReadGaAssets` | Riwayat mutasi dan daftar dokumen BAST suatu aset (`?assetId=...`; tolak `COMPANY_OWNED` untuk non-GA). |
| `/api/assets/assign` | `POST` | `isGaOperator` | Serah terima aset secara atomik (`prisma.$transaction`) ke `EMPLOYEE`, `FORMER_EMPLOYEE`, `TEAM`, atau pengembalian ke `GA_POOL`. |
| `/api/assets/bast` | `POST` | `ga.manage` / `hr.manage` | Unggah berkas pindaian BAST ke disk (`storage/bast-documents/`) dengan validasi magic-byte & ukuran (tolak `COMPANY_OWNED` untuk non-GA). |
| `/api/assets/bast/[id]` | `GET`, `DELETE` | `canReadGaAssets` / (`ga.manage` / `hr.manage`) | Mengunduh berkas BAST dari disk (`storage/bast-documents/`) dengan fallback `MediumBlob` data lama, atau menghapus dokumen BAST (`DELETE`). |
| `/api/assets/[id]/inspect` | `GET`, `POST` | `canReadGaAssets` / `isGaOperator` | Riwayat (`GET`) dan penyimpanan atomik audit checklist inspeksi fisik kondisi aset (`POST`). |
| `/api/assets/[id]/maintenance` | `GET`, `POST` | `canReadGaAssets` / `isGaOperator` | Riwayat (`GET`) dan pencatatan servis vendor (`POST`), termasuk validasi URL nota `http/https` dan pemulihan status berdasarkan `holderType`. |
| `/api/assets/[id]/retire` | `POST` | `isGaOperator` | Menonaktifkan (*retire*) aset secara atomik (`prisma.$transaction`), melepas pemegang saat ini ke `GA_POOL` dan mencatat riwayat `retired`. |
| `/api/assets/categories` | `GET`, `POST` | `canReadGaAssets` / `isGaOperator` | Pengelolaan kategori aset dan kode awalan alfanumerik (`1-5` karakter). |
| `/api/assets/categories/[id]` | `PUT`, `DELETE` | `isGaOperator` | Ubah nama/awalan kategori (`PUT`) atau hapus kategori yang tidak terhubung dengan aset mana pun (`DELETE`). |
| `/api/assets/bulk` | `POST` | `isGaOperator` | Impor massal hingga 300 aset ke `GA_POOL` secara atomik dengan riwayat awal `registered`. |
| `/api/assets/export` | `GET` | `canReadGaAssets` | Ekspor data aset (`.xlsx`) dengan label Bahasa Indonesia, tanggal WIB, sanitasi formula sel, dan header `private, no-store`. |
| `/api/assets/qr` | `GET` | `canReadGaAssets` | Menghasilkan gambar PNG kode QR aset (`?assetId=...`) dengan header `private, max-age=3600` (tolak `COMPANY_OWNED` untuk non-GA). |
| `/api/public/assets/[id]` | `GET` | Publik | Ringkasan publik aset (`Cache-Control: no-store`, menyembunyikan `COMPANY_OWNED` dan data finansial) untuk halaman `/scan/[id]`. |
| `/api/ga/tickets` | `GET`, `POST`, `PUT` | `canManageGa \|\| canManageHr` (`GET`) / `isGaOperator` (`POST`, `PUT`) | Daftar tiket aset/SIM (`GET`, dukung `?countPendingOnly=1` untuk badge sidebar GA), pembuatan tiket internal GA `GA_TASK` (`POST`, opsional langsung delegasi), dan tindak lanjut/penyelesaian langsung/ambil alih oleh `WIG002` (`PUT`, otomatis membatalkan task delegasi aktif bila diambil alih/ditutup). |
| `/api/ga/tickets/[id]` | `DELETE` | `isGaOperator` | Menghapus tiket aset secara atomik beserta membatalkan task `ASSET_TICKET` aktif di `My Task` dan memberi notifikasi penerima lama. |
| `/api/ga/tickets/[id]/delegate` | `POST`, `PATCH` | `isGaOperator` | Mendelegasikan / memindahkan delegasi tiket ke 1 karyawan aktif (`POST`, membuat `MeetingTask` sumber `ASSET_TICKET` berstatus `OPEN` + tenggat WIB; menolak aset `COMPANY_OWNED`) atau memperpanjang tenggat tugas delegasi (`PATCH`, maks 2 sekuens). |
| `/api/ga/tickets/recipients` | `GET` | `isGaOperator` | Daftar karyawan internal aktif untuk picker delegasi tiket di `/ga/tickets`. |
| `/api/employee/assets` | `GET`, `POST` | Employee (`session.employeeId`) | Membaca inventaris aset pribadi, kartu SIM yang dipegang, serta tiket aset milik karyawan lengkap dengan stepper progres, info delegasi/tenggat, dan timeline kronologis dari `audit_logs` & `meeting_tasks` (`GET`), atau mengajukan tiket permintaan baru / laporan kerusakan (`POST`). |
| `/api/employee/asset-tasks/capabilities` | `GET` | `employee.self` | Cek ringan `{ hasAccess, openCount }` apakah karyawan pernah/sedang menerima delegasi tiket aset (gating otomatis menu **Penanganan Aset**). |
| `/api/employee/asset-tasks` | `GET` | `employee.self` | Daftar tiket aset/SIM yang didelegasikan ke karyawan yang login (aset tersanitasi tanpa harga beli/`COMPANY_OWNED`). |
| `/api/employee/asset-tasks/[id]` | `GET` | `employee.self` | Detail tiket delegasi beserta informasi aset (plus 3 riwayat servis/inspeksi terakhir tanpa biaya) atau kartu SIM terkait. |
| `/api/employee/asset-tasks/[id]/complete` | `POST` | `employee.self` | Penyelesaian 1-tahap tugas delegasi (`multipart/form-data`: catatan wajib ≥5 karakter + 0–5 lampiran opsional JPG/PNG/WEBP/PDF) yang sinkron atomik dengan `My Task` (`SELESAI`) & `AssetTicket` (`RESOLVED`) + WebPush ke `WIG002` & pelapor. |
| `/api/sim-cards` | `GET`, `POST` | `canReadGaAssets` / `isGaOperator` | Manajemen inventaris kartu SIM korporat (duplikat nomor `P2002` dan tanggal/karyawan tidak valid dipetakan ke `400`). |
| `/api/sim-cards/[id]` | `GET`, `PUT`, `DELETE` | `canReadGaAssets` / `isGaOperator` | Detail, pembaruan, dan penghapusan data kartu SIM korporat disertai audit log. |

Endpoint Inspeksi Harian memakai boundary yang lebih sempit: administrasi GA memerlukan username `WIG002` sekaligus permission `ga.manage`; endpoint petugas memerlukan `cleaning.execute`; endpoint tanda tangan employee memvalidasi reviewer yang ditetapkan.

| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/ga/cleaning/templates` | `GET`, `POST`, `PATCH` | WIG002 + `ga.manage` | Membaca dan mengelola template inspeksi. |
| `/api/ga/cleaning/template-items` | `GET`, `POST`, `PATCH` | WIG002 + `ga.manage` | Mengelola item pada template inspeksi. |
| `/api/ga/cleaning/rooms` | `GET`, `POST`, `PATCH` | WIG002 + `ga.manage` | Mengelola ruangan dan template yang dipakai. |
| `/api/ga/cleaning/assignments` | `GET`, `POST`, `PATCH` | WIG002 + `ga.manage` | Membaca, menjadwalkan, mengakhiri, membatalkan, atau mengganti penugasan petugas. |
| `/api/ga/cleaning/assignments/available-users` | `GET` | WIG002 + `ga.manage` | Mencari akun internal/outsource yang memenuhi syarat penugasan. |
| `/api/ga/cleaning/outsource-users` | `GET`, `POST` | WIG002 + `ga.manage` | Membaca akun outsource milik pengelola dan membuat akun tanpa relasi employee; password wajib 8–128 karakter. |
| `/api/ga/cleaning/checklists` | `GET` | WIG002 + `ga.manage` | Membaca detail checklist inspeksi untuk pemantauan GA. |
| `/api/ga/cleaning/recap` | `GET` | WIG002 + `ga.manage` | Membaca matriks rekap bulanan per ruangan. |
| `/api/ga/cleaning/unavailable-candidates` | `GET` | WIG002 / topViewer | Usulan kunci permanen read-only: item yang diklaim tidak ada ≥ minDays hari (`?month=YYYY-MM&minDays=`, default 5, clamp 2–31). |
| `/api/ga/cleaning/approvals` | `GET`, `POST` | WIG002 + `ga.manage` | Membaca atau menetapkan reviewer persetujuan bulanan. |
| `/api/ga/cleaning/approvals/reviewers` | `GET` | WIG002 + `ga.manage` | Mencari employee internal yang dapat menjadi reviewer. |
| `/api/ga/cleaning/approvals/reopen` | `POST` | WIG002 + `ga.manage` | Membuka kembali tanda tangan dengan alasan dan audit trail. |
| `/api/ga/cleaning/approvals/export-pdf` | `GET` | WIG002 + `ga.manage` | Menyediakan data ekspor PDF persetujuan bulanan. |
| `/api/ga/cleaning/settings/top-viewer` | `GET`, `PUT` | WIG002 + `ga.manage` | Penunjukan tunggal LEGACY (fallback baca). |
| `/api/ga/cleaning/settings/top-viewers` | `GET`, `POST`, `DELETE` | WIG002 + `ga.manage` | Daftar atasan tertinggi max 5 (POST set penuh, duplikat/ke-6 ditolak, nonaktif/outsource 422; DELETE `?id=`). |
| `/api/ga/cleaning/overview` | `GET` | WIG002 / reviewer / topViewer | Baca agregat pantauan semua ruangan (read-only). |
| `/api/ga/inspections/summary` | `GET` | `ga.manage` + guard per domain (WIG002 / topViewer Ruangan / topViewer Peralatan) | Agregat read-only harian & bulanan untuk hub `/ga/inspections` (Inspeksi Ruangan, Inspeksi Peralatan, dan cakupan Akun Outsource; seksi yang tidak diotorisasi dikembalikan `null`). |
| `/api/cleaning/rooms` | `GET` | `cleaning.execute` | Daftar ruangan yang efektif untuk petugas pada tanggal WIB hari ini. |
| `/api/cleaning/checklists` | `GET`, `POST` | `cleaning.execute` | Membaca atau membuat snapshot checklist harian ruangan yang ditugaskan. |
| `/api/cleaning/checklist-items/[id]` | `PATCH` | `cleaning.execute` | Mengubah status item checklist pada tanggal WIB hari ini; tepat satu dari `{isComplete}` / `{isUnavailable}` (tri-state Belum/Selesai/Tidak ada). |
| `/api/employee/cleaning/approvals` | `GET` | Employee reviewer | Daftar dan detail persetujuan yang ditugaskan kepada employee aktif. |
| `/api/employee/cleaning/approvals/sign` | `POST` | Employee reviewer | Menandatangani persetujuan untuk role reviewer yang ditetapkan. |
| `/api/ga/equipment/templates` | `GET`, `POST`, `PATCH` | WIG002 / PIC scope `templates` (`GET` juga `units`) | Template inspeksi alat + item (flag foto wajib per item). |
| `/api/ga/equipment/template-items` | `POST`, `PATCH`, `DELETE` | WIG002 / PIC scope `templates` | Kelola item template (hapus aman: snapshot riwayat dipertahankan). |
| `/api/ga/equipment/units` | `GET`, `POST`, `PATCH` | WIG002 / PIC scope `units` (`GET` juga topViewer & PIC `products`/`assignments`) | Master alat/mesin (tanpa reviewer per unit). |
| `/api/ga/equipment/products` | `GET`, `POST` | WIG002 / PIC scope `products` (`GET` juga `assignments`) | Daftar (`?company=WIG\|MKI`) & tambah produk alat per perusahaan. |
| `/api/ga/equipment/products/[id]` | `PATCH`, `DELETE` | WIG002 / PIC scope `products` | Ubah nama atau hapus produk (cascade `equipment_product_tools`). |
| `/api/ga/equipment/products/[id]/tools` | `GET`, `POST` | WIG002 / PIC scope `products` (`GET` juga `assignments`) | Checklist unit sesuai perusahaan produk & simpan pemetaan (`equipmentUnitIds`, maks 200). |
| `/api/ga/equipment/assignments` | `GET`, `POST`, `PATCH` | WIG002 / PIC scope `assignments` | List + penugasan employee internal (gerbang modul); `unitId` null = global; `POST {unitIds[]}` bulk parsial (`created` + `skipped` beralasan, semua-skip → `409`); `PATCH` akhiri satu / `{assignmentIds[]}` akhiri massal parsial / edit baris aktif (unit/karyawan/tanggal, riwayat berakhir terkunci). |
| `/api/ga/equipment/qc-members` | `GET`, `POST` | WIG002 / PIC scope `assignments` (anti self-add) | Daftar employee QC per perusahaan (`?company=WIG\|MKI`, maks 20/perusahaan). |
| `/api/ga/equipment/settings/top-viewers` | `GET`, `POST` | WIG002 / PIC scope `atasan` (anti self-add) | Atasan tertinggi maks 5 global (baca rekap/monitor, penerima email rekap). |
| `/api/ga/equipment/settings/approver` | `GET`, `POST` | WIG002 / PIC scope `atasan` (anti self-add) | Daftar approver final per perusahaan (`?company=WIG\|MKI`, maks 5/perusahaan, kuorum 1, `equipment.approvers.{WIG\|MKI}`). |
| `/api/ga/equipment/settings/delegates` | `GET`, `POST` | **WIG002 + `ga.manage` only** | Kelola PIC delegasi pengaturan alat (`equipment.settingsDelegates`, maks 10, per-tab scope + opsional `expiresOnWibDate` WIB inklusif). |
| `/api/ga/equipment/eligible-outsource` | `GET` | WIG002 / PIC scope `assignments`/`atasan` | Daftar akun OS aktif ber-RBAC sesuai `?role=operator\|qc\|approver` untuk picker penugasan/QC/approver. |
| `/api/ga/outsource-users` | `GET`, `POST` | **WIG002 + `ga.manage` only** | Daftar (`GET`, `Cache-Control: private, no-store`, Workbox `NetworkOnly`, filter `?q=&status=&module=`) & buat akun Outsource (OS) beserta matriks RBAC E-Checklist (`OUTSOURCE_USER` + modul dipilih). |
| `/api/ga/outsource-users/[id]` | `PATCH`, `DELETE` | **WIG002 + `ga.manage` only** | Ubah profil/status aktif/RBAC OS (nonaktif otomatis akhiri penugasan & putus sesi) atau hapus permanen khusus akun tanpa riwayat (`409` jika punya riwayat). |
| `/api/ga/outsource-users/[id]/reset-password` | `POST` | **WIG002 + `ga.manage` only** | Setel ulang kata sandi akun OS & putus sesi lama (`sessionVersion` increment). |
| `/api/outsource/capabilities` | `GET` | `outsource.portal` | Kapabilitas ringan untuk gating sidebar & beranda portal terisolasi `/outsource/*` (`Cache-Control: private, no-store`, Workbox `NetworkOnly`). |
| `/api/ga/equipment/recap` | `GET` | WIG002 / atasan | Rekap inspeksi + ringkasan status (filter unit/status `OPEN\|SUBMITTED\|DONE\|APPROVED`/perusahaan/produk/tanggal). |
| `/api/ga/equipment/inspections/[id]` | `GET` | WIG002 / atasan | Drill-down detail + foto (read-only). |
| `/api/ga/equipment/evidence` | `GET` | WIG002 / atasan | List foto dokumentasi per inspeksi (`?inspectionId=`, drill-down rekap). |
| `/api/ga/equipment/evidence/[id]` | `GET` | WIG002 / atasan | Serve berkas foto bukti. |
| `/api/ga/equipment/qc-evidence` | `GET` | WIG002 / atasan | List foto QC per inspeksi (`?inspectionId=`, drill-down rekap). |
| `/api/ga/equipment/qc-evidence/[id]` | `GET` | WIG002 / atasan | Serve berkas foto QC. |
| `/api/employee/equipment/products` | `GET` | `requireEquipmentPortalAuth` (`employee.self` / `outsource.portal` + modul) | Daftar produk aktif sesuai cakupan perusahaan sesi (`?company=WIG\|MKI`). |
| `/api/employee/equipment/products/[id]/tools` | `GET` | `requireEquipmentPortalAuth` (`employee.self` / `outsource.portal` + modul) | Daftar alat aktif pada produk dengan flag `assigned` (eksekusi vs read-only). |
| `/api/employee/equipment/units` | `GET` | `requireEquipmentPortalAuth` + ditugaskan (`equipment.execute` untuk OS) | Unit yang ditugaskan + info terakhir dicek (`?productId=`). |
| `/api/employee/equipment/units/[unitId]/history` | `GET` | `requireEquipmentPortalAuth` + ditugaskan/QC/approver/atasan | Riwayat inspeksi satu unit lintas pelaksana (read-only, 20 terakhir). |
| `/api/employee/equipment/capabilities` | `GET` | `employee.self` | Kapabilitas ringan untuk gating menu (`canExecute/canReview/canTopView/canApprove` + cakupan perusahaan). |
| `/api/employee/equipment/overview` | `GET` | WIG002 / atasan (`equipment.topViewers` atau OS `equipment.overview`) | Rekap pantauan lintas unit + ringkasan (filter unit/status/tanggal). |
| `/api/employee/equipment/inspections` | `GET`, `POST` | Ditugaskan (`employee.self` / OS `equipment.execute`) | Mulai checklist unit yang ditugaskan (`POST {unitId}`) + riwayat milik sendiri (filter `?status=OPEN/SUBMITTED/DONE/APPROVED`). |
| `/api/employee/equipment/inspections/[id]` | `GET` | Terlibat (`requireEquipmentPortalAuth`) | Detail inspeksi + item + foto + info QC. |
| `/api/employee/equipment/inspections/[id]/submit` | `POST` | Pelaksana (`employee.self` / OS `equipment.execute`) | Kirim hasil (gate: semua dinilai + foto wajib lengkap). |
| `/api/employee/equipment/inspections/[id]/cancel` | `POST` | Pemulai (`employee.self` / OS `equipment.execute`) | Batalkan checklist Berjalan (`OPEN → CANCELLED`, riwayat dipertahankan). |
| `/api/employee/equipment/items/[itemId]` | `PATCH` | Pelaksana (`employee.self` / OS `equipment.execute`) | Nilai Lulus/Gagal + catatan. |
| `/api/employee/equipment/evidence` | `GET`, `POST` | Terlibat (`requireEquipmentPortalAuth`) | List + upload foto dokumentasi per inspeksi (`?inspectionId=`, maks 5). |
| `/api/employee/equipment/evidence/[id]` | `GET` | Terlibat (`requireEquipmentPortalAuth`) | Serve berkas foto. |
| `/api/employee/equipment/approvals` | `GET` | Anggota QC (`employee.self` / OS `equipment.qc`) | Antrean QC: semua SUBMITTED, terbaru di atas. |
| `/api/employee/equipment/approvals/done` | `POST` | Anggota QC (`employee.self` / OS `equipment.qc`) | DONE + catatan opsional; riwayat mencatat checked-by QC. |
| `/api/employee/equipment/approvals/approve` | `POST` | Approver terdaftar (`equipment.approvers`, kuorum 1; internal / OS `equipment.approve`) | `DONE → APPROVED` final; satu arah tanpa reject. |
| `/api/employee/equipment/approvals/pending-approval` | `GET` | Approver terdaftar (internal / OS `equipment.approve`) | Antrean + riwayat: `?status=DONE/APPROVED/ALL&from=&to=` (tanggal WIB inklusif; DONE=checkedAt, APPROVED=approvedAt; tanpa tanggal = semua backlog). |
| `/api/employee/equipment/qc-evidence` | `GET`, `POST` | Terlibat (`requireEquipmentPortalAuth`) | List + upload foto QC (opsional, maks 5 per inspeksi). |
| `/api/employee/equipment/qc-evidence/[id]` | `GET` | Terlibat (`requireEquipmentPortalAuth`) | Serve berkas foto QC. |
| `/api/ga/greeting-settings` | `GET`, `POST` | WIG001 (`hr.manage`), WIG002 (`ga.manage`), atau karyawan editor terpilih | Daftar dan tambah aturan sapaan beranda employee. Setiap aturan: `name`, `greeting`, `subGreeting`, `authorName?` (opsional, maks 120), `startTime`/`endTime` (`HH:MM`, lintas hari bila selesai < mulai), `repeatWeekly` + `daysOfWeek` atau `specificDate`, `priority`, `isActive`. Cache baca 60 detik. |
| `/api/ga/greeting-settings/[id]` | `PUT`, `DELETE` | WIG001, WIG002, atau karyawan editor terpilih | Ubah atau hapus satu aturan sapaan. `404` bila aturan tidak ditemukan. |
| `/api/ga/greeting-settings/quotes` | `GET` | WIG001, WIG002, atau karyawan editor terpilih | Daftar quotes kiriman karyawan dari Stressmeter untuk kurasi & penjadwalan (`status`, `schedule=ACTIVE|SCHEDULED|EXPIRED`, `slot` termasuk `CUSTOM`, `search`, `page`, `limit`, `includePreview=1`), disertai `counts` per status & jadwal live (`ALL/PENDING/APPROVED/REJECTED/ACTIVE/SCHEDULED/EXPIRED`), `todayWib`, peta tayang 7 hari `upcomingPreview`, indikator `overlapCount`, dan identitas pengirim (`submitterName`, `employeeId`, `departmentName`) tanpa skor bintang Stressmeter (`Cache-Control: private, no-store`). |
| `/api/ga/greeting-settings/quotes/[id]` | `PATCH`, `DELETE` | WIG001, WIG002, atau karyawan editor terpilih | Kurasi/ubah/jadwalkan (`quote`, `greeting?`, `authorName?`, `slot`, `startTime?`, `endTime?`, `displayStartDate?`, `displayEndDate?`, `status`) atau hapus satu quotes karyawan. `404` bila tidak ditemukan; membatalkan cache quotes aktif. |
| `/api/ga/greeting-settings/quotes/bulk` | `PATCH`, `DELETE` | WIG001, WIG002, atau karyawan editor terpilih | Penjadwalan & kurasi massal atomik (`1–50` IDs): `mode: "rolling"` (estafet tanggal berurutan per quote dengan `startDate`, `daysPerQuote`, `skipDaysMode: NONE|SUNDAY|WEEKEND`, preset/jam custom), `mode: "uniform"` (status + jam + rentang tanggal seragam), `mode: "status_only"` (sembunyikan/tampilkan massal), serta `DELETE` hapus massal. Membatalkan cache quotes aktif. |
| `/api/ga/greeting-settings/editor` | `GET`, `PUT` | WIG002 + `ga.manage` | Penunjukan satu karyawan internal aktif yang boleh ikut mengelola aturan & kurasi quotes; `employeeId: null`/kosong mengosongkan (eksklusif WIG002). |
| `/api/employee/greeting` | `GET` | `employee.self` | Aturan sapaan aktif + quotes karyawan disetujui (`quotes`, hanya field tampilan) + `canEditGreeting` untuk beranda employee (`Cache-Control: no-store`). Client memilih sapaan memakai jam/tanggal WIB dari konteks presensi. |

### E. Green Meeting (`/api/green-meeting`)

Semua endpoint memerlukan sesi aktif. Endpoint baca tersedia bagi pengguna terautentikasi untuk transparansi internal. Operasi mutasi memanggil `canManageGreenMeeting()` dan hanya menerima pengguna dengan `ga.manage`, role `GA_ADMIN`, atau override `SUPER_ADMIN`; HR biasa dan karyawan tidak dapat melakukan mutasi.

| Rute | Metode | Akses | Deskripsi |
|---|---|---|---|
| `/api/green-meeting/config` | `GET` | Autentikasi | Membaca konfigurasi dan flag `canManage`. |
| `/api/green-meeting/config` | `PATCH` | GA / Super Admin | Mengubah ruangan/jam default, hari libur mingguan, dan kuota perpanjangan. |
| `/api/green-meeting/units` | `GET` | Autentikasi | Membaca departemen peserta beserta divisinya. |
| `/api/green-meeting/units` | `PATCH` | GA / Super Admin | Mengaktifkan/menonaktifkan partisipasi departemen (soft-exclude, riwayat presensi utuh); body kosong ditolak 400. |
| `/api/green-meeting/sessions?date=YYYY-MM-DD` | `GET` | Autentikasi | Read-only: mengambil sesi tanggal tertentu beserta info off-day; 404 bila belum ada, tanggal kalender divalidasi. |
| `/api/green-meeting/sessions` | `POST` | GA / Super Admin | Mengambil/membuat sesi berdasarkan tanggal payload yang divalidasi. |
| `/api/green-meeting/sessions` | `PATCH` | GA / Super Admin | Mengubah ruangan, jam mulai, atau atribut sesi yang divalidasi. |
| `/api/green-meeting/attendance` | `PATCH` | GA / Super Admin | Mengubah satu presensi per-orang (`HADIR`, `ALPA`); izin dicatat di level dept/divisi. |
| `/api/green-meeting/attendance` | `POST` | GA / Super Admin | Aksi massal `MARK_ALL_PRESENT`, `MARK_SELECTED_PRESENT`, atau `MARK_SELECTED_ALPA`; aksi per-orang wajib `attendanceIds` minimal 1. |
| `/api/green-meeting/notes` | `GET` | Autentikasi | Mengambil tugas aktif (`?activeTasks=true`, opsional `&includeCompleted=true` untuk Selesai/Dibatalkan) atau tugas relevan berdasarkan `departmentId`, `divisionId`, dan `employeeId`; non-manager selalu di-scope ke datanya sendiri. |
| `/api/green-meeting/notes` | `POST` | GA / Super Admin | Membuat butir tugas (`type` wajib `TUGAS`; `INFORMASI` ditolak 400, arsip read-only); tugas wajib Deadline 1 (tanggal kalender valid). |
| `/api/green-meeting/notes` | `PATCH` | GA / Super Admin | Mengubah status tugas bertipe Tugas (arsip `INFORMASI` ditolak); 404 bila catatan tidak ada. |
| `/api/green-meeting/notes/[id]` | `PATCH` | GA / Super Admin | Mengoreksi isi/DARI/KEPADA/deadline notulensi dengan alasan wajib; tolak konversi menjadi `INFORMASI`; update atomik menyimpan snapshot revisi dan audit log. |
| `/api/green-meeting/notes/[id]/revisions` | `GET` | GA / Super Admin | Membaca riwayat revisi append-only suatu notulensi; ID divalidasi. |
| `/api/green-meeting/deadlines` | `POST` | GA / Super Admin | Menambah perpanjangan deadline beserta alasan dengan batas kuota konfigurasi; tolak status SELESAI/DIBATALKAN dan tanggal tak monotonik; tanggal kalender divalidasi. |
| `/api/green-meeting/holidays` | `GET` | Autentikasi | Membaca tanggal libur khusus. |
| `/api/green-meeting/holidays` | `POST`, `DELETE` | GA / Super Admin | Menambah (tanggal valid, bukan lampau; duplikat 409) atau menghapus (404 bila tidak ada) tanggal libur khusus. |
| `/api/green-meeting/employees?q=...` | `GET` | GA / HR | Autocomplete karyawan aktif berdasarkan nama/ID (`q` maks 50 karakter, `limit` 1–50 default 20, case-insensitive), termasuk jabatan, departemen, dan divisi. |
| `/api/green-meeting/recap?startDate=...&endDate=...` | `GET` | GA / HR | Rekap sesi dan agregasi kehadiran untuk rentang tanggal kalender valid (`startDate <= endDate`, maks 366 hari kalender inklusif; default 30 hari terakhir; `includeSessions=true` untuk detail sesi penuh, default ringan tanpa sessions). |
| `/api/green-meeting/attendance/quick` | `POST` | GA / Super Admin | Tandai Hadir cepat per karyawan (`sessionId`, `employeeId` trim; upsert idempoten; tolak sesi batal). Envelope `ok()`. |
| `/api/green-meeting/excuses` | `POST`, `DELETE` | GA / Super Admin | Mencatat/menghapus izin level dept per sesi (dept-only; `POST` strict, `DELETE?id=` Zod). Envelope `ok()`. |

Kontrak notulen penting:
- `originType`: `DIREKSI | DEPARTMENT | DIVISION | EMPLOYEE | LAINNYA`.
- `targets[].targetType`: `DEPARTMENT | DIVISION | EMPLOYEE`.
- `isAllTarget = true` menyatakan sasaran seluruh perusahaan dan tidak memerlukan baris target.
- Writer baru khusus `TUGAS` (create `INFORMASI` → 400); reader = `TUGAS` + arsip `INFORMASI`.
- Envelope campur (bekukan, jangan ubah diam-diam): `attendance PATCH/POST`, `attendance/quick`, `excuses` memakai `ok() → {success:true,data,message?}`; `sessions`, `notes`, `deadlines`, `recap`, `config`, `units`, `holidays`, `employees`, `revisions` mengembalikan JSON domain mentah (`{session,offDayInfo}` / array / objek). Error selalu `{error:string}` (400/401/403/404/409) atau 500 generik.

### F. Penggajian & Pajak (`/api/payslips`, `/api/overtime`, `/api/bpjs`, `/api/pph21`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/payslips` | `GET`, `POST`, `DELETE` | `GET`: `hr.manage` (`canManageHr`) atau `employeeId` sendiri; `POST`, `DELETE`: `hr.manage` (`canManageHr`) | Daftar slip gaji bulanan (`Cache-Control: private, no-store`, termasuk `employeeName`, `employeePosition`, `periodStart`, `periodEnd`, dan `workingDays` dengan fallback otomatis batch shift untuk slip lama), pembuatan slip gaji tunggal (menghitung ulang `netSalary` otoritatif di server, default cut-off 29–28, auto-hitung `workingDays` bila tidak di-override), dan penghapusan slip gaji. |
| `/api/payslips/working-days` | `GET` | `hr.manage` (`canManageHr`) | Menghitung hari kerja efektif karyawan (`scheduledWorkDays - absentDays`) serta ringkasan potongan kehadiran otomatis berdasarkan shift, libur nasional, cuti disetujui, & presensi (`?employeeId=&periodStart=&periodEnd=`, `Cache-Control: private, no-store`). |
| `/api/payslips/attendance-summary` | `GET` | `hr.manage` (`canManageHr`) | Ringkasan kehadiran & potongan kehadiran otomatis berbasis aturan `payroll.attendance_penalty` (`?periodStart=&periodEnd=[&employeeId=]`, `Cache-Control: private, no-store`): dengan `employeeId` mengembalikan 1 karyawan untuk Form Buat Slip Gaji; tanpa `employeeId` mengembalikan seluruh karyawan aktif secara batch tanpa N+1 untuk Tab Rekap Payroll. |
| `/api/payslips/bulk` | `POST` | `hr.manage` (`canManageHr`) | Pemrosesan massal penggajian karyawan aktif terpilih dalam satu periode; menerima `period`, opsional `periodStart`/`periodEnd` (default cut-off 29–28), opsional `workingDaysOverride`, menarik lembur `approved` sesuai rentang tanggal WIB, serta menghitung hari kerja efektif & potongan kehadiran otomatis secara batch tanpa dobel dengan komponen tetap. |
| `/api/overtime` | `GET`, `POST`, `PUT`, `DELETE` | `employee.self` + `employeeId`, `hr.manage` (`PUT` HR / `DELETE` HR) | Pengajuan lembur mandiri, keputusan fallback HR (tanpa atasan langsung), dan aksi **HR Mengetahui** (`Cache-Control: private, no-store`). `GET ?withContext=1` mengembalikan `{ overtimes, directManager }` khusus milik sendiri (termasuk bagi akun HR yang terhubung `employeeId`); `GET` tanpa `withContext` mengembalikan seluruh data bagi `hr.manage` atau milik sendiri bagi karyawan. `POST` membuat pengajuan mandiri (`source: "employee_request"`), menetapkan `assignedManagerId` dari atasan langsung aktif (atau `null` fallback HR), dan mengirim Web Push (`overtimeNotify.ts`). `PUT` mendukung: (1) `action: "acknowledge"` (`id`/`ids[]`, khusus HR) untuk menandai `hrAcknowledgedAt`, (2) keputusan satuan/massal `approved`/`rejected` HR khusus baris tanpa atasan (`assignedManagerId == null`; menolak `403` bila ber-atasan langsung) dengan CAS `updateMany` dan auto-ack, serta (3) edit field pengajuan mandiri `pending` oleh pemilik. `DELETE` mengizinkan HR menghapus baris status apa pun dan pemilik membatalkan pengajuan mandiri `pending` miliknya. |
| `/api/bpjs/calculate` | `POST` | Autentikasi (`requireAuth()`) | Mesin simulasi penghitungan iuran BPJS Kesehatan dan Ketenagakerjaan. |
| `/api/pph21/calculate` | `POST` | Autentikasi (`requireAuth()`) | Mesin penghitungan pajak PPh 21 skema TER 2024 (Kategori A, B, C). |

### G. Pelaporan Kunjungan Lapangan (`/api/visits`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/visits` | `GET`, `POST`, `PUT`, `DELETE` | Employee pemilik (`employeeId`) atau `session.role === "hr"` (`PUT` verifikasi khusus `hr`) | Daftar riwayat kunjungan, draft, clock-in/out kunjungan baru, pembaruan/verifikasi kunjungan, dan penghapusan kunjungan beserta fotonya. |
| `/api/visits/photos/[photoId]`| `GET` | `hr.manage` (`canManageHr`) atau pemilik visit | Mengambil berkas foto kunjungan dinas yang telah distempel watermark. |

### H. Layanan Mandiri Karyawan (`/api/leave`, `/api/letter-requests`, `/api/todos`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/leave` | `GET`, `POST`, `PUT`, `DELETE` | `GET`/`POST`: Employee terkait atau `hr.manage`; `PUT`/`DELETE`: `hr.manage` | Pengajuan cuti (`annual`, `sick`, `personal`, `maternity`, `paternity`), persetujuan langsung HR (untuk karyawan tanpa atasan langsung), dan aksi **HR Mengetahui**. `GET` (`Cache-Control: private, no-store`) dengan `?withBalance=1` menyertakan saldo otoritatif (`leaveBalance`), batas unggah `maxAttachmentMb`, `directManager` aktif karyawan, serta status kehadiran hari ini (`hasAttendanceToday`, `todayWib`); daftar pengajuan juga diperkaya `leaveBalance` SSoT dan metadata peninjau (`assignedManager`, `decidedBy*`, `decisionNote`, `hrAcknowledged*`). `POST` menetapkan snapshot `assignedManagerId` dari atasan langsung aktif, menyimpan snapshot `workingDays`, mendukung batch `dates[]` maupun rentang `startDate`/`endDate`, menegakkan minimal `H+1` untuk `annual` dan mulai `H+0` (bebas jam, tolak masa lalu & `409 LEAVE_DATE_CONFLICT` bila sudah Clock-In hari ini) untuk `sick`/`personal`, memblokir hari libur nasional (`annual`/`sick`/`personal`), dan mengirim WebPush ke atasan langsung (atau HR bila tanpa atasan). `PUT` mendukung: (1) `action: "acknowledge"` (`id` atau `ids[]`) agar HR menandai pengajuan yang telah diputuskan atasan sebagai diketahui (`hrAcknowledgedAt`, audit `ACKNOWLEDGE_LEAVE_HR`), serta (2) keputusan satuan/massal `approved`/`rejected` khusus pengajuan tanpa atasan langsung (`assignedManagerId == null`, menolak `403 LEAVE_FORBIDDEN` bila pengajuan ber-atasan langsung) dengan CAS `updateMany` dan mutasi `leave_balance_ledgers`. `DELETE` (`?id=` atau `{ id }`, khusus `hr.manage`) melakukan hard delete atomik beserta pengembalian kuota + entri ledger `LEAVE_DELETED`. |
| `/api/employee/leave-approvals` | `GET`, `PUT` | `employee.self` (Atasan Langsung) | Antrean dan eksekusi persetujuan cuti anggota tim langsung (`assignedManagerId = session.employeeId`, anti self-approval). `GET ?countOnly=1` mengembalikan `{ hasAccess, hasSubordinates, pendingCount, pendingByEmployeeId, totalAssigned }` untuk badge Monitoring Tim & kartu anggota; `GET` penuh mendukung filter opsional `?employeeId=` untuk tab Cuti di Profil 360 (`/employee/monitoring/[id]`) maupun daftar lengkap (`/employee/monitoring/cuti`), diperkaya `leaveBalance` SSoT. `PUT` memproses keputusan satuan (termasuk *partial approval* ubah tanggal & `decisionNote`) atau massal (`ids[]`), memotong kuota tahunan + menulis `leave_balance_ledgers` dalam transaksi CAS, mencatat audit `MANAGER_LEAVE_APPROVED`/`MANAGER_LEAVE_REJECTED`, dan mengirim WebPush ke pemohon serta HR (untuk diketahui). Menolak `403` bila bukan atasan langsung yang ditugaskan atau mencoba self-approval. |
| `/api/employee/overtime-approvals` | `GET`, `POST`, `PUT` | `employee.self` + `employeeId` (Atasan Langsung) | Manajemen **Lembur Tim** untuk atasan langsung (`/employee/monitoring/lembur`, `Cache-Control: private, no-store`). `GET ?countOnly=1` mengembalikan `{ hasAccess, hasSubordinates, pendingCount, pendingByEmployeeId, totalAssigned }`; `GET` penuh mengembalikan `{ overtimes, subordinates, hasAccess, hasSubordinates, pendingCount }`. `POST` (**Flow Default Perintah Lembur**) membuat lembur batch (1–50 bawahan langsung aktif, non-self) berstatus langsung `approved` (`source: "manager_assigned"`, `hrAcknowledgedAt: null`), menghitung `overtimePay` PP 35/2021, mencatat audit `MANAGER_ASSIGN_OVERTIME`, serta mengirim Web Push ke setiap bawahan dan HR. `PUT` memproses keputusan satuan (mendukung `approvedHours`, `isHoliday`, `decisionNote`) atau massal (`ids[]`) pada pengajuan mandiri `pending` bawahan langsung, lalu mengirim Web Push ke pemohon dan HR (untuk diketahui). Menolak `action: "acknowledge"` dan self-approval dengan `403`. |
| `/api/calendar/events?year=&month=&scope=&sources=` | `GET` | `employee.self` (`scope=employee`) atau `hr.manage` (`scope=hr`) | Endpoint terpadu **Kalender Global** berbasis provider registry (`companyCalendarService.ts`, `Cache-Control: private, no-store`). Menggabungkan sumber berbasis DB secara paralel (`Promise.allSettled`, fault-isolated) dalam format seragam `CalendarEvent[]` (`{ year, month, scope, serverWibDate, sources, failedSources, events }`). Otorisasi ditegakkan di server: `scope=employee` hanya mengembalikan cuti `approved` (nama tanpa gelar + `(CUTI)`) dan agenda WITS News yang lolos `isNewsVisibleToEmployee` (tautan `/employee/news?id=...`); `scope=hr` mengembalikan seluruh agenda WITS News, cuti `approved`/`pending` lengkap dengan jenisnya, dan ulang tahun karyawan aktif. |
| `/api/employee/leave-calendar?year=&month=` | `GET` | `employee.self` | Endpoint kompatibilitas khusus cuti disetujui untuk klien PWA lama (`Cache-Control: private, no-store`); UI baru menggunakan `/api/calendar/events?scope=employee`. Mengembalikan hanya cuti/izin berstatus `approved` yang beririsan dengan bulan diminta (`year` 1995–2100, `month` 1–12; default bulan WIB saat ini) dalam bentuk ringkas `{ year, month, serverWibDate, items: [{ id, name, startDate, endDate }] }`. |
| `/api/employee/quick-actions` | `GET`, `PUT` | `employee.self` | Preferensi **Menu Cepat** beranda `/employee` per akun (`UserAccount.homeQuickActions`, `Cache-Control: private, no-store`). `GET` mengembalikan `{ items, isCustom }` (fallback 7 bawaan sistem: `leave`, `payslip`, `overtime`, `visits`, `documents`, `appointments`, `my-tasks`). `PUT` menerima `{ items: string[] }` (1–7 ID kanonis tervalidasi katalog SSOT `employeeQuickActions.ts`, dedup, otomatis `null` bila sama dengan bawaan) atau `{ reset: true }`. |
| `/api/leave/attachments/[filename]` | `GET` | Pemilik, Atasan Langsung (`assignedManagerId`), atau `hr.manage` | Serve berkas lampiran cuti privat dari disk (`private, no-store`, nosniff) bagi karyawan pemilik, atasan langsung yang ditugaskan pada pengajuan tersebut, atau HR. |
| `/api/letter-requests` | `GET`, `POST`, `PATCH` | `GET`/`POST`: `employee.self` + `employeeId` atau `hr.manage`; `PATCH`: `hr.manage` | Permohonan surat keterangan resmi perusahaan (SK Kerja, Penghasilan, Masih Bekerja, BPJS) serta persetujuan/penolakan oleh HR. |
| `/api/todos` | `GET`, `POST`, `PUT`, `DELETE` | Autentikasi + `employeeId` | Manajemen papan tugas personal karyawan (*personal todo list*). |
| `/api/calendar/holidays?year=&month=` | `GET` | Autentikasi | Kalender libur global: nasional + cuti bersama (logic kalenderbali.com; hari daerah Bali dibuang). Primer data vendored `data/holidays/`, fallback upstream bila tahun belum ada. Envelope `{success, data: [{date, name, type}], year, month, source}`; tahun 1995–2100, bulan 1–12. |

### I. Master Data & Pengumuman (`/api/master`, `/api/news`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/master/divisions` | `GET`, `POST`, `PUT`, `DELETE` | `session.role === "hr"` (legacy) | Pengelolaan data divisi organisasi perusahaan. |
| `/api/master/departments`| `GET`, `POST`, `PUT`, `DELETE` | `session.role === "hr"` (legacy) | Pengelolaan data departemen di bawah divisi. |
| `/api/master/positions` | `GET`, `POST`, `PUT`, `DELETE` | `GET`: Autentikasi; tulis (`POST`/`PUT`/`DELETE`): `session.role === "hr"` (legacy) | Pengelolaan jabatan struktural dan fungsional. |
| `/api/master/locations` | `GET`, `POST`, `PUT`, `DELETE` | `GET`: Autentikasi; tulis (`POST`/`PUT`/`DELETE`): `session.role === "hr"` (legacy) | Pengelolaan lokasi titik kantor dan radius geofence presensi. |
| `/api/master/payroll-components`| `GET`, `POST`, `PUT`, `DELETE` | `session.role === "hr"` (legacy) | Komponen tunjangan dan potongan master gaji. |
| `/api/master/employee-payroll` | `GET`, `PUT` | `hr.manage` (`canManageHr`) | Pusat pengelolaan gaji pokok, komponen tetap karyawan (`EmployeePayrollComponent`), dan override aturan penalti kehadiran per karyawan dari tab **Gaji Karyawan** di `/dashboard/master-payroll` (`Cache-Control: private, no-store`, audit `UPDATE_EMPLOYEE_PAYROLL`). |
| `/api/master/payroll-settings` | `GET`, `PUT` | `hr.manage` (`canManageHr`) | Pengaturan global aturan **Potongan Kehadiran** (`AppSetting` key `payroll.attendance_penalty`: mode `fixed`/`prorata`/`disabled`, tarif Rp/hari, target terkunci khusus komponen kehadiran seperti `Potongan Kehadiran`, toggle libur nasional, daftar jenis cuti bebas potongan, & override per karyawan; audit `UPDATE_PAYROLL_PENALTY_SETTINGS`). |
| `/api/news` | `GET`, `POST`, `PUT`, `DELETE` | Baca: autentikasi; tulis: HR (`canManageHr`) | Papan pengumuman dan berita internal perusahaan (`GET` memakai `Cache-Control: private, no-store` dan urutan deterministik `isPinned DESC, createdAt DESC, id DESC`). `POST`/`PUT` menerima `audience: "ALL" \| "SELECTED"` + `targetEmployeeIds[]` (wajib ≥1 karyawan aktif bila `SELECTED`), `isPinned` (batas maksimal `MAX_PINNED_NEWS = 3` sematan aktif sekaligus saat membuat/menyematkan baru → `400` bila penuh; edit konten berita yang sudah disematkan & lepas sematan tetap diizinkan), serta tanggal agenda opsional `eventStartDate` dan `eventEndDate` (`YYYY-MM-DD`, `eventEndDate >= eventStartDate`) agar berita otomatis muncul di Kalender Global sesuai target penerima. `GET` untuk HR mengembalikan semua berita beserta `targetEmployees`; untuk karyawan hanya berita `ALL` atau yang memuat `employeeId` sesi (daftar penerima tidak diekspos). |
| `/api/news/[id]` | `GET` | Autentikasi | Mengambil detail 1 berita WITS News berdasarkan primary key (`findUnique`, `Cache-Control: private, no-store`) untuk pembacaan in-place di `NewsDetailSheet` (dari Kalender, Lonceng Notifikasi, atau tautan langsung). Mengembalikan `404` bila berita tidak ada atau bersifat `SELECTED` bukan untuk viewer, dan tetap meredaksi `targetEmployeeIds` untuk non-HR. |
| `/api/news/upload` | `POST` | `session.role === "hr"` (legacy) | Unggah gambar sampul untuk artikel pengumuman internal. |

### J. Endpoint Terjadwal Otomatis (`/api/cron`)
Seluruh 7 endpoint cron hanya menerima header otorisasi rahasia: `Authorization: Bearer <CRON_SECRET>` (tanpa bypass sesi HR).
| Rute | Metode | Jadwal Rekomendasi | Deskripsi Tugas |
|---|---|---|---|
| `/api/cron/daily-greeting` | `POST` | Harian 07:00 WIB | Sapaan pagi + push kedua agenda meeting hari ini (judul, jam, penyelenggara, ruangan) hanya ke yang terlibat. |
| `/api/cron/cleanup-photos` | `GET` | Mingguan | Pembersihan cache foto selfie sementara yang sudah diverifikasi dan kadaluarsa. |
| `/api/cron/generate-payroll` | `GET` | Bulanan | Otomasi kalkulasi draf rekapitulasi penggajian bulanan periode berjalan. |
| `/api/cron/reset-leave` | `GET` | Tahunan | Reset `usedLeave` karyawan aktif menjadi `0` secara transaksional disertai pencatatan entri `ANNUAL_RESET` pada `leave_balance_ledgers` untuk tiap karyawan yang memiliki pemakaian. |
| `/api/cron/appointment-reminder` | `POST` | Tiap 15 menit | Pengingat appointment SCHEDULED per offset dinamis bawaan (diatur WIG002); exactly-once via `AppointmentReminderLog`. |
| `/api/cron/meeting-task-reminder` | `POST` | Harian 07:00 WIB | Satu push per hari per penerima untuk task `OPEN` (`APPOINTMENTS`, `OPERASIONAL`, `CAPA_INTERNAL`; `ON_PROGRESS` tidak diingatkan); nudge `VERIFY-YYYY-MM-DD` ke pemberi bila submission `PENDING` >24 jam; sekaligus menjalankan `runCapaDeadlineReminders` untuk batas 30 HK CAPA Internal (`H-7`, `H-3`, `H-1`, `H-0`, `OVERDUE-YYYY-MM-DD`) via `CapaReminderLog`. |
| `/api/cron/daily-recap` | `POST` | Harian 23:59 WIB | Rekap gabungan alat+kebersihan (tanpa foto) via email ke Top Reviewer SAJA; exactly-once via `daily_recap_email_logs`. |
| `/api/ga/recap/test-email` | `POST` | Manual (WIG002) | Pratinjau rekap harian, SELALU ke email IT (`it.wijayainovasigemilang@gmail.com`), tidak pernah ke employee. |

### K. Ekspor & Penarikan Laporan (`/api/export`)
| Rute | Metode | Permission / Akses | Deskripsi |
|---|---|---|---|
| `/api/export` | `GET` | `hr.manage` (`canManageHr`) | Penarikan data dan ekspor file laporan (Excel `.xlsx` atau JSON preview). Parameter wajib: `type` (`attendance`, `visits`, `overtime`, `leave`), `startDate` (`YYYY-MM-DD`), `endDate` (`YYYY-MM-DD`). Opsional: `mode=matrix`, `grouped=true`, `format=excel\|preview`, `status=active\|inactive\|all` (bawaan `active`), `divisionId` (mencocokkan `employee.divisionId` maupun fallback `departmentRel.divisionId`), `departmentId`, `employeeId`. Rentang waktu dihitung presisi menggunakan WIB offset (`+07:00`); sel tanggal matrix attendance mempertahankan jam masuk/pulang dan menambahkan catatan/alasan hari libur bila ada. |

### L. Task Meeting + Verifikasi (`/api/appointments/[id]/tasks`, `/api/employee/meeting-task*`, `/api/appointments/submissions`)
| Rute | Metode | Akses | Deskripsi |
|---|---|---|---|
| `/api/appointments/[id]/tasks` | `GET` | Peserta/WIG002 | Daftar task meeting + DTO (assignee, deadline aktif, submission, sticky-overdue, tiket). |
| `/api/appointments/[id]/tasks` | `POST` | Peserta/WIG002 | Buat task (`title/detail/assigneeEmployeeIds[1..20]/dueDate`); assignee = peserta internal aktif; penerima awal `OPEN`. |
| `/api/appointments/[id]/tasks/[taskId]` | `PATCH` | Pemberi/GA | Aksi `extend` (`proposedDate` + `reason≥5`, maks 2 sekuens, tiket per penerima) / `edit` (judul/rincian/deadline/tambah-hapus penerima) / `cancel` (`reason≥5`). |
| `/api/appointments/[id]/tasks/[taskId]/submissions` | `GET` | Peserta/WIG002 | Daftar submission + lampiran (tanpa path file). |
| `/api/appointments/[id]/tasks/[taskId]/submissions` | `POST` | Penerima (multipart) | Kumpulkan hasil: `note?` + `files[1..5]` (JPG/PNG/WEBP/PDF, magic-byte, batas AppSetting MB) → status `ON_PROGRESS` + push ke pemberi. |
| `/api/appointments/submissions/[submissionId]/verify` | `PATCH` | Pemberi/GA | `decision: TERIMA` (→ `SELESAI`) / `REVISI` (`note≥5` + `resubmitDue` wajib → balik `OPEN`, unlimited) + push ke penerima. |
| `/api/appointments/submissions/attachments/[attachmentId]` | `GET` | Pemberi/penerima ybs/GA | Unduh lampiran (authed, `private, no-store`, nosniff). |
| `/api/employee/meeting-tasks` | `GET` | Karyawan | Inbox penerima (`status`/`overdue=1`); menyembunyikan meeting CANCELLED. |
| `/api/employee/meeting-task-verifications` | `GET` | Pemberi | Antrean verifikasi: task yang saya beri + submission `PENDING`. |
| `/api/employee/meeting-capabilities` | `GET` | Karyawan | Kapabilitas ringan `{ canMonitor, canManageAll }` untuk gating menu Pantau E-Meeting dan tombol kelola resepsionis. |
| `/api/employee/pantau-kinerja` | `GET` | Pemantau/WIG002 | Tingkat ketepatan per karyawan per periode (`from/to` YYYY-MM-DD) + strip tunggakan bulan lalu (baca saja). |
| `/api/ga/meeting-settings/top-viewers` | `GET/POST/DELETE` | WIG002 | Kelola daftar pemantau e-meeting (max 5, AppSetting `meeting.topViewers`). |
| `/api/ga/meeting-settings/receptionists` | `GET/POST/DELETE` | WIG002 | Kelola daftar resepsionis e-meeting (max 5, AppSetting `meeting.receptionists`; set penuh `employeeIds`, hapus via `?id=`). |
| `/api/appointments` | `GET` | Karyawan/WIG002 | Daftar meeting ter-pagination (`page`, `limit` maks 100, halaman dijepit ke rentang yang ada; respons menyertakan `total`, `page`, `limit`, `totalPages`). Bawaan urutan terdekat dulu; `sort=newest` untuk terbaru dulu (riwayat); `history=1` hanya meeting yang sudah berakhir (selesai/batal/lewat jam selesai). Urutan deterministik `startAt`, `createdAt`, `id`. |
| `/api/appointments/[id]/leader` | `PATCH` | Penyelenggara/pimpinan rapat/WIG002 | Tetapkan/ganti pimpinan rapat (`leaderEmployeeId`, wajib peserta internal) setelah meeting terjadwal/berjalan, selama belum selesai; tercatat di audit `SET_MEETING_LEADER`. |

### M. Tugas Saya (`/api/my-tasks`)
Endpoint kanonik pengelolaan task lintas sumber (`APPOINTMENTS` E-Meeting, `OPERASIONAL` dari submodul Tambah Task, `ASSET_TICKET` dari delegasi Tiket Aset GA, dan `CAPA_INTERNAL` dari temuan CAPA Internal). Endpoint task lama di bagian L tetap tersedia sebagai shim pada service yang sama selama masa transisi; route UI lama `/employee/appointments/tasks` dan `/employee/appointments/monitor` mengarah ke route baru.
| Rute | Metode | Akses | Deskripsi |
|---|---|---|---|
| `/api/my-tasks` | `GET` | Karyawan | Daftar tugas saya (`status`/`overdue=1`/`source`); menyembunyikan task milik meeting CANCELLED. |
| `/api/my-tasks` | `POST` | Karyawan | Buat task **Operasional** (pemberi otomatis dari sesi; penerima karyawan aktif 1–20, bukan diri sendiri; deadline tanggal+jam WIB) → penerima `MENUNGGU_PERSETUJUAN` + push persetujuan. |
| `/api/my-tasks/recipients` | `GET` | Karyawan | Direktori penerima Operasional & CAPA: seluruh karyawan AKTIF, field minimal (tanpa data HR sensitif). |
| `/api/my-tasks/[id]` | `GET` | Pemberi/penerima/WIG002/pihak CAPA | Detail ruang kerja tugas (konteks sumber termasuk `capaContext` & `assetTicket`, penerima, deadline, submission). |
| `/api/my-tasks/[id]` | `PATCH` | Pemberi/GA/penerima | Aksi pemberi `extend`/`edit`/`cancel` (ditolak `409` bila sumber `CAPA_INTERNAL`/`ASSET_TICKET` untuk perubahan struktur/batal); aksi penerima Operasional `accept`/`reject`. |
| `/api/my-tasks/[id]/submissions` | `POST` | Penerima (multipart) | Kumpulkan hasil: sumber `APPOINTMENTS`/`OPERASIONAL` wajib `files[1..5]`; sumber `CAPA_INTERNAL` wajib `note` ≥5 karakter + `files[0..5]` opsional (*"Lampiran (bila perlu)"*) → `ON_PROGRESS` + push ke pemberi. |
| `/api/my-tasks/submissions/[submissionId]/verify` | `PATCH` | Pemberi/GA | `TERIMA`/`REVISI`; bila `CAPA_INTERNAL` `TERIMA` dan seluruh item CAPA dokumen tersebut selesai, memajukan status dokumen ke `AWAITING_QA_FINAL` + push ke `capa.qualityHeads`. |
| `/api/my-tasks/submissions/attachments/[attachmentId]` | `GET` | Pengumpul/pemberi/WIG002/pihak CAPA | Unduh lampiran (monitor `Pantau Tugas` tidak termasuk). |
| `/api/my-tasks/verifications` | `GET` | Pemberi | Antrean tugas menunggu verifikasi saya. |
| `/api/my-tasks/monitoring` | `GET` | Pemantau/WIG002 | Pantau Tugas: ketepatan & timeline baca-saja per karyawan ter-pagination (`from/to`, `source=APPOINTMENTS\|OPERASIONAL\|CAPA_INTERNAL`, filter server `q`/`division`/`focus=ATTENTION\|ON_PROGRESS\|ON_TIME`, `page`/`limit` maks 50 bawaan 10). |
| `/api/my-tasks/capabilities` | `GET` | Karyawan | `{ canMonitor }` untuk gating menu Pantau Tugas. |

### N. Stressmeter & Ruang Sharing Anonim (`/api/employee/stressmeter/*`, `/api/stressmeter/*`)
| Rute | Metode | Akses | Deskripsi |
|---|---|---|---|
| `/api/employee/stressmeter/today` | `GET` | `employee.self` | Cek kelayakan pop-up untuk `?shiftDate=YYYY-MM-DD` (`enabled`, `hasClockedIn`, `hasSubmitted`, `shouldPrompt`, `timePeriodLabel` WIB). |
| `/api/employee/stressmeter/checkin` | `POST` | `employee.self` | Simpan rating 1–5 (`skipped: false`) + `quote?` opsional (maks 500 karakter, otomatis masuk `employee_greeting_quotes` berstatus `PENDING` dengan `authorName` tanpa gelar) atau lewati (`skipped: true`, `rating: null`) secara idempoten per `(employeeId, shiftDate)`. |
| `/api/employee/stressmeter/anonymous-share` | `POST` | `employee.self` | Kirim curhat (`topic`, `message` 10–2000 karakter, `includeSenderName` boolean opsional bawaan `false`) tanpa menyimpan `employeeId`/`userId`; bila `includeSenderName: true`, server mengambil snapshot nama lengkap otoritatif dari `Employee` (anti-spoofing); anti-spam maks 5/jam di RAM (hash ephemeral, tanpa DB/log identitas). |
| `/api/stressmeter` | `GET` | `hr.manage` | Analitik Stressmeter HR (`from`, `to`, `departmentId`, `rating`, `search`, `page`, `limit`): KPI, distribusi 1–5, tren harian, per departemen, deteksi dini 14 hari, dan log respons. |
| `/api/stressmeter/shares` | `GET` | `hr.manage` | Daftar curhat (`status`, `topic`, `identity=ALL\|ANONYMOUS\|NAMED`, `from`, `to`, `page`, `limit`) menampilkan `senderName` (atau `null` bila anonim) tanpa jam kirim presisi. |
| `/api/stressmeter/shares/[id]` | `PATCH` | `hr.manage` | Perbarui status tindak lanjut curhat anonim (`NEW\|READ\|FOLLOWED_UP`) dan catatan internal HR (`hrNote`). |
| `/api/stressmeter/settings` | `GET`, `PUT` | `hr.manage` | Baca/ubah switch aktif/jeda pop-up Stressmeter pasca Clock In (`AppSetting` `stressmeter.enabled`). |

### O. CAPA Internal (`/api/capa`) — ⚠️ DIKUNCI SEMENTARA (`CAPA_INTERNAL_ENABLED = false`)
> [!IMPORTANT]
> Seluruh endpoint CAPA Internal di bawah ini **sengaja dikunci sementara** oleh `CAPA_INTERNAL_ENABLED = false` (`src/lib/constants/capaFeature.ts` + `src/lib/services/capa/featureGuard.ts`) agar kode bisa di-merge ke `master` tanpa dapat dipakai pengguna dulu maupun mengeksekusi query ke tabel `capa_*`. Selama terkunci: `GET /api/capa/capabilities` mengembalikan `200` `{ success: true, data: { enabled: false, ..., counts: 0 } }` tanpa menyentuh DB, sedangkan 10 endpoint lainnya mengembalikan **`503 Service Unavailable`** (`{ error, code: "CAPA_COMING_SOON", comingSoon: true }`). Demikian pula blok CAPA pada `/api/notifications/employee`, `/api/cron/meeting-task-reminder`, dan push `AWAITING_QA_FINAL` di `/api/my-tasks/submissions/[submissionId]/verify` dilewati saat flag `false`. Baca panduan lengkap di [specs/CAPA_INTERNAL_STATUS.md](./specs/CAPA_INTERNAL_STATUS.md).

Semua endpoint CAPA mengonversi `sequenceNumber` (`BIGINT`) menjadi `string | null` agar aman terhadap serialisasi JSON.
| Rute | Metode | Akses | Deskripsi |
|---|---|---|---|
| `/api/capa` | `GET` | Karyawan / Admin CAPA | Daftar dokumen CAPA ter-pagination (`tab=ALL\|MINE\|ACTIVE\|OVERDUE`, `status`, `q`, `overdueOnly=1`, `page`, `limit`) lengkap dengan `remainingWorkingDays` & `isOverdue`. |
| `/api/capa` | `POST` | Karyawan (`employeeId`) | Pengaju membuat permintaan CAPA Internal 1..30 temuan dengan `companyCode` wajib `"MKI"` atau `"WIG"` (`PENDING_QA_RELEASE`; mendukung `releaseImmediately: true` khusus `capa.qaOfficers`). |
| `/api/capa/capabilities` | `GET` | Karyawan / Admin CAPA | Mengembalikan `{ isQaOfficer, isQualityHead, isSettingsAdmin, canViewAll, counts }` (termasuk `counts.myAction` untuk badge aksi personal pada tab `CAPA Internal` di pusat tugas `/employee/my-tasks`). |
| `/api/capa/settings` | `GET`, `PATCH` | Baca: karyawan/admin; `GET ?q=` & `PATCH`: `WIG001`/`WIG002`/`SUPER_ADMIN` | Kelola daftar karyawan internal aktif `capa.qaOfficers` & `capa.qualityHeads`, serta pencarian kandidat karyawan untuk UI pengaturan. |
| `/api/capa/[id]` | `GET` | Pihak terkait / QA / Kepala Quality / Monitor / Admin | Detail lengkap dokumen CAPA (`items`, submission & metadata lampiran, `histories`, `actions`, `finalSignaturePayload`). |
| `/api/capa/[id]/resubmit` | `PATCH` | Maker / Tim QA | Memperbaiki dan mengajukan ulang permintaan yang berstatus `RETURNED_TO_MAKER` ke `PENDING_QA_RELEASE`. |
| `/api/capa/[id]/qa-review` | `POST` | Tim QA/APJ | `RELEASE` (alokasi atomik `BIGINT` → kode `<MKI\|WIG>/QA/R/YYYYMMDD/00001` + 30 hari kerja → `AWAITING_MATRIX`) atau `RETURN` (wajib alasan ≥5 → `RETURNED_TO_MAKER`). |
| `/api/capa/[id]/matrix` | `POST` | Auditee / Tim QA | Mengisi RCA, CA, PA, PIC (`!== auditorEmployeeId`), dan target waktu (`<= dueDateWib`) per temuan → `MATRIX_UNDER_REVIEW`. |
| `/api/capa/[id]/auditor-review` | `POST` | Auditor / Tim QA | `APPROVE` (atomik menerbitkan `MeetingTask` `CAPA_INTERNAL` berstatus `OPEN` untuk tiap temuan → `IN_PROGRESS`) atau `REVISE` (`MATRIX_REVISION`). |
| `/api/capa/[id]/final-verify` | `POST` | Kepala Bagian Quality (`capa.qualityHeads`) | `APPROVE` (wajib PNG `SignaturePad` → simpan ke disk → `CLOSED`) atau `REJECT` (reopen semua/sebagian temuan ke `IN_PROGRESS`). |
| `/api/capa/[id]/reissue` | `POST` | Tim QA/APJ | Terbitkan **CAPA Ulang** untuk dokumen aktif yang melewati batas 30 HK: alokasi sequence baru + batalkan `MeetingTask` lama + bawa temuan belum tuntas ke dokumen baru (`REISSUED` → `AWAITING_MATRIX`). |
| `/api/capa/[id]/cancel` | `POST` | Maker (pra-rilis) / Tim QA | Pembatalan dokumen CAPA beserta tugas `MeetingTask` terbuka di dalamnya. |

### P. Surat Perintah Tugas / SPT (`/api/surat-tugas`) — Eksklusif `WIG001`
Seluruh 8 route handler berikut hanya mengizinkan pengguna dengan `username === "WIG001"` **dan** permission `hr.manage` (`isSptManager` di `src/lib/services/spt/types.ts`). Admin HR lain maupun karyawan biasa selalu ditolak `403 Forbidden`.
| Rute | Metode | Akses | Deskripsi |
|---|---|---|---|
| `/api/surat-tugas` | `GET` | `WIG001` + `hr.manage` | Daftar SPT ter-pagination (`page`, `limit` maks 200, `q`, `status`, `companyCode`, `startDate`, `endDate`) dengan minimal `select` + ringkasan KPI dari `groupBy` (`total`, `draft`, `issued`, `completed`, `cancelled`, `totalActiveBudget`) dan header `Cache-Control: private, no-store`. |
| `/api/surat-tugas` | `POST` | `WIG001` + `hr.manage` | Buat SPT baru (`DRAFT` atau langsung `ISSUED` bila `publishImmediately: true`); alokasi nomor atomik tahunan per perusahaan (`<SEQ2>/SPT/HR/<WIG\|MKI>/<ROMAWI>/<TAHUN>`) atau nomor manual unik (`409 DUPLICATE_LETTER_NUMBER`), kalkulasi ulang `rowTotal`/`subtotal`/`grandTotal` di server, + audit `CREATE_SPT_DRAFT` / `ISSUE_SPT_DOCUMENT`. |
| `/api/surat-tugas/bootstrap` | `GET` | `WIG001` + `hr.manage` | Data inisialisasi form & pengaturan: pengaturan kop `WIG`/`MKI`, daftar karyawan aktif master HR (beserta `shortName` hasil `stripGelar`, NIP tanpa `ID-`, jabatan, & golongan tarif terpetakan), daftar jabatan, golongan tarif (`ensureDefaultSptTiers`), dan status counter nomor surat tahun berjalan. |
| `/api/surat-tugas/settings` | `GET`, `PATCH` | `WIG001` + `hr.manage` | Baca/ubah pengaturan kop perusahaan (`AppSetting` `spt.companySettings`) dan atur angka awal/nomor terakhir counter tahunan per `(companyCode, year)` (`SptSequence`, audit `UPDATE_SPT_SETTINGS`). |
| `/api/surat-tugas/tiers` | `GET`, `POST` | `WIG001` + `hr.manage` | Daftar & buat golongan tarif perjalanan dinas (`SptAllowanceTier`) beserta pemetaan jabatan (`SptPositionTierMapping`, 409 jika nama golongan duplikat). |
| `/api/surat-tugas/tiers/[id]` | `PATCH`, `DELETE` | `WIG001` + `hr.manage` | Ubah nominal/label/pemetaan jabatan golongan tarif atau hapus golongan (pemetaan jabatan ikut terhapus cascade; snapshot arsip SPT lama tetap utuh). |
| `/api/surat-tugas/[id]` | `GET`, `PATCH`, `DELETE` | `WIG001` + `hr.manage` | Detail SPT lengkap (`assignees`, `dailyCosts`, `columnTotals`, `companyProfile`, `outOfRangeDates`); `PATCH` mendukung aksi `SAVE` (ubah isi/biaya pada `DRAFT`/`ISSUED`/`COMPLETED`), `ISSUE` (`DRAFT → ISSUED` dengan alokasi nomor atomik), dan `CANCEL` (`DRAFT`/`ISSUED`/`COMPLETED` → `CANCELLED` dengan `cancelReason` wajib ≥5 karakter); `DELETE` hanya menghapus dokumen berstatus `DRAFT` (`409` untuk surat yang sudah terbit/selesai/dibatalkan demi jejak audit). |
| `/api/surat-tugas/[id]/duplicate` | `POST` | `WIG001` + `hr.manage` | Gandakan SPT eksisting ke `DRAFT` baru (menyalin kop, penanda tangan, paraf, penerima, dan rincian biaya harian tanpa nomor surat & tanpa scan basah). |
| `/api/surat-tugas/[id]/scan` | `GET`, `POST`, `DELETE` | `WIG001` + `hr.manage` | Unggah (`multipart/form-data`, pre-check `Content-Length` → `413`, PDF/JPG/PNG/WEBP ≤10MB, validasi magic-byte, otomatis mengubah status `ISSUED → COMPLETED`), sajikan/unduh (`?download=1`, `Content-Disposition` RFC 5987, `ENOENT → 404`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`), atau hapus scan berkas TTD basah di `storage/spt-scans/`. |
