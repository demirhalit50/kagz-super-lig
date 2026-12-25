import { formatShot } from "@kagz/shared";
import type {
  Competition,
  FixtureStatus,
  GoalCandidate,
  GoalOfWeek,
  GoalOfWeekOverview,
  User,
  VoteGoalOfWeekBody,
} from "@kagz/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, news, players } from "../db/schema";
import { goalOfWeekResults, goalOfWeekVotes } from "../db/schema-social";
import { HttpError } from "../http/errors";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { getSetting } from "../settings/service";
import { official } from "../league/competition";
import { hardestShotOfWeek } from "./hardest-shot";

/**
 * Haftanın golü (GAME_DESIGN › Haftanın golü, Halit kararı 2026-12-01; sözleşme shared
 * `goal-of-week.ts`).
 * - Hafta = oyun haftası: her lig maç günü (lig saat diliminde, `league.timezone`) bir hafta;
 *   araya düşen kupa maçları o haftaya girer (`groupWeeks`). `week` sezon içinde 1'den sayılır.
 * - O haftanın bütün maçları oynanınca zorluk puanı en yüksek `goalOfWeek.candidates` gol aday
 *   olur. Penaltı ve kendi kalesine goller (zorluk puanı yok) aday olamaz.
 * - Oylama, sonraki haftanın ilk maçı `scheduled` dışına çıkınca (kilit, canlı, oynandı) kapanır.
 *   Sezonun son haftası ise sezonun bütün lig maçları bitince kapanır (Hamıbıra kararı,
 *   2026-12-17): ödül oylaması o an açılır ve Puskás adayları kapanan haftalardan seçilir (maç günü
 *   işinde bu adım ödül adımından önce çalışır). O ana kadar oynanmamış maçlar (play-off, ligden
 *   sonraki kupa maçı) bu haftaya sayılmaz. Oy sayıları kapanana kadar gizlidir. Kazanan: en çok oy; eşitlikte liste sırası (zorluk, sonra
 *   zaman). Maç günü işi kapanan haftanın sonucunu dondurur ve kazanan için haber yazar.
 * - Misafir de oy verir (Halit kararı, 2026-12-02); kulübü olmadığı için "kendi golü" kısıtı yok.
 */

const DAY = 86_400_000;

export interface WeekFixture {
  id: string;
  season: number;
  scheduledAt: Date;
  status: FixtureStatus;
  homeClubId: string;
  awayClubId: string;
  competition: Competition;
}

export interface Week {
  season: number;
  week: number;
  /** Haftanın Pazartesi'si (YYYY-MM-DD, lig saat dilimi). */
  from: string;
  to: string;
  fixtures: WeekFixture[];
  /** Sonraki maç haftasının maçları (sezon değişse de): kapanış bunlara bağlı. */
  next: WeekFixture[];
  /** Sezonun son haftası ve sezonun bütün lig maçları bitti: oylama kapanır. */
  seasonOver: boolean;
}

/** Anın lig saat dilimindeki günü (YYYY-MM-DD). */
export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Günün haftasının Pazartesi'si. */
export function mondayOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/**
 * Maçları oyun haftalarına böler (GAME_DESIGN › Oyun haftası: her lig maç günü oyunun içinde bir
 * hafta; Halit kararı, 2026-12-16). Her lig maç günü (lig saat diliminde gün) yeni bir hafta açar;
 * araya düşen kupa maçları önceki lig gününün haftasına girer (sezonun ilk lig gününden önceki kupa
 * maçları kendi haftasını açar). Hafta numarası sezon içinde 1'den sayılır; `from`–`to` haftanın
 * ilk ve son maç günüdür.
 */
export function groupWeeks(all: WeekFixture[], timeZone: string): Week[] {
  const sorted = [...all].sort(
    (x, y) => x.season - y.season || x.scheduledAt.getTime() - y.scheduledAt.getTime(),
  );
  const groups: {
    season: number;
    /** Haftanın lig günü (yalnızca kupa maçı varsa yok). */
    leagueDay?: string;
    from: string;
    to: string;
    fixtures: WeekFixture[];
  }[] = [];
  for (const f of sorted) {
    const day = localDate(f.scheduledAt, timeZone);
    const league = f.competition === "league";
    const last = groups.at(-1);
    if (!last || last.season !== f.season || (league && last.leagueDay !== day)) {
      groups.push({ season: f.season, from: day, to: day, fixtures: [f] });
      if (league) groups.at(-1)!.leagueDay = day;
    } else {
      last.fixtures.push(f);
      last.to = day;
    }
  }
  // Sezonun bütün lig maçları bitti mi (oynandı ya da iptal; ödül oylaması bu anda açılır).
  const leagueOpen = new Map<number, boolean>();
  for (const f of sorted) {
    if (f.competition !== "league") continue;
    const finished = f.status === "played" || f.status === "cancelled";
    leagueOpen.set(f.season, (leagueOpen.get(f.season) ?? false) || !finished);
  }
  const counter = new Map<number, number>();
  return groups.map((g, i) => {
    const week = (counter.get(g.season) ?? 0) + 1;
    counter.set(g.season, week);
    return {
      season: g.season,
      week,
      from: g.from,
      to: g.to,
      fixtures: g.fixtures,
      next: groups[i + 1]?.fixtures ?? [],
      seasonOver: groups[i + 1]?.season !== g.season && leagueOpen.get(g.season) === false,
    };
  });
}

/**
 * Haftanın bütün maçları bitti mi (ertelenen ve iptal edilen maç beklemez; en az bir maç oynanmış
 * olmalı). Sezonun ligi bittiyse son haftada henüz oynanmamış maç (play-off) beklenmez.
 */
export const isComplete = (w: Week) =>
  w.fixtures.some((f) => f.status === "played") &&
  (w.seasonOver ||
    w.fixtures.every(
      (f) => f.status === "played" || f.status === "postponed" || f.status === "cancelled",
    ));

/**
 * Sonraki haftanın ilk maçı başladıysa (kilit, canlı, oynandı) oylama kapanmıştır. Sonraki haftanın
 * bütün maçları iptal edildiyse (ör. lig iptali) de kapanır. Sezonun son haftası, sezonun bütün lig
 * maçları bitince kapanır.
 */
export const isClosed = (w: Week) =>
  w.seasonOver ||
  w.next.some((f) => f.status === "locked" || f.status === "live" || f.status === "played") ||
  (w.next.length > 0 && w.next.every((f) => f.status === "cancelled"));

/**
 * Oylamanın kapanacağı an: sonraki haftanın ilk maçı. Sezonun son haftasında saati belli değil
 * (lig bitince kapanır): null.
 */
export const closesAtOf = (w: Week): string | null => {
  const next = w.next.filter((f) => f.season === w.season);
  return next.length
    ? new Date(Math.min(...next.map((f) => f.scheduledAt.getTime()))).toISOString()
    : null;
};

export interface GoalEventRow {
  seq: number;
  t: number;
  minute: number;
  added?: number | null;
  type: string;
  side: string | null;
  playerId: string | null;
  targetPlayerId: string | null;
  difficulty: number | null;
}

/**
 * Bir maçın aday olabilecek golleri: zorluk puanı olan (kendi kalesine gol değil) ve penaltıdan
 * gelmeyen goller. `events` maçın bütün olayları, `seq` sırasıyla.
 */
export function eligibleGoals(events: GoalEventRow[]): GoalEventRow[] {
  const out: GoalEventRow[] = [];
  events.forEach((e, i) => {
    if (e.type !== "goal" || e.difficulty === null || !e.side || !e.playerId) return;
    let j = i - 1;
    while (j >= 0 && events[j]!.type === "shot") j--;
    if (events[j]?.type === "penalty") return;
    out.push(e);
  });
  return out;
}

/** Zorluk puanına göre ilk `limit` aday; eşitlikte önce oynanan maç, sonra önce atılan gol. */
export function pickCandidates(
  list: Array<GoalCandidate & { at: number }>,
  limit: number,
): GoalCandidate[] {
  return [...list]
    .sort((a, b) => b.difficulty - a.difficulty || a.at - b.at)
    .slice(0, limit)
    .map(({ at: _at, ...c }) => c);
}

/** Oyları sayar; kazanan en çok oy alan, eşitlikte listede önce gelen. */
export function tally(candidates: GoalCandidate[], votes: string[]) {
  const counted = candidates.map((c) => ({ ...c, votes: votes.filter((v) => v === c.id).length }));
  let winner: GoalCandidate | null = null;
  for (const c of counted) if (!winner || c.votes > winner.votes!) winner = c;
  const total = votes.filter((v) => candidates.some((c) => c.id === v)).length;
  return { candidates: counted, winnerId: winner?.id ?? null, totalVotes: total };
}

// --- Veritabanı ---

async function loadWeeks(db: Db): Promise<Week[]> {
  const rows = await db
    .select({
      id: fixtures.id,
      season: fixtures.season,
      scheduledAt: fixtures.scheduledAt,
      status: fixtures.status,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      competition: fixtures.competition,
    })
    .from(fixtures)
    .where(official())
    .orderBy(asc(fixtures.scheduledAt));
  const timeZone = await getSetting(db, "league.timezone");
  // Lig ve kupa maçları aynı haftada sayılır; aday kartında kupa golü "Kupa" etiketiyle görünür.
  return groupWeeks(rows, timeZone);
}

/** Haftanın adayları (maç olaylarından, oy sayıları olmadan). */
async function weekCandidates(db: Db, w: Week): Promise<GoalCandidate[]> {
  const played = w.fixtures.filter((f) => f.status === "played");
  if (!played.length) return [];
  const events = await db
    .select({
      fixtureId: matchEvents.fixtureId,
      seq: matchEvents.seq,
      t: matchEvents.t,
      minute: matchEvents.minute,
      added: matchEvents.added,
      type: matchEvents.type,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
      difficulty: matchEvents.difficulty,
    })
    .from(matchEvents)
    .where(
      inArray(
        matchEvents.fixtureId,
        played.map((f) => f.id),
      ),
    )
    .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));

  const byFixture = new Map<string, GoalEventRow[]>();
  for (const e of events) byFixture.set(e.fixtureId, [...(byFixture.get(e.fixtureId) ?? []), e]);

  const goals = played.flatMap((f) =>
    eligibleGoals(byFixture.get(f.id) ?? []).map((e) => ({ f, e })),
  );
  const ids = [
    ...new Set(goals.flatMap(({ e }) => [e.playerId, e.targetPlayerId]).filter(Boolean)),
  ] as string[];
  const names = new Map(
    (ids.length
      ? await db
          .select({ id: players.id, firstName: players.firstName, lastName: players.lastName })
          .from(players)
          .where(inArray(players.id, ids))
      : []
    ).map((p) => [p.id, `${p.firstName} ${p.lastName}`]),
  );
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);

  const limit = await getSetting(db, "goalOfWeek.candidates");
  return pickCandidates(
    goals.map(({ f, e }) => {
      const home = e.side === "home";
      return {
        id: `${f.id}-${e.seq}`,
        fixtureId: f.id,
        competition: f.competition,
        t: e.t,
        minute: e.minute,
        ...(e.added ? { added: e.added } : {}),
        clubId: home ? f.homeClubId : f.awayClubId,
        opponentClubId: home ? f.awayClubId : f.homeClubId,
        playerId: e.playerId!,
        playerName: nameOf(e.playerId) ?? "?",
        assistName: nameOf(e.targetPlayerId),
        difficulty: e.difficulty!,
        votes: null,
        at: f.scheduledAt.getTime() * 1000 + e.t,
      };
    }),
    limit,
  );
}

async function weekVotes(db: Db, w: Week) {
  return db
    .select({ userId: goalOfWeekVotes.userId, candidateId: goalOfWeekVotes.candidateId })
    .from(goalOfWeekVotes)
    .where(and(eq(goalOfWeekVotes.season, w.season), eq(goalOfWeekVotes.week, w.week)));
}

async function frozenResult(db: Db, w: Week) {
  const [row] = await db
    .select()
    .from(goalOfWeekResults)
    .where(and(eq(goalOfWeekResults.season, w.season), eq(goalOfWeekResults.week, w.week)));
  return row;
}

/** Bir haftanın görünümü (kullanıcının oyu dahil). Kapanmışsa donmuş sonuç ya da sayım. */
async function buildWeek(db: Db, w: Week, userId: string | null): Promise<GoalOfWeek> {
  const votes = await weekVotes(db, w);
  const base = {
    season: w.season,
    week: w.week,
    from: w.from,
    to: w.to,
    closesAt: closesAtOf(w),
    myVoteId: (userId && votes.find((v) => v.userId === userId)?.candidateId) || null,
  };
  if (!isClosed(w)) {
    const candidates = await weekCandidates(db, w);
    return { ...base, status: "open", candidates, winnerId: null, totalVotes: null };
  }
  const frozen = await frozenResult(db, w);
  if (frozen) {
    return {
      ...base,
      status: "closed",
      candidates: frozen.candidates,
      winnerId: frozen.winnerId,
      totalVotes: frozen.totalVotes,
    };
  }
  const result = tally(
    await weekCandidates(db, w),
    votes.map((v) => v.candidateId),
  );
  return { ...base, status: "closed", ...result };
}

/** `current`: maçları bitmiş en son hafta; `winners`: o sezonun kapanmış haftalarının kazananları. */
export async function goalOfWeekOverview(db: Db, user: User | null): Promise<GoalOfWeekOverview> {
  const weeks = (await loadWeeks(db)).filter(isComplete);
  const last = weeks.at(-1);
  if (!last) return { current: null, winners: [], hardestShot: null };
  const current = await buildWeek(db, last, user?.id ?? null);

  const winners: GoalOfWeekOverview["winners"] = [];
  for (const w of weeks.filter((x) => x.season === last.season && isClosed(x)).reverse()) {
    const view = w === last ? current : await buildWeek(db, w, null);
    const candidate = view.candidates.find((c) => c.id === view.winnerId);
    if (candidate) winners.push({ season: w.season, week: w.week, candidate });
  }
  return { current, winners, hardestShot: await hardestShotOfWeek(db, last) };
}

/** Oy ver ya da değiştir. 404 `not_candidate`, 409 `voting_closed`, 409 `own_club_goal`. */
export async function voteGoalOfWeek(
  db: Db,
  user: User,
  body: VoteGoalOfWeekBody,
  now: Date,
): Promise<GoalOfWeek> {
  const w = (await loadWeeks(db)).find(
    (x) => x.season === body.season && x.week === body.week && isComplete(x),
  );
  if (!w) throw new HttpError(404, "not_candidate", "Bu hafta için oylama yok");
  if (isClosed(w)) throw new HttpError(409, "voting_closed", "Bu haftanın oylaması kapandı");
  const candidate = (await weekCandidates(db, w)).find((c) => c.id === body.candidateId);
  if (!candidate) throw new HttpError(404, "not_candidate", "Bu gol haftanın adayı değil");
  if (user.clubId && candidate.clubId === user.clubId) {
    throw new HttpError(409, "own_club_goal", "Kendi takımının golüne oy veremezsin");
  }
  await db
    .insert(goalOfWeekVotes)
    .values({
      season: w.season,
      week: w.week,
      userId: user.id,
      candidateId: candidate.id,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [goalOfWeekVotes.season, goalOfWeekVotes.week, goalOfWeekVotes.userId],
      set: { candidateId: candidate.id, updatedAt: now },
    });
  return buildWeek(db, w, user.id);
}

const weekKey = (w: { season: number; week: number }) => `${w.season}:${w.week}`;

/**
 * Maç günü işi: oylaması kapanan ama sonucu dondurulmamış haftaları kapatır, kazanan için haber
 * yazar. Tekrar çalışması zararsızdır (hafta başına bir satır). Kapatılan haftaları döner.
 */
export async function closeDueGoalOfWeeks(db: Db, now: Date): Promise<string[]> {
  // Sonucu dondurulmuş haftalar tek sorguyla elenir: hafta başına sorgu sezon sayısıyla büyüyordu.
  const frozen = new Set(
    (
      await db
        .select({ season: goalOfWeekResults.season, week: goalOfWeekResults.week })
        .from(goalOfWeekResults)
    ).map((r) => weekKey(r)),
  );
  const weeks = (await loadWeeks(db)).filter(
    (w) => isComplete(w) && isClosed(w) && !frozen.has(weekKey(w)),
  );
  const closed: string[] = [];
  for (const w of weeks) {
    const candidates = await weekCandidates(db, w);
    const votes = await weekVotes(db, w);
    const result = tally(
      candidates,
      votes.map((v) => v.candidateId),
    );
    const hardest = await hardestShotOfWeek(db, w);
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(goalOfWeekResults)
        .values({
          season: w.season,
          week: w.week,
          weekFrom: w.from,
          candidates: result.candidates,
          winnerId: result.winnerId,
          totalVotes: result.totalVotes,
          closesAt: closesAtOf(w) ? new Date(closesAtOf(w)!) : null,
          closedAt: now,
        })
        .onConflictDoNothing()
        .returning({ week: goalOfWeekResults.week });
      const winner = result.candidates.find((c) => c.id === result.winnerId);
      if (!inserted.length || !winner) return;
      const clubRows = await tx
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [winner.clubId, winner.opponentClubId]));
      const clubName = (id: string) => clubRows.find((c) => c.id === id)?.name ?? "?";
      await tx.insert(news).values({
        kind: "headline",
        title: `Haftanın golü: ${winner.playerName}`,
        body: [
          goalOfWeekNewsBody(winner, w.week, result.totalVotes, clubName),
          ...(hardest
            ? [`Haftanın en sert şutu ${hardest.playerName}: ${formatShot(hardest)}.`]
            : []),
        ].join(" "),
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        fixtureId: winner.fixtureId,
        clubIds: [winner.clubId],
        playerIds: [winner.playerId],
        createdAt: now,
      });
    });
    closed.push(weekKey(w));
  }
  return closed;
}

export function goalOfWeekNewsBody(
  c: GoalCandidate,
  week: number,
  totalVotes: number,
  clubName: (id: string) => string,
): string {
  const assist = c.assistName ? ` Asisti yapan: ${c.assistName}.` : "";
  return (
    `${week}. haftanın golü belli oldu: ${clubName(c.clubId)} forması giyen ${c.playerName}, ` +
    `${clubName(c.opponentClubId)} maçının ${c.added ? `${c.minute}+${c.added}` : c.minute}. dakikasında attığı golle ` +
    `${c.votes ?? 0} oy aldı (toplam ${totalVotes} oy, zorluk ${c.difficulty}).${assist}`
  );
}
