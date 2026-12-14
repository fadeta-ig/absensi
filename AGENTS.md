# WITS (Wijaya Integrated Talent System)

## Stack

* **Language / Runtime**: TypeScript, Node.js 20 or newer
* **Framework**: Next.js 16.1.6 App Router, React 19.2.3, Tailwind CSS 3.4
* **Key dependencies**: Prisma 6.19.2, MariaDB or MySQL, Zod, jose, Sharp
* **Package manager**: npm

## Build approach

Tracer Bullet (buktikan satu alur nyata lintas akses, data, API, dan antarmuka sebelum menambah keluasan).

## Commands

```bash
# Install
npm install
# Dev server
npm run dev
# Build
npm run build
# Test
npm test -- --run
npm run lint
npx tsc --noEmit
```

## Specs

Feature specs live under `docs/specs/`. Durable project knowledge lives in `docs/`, starting at `docs/README.md`.

## Rules

* Read `docs/AGENT_RULES.md` and the task specific documents routed by `docs/README.md` before changing code.
* Trust active source and executable configuration over documentation when they disagree. Report the conflict instead of changing code to match stale prose.
* Keep changes narrow, keep TypeScript strict, and use the `@/` alias. Do not add dependencies or refactor unrelated code without a clear need.
* API handlers must authenticate, check permissions, sanitize and validate input, delegate business logic to `src/lib/services/`, and use standard error helpers.
* Use the shared Prisma client from `@/lib/prisma`. Never create another client in application code.
* Keep `src/proxy.ts` compatible with the Edge runtime. Do not import Node only modules or Prisma there.
* Protect secrets and personal data. Search encrypted personal data through its blind index and use the WIB time helpers for attendance dates.
* Update the Project Brain (`docs/*.md`) and affected `AGENTS.md` files in the same session whenever durable project knowledge changes (features, schema, APIs, RBAC, architecture, workflows, tests, or gotchas). A task is NOT complete until documentation matches actual code, and the final response must report `Project Brain: UPDATED` or `Project Brain: NO UPDATE REQUIRED`.

## Mandatory Rule: Project Brain & Markdown Sync (All AI Agents & Models)

> [!CRITICAL]
> **Hard Gate for Every AI Coding Agent & Every Model** (Antigravity, Claude Code, Codex, Cursor, Copilot, or any future model/tool): documentation (`docs/*.md` and `**/AGENTS.md`) MUST stay synchronized with the actual codebase at all times.

1. **Berlaku Universal**: Aturan ini mengikat seluruh AI coding agent dan seluruh model tanpa pengecualian.
2. **Definition of Done (Hard Gate)**: Setiap tugas yang menambah, mengubah, atau menghapus fitur, halaman/portal, endpoint API, model/kolom/enum Prisma, service, RBAC/permission, integrasi, cron, test suite, workflow, atau gotcha **DILARANG dinyatakan selesai** sebelum file `.md` terkait di `docs/` dan `**/AGENTS.md` diperbarui dalam sesi/perubahan yang sama (misal: membuat Fitur A → Fitur A wajib tercatat di `docs/` sebelum melapor selesai). **Dilarang menunda** pembaruan dokumentasi ke sesi berikutnya.
3. **Matriks Pembaruan Wajib (Code → `.md`)**:
   * **Fitur baru / berubah** → `docs/FEATURES.md`, `docs/DOMAIN.md`, `docs/FLOWS.md` (serta `docs/PROJECT.md` jika mengubah kapabilitas/aktor utama).
   * **Skema database (`prisma/schema.prisma`) / penyimpanan file** → `docs/DATA_MODEL.md` (serta `prisma/AGENTS.md` bila menyangkut konvensi/seed).
   * **API route / metode HTTP / payload / guard** → `docs/API.md` (serta `src/app/api/AGENTS.md` bila mengubah pola umum).
   * **Portal / halaman / struktur folder / service / komponen reusable** → `docs/CODEBASE_MAP.md`, `docs/ARCHITECTURE.md` (serta `src/app/AGENTS.md`, `src/lib/AGENTS.md`, `src/components/AGENTS.md` bila terdampak).
   * **Role / permission / keamanan / batasan teknis** → `docs/SECURITY.md`, `docs/CONSTRAINTS.md`.
   * **Keputusan arsitektural penting** → `docs/DECISIONS.md` (tambahkan ADR baru atau catatan pembaruan ADR).
   * **Integrasi eksternal / cron / perintah npm / prosedur test / jebakan teknis** → `docs/INTEGRATIONS.md`, `docs/WORKFLOWS.md`, `docs/DEPLOYMENT.md`, `docs/TESTING.md`, `docs/GOTCHAS.md` (serta `tests/AGENTS.md` bila terdampak).
   * Perbarui tanggal `Last Verified` pada setiap dokumen `docs/*.md` yang diubah.
4. **Akurasi & Keamanan**: Setiap fakta di `.md` wajib diverifikasi langsung dari kode sumber atau konfigurasi aktual (dilarang mengarang angka/simbol atau menyalin teks usang). Dilarang menulis secrets, password, token, atau PII asli ke dalam `.md`, dan jangan menaruh TODO sementara, log chat, atau catatan debug ke `docs/`.
5. **Pengecualian Ketat**: Pembaruan `docs/` hanya boleh dilewati untuk perubahan non-struktural murni (perbaikan typo, rename variabel lokal, formatting, atau tanya-jawab read-only tanpa perubahan perilaku/pengetahuan sistem).
6. **Audit Drift Proaktif**: Jika saat membaca codebase ditemukan `.md` yang tertinggal dari kode aktual, wajib melaporkan konflik tersebut secara eksplisit (dan memperbaruinya jika masuk dalam cakupan tugas).
7. **Bukti Kepatuhan Wajib**: Setiap respons penyelesaian tugas WAJIB ditutup dengan salah satu status berikut:
   * `Project Brain: UPDATED` — sebutkan daftar file `.md` yang diperbarui beserta ringkasan perubahannya; ATAU
   * `Project Brain: NO UPDATE REQUIRED` — jelaskan alasan konkret dalam 1 kalimat mengapa tidak ada perubahan durable knowledge.

## Agent skills

* [find-docs](.agents/skills/find-docs/): `upstash/context7`, current library documentation when the user explicitly requests it

Declined: automatic Agent Skill and MCP discovery

## Context files

* [docs/AGENTS.md](docs/AGENTS.md): rules for maintaining the Project Brain
* [src/app/AGENTS.md](src/app/AGENTS.md): App Router pages, layouts, and portal boundaries
* [src/app/api/AGENTS.md](src/app/api/AGENTS.md): API authentication, validation, and response patterns
* [src/lib/AGENTS.md](src/lib/AGENTS.md): business services, authentication, security, and infrastructure helpers
* [src/components/AGENTS.md](src/components/AGENTS.md): shared React components and interface conventions
* [prisma/AGENTS.md](prisma/AGENTS.md): schema, migrations, and seed safety
* [tests/AGENTS.md](tests/AGENTS.md): Vitest suites and integration test requirements

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
