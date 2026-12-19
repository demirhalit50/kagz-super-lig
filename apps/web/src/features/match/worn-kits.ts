import {
  clubKits,
  matchKits,
  type Club,
  type KitDesign,
  type MatchDetail,
  type Side,
} from "@kagz/shared";
import { isFeatureReady } from "@/lib/features";

/**
 * Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı › Maçta hangi forma). Sunucu maç girdisine
 * dondurduysa o; yoksa kulüplerin formalarından aynı kuralla (`matchKits`). Özellik hazır değilse
 * null: ekranlar eski renklerle çizilir.
 */
export function wornKits(
  match: Pick<MatchDetail, "kits"> | undefined,
  home: Club | undefined,
  away: Club | undefined,
): Record<Side, KitDesign> | null {
  if (!isFeatureReady("kits")) return null;
  // Sunucu formayı görselsiz dondurur: şablon aynıysa kulübün yüklediği görsel geri bağlanır.
  if (match?.kits)
    return {
      home: withUploadedImages(match.kits.home, home),
      away: withUploadedImages(match.kits.away, away),
    };
  if (!home || !away) return null;
  return matchKits(clubKits(home), clubKits(away));
}

/**
 * Sahadaki oyuncular için giyilen formanın yüklenen görselini geri bağlar (maç önü muhtemel 11'ler;
 * kullanıcı isteği 2026-12-08). Sunucu maç girdisine formayı görselsiz dondurur; şablonu kulübün iç
 * saha ya da deplasman formasınınkiyle aynıysa o formanın görselleri eklenir. Kilitten sonra şablon
 * değiştiyse görsel eklenmez (sahada dondurulan şablon çizilir).
 */
export function withUploadedImages(worn: KitDesign, club: Club | undefined): KitDesign {
  if (worn.imageUrl || !club) return worn;
  const own = Object.values(clubKits(club)).find((k) => sameTemplate(k, worn));
  if (!own?.imageUrl && !own?.backImageUrl) return worn;
  return {
    ...worn,
    ...(own.imageUrl ? { imageUrl: own.imageUrl } : {}),
    ...(own.backImageUrl ? { backImageUrl: own.backImageUrl } : {}),
  };
}

const TEMPLATE_FIELDS = [
  "pattern",
  "base",
  "patternColor",
  "sleeveColor",
  "collar",
  "numberColor",
] as const satisfies readonly (keyof KitDesign)[];

function sameTemplate(a: KitDesign, b: KitDesign): boolean {
  return TEMPLATE_FIELDS.every((f) => a[f].toLowerCase() === b[f].toLowerCase());
}
