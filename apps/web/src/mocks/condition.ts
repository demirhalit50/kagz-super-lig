/**
 * Mock oyuncu durumu ve rakip dizilimi. Form GAME_DESIGN olasılıklarıyla (%5 / %20 / %50 / %20 /
 * %5) maç ve oyuncu başına sabit seed'le üretilir. Kondisyon SAHTE: otomatik ilk 11'e girenler
 * (son maçı oynamış sayılır) 70–99 arası, diğerleri tam. Gerçek toparlanma formülü sunucuda.
 */
import { Rng, autoPickTactic } from "@kagz/engine";
import type {
  MatchTactic,
  NextOpponent,
  SavedTactic,
  SquadCondition,
  Tactic,
} from "@kagz/shared";
import { fixtures, playersByClub } from "./data";

const FORM_TABLE: [number, number][] = [
  [0.05, 2],
  [0.25, 1],
  [0.75, 0],
  [0.95, -1],
  [1, -2],
];

/** Kulübün sıradaki (oynanmamış, ertelenmemiş, canlı olmayan) maçı. */
export function nextFixture(clubId: string) {
  return fixtures
    .filter(
      (f) =>
        (f.status === "scheduled" || f.status === "locked") &&
        (f.homeClubId === clubId || f.awayClubId === clubId),
    )
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
}

/**
 * Sıradaki maçta oynayacak taktik ve kaynağı (`getTactic` › `matchTactic`). Mock sadeleştirmesi:
 * kayıtlı taktik olduğu gibi döner (sunucu, kadrodan çıkan ya da sakat / cezalı oyuncunun yuvasını
 * doldurur); kayıt yoksa maç saatinde sakat ve cezalı olmayanlardan otomatik dizilim kurulur.
 */
export function matchTactic(clubId: string, saved: SavedTactic | undefined): MatchTactic | null {
  if (saved) return { tactic: saved.tactic, source: "saved" };
  const kickoff = Date.parse(nextFixture(clubId)?.scheduledAt ?? new Date().toISOString());
  const fit = (playersByClub.get(clubId) ?? []).filter(
    (p) =>
      !p.injuredMatches &&
      !p.suspendedMatches &&
      !(p.injuredUntil && Date.parse(p.injuredUntil) > kickoff),
  );
  return fit.length >= 11 ? { tactic: autoPickTactic(fit), source: "auto" } : null;
}

export function squadCondition(clubId: string): SquadCondition {
  const players = playersByClub.get(clubId) ?? [];
  const f = nextFixture(clubId);
  const played = new Set(
    players.length >= 11 ? autoPickTactic(players).lineup.map((s) => s.playerId) : [],
  );
  return {
    clubId,
    fixtureId: f?.id ?? null,
    players: players.map((p) => {
      const rng = new Rng(`kagz-mock-form-${f?.id ?? "none"}-${p.id}`);
      const r = rng.next();
      const form = FORM_TABLE.find(([limit]) => r < limit)?.[1] ?? 0;
      const condition = played.has(p.id) ? rng.int(70, 99) : 100;
      return { playerId: p.id, form: f ? form : 0, condition };
    }),
  };
}

export function nextOpponent(
  clubId: string,
  savedTactic: (clubId: string) => SavedTactic | undefined,
): NextOpponent | null {
  const f = nextFixture(clubId);
  if (!f) return null;
  const opponentClubId = f.homeClubId === clubId ? f.awayClubId : f.homeClubId;
  const players = playersByClub.get(opponentClubId) ?? [];
  // Mock'ta diğer kulüplerin kayıtlı taktiği yok: kayıtlı değilse otomatik dizilimi "kayıtlı"
  // sayarız; yalnızca kadrosu 11'den azsa null.
  const tactic: Tactic | null =
    savedTactic(opponentClubId)?.tactic ??
    (players.length >= 11 ? autoPickTactic(players, "4-3-3") : null);
  const byId = new Map(players.map((p) => [p.id, p]));
  return {
    fixture: f,
    opponentClubId,
    lineup: tactic && {
      formation: tactic.formation,
      starters: tactic.lineup.map((s) => {
        const p = byId.get(s.playerId);
        return {
          slot: s.slot,
          playerId: s.playerId,
          shirtNumber: p?.shirtNumber ?? null,
          name: p ? `${p.firstName} ${p.lastName}` : "?",
          position: p?.position ?? "?",
        };
      }),
    },
  };
}
