/**
 * Mock analistler (GAME_DESIGN › Analist): kulüplerin analistleri, sözleşmeleri, haftalık aday
 * listesi (antrenörle aynı takvim ve kurallar), maç sonu raporu ve rakip raporu. Maaş, imza ücreti,
 * rapor ve Gözlem eşikleri mock formülüdür; gerçek değerler sunucuda (`settings` › `analyst.*`).
 */
import { Rng, autoPickTactic, generateName, startingElevenStrength } from "@kagz/engine";
import {
  DEFAULT_PLAN_RULES,
  TEAM_INSTRUCTION_REVEAL_ORDER,
  analystReportLevel,
  planReview,
  toPlanEvent,
  type AnalystAttributes,
  type AnalystCandidate,
  type AnalystMatchReport,
  type AnalystOpponentReport,
  type AnalystPublic,
  type AnalystShortlist,
  type ClubAnalyst,
  type Fixture,
  type Flank,
  type PlanReview,
  type PlanRow,
  type RevealedTactic,
  type SavedTactic,
  type Tactic,
  type TeamInstructions,
} from "@kagz/shared";
import { shortlistRefreshesAt, weekOf, type ScoutNetworkEffect } from "./coach";
import { nextFixture } from "./condition";
import {
  clubs,
  fixturesWithScores,
  liveOrdersOf,
  matchTactic,
  playersByClub,
  quickResult,
} from "./data";
import { addTransaction, currentSeason, round } from "./economy";

interface Contract {
  analyst: AnalystPublic;
  salary: number;
  untilSeason: number;
}

const contracts = new Map<string, Contract>();

const clamp = (v: number) => Math.min(20, Math.max(1, Math.round(v)));

/** Genel seviye etrafında 1 güçlü (+4) ve 1 zayıf (−4) yön. */
function attributesAround(rng: Rng, level: number): AnalystAttributes {
  const keys = ["matchReading", "opponentScouting", "observation"] as const;
  const strong = rng.int(0, 2);
  const weak = (strong + rng.int(1, 2)) % 3;
  const out = {} as Record<(typeof keys)[number], number>;
  keys.forEach((k, i) => {
    const shift = i === strong ? 4 : i === weak ? -4 : 0;
    out[k] = clamp(level + shift + rng.int(-1, 1));
  });
  return out;
}

function generateAnalyst(rng: Rng, id: string, clubId: string | null, level: number) {
  return {
    id,
    clubId,
    ...generateName(rng),
    age: rng.int(27, 60),
    attributes: attributesAround(rng, level),
  } satisfies AnalystPublic;
}

const average = (a: AnalystAttributes) => (a.matchReading + a.opponentScouting + a.observation) / 3;
const analystSalary = (a: AnalystPublic) =>
  round(120_000 * 1.12 ** (average(a.attributes) - 10), 10_000);

export function resetAnalysts() {
  const rng = new Rng("kagz-mock-analysts-1");
  const season = currentSeason();
  contracts.clear();
  shortlists.clear();
  // Kullanıcı kulübünün ve çoğu kulübün analisti var; her üçüncü kulüp analistsiz.
  clubs.forEach((club, i) => {
    if (i % 3 === 2) return;
    const level = Math.round((rng.int(1, 20) + rng.int(1, 20)) / 2);
    const analyst = generateAnalyst(rng, `analyst-${i + 1}`, club.id, level);
    contracts.set(club.id, {
      analyst,
      salary: analystSalary(analyst),
      untilSeason: season + (i % 3),
    });
  });
}

export const analystsPublic = (): AnalystPublic[] => [...contracts.values()].map((c) => c.analyst);
export const analystOf = (clubId: string) => contracts.get(clubId)?.analyst ?? null;

const fireCostOf = (c: Contract) => {
  const seasonsLeft = Math.max(1, c.untilSeason - currentSeason() + 1);
  return { seasonsLeft, fireCost: Math.round((c.salary * seasonsLeft) / 2) };
};

export function clubAnalyst(clubId: string): ClubAnalyst {
  const c = contracts.get(clubId);
  if (!c) return { clubId, analyst: null, contract: null };
  const { seasonsLeft, fireCost } = fireCostOf(c);
  return {
    clubId,
    analyst: c.analyst,
    contract: { salary: c.salary, untilSeason: c.untilSeason, seasonsLeft, fireCost },
  };
}

const replaceCost = (clubId: string) => {
  const c = contracts.get(clubId);
  return c ? fireCostOf(c).fireCost : null;
};

export type FireAnalystOutcome =
  | { ok: true; club: ClubAnalyst }
  | { ok: false; code: "no_analyst" | "insufficient_funds"; message: string };

export function fireAnalyst(
  clubId: string,
  available: number,
  now = Date.now(),
): FireAnalystOutcome {
  const c = contracts.get(clubId);
  const cost = replaceCost(clubId);
  if (!c || cost === null) {
    return { ok: false, code: "no_analyst", message: "Kulübünün analisti yok" };
  }
  if (cost > available) {
    return { ok: false, code: "insufficient_funds", message: "Bütçe tazminata yetmiyor" };
  }
  addTransaction(clubId, {
    id: `${clubId}-fire-${c.analyst.id}`,
    at: new Date(now).toISOString(),
    kind: "releaseCompensation",
    amount: -cost,
    description: `Analist tazminatı: ${c.analyst.firstName} ${c.analyst.lastName}`,
  });
  contracts.delete(clubId);
  return { ok: true, club: clubAnalyst(clubId) };
}

// --- Haftalık aday listesi ---

interface ShortlistState {
  candidates: AnalystCandidate[];
  signed: boolean;
}
const shortlists = new Map<string, ShortlistState>();

function shortlistState(clubId: string, net: ScoutNetworkEffect, now: number): ShortlistState {
  const week = weekOf(now);
  const k = `${clubId}:${week}`;
  let s = shortlists.get(k);
  if (!s) {
    const strength = startingElevenStrength(playersByClub.get(clubId) ?? []);
    const all = clubs.map((c) => startingElevenStrength(playersByClub.get(c.id) ?? []));
    const leagueAvg = all.reduce((x, y) => x + y, 0) / Math.max(1, all.length);
    const relative = Math.min(3, Math.max(-3, (strength - leagueAvg) / 3));
    const rng = new Rng(`kagz-mock-analyst-shortlist-${clubId}-${week}`);
    const candidates = Array.from({ length: net.candidates }, (_, i) => {
      const luck = Math.round((rng.int(-3, 3) + rng.int(-3, 3)) / 2);
      const id = `acand-${clubId}-${week}-${i + 1}`;
      const analyst = generateAnalyst(rng, id, null, clamp(10 + relative + net.levelShift + luck));
      const salary = analystSalary(analyst);
      return { id, analyst, salary, signingFee: round(salary * 2.5, 10_000) };
    });
    s = { candidates, signed: false };
    shortlists.set(k, s);
  }
  return s;
}

export function analystShortlist(
  clubId: string,
  available: number,
  net: ScoutNetworkEffect,
  now = Date.now(),
): AnalystShortlist {
  const s = shortlistState(clubId, net, now);
  return {
    clubId,
    candidates: s.candidates,
    refreshesAt: shortlistRefreshesAt(now),
    signedThisWeek: s.signed,
    replaceCost: replaceCost(clubId),
    available,
    serverTime: new Date(now).toISOString(),
  };
}

export type SignAnalystOutcome =
  { ok: true; club: ClubAnalyst } | { ok: false; status: 404 | 409; code: string; message: string };

export function signAnalyst(
  clubId: string,
  candidateId: string,
  contractSeasons: number,
  available: number,
  net: ScoutNetworkEffect,
  now = Date.now(),
): SignAnalystOutcome {
  const s = shortlistState(clubId, net, now);
  const cand = s.candidates.find((c) => c.id === candidateId);
  if (!cand) {
    return { ok: false, status: 404, code: "candidate_not_found", message: "Aday listede yok" };
  }
  if (s.signed) {
    return {
      ok: false,
      status: 409,
      code: "already_signed_this_week",
      message: "Bu hafta zaten bir analist imzaladın",
    };
  }
  const fire = replaceCost(clubId) ?? 0;
  if (cand.signingFee + fire > available) {
    return { ok: false, status: 409, code: "insufficient_funds", message: "Bütçe yetmiyor" };
  }
  const old = contracts.get(clubId);
  const at = new Date(now).toISOString();
  if (old && fire > 0) {
    addTransaction(clubId, {
      id: `${clubId}-fire-${old.analyst.id}`,
      at,
      kind: "releaseCompensation",
      amount: -fire,
      description: `Analist tazminatı: ${old.analyst.firstName} ${old.analyst.lastName}`,
    });
  }
  addTransaction(clubId, {
    id: `${clubId}-sign-${cand.id}`,
    at,
    kind: "transferPurchase",
    amount: -cand.signingFee,
    description: `Analist imza ücreti: ${cand.analyst.firstName} ${cand.analyst.lastName}`,
  });
  contracts.set(clubId, {
    analyst: { ...cand.analyst, clubId },
    salary: cand.salary,
    untilSeason: currentSeason() + contractSeasons - 1,
  });
  s.candidates = s.candidates.filter((c) => c.id !== candidateId);
  s.signed = true;
  return { ok: true, club: clubAnalyst(clubId) };
}

// --- Raporlar ---

const nameOf = (playerId: string) => {
  for (const list of playersByClub.values()) {
    const p = list.find((x) => x.id === playerId);
    if (p) return `${p.firstName} ${p.lastName}`;
  }
  return "Bilinmeyen oyuncu";
};

/** 3×3 bölgeden kanat; deplasman takımı için ayna (mock yaklaşımı). */
const flankOf = (zone: number, home: boolean): Flank => {
  const col = home ? zone % 3 : 2 - (zone % 3);
  return col === 0 ? "left" : col === 1 ? "center" : "right";
};

/** Maç sonu raporu; analist yoksa ya da maç bitmediyse null. */
export function analystMatchReport(clubId: string, fixture: Fixture): AnalystMatchReport | null {
  const analyst = analystOf(clubId);
  if (!analyst || fixture.status !== "played" || fixture.forfeit) return null;
  const home = fixture.homeClubId === clubId;
  const side = home ? "home" : "away";
  const r = quickResult(fixture);
  const level = analystReportLevel(analyst.attributes.matchReading);
  const own = home ? r.score.home : r.score.away;
  const opp = home ? r.score.away : r.score.home;
  const rated = [...r.ratings[side]].sort((a, b) => b.rating - a.rating);
  const best = rated[0];
  const worst = rated[rated.length - 1];
  const result = own > opp ? "kazandık" : own < opp ? "kaybettik" : "berabere kaldık";
  const goals = r.events.filter((e) => e.type === "goal" && e.zone !== null);
  const deep = level >= 2;
  const full = level >= 3;
  const plan = full ? (clubPlanReview(clubId, fixture)?.rows ?? []) : [];
  const said = (tone: PlanRow["tone"]) =>
    plan.filter((p) => p.tone === tone).map((p) => `${p.title}: ${p.text}`);
  return {
    fixtureId: fixture.id,
    clubId,
    analystId: analyst.id,
    level,
    summary: `${own}-${opp} ${result}. ${r.stats.xg[side] > r.stats.xg[home ? "away" : "home"] ? "Daha çok pozisyon bulduk." : "Rakip daha çok pozisyon buldu."}`,
    best: best
      ? { playerId: best.playerId, name: nameOf(best.playerId), rating: best.rating }
      : null,
    worst: worst
      ? { playerId: worst.playerId, name: nameOf(worst.playerId), rating: worst.rating }
      : null,
    goalsFor: deep ? goals.filter((e) => e.side === side).map((e) => flankOf(e.zone!, home)) : null,
    goalsAgainst: deep
      ? goals.filter((e) => e.side !== side).map((e) => flankOf(e.zone!, home))
      : null,
    tired: deep
      ? Object.entries(r.finalCondition[side])
          .filter(([, c]) => c < 60)
          .map(([playerId, condition]) => ({
            playerId,
            name: nameOf(playerId),
            condition: Math.round(condition),
          }))
      : null,
    incidents: deep
      ? r.injuries
          .filter((i) => i.side === side)
          .map((i) => `${nameOf(i.playerId)} ${i.minute}. dakikada sakatlandı (${i.matches} maç)`)
      : null,
    worked: full ? said("plus") : null,
    didntWork: full ? said("minus") : null,
    suggestion: full ? "Sıradaki maçta tempoyu bir kademe düşürüp kondisyonu koru." : null,
  };
}

/** "Planın tuttu mu?" kartı: gerçek hesap (shared `planReview`), mock maçın olaylarıyla. */
export function clubPlanReview(clubId: string, fixture: Fixture): PlanReview | null {
  const mine = (f: Fixture) => f.homeClubId === clubId || f.awayClubId === clubId;
  if (fixture.status !== "played" || fixture.forfeit || !mine(fixture)) return null;
  const sideOf = (f: Fixture) => (f.homeClubId === clubId ? "home" : "away");
  const analyst = analystOf(clubId);
  const level = analyst ? analystReportLevel(analyst.attributes.matchReading) : 0;
  const side = sideOf(fixture);
  const r = quickResult(fixture);
  const review = planReview({
    side,
    tactic: matchTactic(clubId),
    orders: liveOrdersOf(fixture.id),
    events: r.events.map(toPlanEvent),
    goalsFor: r.score[side],
    goalsAgainst: r.score[side === "home" ? "away" : "home"],
    level,
    recent:
      level >= DEFAULT_PLAN_RULES.recentFromLevel
        ? fixturesWithScores()
            .filter(
              (f) =>
                f.status === "played" &&
                !f.forfeit &&
                mine(f) &&
                f.scheduledAt < fixture.scheduledAt,
            )
            .slice(-DEFAULT_PLAN_RULES.recentMatches)
            .map((f) => ({ side: sideOf(f), events: quickResult(f).events.map(toPlanEvent) }))
        : [],
    rules: DEFAULT_PLAN_RULES,
  });
  return review && { fixtureId: fixture.id, clubId, ...review };
}

/** Rakip raporu; analist ya da sıradaki maç yoksa null. */
export function analystOpponentReport(
  clubId: string,
  savedTactic: (clubId: string) => SavedTactic | undefined,
): AnalystOpponentReport | null {
  const analyst = analystOf(clubId);
  const f = nextFixture(clubId);
  if (!analyst || !f) return null;
  const opponentClubId = f.homeClubId === clubId ? f.awayClubId : f.homeClubId;
  const players = playersByClub.get(opponentClubId) ?? [];
  const tactic =
    savedTactic(opponentClubId)?.tactic ??
    (players.length >= 11 ? autoPickTactic(players, "4-3-3") : null);
  const level = analystReportLevel(analyst.attributes.opponentScouting);
  const dangerous = [...players]
    .filter((p) => p.position !== "GK")
    .sort((a, b) => b.currentAbility - a.currentAbility)[0];
  // Rakibin son maçlarında en çok gol yediği kanat.
  const conceded: Flank[] = fixturesWithScores()
    .filter(
      (x) =>
        x.status === "played" &&
        !x.forfeit &&
        (x.homeClubId === opponentClubId || x.awayClubId === opponentClubId),
    )
    .slice(-3)
    .flatMap((x) => {
      const home = x.homeClubId === opponentClubId;
      return quickResult(x)
        .events.filter(
          (e) => e.type === "goal" && e.zone !== null && e.side !== (home ? "home" : "away"),
        )
        .map((e) => flankOf(e.zone!, home));
    });
  const counts = new Map<Flank, number>();
  for (const c of conceded) counts.set(c, (counts.get(c) ?? 0) + 1);
  const weakFlank = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    fixtureId: f.id,
    opponentClubId,
    analystId: analyst.id,
    level,
    formation: tactic?.formation ?? null,
    dangerousPlayer: dangerous
      ? {
          playerId: dangerous.id,
          name: `${dangerous.firstName} ${dangerous.lastName}`,
          rating: Math.round(dangerous.currentAbility / 10),
        }
      : null,
    weakFlank: level >= 2 ? weakFlank : null,
    counterSuggestion:
      level >= 3
        ? weakFlank
          ? `Rakip ${weakFlank === "center" ? "merkezden" : weakFlank === "left" ? "sol kanattan" : "sağ kanattan"} gol yiyor: hücumu o tarafa yönlendir.`
          : "Rakip derin savunuyor: sabırlı, kısa paslı oyun öner."
        : null,
    revealed: revealMock(tactic, analyst.attributes.observation),
  };
}

/**
 * Gözlem süzgeci (gerçekte sunucu `revealTactic`): her 4 puan bir takım talimatı; 12+ üç, 17+ altı
 * oyuncunun rolü (kaleci hariç, yuva sırasıyla). Rakip raporu ve maç içi danışman kullanır.
 */
export function revealMock(
  tactic: Pick<Tactic, "instructions" | "lineup"> | null,
  observation: number,
): RevealedTactic {
  if (!tactic) return { instructions: {}, roles: [], hiddenLeft: 0 };
  const instructionCount = Math.min(
    TEAM_INSTRUCTION_REVEAL_ORDER.length,
    Math.floor(observation / 4),
  );
  const roleCount = observation >= 17 ? 6 : observation >= 12 ? 3 : 0;
  const instructions: Partial<TeamInstructions> = {};
  for (const key of TEAM_INSTRUCTION_REVEAL_ORDER.slice(0, instructionCount)) {
    (instructions as Record<string, unknown>)[key] = tactic.instructions[key];
  }
  const roles = [...tactic.lineup]
    .filter((s) => s.slot !== 0)
    .sort((a, b) => a.slot - b.slot)
    .slice(0, roleCount)
    .map((s) => ({ playerId: s.playerId, role: s.role }));
  const total = TEAM_INSTRUCTION_REVEAL_ORDER.length + 10;
  return { instructions, roles, hiddenLeft: total - instructionCount - roles.length };
}
