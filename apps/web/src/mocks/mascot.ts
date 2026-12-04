import type { Club, MascotStatus, SetClubMascotBody } from "@kagz/shared";
import { base64ToBytes, checkCrestImage } from "@/lib/png";
import { clubs, mockUser } from "./data";
import { isInterim } from "./divisions";
import { currentSeason } from "./economy";

/** Kulüp başına maskot hakkı (arma ile aynı kural: sezonda bir kez; ilk seçim ücretsiz). */
interface MascotState {
  changedSeason: number | null;
  freeNext: boolean;
}
const states = new Map<string, MascotState>();
const stateOf = (clubId: string): MascotState =>
  states.get(clubId) ?? { changedSeason: null, freeNext: true };

/** Örnek veriler: menajerin kulübü dışında iki kulübün maskotu ve sloganı var. */
const DEMO: { mascot: Club["mascot"]; slogan: string }[] = [
  {
    mascot: { kind: "template", animal: "wolf", name: "Kurt Kemal" },
    slogan: "Sürü asla yalnız yürümez",
  },
  { mascot: { kind: "template", animal: "eagle" }, slogan: "Gökyüzü bizim sahamız" },
];

export function resetMascots() {
  states.clear();
  for (const c of clubs) {
    delete c.mascot;
    delete c.slogan;
  }
  clubs
    .filter((c) => c.id !== mockUser.clubId)
    .slice(0, DEMO.length)
    .forEach((c, i) => {
      c.mascot = DEMO[i]!.mascot;
      c.slogan = DEMO[i]!.slogan;
    });
}

export function mascotStatus(club: Club): MascotStatus {
  const st = stateOf(club.id);
  const season = currentSeason();
  // Ara dönemde sınır yok (GAME_DESIGN › Ligi iptal et › Ara dönem).
  const canChange =
    isInterim() || st.freeNext || st.changedSeason === null || st.changedSeason < season;
  return {
    mascot: club.mascot ?? null,
    canChange,
    nextChangeSeason: canChange ? null : season + 1,
  };
}

export type SetMascotResult =
  | { ok: true; status: MascotStatus }
  | { ok: false; status: 400 | 409; code: string; message: string };

export function setMascot(club: Club, body: SetClubMascotBody): SetMascotResult {
  if (!mascotStatus(club).canChange) {
    return {
      ok: false,
      status: 409,
      code: "mascot_change_limit",
      message: "Maskot sezonda bir kez değişebilir",
    };
  }
  const name = body.name ? { name: body.name } : {};
  if (body.kind === "image") {
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(body.pngBase64);
    } catch {
      return { ok: false, status: 400, code: "bad_mascot_image", message: "Görsel okunamadı" };
    }
    if (checkCrestImage(bytes)) {
      return {
        ok: false,
        status: 400,
        code: "bad_mascot_image",
        message: "Maskot 512×512, en fazla 300 KB PNG olmalı",
      };
    }
    // Mock'ta dosya saklanmaz; görsel veri adresi olarak döner.
    club.mascot = { kind: "image", url: `data:image/png;base64,${body.pngBase64}`, ...name };
  } else {
    club.mascot = { kind: "template", animal: body.animal, ...name };
  }
  const st = stateOf(club.id);
  states.set(club.id, {
    // Ücretsiz seçim ve ara dönemdeki seçim hakkı harcamaz.
    changedSeason: st.freeNext || isInterim() ? st.changedSeason : currentSeason(),
    freeNext: false,
  });
  return { ok: true, status: mascotStatus(club) };
}

/** Admin yüklenmiş maskotu kaldırır; menajer o sezon yeniden seçebilir. */
export function removeMascot(club: Club): boolean {
  if (club.mascot?.kind !== "image") return false;
  delete club.mascot;
  states.set(club.id, { ...stateOf(club.id), freeNext: true });
  return true;
}
