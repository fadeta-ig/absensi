/**
 * Next.js Proxy (Route Guard) — Next.js 16
 *
 * Di Next.js 16, file ini harus bernama "proxy.ts" dan export fungsi bernama "proxy".
 * Berjalan di Edge Runtime SEBELUM halaman/API di-render.
 *
 * Alur:
 * - Request ke / (login) → jika sudah login, redirect ke portal sesuai role
 * - Request ke /dashboard/* → hanya role "hr"
 * - Request ke /employee/* → karyawan internal (employeeId + employee.self)
 * - Request ke /ga/* → hanya role "ga"
 * - Request ke /outsource/* → akun outsource (permission "outsource.portal")
 * - Request ke /cleaning/* → role "CLEANING_WORKER" + permission "cleaning.execute"
 * - Token tidak valid / tidak ada → redirect ke / (login)
 * - Role salah → redirect ke portal yang sesuai
 */

import { NextRequest, NextResponse } from "next/server";
import { jwtVerify, JWTPayload } from "jose";
import {
    canAccessCleaningPortal,
    canManageGa,
    canManageHr,
    canManageUsers,
    canUseEmployeePortal,
    canUseOutsourcePortal,
    getLandingPath,
    resolveSafeRedirectPath,
} from "@/lib/permissions";

// ─── Route Groups ─────────────────────────────────────────────
const HR_ONLY_PREFIX = "/dashboard";
const EMPLOYEE_PREFIX = "/employee";
const GA_PREFIX = "/ga";
const OUTSOURCE_PREFIX = "/outsource";
const CLEANING_PREFIX = "/cleaning";

// ─── Session Helper ───────────────────────────────────────────
/**
 * @mirror Canonical source: src/lib/auth.ts → SessionPayload
 * Duplicated from @/lib/auth — cannot import in Edge Runtime.
 * Jika mengubah field di auth.ts, update juga di sini.
 */
interface SessionPayload extends JWTPayload {
    userId: string;
    username: string;
    employeeId: string | null;
    name: string;
    roles: string[];
    permissions: string[];
    sessionVersion?: number;
}

async function getSession(request: NextRequest): Promise<SessionPayload | null> {
    const jwtSecret = process.env.JWT_SECRET;

    // Jika JWT_SECRET tidak dikonfigurasi, lewatkan tanpa crash
    if (!jwtSecret || jwtSecret.length < 16) return null;

    const token = request.cookies.get("session")?.value;
    if (!token) return null;

    try {
        const secret = new TextEncoder().encode(jwtSecret);
        const { payload } = await jwtVerify(token, secret);
        return payload as SessionPayload;
    } catch {
        // Token expired, invalid signature, atau malformed
        return null;
    }
}

function resolvePortalFlags(session: SessionPayload) {
    const principal = {
        roles: Array.isArray(session.roles) ? session.roles : [],
        permissions: Array.isArray(session.permissions) ? session.permissions : [],
        employeeId: session.employeeId ?? null,
    };
    const canHr = canManageHr(principal);
    const canGa = canManageGa(principal);
    const canUsers = canManageUsers(principal);
    const canOutsource = canUseOutsourcePortal(principal);
    const canCleaning = canAccessCleaningPortal(principal);
    const canEmployee = canUseEmployeePortal(principal);
    const resolvedLanding = getLandingPath(principal);
    const landing = resolvedLanding === "/" ? null : resolvedLanding;
    return { principal, canHr, canGa, canManageUsers: canUsers, canOutsource, canCleaning, canEmployee, landing };
}

// ─── Proxy Function (Next.js 16) ──────────────────────────────
export async function proxy(request: NextRequest) {
    const { pathname } = request.nextUrl;

    const isDashboard = pathname.startsWith(HR_ONLY_PREFIX);
    const isUserManagement = pathname.startsWith("/dashboard/users");
    const isEmployee = pathname.startsWith(EMPLOYEE_PREFIX);
    const isGa = pathname.startsWith(GA_PREFIX);
    const isOutsource = pathname.startsWith(OUTSOURCE_PREFIX);
    const isCleaning = pathname.startsWith(CLEANING_PREFIX);

    // Route root login (/) → jika sesi masih aktif, arahkan langsung ke portal (atau ?redirect aman)
    if (pathname === "/") {
        const session = await getSession(request);
        if (session) {
            const { landing, principal } = resolvePortalFlags(session);
            if (landing) {
                const safeRedirect = resolveSafeRedirectPath(
                    request.nextUrl.searchParams.get("redirect"),
                    principal
                );
                return NextResponse.redirect(new URL(safeRedirect ?? landing, request.url));
            }
        }
        return NextResponse.next();
    }

    // Route tidak memerlukan auth → lewatkan
    if (!isDashboard && !isEmployee && !isGa && !isOutsource && !isCleaning) {
        return NextResponse.next();
    }

    const session = await getSession(request);

    // Tidak ada session valid → redirect ke halaman login
    if (!session) {
        const loginUrl = new URL("/", request.url);
        loginUrl.searchParams.set("redirect", pathname);
        return NextResponse.redirect(loginUrl);
    }

    const { canHr, canGa, canManageUsers, canOutsource, canCleaning, canEmployee, landing } =
        resolvePortalFlags(session);
    const fallbackLanding = landing ?? "/";

    if (isDashboard && !canHr) return NextResponse.redirect(new URL(fallbackLanding, request.url));
    if (isUserManagement && !canManageUsers) return NextResponse.redirect(new URL(HR_ONLY_PREFIX, request.url));

    // /employee/* → khusus karyawan internal
    if (isEmployee && !canEmployee) return NextResponse.redirect(new URL(fallbackLanding, request.url));

    // /ga/* → hanya GA
    if (isGa && !canGa) return NextResponse.redirect(new URL(fallbackLanding, request.url));

    // /outsource/* → khusus portal outsource (permission outsource.portal)
    if (isOutsource && !canOutsource) return NextResponse.redirect(new URL(fallbackLanding, request.url));

    // /cleaning/* → role CLEANING_WORKER + permission cleaning.execute
    if (isCleaning && !canCleaning) return NextResponse.redirect(new URL(fallbackLanding, request.url));

    return NextResponse.next();
}

// ─── Route Matcher ────────────────────────────────────────────
export const config = {
    matcher: [
        /**
         * Aktif di semua path KECUALI:
         * - /api (punya auth guard sendiri)
         * - /_next/* (Next.js internals)
         * - /favicon.ico, /assets, /models, /icons
         */
        "/((?!api|_next/static|_next/image|favicon\\.ico|assets|models|icons).*)",
    ],
};
