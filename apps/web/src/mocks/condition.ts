/**
 * Mock oyuncu durumu ve rakip dizilimi. Form GAME_DESIGN olasılıklarıyla (%5 / %20 / %50 / %20 /
 * %5) maç ve oyuncu başına sabit seed'le üretilir. Kondisyon SAHTE: otomatik ilk 11'e girenler
 * (son maçı oynamış sayılır) 70–99 arası, diğerleri tam. Gerçek toparlanma formülü sunucuda.
 * Moral de SAHTE: oyuncu başına sabit seed'le bir seviye ve ona uyan son maç nedenleri (gerçek
 * hesap sunucuda, `league/morale.ts`).
 */
import { FORMATION_SLOTS, Rng, autoPickTactic } from "@kagz/engine";
import type {
  MatchTactic,
  MoraleReason,
  NextOpponent,
  PlayerMorale,
  PlayerPublic,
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

/** Mock moral seviyesi: oynayanlar biraz daha yüksek morallidir. */
const MORALE_TABLE: [number, number][] = [
  [0.1, 2],
  [0.4, 1],
  [0.8, 0],
  [0.95, -1],
  [1, -2],
];
const MOCK_MORALE_EFFECT = 0.25;

function mockMorale(playerId: string, played: boolean): PlayerMorale {
  const r = new Rng(`kagz-mock-morale-${playerId}`).next();
  const level = (MORALE_TABLE.find(([limit]) => r < (played ? limit : limit + 0.15))?.[1] ??
    -2) as PlayerMorale["level"];
  const reasons: MoraleReason[] = played
    ? [
        level >= 0 ? { kind: "win", delta: 2 } : { kind: "loss", delta: -2 },
        { kind: "started", delta: 0.5 },
        ...(level === 2 ? [{ kind: "goodRating" as const, delta: 1 }] : []),
        ...(level === -2 ? [{ kind: "badRating" as const, delta: -1 }] : []),
        { kind: "settle", delta: level >= 0 ? -1.1 : 0.9 },
      ]
    : level < 0
      ? [
          { kind: "loss", delta: -2 },
          { kind: "settle", delta: 0.7 },
        ]
      : [];
  return { level, effect: level * MOCK_MORALE_EFFECT || 0, reasons };
}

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
 * Sıradaki maçta oynayacak taktik ve kaynağı (`getTactic` › `matchTactic`). Kayıtlı taktikte maç
 * saatinde sakat ya da cezalı olan (ya da kadrodan çıkan) ilk 11 oyuncusunun yuvasına önce kendi
 * mevkisinden, yoksa herhangi bir mevkiden en yüksek MY'li boştaki oyuncu girer; yedeklerden
 * eksilen yer doldurulmaz (mock sadeleştirmesi; sunucuda `repairTactic`, kulübeyi de doldurur).
 * Kayıt yoksa maç saatinde oynayabilenlerden otomatik dizilim kurulur.
 */
export function matchTactic(clubId: string, saved: SavedTactic | undefined): MatchTactic | null {
  const kickoff = Date.parse(nextFixture(clubId)?.scheduledAt ?? new Date().toISOString());
  const fit = (playersByClub.get(clubId) ?? []).filter(
    (p) =>
      !p.injuredMatches &&
      !p.suspendedMatches &&
      !(p.injuredUntil && Date.parse(p.injuredUntil) > kickoff),
  );
  if (fit.length < 11) return null;
  if (saved) return { tactic: repairMock(saved.tactic, fit), source: "saved" };
  return { tactic: autoPickTactic(fit), source: "auto" };
}

function repairMock(tactic: Tactic, fit: PlayerPublic[]): Tactic {
  const fitIds = new Set(fit.map((p) => p.id));
  const used = new Set(tactic.lineup.map((s) => s.playerId).filter((id) => fitIds.has(id)));
  const byAbility = [...fit].sort((a, b) => b.currentAbility - a.currentAbility);
  const lineup = tactic.lineup.map((entry) => {
    if (fitIds.has(entry.playerId)) return entry;
    const position = FORMATION_SLOTS[tactic.formation][entry.slot]?.position;
    const free = byAbility.filter((p) => !used.has(p.id));
    const pick = free.find((p) => p.position === position) ?? free[0];
    if (!pick) return entry;
    used.add(pick.id);
    return { ...entry, playerId: pick.id };
  });
  const bench = tactic.bench.filter((id) => fitIds.has(id) && !used.has(id));
  return { ...tactic, lineup, bench };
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
      return {
        playerId: p.id,
        form: f ? form : 0,
        condition,
        morale: mockMorale(p.id, played.has(p.id)),
      };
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
