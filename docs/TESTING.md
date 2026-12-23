# Testing Strategy & Configuration — WITS (Wijaya Integrated Talent System)

> **Purpose**: Testing strategy and procedures.  
> **Source of Truth**: `vitest.config.ts` and test suites in `tests/`.  
> **Last Verified**: 2026-12-23

Dokumen ini memuat arsitektur pengujian, framework, struktur folder, perintah eksekusi, dan konvensi pengujian pada codebase ini.


---

## 1. Test Framework & Configuration

- **Framework**: **Vitest 4.1.4**
- **Coverage Engine**: `@vitest/coverage-v8`
- **Konfigurasi (`vitest.config.ts`)**:
  ```typescript
  import { defineConfig } from "vitest/config";
  import path from "path";

  export default defineConfig({
      test: {
          globals: true,
          environment: "node",
          hookTimeout: 30_000,
          testTimeout: 30_000,
      },
      resolve: {
          alias: {
              "@": path.resolve(__dirname, "./src"),
          },
      },
  });
```
---

## 2. Test Suite Structure

Pengujian tersebar di `tests/` (207 file test) dan `src/lib/services/__tests__/` (2 file test), total **209 file test**:

```text
tests/
├── capa-working-days.test.ts      # Unit test formatter BIGINT <MKI|WIG>/QA/R/YYYYMMDD/00001 & kalender 30 HK (Senin–Sabtu + libur)
├── capa-workflow-service.test.ts  # Service mock test alur 4 tahap CAPA Internal, validasi MKI/WIG (tolak WITS), integrasi MeetingTask, & reissue
├── capa-pdf.test.ts               # Unit test generator PDF resmi MKI/QA/R/011 & WIG/QA/R/011 multi-halaman
├── spt-pdf.test.ts                # Unit test generator PDF 2+ halaman SPT (WIG/MKI, Hal. 1 TTD basah + Paraf, Hal. 2 Lampiran Biaya opsional)
├── api/          # 47 file: 7 live-HTTP (via tests/utils/apiTestHelper.ts -> localhost:3000: appointments, assets, attendance, auth, birthdaysDirect, master, users) + 40 mock route in-process (termasuk sendPasswordRoute.test.ts, authNoStoreHeaders.test.ts, changePasswordAndLogoutRoutes.test.ts, passkeyAuthVerifyRoute.test.ts, sptRoutesRbac.test.ts, capaFeatureLock.test.ts, & attendanceGetRoute.test.ts)
├── components/   # 49 file: uji komponen UI React (Testing Library + environment jsdom per file, termasuk LoginPageAndPolicy.test.tsx, SeasonalPortalEffects.test.tsx, PasskeyLoginButton.test.tsx, & CapaComingSoonLock.test.tsx)
├── proxy/        # 1 file: uji route guard Edge (cleaningProxy.test.ts)
├── services/     # 89 file: unit test service bisnis (mock Prisma, termasuk passkeyService.test.ts, employeeStatusService.test.ts, bulkImportAdminGuard.test.ts, userServiceResetGuard.test.ts, sptService.test.ts) & integration test DB (termasuk gated DB integration)
├── utils/        # 16 file: utilitas (rateLimit.test.ts, sanitize.test.ts, pushClientAndAuthEvents.test.ts, authRedirectAndSafePath.test.ts, authSessionDuration.test.ts, timezone, networkValidator, fileMagic, formPersistence, stripGelar, dll.) + apiTestHelper.ts
└── validations/  # 1 file: uji skema validasi Zod (greenMeetingSchemas.test.ts)

src/lib/services/__tests__/
├── overtimeCalcService.test.ts
└── pph21Service.test.ts
```

---

## 3. Test Execution Commands

| Target Pengujian | Perintah | Catatan |
|---|---|---|
| **Semua Test (One-shot)** | `npm test -- --run` | Menjalankan seluruh test suite dan keluar |
| **Service Layer Saja** | `npx vitest run tests/services/` | Menguji logika bisnis langsung tanpa butuh server aktif |
| **Service Equipment Saja** | `npx vitest run tests/services/equipment*.test.ts` | Mock Prisma (`vi.mock`) untuk 6 suite service equipment tanpa server/DB |
| **Utilitas Saja** | `npx vitest run tests/utils/` | Menguji modul utilitas (pii, tanggal, ip validator) |
| **API Endpoints Saja** | `npx vitest run tests/api/` | **Wajib** untuk 7 suite live-HTTP (`apiTestHelper.ts`): jalankan server `npm run dev` di port 3000 terlebih dahulu (40 suite lain memakai mock in-process) |
| **Watch Mode (Dev)** | `npm test` | Menjalankan Vitest dalam mode interaktif watch |
| **Laporan Coverage** | `npm run test:coverage` | Menghasilkan laporan coverage berbasis v8 |

---

## 4. Testing Conventions

1. **Gunakan Alias `@/`**: Selalu gunakan alias path root `@/` untuk mengimpor modul aplikasi (contoh: `import { prisma } from "@/lib/prisma";`).
2. **Timeout Toleransi Tinggi**: Pengujian basis data atau enkripsi diatur dengan batas waktu `30_000` ms (30 detik).
3. **Database State dalam Integration Tests**: Integration test di `tests/services/` berinteraksi dengan database nyata (`DATABASE_URL`). Pastikan tidak menghapus data esensial produksi saat menjalankan pengujian. Gunakan transaksi atau rollback jika memungkinkan.

---

## 5. Known Coverage Gaps & Limitations

- **Ketergantungan Port 3000**: 7 suite live-HTTP di `tests/api/` (`appointments`, `assets`, `attendance`, `auth`, `birthdaysDirect`, `master`, `users`) tidak menggunakan mock HTTP handler internal, melainkan `fetch` nyata ke `http://localhost:3000/api` melalui `tests/utils/apiTestHelper.ts` (sehingga gagal `ECONNREFUSED` jika server belum aktif), sedangkan 40 suite lainnya di `tests/api/` berjalan via mock in-process.
- **Frontend Component Tests**: React Testing Library + jsdom tersedia dan dipakai oleh 49 suite di `tests/components/`; belum ada framework end-to-end browser seperti Playwright/Cypress.
- **Equipment (inspeksi alat)**: Di lapisan service sudah tersedia 6 suite unit bermock (`equipmentService`, `equipmentProductService`, `equipmentRbacHardening`, `equipmentDelegateRbac`, `equipmentCompanyScope`, `equipmentAssignmentBulk`), namun route HTTP API di `src/app/api/ga/equipment/` dan `src/app/api/employee/equipment/` belum dicover di `tests/api/`.
