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
  if (match?.kits) return match.kits;
  if (!home || !away) return null;
  return matchKits(clubKits(home), clubKits(away));
}
