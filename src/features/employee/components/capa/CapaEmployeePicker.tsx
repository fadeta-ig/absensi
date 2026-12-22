"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { stripGelar } from "@/lib/utils/formatters";

export interface CapaRecipientOption {
    employeeId: string;
    name: string;
    department: string;
    division: string;
    position: string;
}

interface CapaEmployeePickerProps {
    id: string;
    label: string;
    value: string;
    onChange: (employeeId: string) => void;
    options: CapaRecipientOption[];
    required?: boolean;
    excludeEmployeeId?: string;
    placeholder?: string;
    optionalText?: string;
}

export default function CapaEmployeePicker({
    id,
    label,
    value,
    onChange,
    options,
    required = false,
    excludeEmployeeId,
    placeholder = "Cari nama, NIP, atau departemen...",
    optionalText = "Opsional",
}: CapaEmployeePickerProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");

    const selected = useMemo(
        () => options.find((o) => o.employeeId === value) ?? null,
        [options, value]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return options
            .filter((o) => o.employeeId !== excludeEmployeeId)
            .filter((o) =>
                !q
                    ? true
                    : o.name.toLowerCase().includes(q) ||
                      o.employeeId.toLowerCase().includes(q) ||
                      o.department.toLowerCase().includes(q) ||
                      o.position.toLowerCase().includes(q)
            )
            .slice(0, 10);
    }, [options, excludeEmployeeId, query]);

    useEffect(() => {
        if (!open) return;
        function handlePointerDown(e: MouseEvent) {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        }
        document.addEventListener("mousedown", handlePointerDown);
        return () => document.removeEventListener("mousedown", handlePointerDown);
    }, [open]);

    const showPickerInput = !selected || open;

    return (
        <div ref={containerRef} className="relative space-y-1.5">
            <label htmlFor={id} className="form-label">
                {label}{" "}
                {required ? (
                    "*"
                ) : (
                    <span className="font-normal text-[var(--text-muted)]">({optionalText})</span>
                )}
            </label>

            {selected && !open ? (
                <div className="min-h-10 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {stripGelar(selected.name)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                            {selected.department}
                            {selected.position && selected.position !== "-" ? ` · ${selected.position}` : ""}
                        </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                setQuery("");
                                setOpen(true);
                                setTimeout(() => inputRef.current?.focus(), 0);
                            }}
                            className="px-2 py-1 rounded-md text-xs font-semibold text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] min-h-8"
                        >
                            Ubah
                        </button>
                        {!required && (
                            <button
                                type="button"
                                onClick={() => {
                                    onChange("");
                                    setQuery("");
                                    setOpen(false);
                                }}
                                aria-label={`Kosongkan ${label}`}
                                className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--destructive-text)] hover:bg-[var(--secondary)] min-h-8 min-w-8 flex items-center justify-center"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <div className="relative">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                        ref={inputRef}
                        id={id}
                        type="text"
                        role="combobox"
                        aria-expanded={open}
                        aria-controls={`${id}-listbox`}
                        aria-autocomplete="list"
                        value={query}
                        onFocus={() => setOpen(true)}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setOpen(true);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Escape") {
                                setOpen(false);
                            }
                        }}
                        placeholder={selected ? `${stripGelar(selected.name)} — ketik untuk mengganti` : placeholder}
                        className="form-input pl-9 pr-8"
                    />
                    {selected && open && (
                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                setQuery("");
                            }}
                            aria-label={`Batal ubah ${label}`}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            )}

            {showPickerInput && open && (
                <ul
                    id={`${id}-listbox`}
                    role="listbox"
                    aria-label={`Daftar pilihan ${label}`}
                    className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-lg divide-y divide-[var(--border)]"
                >
                    {filtered.length === 0 ? (
                        <li className="px-3 py-2.5 text-xs text-[var(--text-muted)]">
                            Karyawan tidak ditemukan.
                        </li>
                    ) : (
                        filtered.map((opt) => (
                            <li key={opt.employeeId} role="option" aria-selected={opt.employeeId === value}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        onChange(opt.employeeId);
                                        setQuery("");
                                        setOpen(false);
                                    }}
                                    className={`w-full text-left px-3 py-2 text-xs hover:bg-[var(--secondary)] transition-colors ${
                                        opt.employeeId === value
                                            ? "bg-[color-mix(in_srgb,var(--primary)_8%,transparent)]"
                                            : ""
                                    }`}
                                >
                                    <span className="block font-semibold text-[var(--text-primary)] truncate">
                                        {stripGelar(opt.name)}
                                    </span>
                                    <span className="block text-[11px] text-[var(--text-muted)] truncate">
                                        {opt.department}
                                        {opt.position && opt.position !== "-" ? ` · ${opt.position}` : ""}
                                    </span>
                                </button>
                            </li>
                        ))
                    )}
                </ul>
            )}
        </div>
    );
}
