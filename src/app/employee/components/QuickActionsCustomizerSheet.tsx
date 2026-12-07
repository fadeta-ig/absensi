"use client";

import { useMemo, useState } from "react";
import {
    ArrowLeft,
    ArrowRight,
    Check,
    LayoutGrid,
    Loader2,
    Lock,
    Plus,
    RotateCcw,
    X,
} from "lucide-react";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import {
    areQuickActionListsEqual,
    DEFAULT_QUICK_ACTION_IDS,
    EMPLOYEE_MENU_BY_ID,
    EMPLOYEE_MENU_CATEGORIES,
    getVisibleEmployeeMenus,
    QUICK_ACTION_MAX_ITEMS,
    QUICK_ACTION_MIN_ITEMS,
    type EmployeeMenuCapabilities,
    type EmployeeMenuDefinition,
    type EmployeeQuickActionId,
} from "@/lib/constants/employeeQuickActions";
import { EMPLOYEE_MENU_ICONS } from "./employeeMenuIcons";

export interface QuickActionsCustomizerSheetProps {
    isOpen: boolean;
    onClose: () => void;
    currentIds: readonly EmployeeQuickActionId[];
    capabilities: EmployeeMenuCapabilities;
    saving: boolean;
    onSave: (nextIds: EmployeeQuickActionId[]) => Promise<void>;
}

export default function QuickActionsCustomizerSheet(
    props: QuickActionsCustomizerSheetProps,
) {
    if (!props.isOpen) return null;
    return <QuickActionsCustomizerSheetBody {...props} />;
}

function QuickActionsCustomizerSheetBody({
    isOpen,
    onClose,
    currentIds,
    capabilities,
    saving,
    onSave,
}: QuickActionsCustomizerSheetProps) {
    const visibleMenus = useMemo(
        () => getVisibleEmployeeMenus(capabilities),
        [capabilities],
    );
    const visibleIdSet = useMemo(
        () => new Set(visibleMenus.map((item) => item.id)),
        [visibleMenus],
    );

    const normalizedCurrent = useMemo(() => {
        const filtered = currentIds.filter((id) => visibleIdSet.has(id));
        return filtered.length > 0 ? filtered : [...DEFAULT_QUICK_ACTION_IDS];
    }, [currentIds, visibleIdSet]);

    const [draftIds, setDraftIds] = useState<EmployeeQuickActionId[]>(() => normalizedCurrent);
    const [focusedId, setFocusedId] = useState<EmployeeQuickActionId | null>(null);
    const [limitNotice, setLimitNotice] = useState("");

    const groupedMenus = useMemo(() => {
        return EMPLOYEE_MENU_CATEGORIES.map((category) => ({
            title: category,
            items: visibleMenus.filter((item) => item.category === category),
        })).filter((group) => group.items.length > 0);
    }, [visibleMenus]);

    const draftMenus = useMemo(
        () =>
            draftIds
                .map((id) => EMPLOYEE_MENU_BY_ID.get(id))
                .filter((item): item is EmployeeMenuDefinition => Boolean(item)),
        [draftIds],
    );

    const slotIndexById = useMemo(
        () => new Map(draftIds.map((id, idx) => [id, idx])),
        [draftIds],
    );

    const isAtMax = draftIds.length >= QUICK_ACTION_MAX_ITEMS;
    const isAtDefault = areQuickActionListsEqual(draftIds, DEFAULT_QUICK_ACTION_IDS);
    const hasChanges = !areQuickActionListsEqual(draftIds, normalizedCurrent);

    const focusedIndex = focusedId ? (slotIndexById.get(focusedId) ?? -1) : -1;
    const focusedMenu = focusedId ? EMPLOYEE_MENU_BY_ID.get(focusedId) ?? null : null;

    const handleToggleMenu = (id: EmployeeQuickActionId) => {
        setLimitNotice("");
        const exists = slotIndexById.has(id);

        if (exists) {
            if (draftIds.length <= QUICK_ACTION_MIN_ITEMS) {
                setFocusedId(null);
                setLimitNotice(`Minimal ${QUICK_ACTION_MIN_ITEMS} menu harus tetap terpasang.`);
                return;
            }
            setDraftIds((prev) => prev.filter((item) => item !== id));
            if (focusedId === id) setFocusedId(null);
            return;
        }

        if (draftIds.length >= QUICK_ACTION_MAX_ITEMS) {
            setFocusedId(null);
            setLimitNotice(
                `Maksimal ${QUICK_ACTION_MAX_ITEMS} menu cepat. Hapus salah satu dulu untuk mengganti.`,
            );
            return;
        }

        setDraftIds((prev) => [...prev, id]);
    };

    const handleMoveFocused = (delta: -1 | 1) => {
        if (focusedIndex < 0) return;
        const targetIndex = focusedIndex + delta;
        if (targetIndex < 0 || targetIndex >= draftIds.length) return;
        setDraftIds((prev) => {
            const next = [...prev];
            const [moved] = next.splice(focusedIndex, 1);
            next.splice(targetIndex, 0, moved);
            return next;
        });
    };

    const handleResetDefaults = () => {
        setLimitNotice("");
        setFocusedId(null);
        setDraftIds([...DEFAULT_QUICK_ACTION_IDS]);
    };

    const handleSubmit = async () => {
        if (saving || draftIds.length < QUICK_ACTION_MIN_ITEMS) return;
        await onSave(draftIds);
    };

    return (
        <ResponsiveSheet
            isOpen={isOpen}
            onClose={() => {
                if (!saving) onClose();
            }}
            title="Atur Menu Cepat"
            description={`Pilih 1–${QUICK_ACTION_MAX_ITEMS} menu favorit di beranda. Menu Lainnya selalu tetap ada.`}
            size="lg"
            closeOnBackdrop={false}
            disableClose={saving}
            closeLabel="Tutup pengaturan menu cepat"
            bodyClassName="space-y-5"
            footer={
                <div className="flex items-center gap-2.5">
                    <button
                        type="button"
                        onClick={handleResetDefaults}
                        disabled={saving || isAtDefault}
                        className="btn btn-secondary min-h-[44px] px-3.5 disabled:opacity-45"
                    >
                        <RotateCcw className="w-4 h-4" />
                        Reset
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleSubmit()}
                        disabled={saving || !hasChanges || draftIds.length < QUICK_ACTION_MIN_ITEMS}
                        className="btn btn-primary flex-1 min-h-[44px]"
                    >
                        {saving ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <Check className="w-4 h-4" />
                        )}
                        {saving ? "Menyimpan..." : "Simpan Susunan"}
                    </button>
                </div>
            }
        >
            {/* Pratinjau Langsung Grid Beranda */}
            <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="emp-eyebrow">Terpasang di Beranda</h3>
                    <span className="text-[11px] font-bold text-[var(--primary)] tabular-nums">
                        {draftIds.length}/{QUICK_ACTION_MAX_ITEMS}
                    </span>
                </div>

                <div className="emp-surface p-3.5 space-y-3">
                    <div className="grid grid-cols-4 gap-y-3 gap-x-2">
                        {draftMenus.map((item) => {
                            const Icon = EMPLOYEE_MENU_ICONS[item.id];
                            const isFocused = focusedId === item.id;
                            const canRemove = draftIds.length > QUICK_ACTION_MIN_ITEMS;

                            return (
                                <div key={item.id} className="relative flex flex-col items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setFocusedId((curr) =>
                                                curr === item.id ? null : item.id,
                                            )
                                        }
                                        aria-label={`Ubah urutan ${item.label}`}
                                        aria-pressed={isFocused}
                                        className={`w-[50px] h-[50px] rounded-2xl ${item.bg} border flex items-center justify-center transition-all duration-150 active:scale-95 ${
                                            isFocused
                                                ? "border-[var(--primary)] ring-2 ring-[var(--primary)] shadow-sm"
                                                : "border-[var(--border)] hover:border-[var(--primary)]"
                                        }`}
                                    >
                                        <Icon className={`w-5 h-5 ${item.color} stroke-[1.6]`} />
                                    </button>
                                    {canRemove && (
                                        <button
                                            type="button"
                                            onClick={() => handleToggleMenu(item.id)}
                                            aria-label={`Hapus ${item.label} dari menu cepat`}
                                            className="absolute -top-1.5 right-1 w-5 h-5 rounded-full bg-[var(--card)] border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--destructive-bg)] hover:text-[var(--destructive-text)] hover:border-[var(--destructive-border)] shadow-sm flex items-center justify-center transition-colors after:content-[''] after:absolute after:-inset-1.5"
                                        >
                                            <X className="w-3 h-3 stroke-[2.5]" />
                                        </button>
                                    )}
                                    <span className="text-[10px] font-semibold text-[var(--text-secondary)] text-center leading-tight line-clamp-1">
                                        {item.label}
                                    </span>
                                </div>
                            );
                        })}

                        {/* Slot Tetap: Lainnya */}
                        <div className="relative flex flex-col items-center gap-1.5 opacity-80">
                            <div className="w-[50px] h-[50px] rounded-2xl bg-[var(--accent)] border border-[color-mix(in_srgb,var(--primary)_25%,transparent)] flex items-center justify-center">
                                <LayoutGrid className="w-5 h-5 text-[var(--primary)] stroke-[1.6]" />
                            </div>
                            <span
                                aria-hidden="true"
                                className="absolute -top-1.5 right-1 w-5 h-5 rounded-full bg-[var(--secondary)] border border-[var(--border)] text-[var(--text-muted)] flex items-center justify-center"
                            >
                                <Lock className="w-2.5 h-2.5" />
                            </span>
                            <span className="text-[10px] font-semibold text-[var(--text-muted)] text-center leading-tight">
                                Lainnya
                            </span>
                        </div>
                    </div>

                    {/* Bar pengatur urutan (muncul saat salah satu ikon pratinjau dipilih) */}
                    {focusedMenu && focusedIndex >= 0 ? (
                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--border)]">
                            <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                Posisi {focusedMenu.label} (#{focusedIndex + 1})
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => handleMoveFocused(-1)}
                                    disabled={focusedIndex === 0}
                                    aria-label="Geser ke kiri"
                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--primary)] disabled:opacity-40"
                                >
                                    <ArrowLeft className="w-3 h-3" />
                                    Kiri
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleMoveFocused(1)}
                                    disabled={focusedIndex === draftIds.length - 1}
                                    aria-label="Geser ke kanan"
                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--primary)] disabled:opacity-40"
                                >
                                    Kanan
                                    <ArrowRight className="w-3 h-3" />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <p
                            role={limitNotice ? "status" : undefined}
                            className={`pt-2 border-t border-[var(--border)] text-[11px] ${
                                limitNotice
                                    ? "font-medium text-[var(--warning)]"
                                    : "text-[var(--text-muted)]"
                            }`}
                        >
                            {limitNotice
                                || "Ketuk ikon di atas untuk geser urutan, atau pilih modul di bawah."}
                        </p>
                    )}
                </div>
            </div>

            {/* Katalog Modul Tersedia */}
            <div className="space-y-4">
                {groupedMenus.map((group) => (
                    <div key={group.title} className="space-y-2">
                        <h3 className="emp-eyebrow pl-1">{group.title}</h3>
                        <div className="grid grid-cols-1 gap-1.5">
                            {group.items.map((item) => {
                                const Icon = EMPLOYEE_MENU_ICONS[item.id];
                                const slotIndex = slotIndexById.get(item.id) ?? -1;
                                const isSelected = slotIndex !== -1;
                                const isDimmed = !isSelected && isAtMax;

                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleToggleMenu(item.id)}
                                        aria-pressed={isSelected}
                                        className={`w-full flex items-center gap-3 p-2.5 rounded-2xl border text-left transition-all duration-150 active:scale-[0.99] ${
                                            isSelected
                                                ? "border-[var(--primary)] bg-[var(--accent)]"
                                                : isDimmed
                                                    ? "border-transparent bg-[var(--card)] opacity-55 hover:opacity-80"
                                                    : "border-transparent hover:border-[var(--border)] hover:bg-[color-mix(in_srgb,var(--secondary)_55%,transparent)]"
                                        }`}
                                    >
                                        <div
                                            className={`w-9 h-9 rounded-xl ${item.bg} flex items-center justify-center shrink-0`}
                                        >
                                            <Icon className={`w-4 h-4 ${item.color} stroke-[1.8]`} />
                                        </div>

                                        <div className="flex-1 min-w-0">
                                            <p
                                                className={`text-xs font-bold leading-snug truncate ${
                                                    isSelected
                                                        ? "text-[var(--primary)]"
                                                        : "text-[var(--text-primary)]"
                                                }`}
                                            >
                                                {item.fullLabel}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                                                {item.description}
                                            </p>
                                        </div>

                                        {isSelected ? (
                                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-2 py-0.5 text-[10px] font-bold text-[var(--primary-foreground)] shrink-0 tabular-nums">
                                                <Check className="w-3 h-3 stroke-[2.5]" />
                                                #{slotIndex + 1}
                                            </span>
                                        ) : (
                                            <span
                                                aria-hidden="true"
                                                className="w-6 h-6 rounded-full border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] shrink-0"
                                            >
                                                <Plus className="w-3.5 h-3.5" />
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
        </ResponsiveSheet>
    );
}
