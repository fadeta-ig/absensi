/**
 * Single Source of Truth untuk urutan tampilan dan aturan sematan (pin) WITS News.
 *
 * Aturan kanonik (selaras antara Prisma `orderBy` dan seluruh UI HR maupun Karyawan):
 * 1. Berita yang disematkan HR (`isPinned === true`) selalu tampil paling atas,
 *    dibatasi maksimal `MAX_PINNED_NEWS` agar berita terbaru tetap mudah terlihat.
 * 2. Baik di kelompok disematkan maupun berita biasa, urutan selalu ketat dari
 *    waktu publikasi terbaru ke terlama (`createdAt DESC`), dengan tie-breaker
 *    deterministik `id DESC`.
 */
export const MAX_PINNED_NEWS = 3;

export interface SortableNewsLike {
    id: string;
    isPinned?: boolean | null;
    createdAt: string | Date;
}

function toTimestampMs(value: string | Date): number {
    if (value instanceof Date) {
        const ms = value.getTime();
        return Number.isNaN(ms) ? 0 : ms;
    }
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
}

export function compareNewsItems(a: SortableNewsLike, b: SortableNewsLike): number {
    const aPinned = a.isPinned === true ? 1 : 0;
    const bPinned = b.isPinned === true ? 1 : 0;
    if (aPinned !== bPinned) return bPinned - aPinned;

    const aTime = toTimestampMs(a.createdAt);
    const bTime = toTimestampMs(b.createdAt);
    if (aTime !== bTime) return bTime - aTime;

    if (a.id === b.id) return 0;
    return b.id > a.id ? 1 : -1;
}

export function sortNewsItems<T extends SortableNewsLike>(items: readonly T[]): T[] {
    return [...items].sort(compareNewsItems);
}

export function partitionPinnedNews<T extends { isPinned?: boolean | null }>(
    items: readonly T[],
): { pinned: T[]; regular: T[] } {
    const pinned: T[] = [];
    const regular: T[] = [];
    for (const item of items) {
        if (item.isPinned === true) pinned.push(item);
        else regular.push(item);
    }
    return { pinned, regular };
}
