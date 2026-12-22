import { NextResponse } from "next/server";
import { CAPA_API_LOCKED_MESSAGE, CAPA_INTERNAL_ENABLED } from "@/lib/constants/capaFeature";

/**
 * Guard defense-in-depth untuk seluruh endpoint `/api/capa/**`.
 *
 * Selama `CAPA_INTERNAL_ENABLED === false`, setiap panggilan langsung ke endpoint
 * CAPA mengembalikan HTTP `503` (`CAPA_COMING_SOON`) sebelum menyentuh database
 * sehingga tabel `capa_*` tidak pernah di-query dan pengguna tidak dapat memutasi data.
 *
 * Lihat panduan lengkap di `docs/specs/CAPA_INTERNAL_STATUS.md`.
 */
export function capaLockedResponse(): NextResponse | null {
    if (CAPA_INTERNAL_ENABLED) return null;
    return NextResponse.json(
        {
            error: CAPA_API_LOCKED_MESSAGE,
            code: "CAPA_COMING_SOON",
            comingSoon: true,
        },
        { status: 503 }
    );
}
