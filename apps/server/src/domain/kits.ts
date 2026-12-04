import {
  defaultClubKits,
  type AwayKitTemplate,
  type ClubKits,
  type KitCollar,
  type KitDesign,
  type KitKind,
  type KitPattern,
  type SetClubKitsBody,
} from "@kagz/shared";

/**
 * Kulüp formaları (GAME_DESIGN › Forma tasarımı; Halit kararı, 2026-12-04). Saf fonksiyonlar:
 * saklanan şablonun yanıta çevrilmesi ve görsel adresi. Yüklenen PNG'nin denetimi ve sezonluk hak
 * armadakiyle aynıdır (`domain/crest.ts` › `checkCrestPng`, `crestChange`).
 */

/**
 * Veritabanında saklanan şablonlar. İç saha formasının deseni kulübün `kitPattern`'i, zemini ve
 * desen rengi kulübün iki rengidir: renkler (ara dönemde) değişince forma da değişir.
 */
export interface StoredKits {
  home: { sleeveColor: string; collar: KitCollar; numberColor: string };
  away: AwayKitTemplate;
}

/** Kulüp satırının forma alanları. */
export interface KitColumns {
  id: string;
  primaryColor: string;
  secondaryColor: string;
  kitPattern: KitPattern | null;
  kits?: StoredKits | null;
  kitHomeImage?: number | null;
  kitAwayImage?: number | null;
}

/** Yüklenen forma görselinin adresi; sürüm tarayıcı önbelleğini yeniler. */
export const kitImagePath = (clubId: string, kind: KitKind) => `/clubs/${clubId}/kits/${kind}.png`;
export const kitImageUrl = (clubId: string, kind: KitKind, version: number) =>
  `/api${kitImagePath(clubId, kind)}?v=${version}`;

/** Kaydetme gövdesi → saklanan şablon (iç saha deseni ayrıca `kitPattern`'e yazılır). */
export function storedKits(body: SetClubKitsBody): StoredKits {
  const { sleeveColor, collar, numberColor } = body.home;
  return { home: { sleeveColor, collar, numberColor }, away: body.away };
}

/** İşlem kaydına yazılan iki şablon (kaydetme gövdesiyle aynı biçim); tasarlanmamışsa null. */
export function kitTemplates(club: KitColumns): SetClubKitsBody | null {
  if (!club.kits) return null;
  return { home: { pattern: club.kitPattern ?? "plain", ...club.kits.home }, away: club.kits.away };
}

/**
 * Kulübün görünen formaları: tasarlanmamışsa varsayılanlar (`defaultClubKits`); görsel varsa
 * sürümlü adresi.
 */
export function toClubKits(club: KitColumns): ClubKits {
  const defaults = defaultClubKits({
    primaryColor: club.primaryColor,
    secondaryColor: club.secondaryColor,
    kitPattern: club.kitPattern ?? undefined,
  });
  const stored = club.kits;
  const home: KitDesign = stored
    ? {
        pattern: club.kitPattern ?? "plain",
        base: club.primaryColor,
        patternColor: club.secondaryColor,
        ...stored.home,
      }
    : defaults.home;
  const away: KitDesign = stored ? { ...stored.away } : defaults.away;
  const image = (kind: KitKind, version: number | null | undefined) =>
    version == null ? {} : { imageUrl: kitImageUrl(club.id, kind, version) };
  return {
    home: { ...home, ...image("home", club.kitHomeImage) },
    away: { ...away, ...image("away", club.kitAwayImage) },
  };
}

/** Maç girdisine yazılan forma: görsel adresi olmadan (yalnızca vitrinde kullanılır). */
export function withoutImage({ imageUrl: _image, ...kit }: KitDesign): KitDesign {
  return kit;
}
