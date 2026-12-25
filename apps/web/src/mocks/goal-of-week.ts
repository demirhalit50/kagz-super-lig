import { Rng } from "@kagz/engine";
import { pickHardest, shotReadings, toShotSpeedEvent, type HardestShot } from "@kagz/shared";
import type {
  Fixture,
  GoalCandidate,
  GoalOfWeek,
  GoalOfWeekOverview,
  MatchEvent,
  User,
  VoteGoalOfWeekBody,
} from "@kagz/shared";
import { findPlayer } from "./admin-corrections";
import { matchDetail, quickResult, shotPowersOf } from "./data";

/** İstanbul UTC+3 (yaz saati yok). */
const IST = 3 * 3600_000;
const DAY = 86_400_000;

/** Maçın İstanbul takvim haftasının Pazartesi günü ("YYYY-MM-DD"). */
export function weekStart(iso: string): string {
  const d = new Date(Date.parse(iso) + IST);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

interface Week {
  season: number;
  week: number;
  from: string;
  fixtures: Fixture[];
  next: Fixture[];
}

function weeksOf(all: Fixture[]): Week[] {
  const season = all[0]?.season ?? 1;
  const byWeek = new Map<string, Fixture[]>();
  for (const f of all) {
    const k = weekStart(f.scheduledAt);
    byWeek.set(k, [...(byWeek.get(k) ?? []), f]);
  }
  const keys = [...byWeek.keys()].sort();
  return keys.map((from, i) => ({
    season,
    week: i + 1,
    from,
    fixtures: byWeek.get(from)!,
    next: byWeek.get(keys[i + 1] ?? "") ?? [],
  }));
}

const complete = (w: Week) => w.fixtures.every((f) => f.status === "played");
/** Sonraki haftanın ilk maçı başladıysa (kilit, canlı, oynandı) oylama kapanmıştır. */
const closed = (w: Week) => w.next.some((f) => f.status !== "scheduled");
const nameOf = (id: string | null) => {
  const p = id ? findPlayer(id) : undefined;
  return p ? `${p.firstName} ${p.lastName}` : null;
};

/**
 * Haftanın adayları: zorluk puanı en yüksek `limit` gol. Penaltı ve kendi kalesine goller
 * (zorluk puanı yok) aday olamaz. Eşit zorlukta önce oynanan maç, sonra önce atılan gol.
 */
export function weekCandidates(fixtures: Fixture[], limit: number): GoalCandidate[] {
  const list: Array<GoalCandidate & { at: number }> = [];
  for (const f of fixtures) {
    const events = quickResult(f).events;
    events.forEach((e, i) => {
      if (e.type !== "goal" || e.difficulty === undefined || !e.side || !e.playerId) return;
      let j = i - 1;
      while (j >= 0 && events[j]!.type === "shot") j--;
      if (events[j]?.type === "penalty") return;
      const home = e.side === "home";
      list.push({
        id: `${f.id}-${e.seq}`,
        fixtureId: f.id,
        competition: f.competition ?? "league",
        t: e.t,
        minute: e.minute,
        ...(e.added ? { added: e.added } : {}),
        clubId: home ? f.homeClubId : f.awayClubId,
        opponentClubId: home ? f.awayClubId : f.homeClubId,
        playerId: e.playerId,
        playerName: nameOf(e.playerId) ?? "?",
        assistName: nameOf(e.targetPlayerId),
        difficulty: e.difficulty,
        votes: null,
        at: Date.parse(f.scheduledAt) * 1000 + e.t,
      });
    });
  }
  return list
    .sort((a, b) => b.difficulty - a.difficulty || a.at - b.at)
    .slice(0, limit)
    .map(({ at: _at, ...c }) => c);
}

/** userId → aday id, hafta anahtarına göre. */
const votes = new Map<string, Map<string, string>>();
export const resetGoalOfWeek = () => {
  votes.clear();
  hardest.clear();
};
const keyOf = (season: number, week: number) => `${season}:${week}`;

/** SAHTE: mock'ta diğer lig üyelerinin oyları (kapanınca açıklanır). */
function otherVotes(key: string, candidates: GoalCandidate[]): string[] {
  const rng = new Rng(`gotw:${key}`);
  return candidates.length ? Array.from({ length: 6 }, () => rng.pick(candidates).id) : [];
}

function build(w: Week, user: User | null, limit: number): GoalOfWeek {
  const key = keyOf(w.season, w.week);
  const candidates = weekCandidates(w.fixtures, limit);
  const mine = user ? (votes.get(key)?.get(user.id) ?? null) : null;
  const isClosed = closed(w);
  const closesAt = w.next.length
    ? new Date(Math.min(...w.next.map((f) => Date.parse(f.scheduledAt)))).toISOString()
    : null;
  const base = {
    season: w.season,
    week: w.week,
    from: w.from,
    to: new Date(Date.parse(w.from) + 6 * DAY).toISOString().slice(0, 10),
    closesAt,
    myVoteId: mine,
  };
  if (!isClosed) {
    return { ...base, status: "open", candidates, winnerId: null, totalVotes: null };
  }
  const all = [...(votes.get(key)?.values() ?? []), ...otherVotes(key, candidates)];
  const counted = candidates.map((c) => ({ ...c, votes: all.filter((v) => v === c.id).length }));
  // Sıra zaten zorluk ve zamana göre: ilk en çok oy alan kazanır.
  const winner = counted.reduce<GoalCandidate | null>(
    (best, c) => (!best || c.votes! > best.votes! ? c : best),
    null,
  );
  return {
    ...base,
    status: "closed",
    candidates: counted,
    winnerId: winner?.id ?? null,
    totalVotes: all.length,
  };
}

export function goalOfWeek(all: Fixture[], user: User | null, limit: number): GoalOfWeekOverview {
  const weeks = weeksOf(all).filter(complete);
  const current = weeks.at(-1);
  const winners = weeks
    .filter(closed)
    .map((w) => build(w, user, limit))
    .flatMap((g) => {
      const c = g.candidates.find((x) => x.id === g.winnerId);
      return c ? [{ season: g.season, week: g.week, candidate: c }] : [];
    })
    .reverse();
  return {
    current: current ? build(current, user, limit) : null,
    winners,
    hardestShot: current ? hardestShot(current) : null,
  };
}

/**
 * Haftanın lig maçlarındaki en sert isabetli şut (sunucuyla aynı seçim). Mock'ta maç, konumsuz hızlı
 * kayıttan bulunur (altı maçı konumlu oynatmak ana sayfayı yavaşlatır); konumsuz kayıtta top yeri
 * kabadır, bu yüzden şut o maçın ekrandakiyle aynı konumlu kaydından okunur.
 */
function hardestShot(w: Week): HardestShot | null {
  const key = w.fixtures.map((f) => f.id).join("|");
  if (!hardest.has(key)) hardest.set(key, findHardest(w));
  return hardest.get(key)!;
}
const hardest = new Map<string, HardestShot | null>();

function findHardest(w: Week): HardestShot | null {
  const read = (f: Fixture, events: MatchEvent[]) =>
    pickHardest(
      shotReadings(events.map(toShotSpeedEvent), shotPowersOf(f)).map((r) => ({
        ...r,
        f,
        event: events.find((e) => e.seq === r.outcomeSeq)!,
      })),
    );
  const rough = pickHardest(
    w.fixtures
      .filter((f) => !f.forfeit && (f.competition ?? "league") === "league")
      .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
      .flatMap((f) => read(f, quickResult(f).events) ?? []),
  );
  const best = rough && read(rough.f, matchDetail(rough.f).events);
  if (!best) return null;
  const home = best.side === "home";
  return {
    season: w.season,
    week: w.week,
    fixtureId: best.f.id,
    t: best.t,
    minute: best.event.minute,
    ...(best.event.added ? { added: best.event.added } : {}),
    clubId: home ? best.f.homeClubId : best.f.awayClubId,
    opponentClubId: home ? best.f.awayClubId : best.f.homeClubId,
    playerId: best.playerId,
    playerName: nameOf(best.playerId) ?? "?",
    outcome: best.outcome,
    kmh: best.kmh,
    meters: best.meters,
  };
}

export type VoteOutcome =
  { ok: true; week: GoalOfWeek } | { ok: false; status: 404 | 409; code: string; message: string };

export function voteGoalOfWeek(
  all: Fixture[],
  user: User,
  body: VoteGoalOfWeekBody,
  limit: number,
): VoteOutcome {
  const w = weeksOf(all).find((x) => x.season === body.season && x.week === body.week);
  const candidate =
    w && complete(w)
      ? weekCandidates(w.fixtures, limit).find((c) => c.id === body.candidateId)
      : undefined;
  if (!w || !candidate) {
    return { ok: false, status: 404, code: "not_candidate", message: "Bu gol aday değil" };
  }
  if (closed(w)) {
    return { ok: false, status: 409, code: "voting_closed", message: "Oylama kapandı" };
  }
  if (candidate.clubId === user.clubId) {
    return {
      ok: false,
      status: 409,
      code: "own_club_goal",
      message: "Kendi takımının golüne oy veremezsin",
    };
  }
  const key = keyOf(w.season, w.week);
  const map = votes.get(key) ?? new Map<string, string>();
  map.set(user.id, candidate.id);
  votes.set(key, map);
  return { ok: true, week: build(w, user, limit) };
}
