import type { Club, CrestStatus, SetClubCrestBody } from "@kagz/shared";
import { base64ToBytes, checkCrestImage } from "@/lib/png";
import { clubs } from "./data";
import { isInterim } from "./divisions";
import { currentSeason } from "./economy";

/** Kulüp başına: son değişikliğin sezonu ve bir sonraki seçimin hakkı harcayıp harcamayacağı. */
interface CrestState {
  changedSeason: number | null;
  /** İlk seçim ve admin kaldırdıktan sonraki seçim hakkı harcamaz. */
  freeNext: boolean;
}
const states = new Map<string, CrestState>();

const stateOf = (clubId: string): CrestState =>
  states.get(clubId) ?? { changedSeason: null, freeNext: true };

export function resetCrests() {
  states.clear();
  for (const c of clubs) delete c.crest;
}

export function crestStatus(club: Club): CrestStatus {
  const st = stateOf(club.id);
  const season = currentSeason();
  // Ara dönemde sınır yok (GAME_DESIGN › Ligi iptal et › Ara dönem).
  const canChange =
    isInterim() || st.freeNext || st.changedSeason === null || st.changedSeason < season;
  return {
    crest: club.crest ?? null,
    canChange,
    nextChangeSeason: canChange ? null : season + 1,
  };
}

export type SetCrestResult =
  | { ok: true; status: CrestStatus }
  | { ok: false; status: 400 | 409; code: string; message: string };

export function setCrest(club: Club, body: SetClubCrestBody): SetCrestResult {
  if (!crestStatus(club).canChange) {
    return {
      ok: false,
      status: 409,
      code: "crest_change_limit",
      message: "Arma sezonda bir kez değişebilir",
    };
  }
  if (body.kind === "image") {
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(body.pngBase64);
    } catch {
      return { ok: false, status: 400, code: "bad_crest_image", message: "Görsel okunamadı" };
    }
    if (checkCrestImage(bytes)) {
      return {
        ok: false,
        status: 400,
        code: "bad_crest_image",
        message: "Arma 512×512, en fazla 300 KB PNG olmalı",
      };
    }
    // Mock'ta dosya saklanmaz; görsel veri adresi olarak döner.
    club.crest = { kind: "image", url: `data:image/png;base64,${body.pngBase64}` };
  } else {
    club.crest = { kind: "template", shape: body.shape, symbol: body.symbol };
  }
  const st = stateOf(club.id);
  // Ücretsiz seçim (ilk seçim ya da admin kaldırdıktan sonra) sezonluk hakkı harcamaz.
  states.set(club.id, {
    // Ücretsiz seçim ve ara dönemdeki seçim hakkı harcamaz.
    changedSeason: st.freeNext || isInterim() ? st.changedSeason : currentSeason(),
    freeNext: false,
  });
  return { ok: true, status: crestStatus(club) };
}

/** Admin yüklenmiş armayı kaldırır; menajer o sezon yeniden seçebilir. */
export function removeCrest(club: Club): boolean {
  if (club.crest?.kind !== "image") return false;
  delete club.crest;
  states.set(club.id, { ...stateOf(club.id), freeNext: true });
  return true;
}
