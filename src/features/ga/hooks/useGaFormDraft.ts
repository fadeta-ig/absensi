"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface UseGaFormDraftOptions<T> {
    key: string;
    initialValue: T;
    baselineVersion?: string | null;
    debounceMs?: number;
    enabled?: boolean;
    maxAgeHours?: number;
}

interface StoredGaDraft<T> {
    data: T;
    timestamp: string;
    baselineVersion?: string | null;
}

function stableStringify(value: unknown): string {
    try {
        return JSON.stringify(value);
    } catch {
        return "";
    }
}

/**
 * Hook draf formulir khusus portal WIG002:
 * - Tidak menyimpan draf otomatis saat halaman baru dibuka tanpa perubahan pengguna.
 * - Memvalidasi `baselineVersion` agar draf edit basi tidak menimpa data server terbaru.
 * - Membatalkan timer tertunda saat `clearDraft()` / `resetDraft()` dipanggil sehingga draf tidak ditulis ulang.
 */
export function useGaFormDraft<T>({
    key,
    initialValue,
    baselineVersion = null,
    debounceMs = 500,
    enabled = true,
    maxAgeHours = 24,
}: UseGaFormDraftOptions<T>) {
    const [formData, setFormDataState] = useState<T>(initialValue);
    const [hasDraft, setHasDraft] = useState(false);
    const [lastSaved, setLastSaved] = useState<Date | null>(null);

    const initialRef = useRef<T>(initialValue);
    const baselineSnapshotRef = useRef<string>(stableStringify(initialValue));
    const isInitializedRef = useRef(false);
    const suppressPersistRef = useRef(false);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const cancelPendingWrite = useCallback(() => {
        if (timerRef.current !== null) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    useEffect(() => {
        initialRef.current = initialValue;
        baselineSnapshotRef.current = stableStringify(initialValue);
    }, [initialValue]);

    // 1. Muat draf lokal yang masih valid saat mount / ganti key
    useEffect(() => {
        isInitializedRef.current = false;
        suppressPersistRef.current = true;
        cancelPendingWrite();

        if (!enabled || typeof window === "undefined") {
            isInitializedRef.current = true;
            suppressPersistRef.current = false;
            return;
        }

        try {
            const raw = localStorage.getItem(key);
            if (raw) {
                const parsed = JSON.parse(raw) as StoredGaDraft<T>;
                const draftDate = new Date(parsed.timestamp);
                const ageInHours = (Date.now() - draftDate.getTime()) / (1000 * 60 * 60);
                const versionMatches =
                    !baselineVersion ||
                    !parsed.baselineVersion ||
                    parsed.baselineVersion === baselineVersion;

                if (
                    !Number.isNaN(draftDate.getTime()) &&
                    ageInHours <= maxAgeHours &&
                    versionMatches &&
                    stableStringify(parsed.data) !== baselineSnapshotRef.current
                ) {
                    setFormDataState(parsed.data);
                    setHasDraft(true);
                    setLastSaved(draftDate);
                } else {
                    localStorage.removeItem(key);
                    setHasDraft(false);
                    setLastSaved(null);
                }
            }
        } catch {
            try {
                localStorage.removeItem(key);
            } catch {
                // Abaikan galat storage browser
            }
        } finally {
            isInitializedRef.current = true;
            suppressPersistRef.current = false;
        }

        return () => cancelPendingWrite();
    }, [key, enabled, maxAgeHours, baselineVersion, cancelPendingWrite]);

    // 2. Simpan draf hanya bila pengguna benar-benar mengubah data dari baseline awal
    useEffect(() => {
        if (!enabled || !isInitializedRef.current || suppressPersistRef.current || typeof window === "undefined") {
            return;
        }

        cancelPendingWrite();

        const currentSnapshot = stableStringify(formData);
        if (currentSnapshot === baselineSnapshotRef.current) {
            try {
                localStorage.removeItem(key);
            } catch {
                // Abaikan galat storage
            }
            setHasDraft(false);
            setLastSaved(null);
            return;
        }

        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            if (suppressPersistRef.current) return;
            try {
                const now = new Date();
                const payload: StoredGaDraft<T> = {
                    data: formData,
                    timestamp: now.toISOString(),
                    baselineVersion,
                };
                localStorage.setItem(key, JSON.stringify(payload));
                setHasDraft(true);
                setLastSaved(now);
            } catch {
                // Abaikan bila quota penuh / private mode
            }
        }, debounceMs);

        return () => cancelPendingWrite();
    }, [formData, key, debounceMs, enabled, baselineVersion, cancelPendingWrite]);

    // Helper untuk memperbarui nilai awal programatik (misal kategori default) tanpa memicu draf
    const setBaselineField = useCallback((updater: (prev: T) => T) => {
        suppressPersistRef.current = true;
        setFormDataState((prev) => {
            const next = updater(prev);
            initialRef.current = updater(initialRef.current);
            baselineSnapshotRef.current = stableStringify(initialRef.current);
            return next;
        });
        queueMicrotask(() => {
            suppressPersistRef.current = false;
        });
    }, []);

    // Hapus draf dari localStorage tanpa mereset state (dipakai pasca submit berhasil)
    const clearDraft = useCallback(() => {
        cancelPendingWrite();
        suppressPersistRef.current = true;
        if (typeof window !== "undefined") {
            try {
                localStorage.removeItem(key);
            } catch {
                // Abaikan galat storage
            }
        }
        setHasDraft(false);
        setLastSaved(null);
    }, [key, cancelPendingWrite]);

    // Hapus draf sekaligus mengembalikan seluruh isian formulir ke nilai awal
    const resetDraft = useCallback(() => {
        cancelPendingWrite();
        suppressPersistRef.current = true;
        if (typeof window !== "undefined") {
            try {
                localStorage.removeItem(key);
            } catch {
                // Abaikan galat storage
            }
        }
        setFormDataState(initialRef.current);
        setHasDraft(false);
        setLastSaved(null);
        queueMicrotask(() => {
            suppressPersistRef.current = false;
        });
    }, [key, cancelPendingWrite]);

    return {
        formData,
        setFormData: setFormDataState,
        setBaselineField,
        hasDraft,
        lastSaved,
        clearDraft,
        resetDraft,
    };
}
