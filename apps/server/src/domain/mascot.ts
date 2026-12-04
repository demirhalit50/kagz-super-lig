import type { Mascot, MascotTemplate } from "@kagz/shared";

/**
 * Kulüp maskotu (GAME_DESIGN › Kulüp maskotu ve sloganı; Halit kararı, 2026-12-04). Görsel denetimi
 * ve sezonluk değiştirme hakkı armayla aynıdır (`domain/crest.ts`); burada yalnızca saklanan maskotun
 * yanıta çevrilmesi var.
 */

/** Veritabanında saklanan maskot: şablon ya da yüklenen görselin sürümü (ikisinde de isteğe bağlı ad). */
export type StoredMascot = MascotTemplate | { kind: "image"; version: number; name?: string };

/** Yüklenen maskotun adresi; sürüm, tarayıcı önbelleğini yeniler. */
export const mascotImagePath = (clubId: string) => `/clubs/${clubId}/mascot.png`;
export const mascotImageUrl = (clubId: string, version: number) =>
  `/api${mascotImagePath(clubId)}?v=${version}`;

/** Saklanan maskot → shared `Mascot` (yoksa undefined: alan yanıta hiç girmez). */
export function toMascot(clubId: string, stored: StoredMascot | null): Mascot | undefined {
  if (!stored) return undefined;
  const name = stored.name ? { name: stored.name } : {};
  return stored.kind === "image"
    ? { kind: "image", url: mascotImageUrl(clubId, stored.version), ...name }
    : { kind: "template", animal: stored.animal, ...name };
}
