import { tournamentSize, type TournamentSize } from "@kagz/shared";
import { createHash } from "node:crypto";
import { drawOrder } from "./fixture-draw";

/**
 * Salı Turnuvası kurası (GAME_DESIGN › Salı Turnuvası; sözleşme ve doğrulama tarifi shared
 * `tournament.ts`). Saf hesap: aynı girdi her zaman aynı kurayı verir, isteyen yeniden hesaplar.
 *
 *   kura tohumu = sha256("kagz-tournament-draw:v1|<başlama anı, ISO>|<katılan kulüpler, sıralı>|<tohum>")
 *
 * `tohum` turnuva açılırken üretilen gizli değerdir (özeti baştan yayımlanır, kendisi kayıt
 * kapanınca açıklanır): katılanlar girip çıkarak kurayı seçemez, admin de sonradan değiştiremez.
 */

export const TOURNAMENT_DRAW_VERSION = "kagz-tournament-draw:v1";
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export function tournamentDrawSeed(
  startsAt: Date,
  entrantClubIds: readonly string[],
  seed: string,
): string {
  return sha256(
    [
      TOURNAMENT_DRAW_VERSION,
      startsAt.toISOString(),
      [...entrantClubIds].sort().join(","),
      seed,
    ].join("|"),
  );
}

export interface TournamentDraw {
  size: TournamentSize;
  drawSeed: string;
  /** Turnuvaya girenler, eşleşme sırasıyla: ardışık ikililer ilk turda karşılaşır. */
  order: string[];
  /** Yer bulamayanlar. */
  left: string[];
}

/**
 * Kura: önce (yerden çok istekli varsa) seçim, sonra eşleşme sırası.
 * - Seçim: en uzun süredir turnuva oynamamış olan önce (hiç oynamayan en önce); eşitlikte seçim
 *   sırası (`<kura tohumu>:select`).
 * - Eşleşme: girenler `<kura tohumu>:bracket` sırasına dizilir.
 * 4'ten az katılan varsa null (turnuva oynanmaz).
 */
export function drawTournament(input: {
  startsAt: Date;
  seed: string;
  /** Katılan kulüpler ve her birinin en son oynadığı turnuvanın başlama anı (hiç oynamadıysa null). */
  entrants: readonly { clubId: string; lastPlayedAt: Date | null }[];
}): TournamentDraw | null {
  const ids = input.entrants.map((e) => e.clubId);
  const size = tournamentSize(ids.length);
  if (size === null) return null;
  const drawSeed = tournamentDrawSeed(input.startsAt, ids, input.seed);
  const lastPlayed = new Map(
    input.entrants.map((e) => [e.clubId, e.lastPlayedAt?.getTime() ?? Number.NEGATIVE_INFINITY]),
  );
  const tiebreak = new Map(drawOrder(ids, `${drawSeed}:select`).map((id, i) => [id, i]));
  const ranked = [...ids].sort(
    (a, b) => lastPlayed.get(a)! - lastPlayed.get(b)! || tiebreak.get(a)! - tiebreak.get(b)!,
  );
  const selected = ranked.slice(0, size);
  return {
    size,
    drawSeed,
    order: drawOrder(selected, `${drawSeed}:bracket`),
    left: ranked.slice(size),
  };
}
