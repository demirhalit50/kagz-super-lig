import {
  TOURNAMENT_MAX_PARTICIPANTS,
  tournamentFills,
  tournamentOddCandidates,
  tournamentSize,
  type TournamentSize,
  type TournamentTie,
} from "@kagz/shared";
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
  /** Tablonun büyüklüğü (3–4 kulüpte 4, 5–8'de 8). */
  size: TournamentSize;
  drawSeed: string;
  /** Turnuvaya girenler, eşleşme sırasıyla: ardışık ikililer ilk turda karşılaşır (`pairRound`). */
  order: string[];
  /** Yer bulamayanlar. */
  left: string[];
}

/**
 * Kura: önce (yerden çok istekli varsa) seçim, sonra eşleşme sırası.
 * - Seçim: en uzun süredir turnuva oynamamış olan önce (hiç oynamayan en önce); eşitlikte seçim
 *   sırası (`<kura tohumu>:select`).
 * - Eşleşme: girenler `<kura tohumu>:bracket` sırasına dizilir.
 * 3'ten az katılan varsa null (turnuva oynanmaz).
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
  const selected = ranked.slice(0, TOURNAMENT_MAX_PARTICIPANTS);
  return {
    size,
    drawSeed,
    order: drawOrder(selected, `${drawSeed}:bracket`),
    left: ranked.slice(TOURNAMENT_MAX_PARTICIPANTS),
  };
}

export interface RoundPairs {
  /** Turun maçları `slot` sırasıyla; tek kalanın bot maçı en sonda. */
  pairs: [string, string][];
  /** Tek kalanın rakibi olan bot; yoksa null. */
  bot: string | null;
  /** Rakipsiz üst tura çıkan (tek kalan, bot yok); yoksa null. */
  bye: string | null;
}

/**
 * Sıradaki turun eşleşmeleri. Kulüp sayısı çiftse ardışık ikililer; tekse biri tek kalır (ilk turda
 * sıranın sonuncusu, sonra `<kura tohumu>:odd:<tur>` sırasında ilk aday) ve turnuvada oynamamış bir
 * botla (`<kura tohumu>:bot` sırası) eşleşir; öyle bot yoksa bay geçer.
 */
export function pairRound(input: {
  drawSeed: string;
  /** Turnuvaya girenler, kura sırasıyla. */
  participants: readonly string[];
  /** Biten turlar, ilk turdan başlayarak; her tur `slot` sırasıyla. İlk tur için boş. */
  played: readonly (readonly Pick<TournamentTie, "homeClubId" | "awayClubId" | "winnerClubId">[])[];
  /** Ligde oynayan bot kulüpler. */
  bots: readonly string[];
}): RoundPairs {
  const fills = tournamentFills(input.participants, input.played);
  const field = fills.at(-1)?.advancing ?? [...input.participants];
  const round = input.played.length;
  let odd: string | null = null;
  if (field.length % 2 === 1) {
    odd =
      round === 0
        ? field.at(-1)!
        : drawOrder(tournamentOddCandidates(fills), `${input.drawSeed}:odd:${round}`)[0]!;
  }
  const rest = field.filter((id) => id !== odd);
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < rest.length; i += 2) pairs.push([rest[i]!, rest[i + 1]!]);
  if (odd === null) return { pairs, bot: null, bye: null };
  const used = new Set([
    ...input.participants,
    ...input.played.flat().flatMap((t) => [t.homeClubId, t.awayClubId]),
  ]);
  const free = input.bots.filter((id) => !used.has(id));
  const bot = drawOrder(free, `${input.drawSeed}:bot`)[0] ?? null;
  if (bot) pairs.push([odd, bot]);
  return { pairs, bot, bye: bot ? null : odd };
}
