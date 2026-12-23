import { NextResponse } from "next/server";
import logger from "@/lib/logger";

interface RateLimitEntry {
    count: number;
    resetTime: number;
    exceededLogged: boolean;
}

interface RateLimitLogMeta {
    prefix: string;
    ip?: string;
    identifier?: string;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

if (typeof globalThis.setInterval !== "undefined") {
    setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of rateLimitStore) {
            if (now > entry.resetTime) {
                rateLimitStore.delete(key);
            }
        }
    }, CLEANUP_INTERVAL_MS);
}

export function getClientIp(headers: Headers): string {
    if (process.env.TRUST_CF_CONNECTING_IP === "true") {
        const cfIp = headers.get("cf-connecting-ip")?.trim();
        if (cfIp) return cfIp;
    }

    const realIp = headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;

    const forwardedFor = headers.get("x-forwarded-for");
    if (forwardedFor) {
        const hops = forwardedFor
            .split(",")
            .map((entry) => entry.trim())
            .filter(Boolean);
        const rightmost = hops[hops.length - 1];
        if (rightmost) return rightmost;
    }

    return "unknown";
}

function checkRateLimitKey(
    key: string,
    meta: RateLimitLogMeta,
    maxRequests: number,
    windowMs: number
): NextResponse | null {
    const now = Date.now();
    const entry = rateLimitStore.get(key);

    if (!entry || now > entry.resetTime) {
        rateLimitStore.set(key, { count: 1, resetTime: now + windowMs, exceededLogged: false });
        return null;
    }

    entry.count++;

    if (entry.count > maxRequests) {
        const retryAfterSeconds = Math.ceil((entry.resetTime - now) / 1000);
        if (!entry.exceededLogged) {
            logger.warn("Rate limit exceeded", {
                ...meta,
                count: entry.count,
                maxRequests,
                windowMs,
                retryAfterSeconds,
            });
            entry.exceededLogged = true;
        }

        return NextResponse.json(
            {
                error: "Terlalu banyak permintaan. Silakan coba lagi nanti.",
                retryAfter: retryAfterSeconds,
            },
            {
                status: 429,
                headers: {
                    "Retry-After": String(retryAfterSeconds),
                    "X-RateLimit-Limit": String(maxRequests),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Reset": String(entry.resetTime),
                },
            }
        );
    }

    return null;
}

export function checkRateLimit(
    headers: Headers,
    prefix: string,
    maxRequests: number,
    windowMs: number
): NextResponse | null {
    const ip = getClientIp(headers);
    return checkRateLimitKey(`${prefix}:${ip}`, { prefix, ip }, maxRequests, windowMs);
}

function normalizeIdentifier(identifier: string): string {
    return identifier.trim().toLowerCase();
}

const LOGIN_IP_MAX_REQUESTS = 60;
const LOGIN_IP_ACCOUNT_MAX_REQUESTS = 5;
const LOGIN_WINDOW_MS = 60_000;

export function checkScopedRateLimit(
    headers: Headers,
    prefix: string,
    identifier: string,
    maxRequests: number,
    windowMs: number
): NextResponse | null {
    const ip = getClientIp(headers);
    const normalizedIdentifier = normalizeIdentifier(identifier);
    if (!normalizedIdentifier) {
        return checkRateLimitKey(`${prefix}:${ip}`, { prefix, ip }, maxRequests, windowMs);
    }

    return checkRateLimitKey(
        `${prefix}:${ip}:${normalizedIdentifier}`,
        { prefix, ip, identifier: normalizedIdentifier },
        maxRequests,
        windowMs
    );
}

export function checkLoginRateLimit(headers: Headers, identifier: string): NextResponse | null {
    const ipLimited = checkRateLimit(headers, "login:ip", LOGIN_IP_MAX_REQUESTS, LOGIN_WINDOW_MS);
    if (ipLimited) return ipLimited;

    const normalizedIdentifier = normalizeIdentifier(identifier);
    if (!normalizedIdentifier) return null;

    const ip = getClientIp(headers);
    return checkRateLimitKey(
        `login:ip-account:${ip}:${normalizedIdentifier}`,
        { prefix: "login:ip-account", ip, identifier: normalizedIdentifier },
        LOGIN_IP_ACCOUNT_MAX_REQUESTS,
        LOGIN_WINDOW_MS
    );
}

export function resetLoginAccountRateLimit(headers: Headers, identifier: string): void {
    const normalizedIdentifier = normalizeIdentifier(identifier);
    if (!normalizedIdentifier) return;
    const ip = getClientIp(headers);
    rateLimitStore.delete(`login:ip-account:${ip}:${normalizedIdentifier}`);
}

export function clearRateLimitStore(): void {
    rateLimitStore.clear();
}
