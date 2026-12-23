export const SYSTEM_ROLES = {
    SUPER_ADMIN: "SUPER_ADMIN",
    HR_ADMIN: "HR_ADMIN",
    GA_ADMIN: "GA_ADMIN",
    EMPLOYEE_USER: "EMPLOYEE_USER",
    CLEANING_WORKER: "CLEANING_WORKER",
    OUTSOURCE_USER: "OUTSOURCE_USER",
    CLEANING_VIEWER: "CLEANING_VIEWER",
    EQUIPMENT_OPERATOR: "EQUIPMENT_OPERATOR",
    EQUIPMENT_QC: "EQUIPMENT_QC",
    EQUIPMENT_APPROVER: "EQUIPMENT_APPROVER",
    EQUIPMENT_VIEWER: "EQUIPMENT_VIEWER",
} as const;

export type SystemRole = typeof SYSTEM_ROLES[keyof typeof SYSTEM_ROLES];

export const ADMIN_ROLE_CODES: readonly SystemRole[] = [
    SYSTEM_ROLES.SUPER_ADMIN,
    SYSTEM_ROLES.HR_ADMIN,
    SYSTEM_ROLES.GA_ADMIN,
] as const;

export function hasAdminRole(roles: readonly string[]): boolean {
    return roles.some((role) => (ADMIN_ROLE_CODES as readonly string[]).includes(role));
}

export const PERMISSIONS = {
    USER_MANAGE: "user.manage",
    HR_MANAGE: "hr.manage",
    GA_MANAGE: "ga.manage",
    EMPLOYEE_SELF: "employee.self",
    ASSET_READ: "asset.read",
    CLEANING_EXECUTE: "cleaning.execute",
    CLEANING_OVERVIEW: "cleaning.overview",
    OUTSOURCE_PORTAL: "outsource.portal",
    EQUIPMENT_EXECUTE: "equipment.execute",
    EQUIPMENT_QC: "equipment.qc",
    EQUIPMENT_APPROVE: "equipment.approve",
    EQUIPMENT_OVERVIEW: "equipment.overview",
} as const;

export type PermissionCode = typeof PERMISSIONS[keyof typeof PERMISSIONS];

export const OUTSOURCE_MODULE_KEYS = [
    "cleaning_execute",
    "cleaning_overview",
    "equipment_execute",
    "equipment_qc",
    "equipment_approve",
    "equipment_overview",
] as const;

export type OutsourceModuleKey = (typeof OUTSOURCE_MODULE_KEYS)[number];

export interface OutsourceModuleDefinition {
    key: OutsourceModuleKey;
    group: "cleaning" | "equipment";
    roleCode: SystemRole;
    permissionCode: PermissionCode;
    label: string;
    shortLabel: string;
    description: string;
}

export const OUTSOURCE_MODULE_DEFINITIONS: readonly OutsourceModuleDefinition[] = [
    {
        key: "cleaning_execute",
        group: "cleaning",
        roleCode: SYSTEM_ROLES.CLEANING_WORKER,
        permissionCode: PERMISSIONS.CLEANING_EXECUTE,
        label: "Checklist Kebersihan",
        shortLabel: "Kebersihan",
        description: "Mengisi checklist kebersihan harian dan mengunggah foto bukti untuk ruangan yang ditugaskan.",
    },
    {
        key: "cleaning_overview",
        group: "cleaning",
        roleCode: SYSTEM_ROLES.CLEANING_VIEWER,
        permissionCode: PERMISSIONS.CLEANING_OVERVIEW,
        label: "Pantau Rekap Kebersihan",
        shortLabel: "Rekap Kebersihan",
        description: "Melihat rekap bulanan, detail checklist, status paraf, dan foto bukti tanpa mengubah data.",
    },
    {
        key: "equipment_execute",
        group: "equipment",
        roleCode: SYSTEM_ROLES.EQUIPMENT_OPERATOR,
        permissionCode: PERMISSIONS.EQUIPMENT_EXECUTE,
        label: "Inspeksi Alat Produksi",
        shortLabel: "Inspeksi Alat",
        description: "Memulai pemeriksaan, mengisi checklist, mengunggah foto bukti, dan mengirim hasil ke QC pada unit yang ditugaskan.",
    },
    {
        key: "equipment_qc",
        group: "equipment",
        roleCode: SYSTEM_ROLES.EQUIPMENT_QC,
        permissionCode: PERMISSIONS.EQUIPMENT_QC,
        label: "Pemeriksaan QC Alat",
        shortLabel: "QC Alat",
        description: "Dapat dipilih sebagai anggota QC (WIG atau MKI) untuk memeriksa hasil inspeksi alat yang masuk dari operator.",
    },
    {
        key: "equipment_approve",
        group: "equipment",
        roleCode: SYSTEM_ROLES.EQUIPMENT_APPROVER,
        permissionCode: PERMISSIONS.EQUIPMENT_APPROVE,
        label: "Persetujuan Akhir Alat",
        shortLabel: "Persetujuan Alat",
        description: "Dapat dipilih sebagai pemberi persetujuan akhir (WIG atau MKI) untuk menyetujui hasil pemeriksaan QC.",
    },
    {
        key: "equipment_overview",
        group: "equipment",
        roleCode: SYSTEM_ROLES.EQUIPMENT_VIEWER,
        permissionCode: PERMISSIONS.EQUIPMENT_OVERVIEW,
        label: "Pantau Rekap Alat",
        shortLabel: "Rekap Alat",
        description: "Melihat rekap lintas unit, detail pemeriksaan, dan foto bukti peralatan tanpa mengubah data.",
    },
] as const;

export const OUTSOURCE_MODULE_ROLE_CODES: readonly SystemRole[] = OUTSOURCE_MODULE_DEFINITIONS.map((m) => m.roleCode);

export interface AccessPrincipal {
    roles: string[];
    permissions: string[];
    employeeId?: string | null;
}

export function hasRole(principal: AccessPrincipal, role: SystemRole): boolean {
    return principal.roles.includes(role);
}

export function hasPermission(principal: AccessPrincipal, permission: PermissionCode): boolean {
    return principal.permissions.includes(permission);
}

export function isSuperAdmin(principal: AccessPrincipal): boolean {
    return hasRole(principal, SYSTEM_ROLES.SUPER_ADMIN);
}

export function canManageUsers(principal: AccessPrincipal): boolean {
    return hasPermission(principal, PERMISSIONS.USER_MANAGE);
}

export function canManageHr(principal: AccessPrincipal): boolean {
    return hasPermission(principal, PERMISSIONS.HR_MANAGE);
}

export function canManageGa(principal: AccessPrincipal): boolean {
    return hasPermission(principal, PERMISSIONS.GA_MANAGE);
}

export function canUseEmployeePortal(principal: AccessPrincipal): boolean {
    return Boolean(principal.employeeId) && hasPermission(principal, PERMISSIONS.EMPLOYEE_SELF);
}

export function canUseOutsourcePortal(principal: AccessPrincipal): boolean {
    return hasPermission(principal, PERMISSIONS.OUTSOURCE_PORTAL);
}

export function isOutsourcePrincipal(principal: AccessPrincipal): boolean {
    return hasRole(principal, SYSTEM_ROLES.OUTSOURCE_USER) || hasPermission(principal, PERMISSIONS.OUTSOURCE_PORTAL);
}

export function canReadAssets(principal: AccessPrincipal): boolean {
    return hasPermission(principal, PERMISSIONS.ASSET_READ);
}

export function canExecuteCleaning(principal: AccessPrincipal): boolean {
    return hasPermission(principal, PERMISSIONS.CLEANING_EXECUTE);
}

export function canAccessCleaningPortal(principal: AccessPrincipal): boolean {
    return hasRole(principal, SYSTEM_ROLES.CLEANING_WORKER) && hasPermission(principal, PERMISSIONS.CLEANING_EXECUTE);
}

export function getPrimaryRole(roles: string[]): SystemRole {
    if (roles.includes(SYSTEM_ROLES.SUPER_ADMIN)) return SYSTEM_ROLES.SUPER_ADMIN;
    if (roles.includes(SYSTEM_ROLES.HR_ADMIN)) return SYSTEM_ROLES.HR_ADMIN;
    if (roles.includes(SYSTEM_ROLES.GA_ADMIN)) return SYSTEM_ROLES.GA_ADMIN;
    if (roles.includes(SYSTEM_ROLES.OUTSOURCE_USER)) return SYSTEM_ROLES.OUTSOURCE_USER;
    if (roles.includes(SYSTEM_ROLES.CLEANING_WORKER)) return SYSTEM_ROLES.CLEANING_WORKER;
    if (roles.includes(SYSTEM_ROLES.EQUIPMENT_OPERATOR)) return SYSTEM_ROLES.EQUIPMENT_OPERATOR;
    if (roles.includes(SYSTEM_ROLES.EQUIPMENT_QC)) return SYSTEM_ROLES.EQUIPMENT_QC;
    if (roles.includes(SYSTEM_ROLES.EQUIPMENT_APPROVER)) return SYSTEM_ROLES.EQUIPMENT_APPROVER;
    if (roles.includes(SYSTEM_ROLES.CLEANING_VIEWER)) return SYSTEM_ROLES.CLEANING_VIEWER;
    if (roles.includes(SYSTEM_ROLES.EQUIPMENT_VIEWER)) return SYSTEM_ROLES.EQUIPMENT_VIEWER;
    return SYSTEM_ROLES.EMPLOYEE_USER;
}

export function getLandingPath(principal: AccessPrincipal): string {
    if (canManageHr(principal)) return "/dashboard";
    if (canManageGa(principal)) return "/ga";
    if (canUseOutsourcePortal(principal)) return "/outsource";
    if (canAccessCleaningPortal(principal)) return "/cleaning";
    if (canUseEmployeePortal(principal)) return "/employee";
    return "/";
}

export function canAccessPath(principal: AccessPrincipal, pathname: string): boolean {
    if (pathname === "/dashboard/users" || pathname.startsWith("/dashboard/users/")) {
        return canManageHr(principal) && canManageUsers(principal);
    }
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
        return canManageHr(principal);
    }
    if (pathname === "/ga" || pathname.startsWith("/ga/")) {
        return canManageGa(principal);
    }
    if (pathname === "/outsource" || pathname.startsWith("/outsource/")) {
        return canUseOutsourcePortal(principal);
    }
    if (pathname === "/cleaning" || pathname.startsWith("/cleaning/")) {
        return canAccessCleaningPortal(principal);
    }
    if (pathname === "/employee" || pathname.startsWith("/employee/")) {
        return canUseEmployeePortal(principal);
    }
    if (pathname === "/scan" || pathname.startsWith("/scan/")) {
        return true;
    }
    return false;
}

export function resolveSafeRedirectPath(
    rawRedirect: string | null | undefined,
    principal: AccessPrincipal
): string | null {
    if (!rawRedirect || typeof rawRedirect !== "string") return null;
    const trimmed = rawRedirect.trim();
    if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
        return null;
    }
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
    try {
        const parsed = new URL(trimmed, "https://wits.local");
        if (parsed.origin !== "https://wits.local") return null;
        if (parsed.pathname === "/" || parsed.pathname.startsWith("/api")) return null;
        if (!canAccessPath(principal, parsed.pathname)) return null;
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
        return null;
    }
}
