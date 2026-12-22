export const EMPLOYEE_MENU_CATEGORIES = [
    "Presensi & Kehadiran",
    "Kepegawaian & Finansial",
    "Produktivitas & Informasi",
    "Akun & Preferensi",
] as const;

export type EmployeeMenuCategory = (typeof EMPLOYEE_MENU_CATEGORIES)[number];

export const EMPLOYEE_QUICK_ACTION_IDS = [
    "attendance",
    "attendance-history",
    "schedule",
    "correction",
    "visits",
    "overtime",
    "leave",
    "payslip",
    "documents",
    "assets",
    "asset-tasks",
    "equipment",
    "equipment-qc",
    "equipment-approve",
    "equipment-overview",
    "equipment-settings",
    "appointments",
    "my-tasks",
    "my-tasks-monitoring",
    "greeting-settings",
    "green-meeting",
    "news",
    "cleaning-approvals",
    "cleaning-overview",
    "todos",
    "anonymous-sharing",
    "monitoring",
    "profile",
] as const;

export type EmployeeQuickActionId = (typeof EMPLOYEE_QUICK_ACTION_IDS)[number];

export const QUICK_ACTION_MIN_ITEMS = 1;
export const QUICK_ACTION_MAX_ITEMS = 7;

/** 7 menu cepat bawaan sistem (slot ke-8 selalu tetap untuk "Lainnya"). */
export const DEFAULT_QUICK_ACTION_IDS: readonly EmployeeQuickActionId[] = [
    "leave",
    "payslip",
    "overtime",
    "visits",
    "documents",
    "appointments",
    "my-tasks",
] as const;

export type EmployeeMenuGate =
    | "always"
    | "assetTasks"
    | "equipmentExecute"
    | "equipmentReview"
    | "equipmentApprove"
    | "equipmentTopView"
    | "equipmentSettings"
    | "meetingMonitor"
    | "greetingEditor"
    | "cleaningReviewer"
    | "cleaningTopViewer"
    | "teamMonitoring";

export interface EmployeeMenuCapabilities {
    hasSubordinates?: boolean;
    canReviewCleaning?: boolean | null;
    canTopViewCleaning?: boolean | null;
    canUseEquipment?: boolean | null;
    canExecuteEquipment?: boolean | null;
    canReviewEquipment?: boolean | null;
    canTopViewEquipment?: boolean | null;
    canApproveEquipment?: boolean | null;
    canManageEquipmentSettings?: boolean | null;
    canMonitorMeeting?: boolean | null;
    canEditGreeting?: boolean;
    canAccessAssetTasks?: boolean | null;
    canApproveLeave?: boolean;
}

import { CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";

export interface EmployeeMenuDefinition {
    id: EmployeeQuickActionId;
    href: string;
    /** Label ringkas untuk grid ikon beranda (maks ±2 kata). */
    label: string;
    /** Label lengkap untuk daftar "Menu & Layanan WITS" dan customizer. */
    fullLabel: string;
    description: string;
    category: EmployeeMenuCategory;
    bg: string;
    color: string;
    gate: EmployeeMenuGate;
}

export const EMPLOYEE_MENU_CATALOG: readonly EmployeeMenuDefinition[] = [
    // ─── Presensi & Kehadiran ───
    {
        id: "attendance",
        href: "/employee/attendance",
        label: "Presensi",
        fullLabel: "Presensi Harian",
        description: "Clock In & Clock Out dengan verifikasi lokasi",
        category: "Presensi & Kehadiran",
        bg: "bg-emerald-50 dark:bg-emerald-950/40",
        color: "text-emerald-600 dark:text-emerald-400",
        gate: "always",
    },
    {
        id: "attendance-history",
        href: "/employee/attendance-history",
        label: "Riwayat",
        fullLabel: "Riwayat Presensi",
        description: "Catatan log jam kerja dan presensi harian",
        category: "Presensi & Kehadiran",
        bg: "bg-blue-50 dark:bg-blue-950/40",
        color: "text-blue-600 dark:text-blue-400",
        gate: "always",
    },
    {
        id: "schedule",
        href: "/employee/schedule",
        label: "Jadwal",
        fullLabel: "Jadwal Saya",
        description: "Jadwal shift kerja 14 hari ke depan",
        category: "Presensi & Kehadiran",
        bg: "bg-indigo-50 dark:bg-indigo-950/40",
        color: "text-indigo-600 dark:text-indigo-400",
        gate: "always",
    },
    {
        id: "correction",
        href: "/employee/attendance/correction",
        label: "Koreksi",
        fullLabel: "Koreksi Presensi",
        description: "Pengajuan perbaikan jam hadir yang terlewat",
        category: "Presensi & Kehadiran",
        bg: "bg-teal-50 dark:bg-teal-950/40",
        color: "text-teal-600 dark:text-teal-400",
        gate: "always",
    },
    {
        id: "visits",
        href: "/employee/visits",
        label: "Kunjungan",
        fullLabel: "Kunjungan Dinas",
        description: "Presensi kegiatan kerja dan meeting luar kantor",
        category: "Presensi & Kehadiran",
        bg: "bg-indigo-50 dark:bg-indigo-950/40",
        color: "text-indigo-600 dark:text-indigo-400",
        gate: "always",
    },
    {
        id: "overtime",
        href: "/employee/overtime",
        label: "Lembur",
        fullLabel: "Pengajuan Lembur",
        description: "Formulir lembur dan persetujuan jam tambahan",
        category: "Presensi & Kehadiran",
        bg: "bg-sky-50 dark:bg-sky-950/40",
        color: "text-sky-600 dark:text-sky-400",
        gate: "always",
    },

    // ─── Kepegawaian & Finansial ───
    {
        id: "leave",
        href: "/employee/leave",
        label: "Cuti",
        fullLabel: "Pengajuan Cuti",
        description: "Pengecekan saldo cuti dan pengajuan izin",
        category: "Kepegawaian & Finansial",
        bg: "bg-rose-50 dark:bg-rose-950/40",
        color: "text-rose-600 dark:text-rose-400",
        gate: "always",
    },
    {
        id: "payslip",
        href: "/employee/payslip",
        label: "Slip Gaji",
        fullLabel: "Slip Gaji",
        description: "Rincian pendapatan bulanan dan arsip gaji",
        category: "Kepegawaian & Finansial",
        bg: "bg-amber-50 dark:bg-amber-950/40",
        color: "text-amber-600 dark:text-amber-400",
        gate: "always",
    },
    {
        id: "documents",
        href: "/employee/documents",
        label: "Dokumen",
        fullLabel: "Dokumen & Surat",
        description: "Berkas kontrak, formulir, dan surat resmi",
        category: "Kepegawaian & Finansial",
        bg: "bg-orange-50 dark:bg-orange-950/40",
        color: "text-orange-600 dark:text-orange-400",
        gate: "always",
    },
    {
        id: "assets",
        href: "/employee/assets",
        label: "Aset Saya",
        fullLabel: "Aset Saya",
        description: "Daftar inventaris dan perangkat kerja terdaftar",
        category: "Kepegawaian & Finansial",
        bg: "bg-purple-50 dark:bg-purple-950/40",
        color: "text-purple-600 dark:text-purple-400",
        gate: "always",
    },
    {
        id: "asset-tasks",
        href: "/employee/asset-tasks",
        label: "Tiket Aset",
        fullLabel: "Penanganan Aset",
        description: "Cek dan selesaikan tiket aset atau kartu SIM yang didelegasikan GA",
        category: "Kepegawaian & Finansial",
        bg: "bg-violet-50 dark:bg-violet-950/40",
        color: "text-violet-600 dark:text-violet-400",
        gate: "assetTasks",
    },
    {
        id: "equipment",
        href: "/employee/equipment",
        label: "Cek Alat",
        fullLabel: "Inspeksi Alat",
        description: "Periksa kondisi peralatan yang ditugaskan kepada Anda",
        category: "Kepegawaian & Finansial",
        bg: "bg-amber-50 dark:bg-amber-950/40",
        color: "text-amber-600 dark:text-amber-400",
        gate: "equipmentExecute",
    },
    {
        id: "equipment-qc",
        href: "/employee/equipment/approvals",
        label: "QC Alat",
        fullLabel: "Pemeriksaan QC Alat",
        description: "Periksa hasil produksi dan selesaikan pemeriksaan",
        category: "Kepegawaian & Finansial",
        bg: "bg-orange-50 dark:bg-orange-950/40",
        color: "text-orange-600 dark:text-orange-400",
        gate: "equipmentReview",
    },
    {
        id: "equipment-approve",
        href: "/employee/equipment/approval-queue",
        label: "ACC Alat",
        fullLabel: "Persetujuan Final Alat",
        description: "Setujui hasil pemeriksaan yang menunggu approval final",
        category: "Kepegawaian & Finansial",
        bg: "bg-emerald-50 dark:bg-emerald-950/40",
        color: "text-emerald-600 dark:text-emerald-400",
        gate: "equipmentApprove",
    },
    {
        id: "equipment-overview",
        href: "/employee/equipment/overview",
        label: "Pantau Alat",
        fullLabel: "Pantau Inspeksi Alat",
        description: "Rekap kerja inspeksi bawahan per alat, foto, dan progres QC",
        category: "Kepegawaian & Finansial",
        bg: "bg-cyan-50 dark:bg-cyan-950/40",
        color: "text-cyan-600 dark:text-cyan-400",
        gate: "equipmentTopView",
    },
    {
        id: "equipment-settings",
        href: "/employee/equipment/settings",
        label: "Atur Alat",
        fullLabel: "Pengaturan Peralatan",
        description: "Kelola master alat, produk, template, penugasan, atau atasan sesuai delegasi GA",
        category: "Kepegawaian & Finansial",
        bg: "bg-indigo-50 dark:bg-indigo-950/40",
        color: "text-indigo-600 dark:text-indigo-400",
        gate: "equipmentSettings",
    },

    // ─── Produktivitas & Informasi ───
    {
        id: "appointments",
        href: "/employee/appointments",
        label: "E Meeting",
        fullLabel: "E Meeting",
        description: "Buat jadwal meeting, cek ruangan dan ketersediaan peserta",
        category: "Produktivitas & Informasi",
        bg: "bg-cyan-50 dark:bg-cyan-950/40",
        color: "text-cyan-600 dark:text-cyan-400",
        gate: "always",
    },
    {
        id: "my-tasks",
        href: "/employee/my-tasks",
        label: "Tugas Saya",
        fullLabel: "Tugas Saya",
        description: CAPA_INTERNAL_ENABLED
            ? "Pusat tugas, tindak lanjut, dan CAPA Anda"
            : "Kumpulkan, revisi, dan pantau tugas yang ditugaskan kepada Anda",
        category: "Produktivitas & Informasi",
        bg: "bg-teal-50 dark:bg-teal-950/40",
        color: "text-teal-600 dark:text-teal-400",
        gate: "always",
    },
    {
        id: "my-tasks-monitoring",
        href: "/employee/my-tasks/monitoring",
        label: "Pantau Tugas",
        fullLabel: "Pantau Tugas",
        description: "Tingkat ketepatan penyelesaian tugas seluruh karyawan",
        category: "Produktivitas & Informasi",
        bg: "bg-cyan-50 dark:bg-cyan-950/40",
        color: "text-cyan-600 dark:text-cyan-400",
        gate: "meetingMonitor",
    },
    {
        id: "greeting-settings",
        href: "/employee/greeting-settings",
        label: "Sapaan",
        fullLabel: "Sapaan Beranda",
        description: "Atur aturan sapaan yang tampil di beranda karyawan",
        category: "Produktivitas & Informasi",
        bg: "bg-rose-50 dark:bg-rose-950/40",
        color: "text-rose-600 dark:text-rose-400",
        gate: "greetingEditor",
    },
    {
        id: "green-meeting",
        href: "/employee/green-meeting",
        label: "Green Meet",
        fullLabel: "Green Meeting",
        description: "Agenda rapat harian, notulensi, dan tugas departemen",
        category: "Produktivitas & Informasi",
        bg: "bg-emerald-50 dark:bg-emerald-950/40",
        color: "text-emerald-600 dark:text-emerald-400",
        gate: "always",
    },
    {
        id: "news",
        href: "/employee/news",
        label: "Berita",
        fullLabel: "Berita & Pengumuman",
        description: "Informasi internal dan edaran resmi WIG",
        category: "Produktivitas & Informasi",
        bg: "bg-amber-50 dark:bg-amber-950/40",
        color: "text-amber-600 dark:text-amber-400",
        gate: "always",
    },
    {
        id: "cleaning-approvals",
        href: "/employee/cleaning/approvals",
        label: "TTD Bersih",
        fullLabel: "Tanda Tangan Inspeksi",
        description: "Persetujuan dan tanda tangan checklist inspeksi bulanan",
        category: "Produktivitas & Informasi",
        bg: "bg-teal-50 dark:bg-teal-950/40",
        color: "text-teal-600 dark:text-teal-400",
        gate: "cleaningReviewer",
    },
    {
        id: "cleaning-overview",
        href: "/employee/cleaning/overview",
        label: "Pantau Bersih",
        fullLabel: "Pantau Kebersihan",
        description: "Pantau checklist, paraf, dan rekap inspeksi (khusus atasan tertinggi)",
        category: "Produktivitas & Informasi",
        bg: "bg-cyan-50 dark:bg-cyan-950/40",
        color: "text-cyan-600 dark:text-cyan-400",
        gate: "cleaningTopViewer",
    },
    {
        id: "todos",
        href: "/employee/todos",
        label: "To-Do",
        fullLabel: "Catatan & To-Do",
        description: "Daftar tugas kerja dan catatan aktivitas harian",
        category: "Produktivitas & Informasi",
        bg: "bg-violet-50 dark:bg-violet-950/40",
        color: "text-violet-600 dark:text-violet-400",
        gate: "always",
    },
    {
        id: "anonymous-sharing",
        href: "/employee/anonymous-sharing",
        label: "Sharing",
        fullLabel: "Ruang Sharing Anonim",
        description: "Sampaikan cerita atau masukan ke HR tanpa identitas pengirim",
        category: "Produktivitas & Informasi",
        bg: "bg-rose-50 dark:bg-rose-950/40",
        color: "text-rose-600 dark:text-rose-400",
        gate: "always",
    },
    {
        id: "monitoring",
        href: "/employee/monitoring",
        label: "Tim Saya",
        fullLabel: "Monitoring Tim",
        description: "Pantau tim dan setujui pengajuan cuti bawahan langsung",
        category: "Produktivitas & Informasi",
        bg: "bg-cyan-50 dark:bg-cyan-950/40",
        color: "text-cyan-600 dark:text-cyan-400",
        gate: "teamMonitoring",
    },

    // ─── Akun & Preferensi ───
    {
        id: "profile",
        href: "/employee/profile",
        label: "Profil",
        fullLabel: "Profil Saya",
        description: "Data pribadi, keamanan akun, dan keluar",
        category: "Akun & Preferensi",
        bg: "bg-slate-100 dark:bg-slate-800",
        color: "text-slate-700 dark:text-slate-300",
        gate: "always",
    },
] as const;

export const EMPLOYEE_MENU_BY_ID: ReadonlyMap<EmployeeQuickActionId, EmployeeMenuDefinition> =
    new Map(EMPLOYEE_MENU_CATALOG.map((item) => [item.id, item]));

export function isValidQuickActionId(value: unknown): value is EmployeeQuickActionId {
    return typeof value === "string" && EMPLOYEE_MENU_BY_ID.has(value as EmployeeQuickActionId);
}

/**
 * Deduplikasi dan sanitasi daftar ID menu cepat (1..7 item).
 * Mengembalikan `null` jika tidak ada satu pun ID valid.
 */
export function sanitizeQuickActionIds(raw: unknown): EmployeeQuickActionId[] | null {
    if (!Array.isArray(raw)) return null;
    const seen = new Set<EmployeeQuickActionId>();
    const result: EmployeeQuickActionId[] = [];
    for (const entry of raw) {
        if (!isValidQuickActionId(entry) || seen.has(entry)) continue;
        seen.add(entry);
        result.push(entry);
        if (result.length >= QUICK_ACTION_MAX_ITEMS) break;
    }
    return result.length >= QUICK_ACTION_MIN_ITEMS ? result : null;
}

/** Parse JSON tersimpan di DB / cache menjadi array ID valid (null jika kosong/rusak). */
export function parseStoredQuickActionIds(
    raw: string | null | undefined,
): EmployeeQuickActionId[] | null {
    if (!raw) return null;
    try {
        return sanitizeQuickActionIds(JSON.parse(raw));
    } catch {
        return null;
    }
}

export function areQuickActionListsEqual(
    a: readonly EmployeeQuickActionId[],
    b: readonly EmployeeQuickActionId[],
): boolean {
    if (a.length !== b.length) return false;
    return a.every((id, index) => id === b[index]);
}

/** Cek apakah modul tertentu boleh tampil untuk kapabilitas karyawan aktif. */
export function isEmployeeMenuVisible(
    gate: EmployeeMenuGate,
    caps: EmployeeMenuCapabilities,
): boolean {
    if (gate === "always") return true;

    const isTopViewOnly =
        caps.canTopViewEquipment === true && caps.canReviewEquipment !== true;
    // Fail-closed: modul inspeksi alat hanya muncul bila kapabilitas secara eksplisit true.
    const fallbackEquipment = caps.canUseEquipment === true;

    switch (gate) {
        case "assetTasks":
            return caps.canAccessAssetTasks === true;
        case "equipmentExecute":
            return (
                (typeof caps.canExecuteEquipment === "boolean"
                    ? caps.canExecuteEquipment
                    : fallbackEquipment) && !isTopViewOnly
            );
        case "equipmentReview":
            return typeof caps.canReviewEquipment === "boolean"
                ? caps.canReviewEquipment
                : fallbackEquipment;
        case "equipmentApprove":
            return caps.canApproveEquipment === true;
        case "equipmentTopView":
            return typeof caps.canTopViewEquipment === "boolean"
                ? caps.canTopViewEquipment
                : fallbackEquipment;
        case "equipmentSettings":
            return caps.canManageEquipmentSettings === true;
        case "meetingMonitor":
            return caps.canMonitorMeeting === true;
        case "greetingEditor":
            return caps.canEditGreeting === true;
        case "cleaningReviewer":
            return caps.canReviewCleaning === true;
        case "cleaningTopViewer":
            return caps.canTopViewCleaning === true;
        case "teamMonitoring":
            return Boolean(caps.hasSubordinates || caps.canApproveLeave);
    }
}

export function getVisibleEmployeeMenus(
    caps: EmployeeMenuCapabilities,
): EmployeeMenuDefinition[] {
    return EMPLOYEE_MENU_CATALOG.filter((item) => isEmployeeMenuVisible(item.gate, caps));
}

/**
 * Saring menu cepat tersimpan terhadap kapabilitas aktif karyawan.
 * Jika suatu akses dicabut, item tersebut disembunyikan otomatis; bila kosong,
 * fallback ke bawaan sistem.
 */
export function resolveVisibleQuickActionMenus(
    selectedIds: readonly EmployeeQuickActionId[],
    caps: EmployeeMenuCapabilities,
): EmployeeMenuDefinition[] {
    const visibleIds = new Set(getVisibleEmployeeMenus(caps).map((item) => item.id));
    const filtered: EmployeeMenuDefinition[] = [];

    for (const id of selectedIds) {
        if (!visibleIds.has(id)) continue;
        const menu = EMPLOYEE_MENU_BY_ID.get(id);
        if (menu) filtered.push(menu);
    }

    if (filtered.length > 0) return filtered;

    return DEFAULT_QUICK_ACTION_IDS
        .map((id) => EMPLOYEE_MENU_BY_ID.get(id))
        .filter((item): item is EmployeeMenuDefinition => Boolean(item));
}
