import {
  CREST_IMAGE_MAX_BYTES,
  CREST_IMAGE_SIZE,
  type Crest,
  type CrestTemplate,
} from "@kagz/shared";

/**
 * Kulüp arması (GAME_DESIGN › Kulüp arması; Halit kararı, 2026-12-02). Saf fonksiyonlar: yüklenen
 * PNG'nin denetimi, sezonda bir kez değiştirme hakkı ve saklanan armanın yanıta çevrilmesi.
 */

/** Veritabanında saklanan arma: şablon ya da yüklenen görselin sürümü. */
export type StoredCrest = CrestTemplate | { kind: "image"; version: number };

export type CrestImageProblem = "not_png" | "too_big" | "wrong_size";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const chunkType = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);

/**
 * Yüklenen dosya kurallara uyuyor mu: PNG, 512×512, en fazla 300 KB? Yalnızca başlığa bakmaz,
 * parça (chunk) yapısını da baştan sona yürür: dosya IHDR ile başlamalı, en az bir IDAT içermeli
 * ve tam IEND ile bitmelidir (sonuna başka veri eklenmiş dosya reddedilir).
 */
export function checkCrestPng(bytes: Uint8Array): CrestImageProblem | null {
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) return "not_png";
  if (bytes.length > CREST_IMAGE_MAX_BYTES) return "too_big";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let first = true;
  let data = false;
  let width = 0;
  let height = 0;
  for (;;) {
    // Parça: 4 bayt uzunluk, 4 bayt tür, veri, 4 bayt CRC.
    if (at + 12 > bytes.length) return "not_png";
    const length = view.getUint32(at);
    const type = chunkType(bytes, at + 4);
    const end = at + 12 + length;
    if (end > bytes.length) return "not_png";
    if (first) {
      if (type !== "IHDR" || length !== 13) return "not_png";
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      first = false;
    } else if (type === "IDAT") {
      data = true;
    } else if (type === "IEND") {
      if (length !== 0 || end !== bytes.length || !data) return "not_png";
      break;
    }
    at = end;
  }
  return width === CREST_IMAGE_SIZE && height === CREST_IMAGE_SIZE ? null : "wrong_size";
}

/** Base64 metni → baytlar; geçersiz karakter ya da dolgu varsa null (Node'un çözücüsü yutar). */
export function decodeBase64(text: string): Buffer | null {
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  return Buffer.from(text, "base64");
}

/** Yüklenen armanın adresi; sürüm, tarayıcı önbelleğini yeniler. */
export const crestImagePath = (clubId: string) => `/clubs/${clubId}/crest.png`;
export const crestImageUrl = (clubId: string, version: number) =>
  `/api${crestImagePath(clubId)}?v=${version}`;

/** Saklanan arma → shared `Crest` (yoksa undefined: alan yanıta hiç girmez). */
export function toCrest(clubId: string, stored: StoredCrest | null): Crest | undefined {
  if (!stored) return undefined;
  return stored.kind === "image"
    ? { kind: "image", url: crestImageUrl(clubId, stored.version) }
    : { kind: "template", shape: stored.shape, symbol: stored.symbol };
}

/** Değiştirme hakkının durumu: harcandığı son sezon ve sıradaki seçimin ücretsiz olup olmadığı. */
export interface CrestRights {
  changedSeason: number | null;
  freeNext: boolean;
}

/**
 * Arma sezonda bir kez değişir; ilk seçim ve admin kaldırdıktan sonraki seçim bu hakkı harcamaz.
 * Ara dönemde (`paused`: lig iptal edildi, yeni sezon başlamadı) sınır yoktur. Değiştirilemiyorsa
 * `nextChangeSeason` hangi sezon değişebileceğini söyler.
 */
export function crestChange(
  rights: CrestRights,
  season: number,
  paused = false,
): { canChange: boolean; nextChangeSeason: number | null } {
  const canChange =
    paused || rights.freeNext || rights.changedSeason === null || rights.changedSeason < season;
  return { canChange, nextChangeSeason: canChange ? null : season + 1 };
}

/** Bir seçimden sonraki hak durumu. Ara dönemdeki seçim hakkı harcamaz (durum aynen kalır). */
export function afterCrestChange(rights: CrestRights, season: number, paused = false): CrestRights {
  if (paused) return { ...rights };
  return { changedSeason: rights.freeNext ? rights.changedSeason : season, freeNext: false };
}
