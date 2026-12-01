import { User, UserX, Users, Building2, Archive, HelpCircle } from "lucide-react";
import React from "react";
import {
    formatCategoryBadgeName,
    getAssetKondisiMeta,
    getAssetStatusMeta,
} from "@/features/ga/lib/assetLabels";

export function KondisiBadge({ kondisi }: { kondisi: string }) {
    const c = getAssetKondisiMeta(kondisi);
    return (
        <span
            className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
            style={{ color: c.color, backgroundColor: c.bg, borderColor: c.border ?? "transparent" }}
        >
            {c.label}
        </span>
    );
}

export function StatusBadge({ status }: { status: string }) {
    const c = getAssetStatusMeta(status);
    return (
        <span
            className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
            style={{ color: c.color, backgroundColor: c.bg, borderColor: c.border ?? "transparent" }}
        >
            {c.label}
        </span>
    );
}

export function HolderIcon({ holderType }: { holderType: string }) {
    const icons: Record<string, React.ReactNode> = {
        EMPLOYEE: <User size={13} color="var(--info)" aria-hidden="true" />,
        FORMER_EMPLOYEE: <UserX size={13} color="var(--destructive-text)" aria-hidden="true" />,
        TEAM: <Users size={13} color="var(--status-company)" aria-hidden="true" />,
        GA_POOL: <Building2 size={13} color="var(--success)" aria-hidden="true" />,
        COMPANY_OWNED: <Archive size={13} color="var(--neutral)" aria-hidden="true" />,
    };
    return (
        <span className="inline-flex items-center shrink-0">
            {icons[holderType] ?? <HelpCircle size={13} color="var(--neutral)" aria-hidden="true" />}
        </span>
    );
}

export function CategoryBadge({ prefix, name }: { prefix?: string; name: string }) {
    const displayName = formatCategoryBadgeName(name);
    const colors = [
        { c: "var(--category-1)", bg: "var(--category-1-bg)" },
        { c: "var(--category-2)", bg: "var(--category-2-bg)" },
        { c: "var(--category-3)", bg: "var(--category-3-bg)" },
        { c: "var(--category-4)", bg: "var(--category-4-bg)" },
        { c: "var(--category-5)", bg: "var(--category-5-bg)" },
        { c: "var(--category-6)", bg: "var(--category-6-bg)" },
    ];
    let hash = 0;
    for (let i = 0; i < displayName.length; i++) {
        hash = displayName.charCodeAt(i) + ((hash << 5) - hash);
    }
    const colorTheme = colors[Math.abs(hash) % colors.length];

    return (
        <span
            className="inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 rounded-full text-[11px] font-semibold"
            style={{ color: colorTheme.c, backgroundColor: colorTheme.bg }}
            title={prefix ? `${displayName} (${prefix})` : displayName}
        >
            {displayName}
        </span>
    );
}
