import React from "react";

export function StatCard({
    icon,
    label,
    value,
    bg,
    color,
}: {
    icon: React.ReactNode;
    label: string;
    value: number | string;
    bg: string;
    color: string;
}) {
    const valueText = String(value);
    const isLongValue = valueText.length > 9;

    return (
        <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 shadow-sm hover:shadow-md transition-all duration-300 group min-w-0">
            <div
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-105"
                style={{ backgroundColor: bg, color }}
            >
                {React.isValidElement<{ size?: number; strokeWidth?: number }>(icon)
                    ? React.cloneElement(icon, { size: 22, strokeWidth: 2 })
                    : icon}
            </div>
            <div className="min-w-0 flex-1">
                <div className="text-[11px] sm:text-xs text-[var(--text-secondary)] font-semibold mb-0.5 truncate" title={label}>
                    {label}
                </div>
                <div
                    className={`${isLongValue ? "text-sm sm:text-base" : "text-lg sm:text-xl"} font-bold text-[var(--text-primary)] truncate tabular-nums`}
                    title={valueText}
                >
                    {value}
                </div>
            </div>
        </div>
    );
}

export function CategoryStat({
    icon,
    label,
    count,
    color,
}: {
    icon: React.ReactNode;
    label: string;
    count: number;
    color: string;
}) {
    return (
        <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl p-4 flex flex-row items-center gap-4 hover:shadow-md transition-all duration-300 min-w-0">
            <div
                className="p-2.5 rounded-xl bg-[var(--secondary)] border border-[var(--border)] flex-shrink-0"
                style={{ color }}
            >
                {icon}
            </div>
            <div className="flex flex-col min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-secondary)] mb-1 truncate" title={label}>
                    {label}
                </p>
                <p className="text-2xl font-bold text-[var(--text-primary)] leading-none tabular-nums">
                    {count.toLocaleString("id-ID")}
                </p>
            </div>
        </div>
    );
}

export function FilterPill({
    active,
    label,
    count,
    onClick,
}: {
    active: boolean;
    label: string;
    count?: number;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all duration-200 whitespace-nowrap ${
                active
                    ? "bg-[var(--primary)] text-white shadow-sm"
                    : "bg-[var(--card)] text-[var(--text-secondary)] border border-[var(--border)] hover:bg-[var(--secondary)]"
            }`}
        >
            {label}
            {count !== undefined && (
                <span
                    className={`px-2 py-0.5 rounded-full text-[10px] ${
                        active
                            ? "bg-white/20 text-white"
                            : "bg-[var(--secondary)] text-[var(--text-secondary)]"
                    }`}
                >
                    {count.toLocaleString("id-ID")}
                </span>
            )}
        </button>
    );
}
