import {
  defaultClubKits,
  kitImageField,
  type AwayKitTemplate,
  type ClubKits,
  type KitCollar,
  type KitDesign,
  type KitImageSide,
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
  kitHomeBackImage?: number | null;
  kitAwayBackImage?: number | null;
}

/** Görsel sürümünün kulüp satırındaki alanı: formaya ve yüzüne (ön / arka) göre. */
export const KIT_IMAGE_COLUMN = {
  home: { front: "kitHomeImage", back: "kitHomeBackImage" },
  away: { front: "kitAwayImage", back: "kitAwayBackImage" },
} as const satisfies Record<KitKind, Record<KitImageSide, keyof KitColumns>>;

/** Görsel dosyasının adı: ön yüz `home.png`, arka yüz `home-back.png`. */
export const kitImageFile = (kind: KitKind, side: KitImageSide = "front") =>
  side === "back" ? `${kind}-back.png` : `${kind}.png`;

/** Dosya adı → forma ve yüz; tanınmayan ad null. */
export function parseKitImageFile(file: string): { kind: KitKind; side: KitImageSide } | null {
  const m = /^(home|away)(-back)?\.png$/.exec(file);
  if (!m) return null;
  return { kind: m[1] as KitKind, side: m[2] ? "back" : "front" };
}

/** Yüklenen forma görselinin adresi; sürüm tarayıcı önbelleğini yeniler. */
export const kitImagePath = (clubId: string, kind: KitKind, side: KitImageSide = "front") =>
  `/clubs/${clubId}/kits/${kitImageFile(kind, side)}`;
export const kitImageUrl = (
  clubId: string,
  kind: KitKind,
  version: number,
  side: KitImageSide = "front",
) => `/api${kitImagePath(clubId, kind, side)}?v=${version}`;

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
 * (ön ve arka yüz ayrı) sürümlü adresi.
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
  const image = (kind: KitKind, side: KitImageSide) => {
    const version = club[KIT_IMAGE_COLUMN[kind][side]];
    return version == null
      ? {}
      : { [kitImageField(side)]: kitImageUrl(club.id, kind, version, side) };
  };
  return {
    home: { ...home, ...image("home", "front"), ...image("home", "back") },
    away: { ...away, ...image("away", "front"), ...image("away", "back") },
  };
}

/** Maç girdisine yazılan forma: görsel adresleri olmadan (yalnızca vitrinde kullanılır). */
export function withoutImage({
  imageUrl: _image,
  backImageUrl: _back,
  ...kit
}: KitDesign): KitDesign {
  return kit;
}
