"use client";

import { Check, Loader2, Send } from "lucide-react";
import DraftNotice from "@/components/ui/DraftNotice";
import ResponsiveSheet from "@/components/ui/ResponsiveSheet";
import {
    LETTER_PURPOSE_MAX_LENGTH,
    LETTER_PURPOSE_MIN_LENGTH,
    LETTER_TYPES,
    type LetterType,
} from "@/lib/constants/letterLabels";
import { getLetterTypeUi } from "./letterUiConfig";

export interface LetterRequestSheetProps {
    isOpen: boolean;
    onClose: () => void;
    selectedType: LetterType;
    onSelectType: (type: LetterType) => void;
    purpose: string;
    onPurposeChange: (value: string) => void;
    submitting: boolean;
    draftRestored: boolean;
    onDiscardDraft: () => void;
    onSubmit: (event: React.FormEvent) => void;
}

export default function LetterRequestSheet({
    isOpen,
    onClose,
    selectedType,
    onSelectType,
    purpose,
    onPurposeChange,
    submitting,
    draftRestored,
    onDiscardDraft,
    onSubmit,
}: LetterRequestSheetProps) {
    const trimmedLength = purpose.trim().length;
    const isPurposeTooShort = trimmedLength > 0 && trimmedLength < LETTER_PURPOSE_MIN_LENGTH;
    const canSubmit = !submitting && trimmedLength >= LETTER_PURPOSE_MIN_LENGTH;

    return (
        <ResponsiveSheet
            isOpen={isOpen}
            onClose={() => {
                if (!submitting) onClose();
            }}
            title="Permintaan Surat"
            description="Pilih jenis surat dan tuliskan keperluan Anda."
            size="md"
            closeOnBackdrop={false}
            disableClose={submitting}
            closeLabel="Tutup form permintaan surat"
            footer={
                <div className="flex items-center gap-2.5">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="btn btn-secondary min-h-[44px] px-4"
                    >
                        Batal
                    </button>
                    <button
                        type="submit"
                        form="employee-document-form"
                        disabled={!canSubmit}
                        className="btn btn-primary flex-1 min-h-[44px]"
                    >
                        {submitting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <Send className="w-4 h-4" />
                        )}
                        {submitting ? "Mengirim..." : "Kirim Permintaan"}
                    </button>
                </div>
            }
        >
            <form
                id="employee-document-form"
                onSubmit={onSubmit}
                className="space-y-4"
                noValidate
            >
                <DraftNotice
                    compact
                    visible={draftRestored}
                    onDiscard={onDiscardDraft}
                />

                {/* Jenis Surat */}
                <div className="space-y-2">
                    <label className="block text-xs font-semibold text-[var(--text-primary)]">
                        Jenis Surat
                    </label>
                    <div
                        className="grid grid-cols-1 gap-2"
                        role="radiogroup"
                        aria-label="Jenis Surat"
                    >
                        {LETTER_TYPES.map((type) => {
                            const cfg = getLetterTypeUi(type);
                            const TypeIcon = cfg.icon;
                            const isSelected = selectedType === type;

                            return (
                                <button
                                    key={type}
                                    type="button"
                                    role="radio"
                                    aria-checked={isSelected}
                                    onClick={() => onSelectType(type)}
                                    className={`group flex items-center justify-between gap-3 rounded-2xl border p-3 text-left transition-all duration-150 active:scale-[0.99] ${
                                        isSelected
                                            ? "border-[var(--primary)] bg-[var(--accent)]"
                                            : "border-[var(--border)] bg-[var(--card)] hover:bg-[color-mix(in_srgb,var(--secondary)_55%,transparent)]"
                                    }`}
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div
                                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                                                isSelected
                                                    ? "bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--primary)]"
                                                    : "bg-[var(--secondary)] text-[var(--text-secondary)]"
                                            }`}
                                        >
                                            <TypeIcon className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0">
                                            <p
                                                className={`text-xs font-bold leading-snug transition-colors ${
                                                    isSelected
                                                        ? "text-[var(--primary)]"
                                                        : "text-[var(--text-primary)]"
                                                }`}
                                            >
                                                {cfg.label}
                                            </p>
                                            <p className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5 truncate">
                                                {cfg.description}
                                            </p>
                                        </div>
                                    </div>

                                    <span
                                        aria-hidden="true"
                                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                            isSelected
                                                ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                                                : "border border-[var(--border)] bg-transparent group-hover:border-[var(--text-muted)]"
                                        }`}
                                    >
                                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Keperluan Surat */}
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <label
                            htmlFor="letter-purpose"
                            className="text-xs font-semibold text-[var(--text-primary)]"
                        >
                            Keperluan Surat
                        </label>
                        <span
                            className={`text-[10px] font-medium tabular-nums ${
                                isPurposeTooShort
                                    ? "text-[var(--warning)]"
                                    : "text-[var(--text-muted)]"
                            }`}
                        >
                            {trimmedLength}/{LETTER_PURPOSE_MAX_LENGTH}
                        </span>
                    </div>
                    <textarea
                        id="letter-purpose"
                        rows={3}
                        maxLength={LETTER_PURPOSE_MAX_LENGTH}
                        value={purpose}
                        onChange={(e) => onPurposeChange(e.target.value)}
                        placeholder="Contoh: Pengajuan KPR di Bank BCA"
                        required
                        className="w-full rounded-xl border border-[var(--input)] bg-[var(--background)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--primary)_15%,transparent)] transition-all resize-none"
                    />
                    {isPurposeTooShort && (
                        <p className="text-[11px] text-[var(--warning)]">
                            Minimal {LETTER_PURPOSE_MIN_LENGTH} karakter agar HR memahami keperluan surat.
                        </p>
                    )}
                </div>
            </form>
        </ResponsiveSheet>
    );
}
