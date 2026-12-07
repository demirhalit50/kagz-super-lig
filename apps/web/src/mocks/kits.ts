import {
  clubKits,
  KitKindSchema,
  colorsClash,
  kitImageField,
  matchKits,
  type Club,
  type Fixture,
  type KitDesign,
  type KitImageSide,
  type KitKind,
  type KitStatus,
  type SetClubKitsBody,
} from "@kagz/shared";
import { base64ToBytes, checkCrestImage } from "@/lib/png";
import { clubs } from "./data";
import { isInterim } from "./divisions";
import { currentSeason } from "./economy";

/**
 * Kulüp formaları (GAME_DESIGN › Forma tasarımı). Şablonlar sezonda bir kez değişir (ilk tasarım,
 * admin görseli kaldırdıktan sonraki değişiklik ve ara dönem hak harcamaz); görsel serbest.
 */
interface KitState {
  changedSeason: number | null;
  freeNext: boolean;
  version: number;
}
const states = new Map<string, KitState>();

const stateOf = (clubId: string): KitState =>
  states.get(clubId) ?? { changedSeason: null, freeNext: true, version: 0 };

/** Adres parçasındaki forma türü; geçersizse null. */
export function asKitKind(v: string | undefined): KitKind | null {
  const r = KitKindSchema.safeParse(v);
  return r.success ? r.data : null;
}

export function resetKits() {
  states.clear();
  for (const c of clubs) delete c.kits;
}

export function kitStatus(club: Club): KitStatus {
  const st = stateOf(club.id);
  const season = currentSeason();
  const canChange =
    isInterim() || st.freeNext || st.changedSeason === null || st.changedSeason < season;
  return { kits: clubKits(club), canChange, nextChangeSeason: canChange ? null : season + 1 };
}

type Result =
  | { ok: true; status: KitStatus }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };

export function setKits(club: Club, body: SetClubKitsBody): Result {
  if (!kitStatus(club).canChange) {
    return {
      ok: false,
      status: 409,
      code: "kit_change_limit",
      message: "Formalar sezonda bir kez değişebilir",
    };
  }
  if (colorsClash(body.away.base, club.primaryColor)) {
    return {
      ok: false,
      status: 400,
      code: "kit_too_close",
      message: "Deplasman zemini iç saha zeminine çok yakın",
    };
  }
  const now = clubKits(club);
  const home: KitDesign = {
    ...body.home,
    base: club.primaryColor,
    patternColor: club.secondaryColor,
    ...images(now.home),
  };
  const away: KitDesign = { ...body.away, ...images(now.away) };
  club.kits = { home, away };
  const st = stateOf(club.id);
  states.set(club.id, {
    ...st,
    changedSeason: st.freeNext || isInterim() ? st.changedSeason : currentSeason(),
    freeNext: false,
  });
  return { ok: true, status: kitStatus(club) };
}

/** Şablon kaydında korunan görseller (ön ve arka yüz). */
const images = (k: KitDesign): Pick<KitDesign, "imageUrl" | "backImageUrl"> => ({
  ...(k.imageUrl ? { imageUrl: k.imageUrl } : {}),
  ...(k.backImageUrl ? { backImageUrl: k.backImageUrl } : {}),
});

/** Formanın bir yüzünün (ön / arka) görselini yükler. */
export function setKitImage(
  club: Club,
  kind: KitKind,
  pngBase64: string,
  side: KitImageSide = "front",
): Result {
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(pngBase64);
  } catch {
    return { ok: false, status: 400, code: "bad_kit_image", message: "Görsel okunamadı" };
  }
  if (checkCrestImage(bytes)) {
    return {
      ok: false,
      status: 400,
      code: "bad_kit_image",
      message: "Forma görseli 512×512, en fazla 300 KB PNG olmalı",
    };
  }
  const kits = clubKits(club);
  // Mock'ta dosya saklanmaz; görsel veri adresi olarak döner.
  club.kits = {
    ...kits,
    [kind]: { ...kits[kind], [kitImageField(side)]: `data:image/png;base64,${pngBase64}` },
  };
  return { ok: true, status: kitStatus(club) };
}

/**
 * Formanın bir yüzünün (ön / arka) görselini kaldırır; `byAdmin` ise menajerin bir sonraki şablon
 * değişikliği hak harcamaz.
 */
export function removeKitImage(
  club: Club,
  kind: KitKind,
  byAdmin: boolean,
  side: KitImageSide = "front",
): Result {
  const kits = clubKits(club);
  const field = kitImageField(side);
  if (!kits[kind][field]) {
    return { ok: false, status: 404, code: "not_found", message: "Yüklenmiş forma görseli yok" };
  }
  const rest = { ...kits[kind] };
  delete rest[field];
  club.kits = { ...kits, [kind]: rest };
  if (byAdmin) states.set(club.id, { ...stateOf(club.id), freeNext: true });
  return { ok: true, status: kitStatus(club) };
}

/** Maçta giyilen formalar (sunucu bunu kilitte dondurur; mock'ta istek anında hesaplanır). */
export function wornKits(f: Pick<Fixture, "homeClubId" | "awayClubId">) {
  const home = clubs.find((c) => c.id === f.homeClubId);
  const away = clubs.find((c) => c.id === f.awayClubId);
  if (!home || !away) return undefined;
  const worn = matchKits(clubKits(home), clubKits(away));
  const strip = ({ imageUrl: _i, backImageUrl: _b, ...k }: KitDesign): KitDesign => k;
  return { home: strip(worn.home), away: strip(worn.away) };
}
