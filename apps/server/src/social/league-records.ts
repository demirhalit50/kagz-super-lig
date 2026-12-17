import {
  LEAGUE_RECORD_KEYS,
  LEAGUE_RECORD_META,
  type LeagueRecord,
  type LeagueRecordKey,
  type LeagueRecords,
  type MatchLineups,
  type MatchRatings,
} from "@kagz/shared";
import { and, desc, eq, inArray, max } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  bids,
  clubs,
  fixtures,
  matchEvents,
  matches,
  news,
  players,
  users,
} from "../db/schema";
import { leagueRecords } from "../db/schema-social";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { official } from "../league/competition";
import { currentSeason } from "../league/service";

/**
 * Lig rekorları (GAME_DESIGN › Lig rekorları). Rekorlar her seferinde veriden hesaplanır (lig
 * sıfırlanınca kendiliğinden sıfırlanır); `league_records` yalnızca son bilinen değeri tutar ki
 * maç günü işi kırılan rekoru fark edip haber yazsın.
 */

export interface RecordMatch {
  fixtureId: string;
  season: number;
  scheduledAt: Date;
  homeClubId: string;
  awayClubId: string;
  homeScore: number;
  awayScore: number;
  homeManagerUserId: string | null;
  awayManagerUserId: string | null;
  lineups: MatchLineups;
  ratings: MatchRatings | null;
  /** `goal`, `ownGoal`, `substitution` olayları, `seq` sırasıyla. */
  events: {
    type: string;
    side: string | null;
    playerId: string | null;
    targetPlayerId: string | null;
  }[];
}

export interface RecordContext {
  matches: RecordMatch[];
  clubName: (id: string) => string;
  managerName: (userId: string) => string;
  playerName: (id: string) => string;
  /** Oyuncunun bugünkü yaşı ve içinde bulunulan sezon (gol anındaki yaş tahmini için). */
  playerAge: (id: string) => number | undefined;
  season: number;
  highestFee: { playerId: string; clubId: string; season: number; fee: number } | null;
}

type Draft = Omit<LeagueRecord, "key">;

const EMPTY = {
  clubId: null,
  clubName: null,
  managerName: null,
  playerId: null,
  playerName: null,
  fixtureId: null,
} as const;

/** Bu maçta gerçek gol atanlar (kendi kalesine gol hariç; müzedeki kuralla aynı). */
function scorers(
  m: RecordMatch,
): { playerId: string; side: "home" | "away"; assist: string | null }[] {
  const out: { playerId: string; side: "home" | "away"; assist: string | null }[] = [];
  m.events.forEach((e, i) => {
    if (e.type !== "goal" || !e.playerId || (e.side !== "home" && e.side !== "away")) return;
    if (m.events[i - 1]?.type === "ownGoal") return;
    out.push({ playerId: e.playerId, side: e.side, assist: e.targetPlayerId });
  });
  return out;
}

/** Bir maçta oynayanlar (ilk 11 + oyuna giren yedek), taraflarıyla. */
function appeared(m: RecordMatch): { playerId: string; side: "home" | "away" }[] {
  const out = new Map<string, "home" | "away">();
  for (const side of ["home", "away"] as const) {
    for (const p of m.lineups[side]) out.set(p.playerId, side);
  }
  for (const e of m.events) {
    if (e.type === "substitution" && e.playerId && (e.side === "home" || e.side === "away")) {
      out.set(e.playerId, e.side);
    }
  }
  return [...out].map(([playerId, side]) => ({ playerId, side }));
}

/**
 * Saf hesap: her rekorun sahibi. Maçlar oynanış sırasıyla gezilir; eşitlikte ilk yapan tutar.
 * Verisi olmayan rekor dönmez.
 */
export function computeRecords(ctx: RecordContext): LeagueRecord[] {
  const list = [...ctx.matches].sort(
    (a, b) =>
      a.scheduledAt.getTime() - b.scheduledAt.getTime() || a.fixtureId.localeCompare(b.fixtureId),
  );
  const best = new Map<LeagueRecordKey, Draft>();
  const offer = (key: LeagueRecordKey, d: Draft) => {
    const cur = best.get(key);
    const lower = LEAGUE_RECORD_META[key].lowerIsBetter;
    if (!cur || (lower ? d.value < cur.value : d.value > cur.value)) best.set(key, d);
  };
  const score = (m: RecordMatch) =>
    `${ctx.clubName(m.homeClubId)} ${m.homeScore}-${m.awayScore} ${ctx.clubName(m.awayClubId)}`;

  const seasonGoals = new Map<string, number>();
  const seasonAssists = new Map<string, number>();
  const careerGoals = new Map<string, { n: number; season: number; clubId: string }>();
  const careerApps = new Map<string, { n: number; season: number; clubId: string }>();
  type Streak = { win: number; unbeaten: number; winless: number };
  const streaks = new Map<string, Streak>();

  for (const m of list) {
    const margin = Math.abs(m.homeScore - m.awayScore);
    if (margin > 0) {
      const winner = m.homeScore > m.awayScore ? m.homeClubId : m.awayClubId;
      offer("biggestWin", {
        ...EMPTY,
        value: margin,
        season: m.season,
        clubId: winner,
        clubName: ctx.clubName(winner),
        fixtureId: m.fixtureId,
        detail: score(m),
      });
    }
    offer("mostGoalsMatch", {
      ...EMPTY,
      value: m.homeScore + m.awayScore,
      season: m.season,
      fixtureId: m.fixtureId,
      detail: score(m),
    });

    const goals = scorers(m);
    const perPlayer = new Map<string, { n: number; side: "home" | "away" }>();
    for (const g of goals) {
      const p = perPlayer.get(g.playerId) ?? { n: 0, side: g.side };
      p.n++;
      perPlayer.set(g.playerId, p);
      const key = `${g.playerId}:${m.season}`;
      seasonGoals.set(key, (seasonGoals.get(key) ?? 0) + 1);
      if (g.assist) {
        const a = `${g.assist}:${m.season}`;
        seasonAssists.set(a, (seasonAssists.get(a) ?? 0) + 1);
      }
      const clubId = g.side === "home" ? m.homeClubId : m.awayClubId;
      const c = careerGoals.get(g.playerId) ?? { n: 0, season: m.season, clubId };
      careerGoals.set(g.playerId, { n: c.n + 1, season: m.season, clubId });
      const age = ctx.playerAge(g.playerId);
      if (age !== undefined) {
        const then = age - (ctx.season - m.season);
        const d: Draft = {
          ...EMPTY,
          value: then,
          season: m.season,
          clubId,
          clubName: ctx.clubName(clubId),
          playerId: g.playerId,
          playerName: ctx.playerName(g.playerId),
          fixtureId: m.fixtureId,
          detail: score(m),
        };
        offer("youngestScorer", d);
        offer("oldestScorer", d);
      }
    }
    for (const [playerId, p] of perPlayer) {
      const clubId = p.side === "home" ? m.homeClubId : m.awayClubId;
      offer("mostGoalsPlayerMatch", {
        ...EMPTY,
        value: p.n,
        season: m.season,
        clubId,
        clubName: ctx.clubName(clubId),
        playerId,
        playerName: ctx.playerName(playerId),
        fixtureId: m.fixtureId,
        detail: score(m),
      });
    }
    for (const side of ["home", "away"] as const) {
      for (const r of m.ratings?.[side] ?? []) {
        const clubId = side === "home" ? m.homeClubId : m.awayClubId;
        offer("highestRating", {
          ...EMPTY,
          value: r.rating,
          season: m.season,
          clubId,
          clubName: ctx.clubName(clubId),
          playerId: r.playerId,
          playerName: ctx.playerName(r.playerId),
          fixtureId: m.fixtureId,
          detail: score(m),
        });
      }
    }
    for (const a of appeared(m)) {
      const clubId = a.side === "home" ? m.homeClubId : m.awayClubId;
      const c = careerApps.get(a.playerId) ?? { n: 0, season: m.season, clubId };
      careerApps.set(a.playerId, { n: c.n + 1, season: m.season, clubId });
    }
    for (const side of ["home", "away"] as const) {
      const clubId = side === "home" ? m.homeClubId : m.awayClubId;
      const forG = side === "home" ? m.homeScore : m.awayScore;
      const against = side === "home" ? m.awayScore : m.homeScore;
      const managerId = side === "home" ? m.homeManagerUserId : m.awayManagerUserId;
      const s = streaks.get(clubId) ?? { win: 0, unbeaten: 0, winless: 0 };
      s.win = forG > against ? s.win + 1 : 0;
      s.unbeaten = forG >= against ? s.unbeaten + 1 : 0;
      s.winless = forG <= against ? s.winless + 1 : 0;
      streaks.set(clubId, s);
      const base = {
        ...EMPTY,
        season: m.season,
        clubId,
        clubName: ctx.clubName(clubId),
        managerName: managerId ? ctx.managerName(managerId) : null,
        fixtureId: m.fixtureId,
      };
      const name = ctx.clubName(clubId);
      if (s.win > 0)
        offer("longestWinStreak", {
          ...base,
          value: s.win,
          detail: `${name}: ${s.win} maç üst üste galibiyet`,
        });
      if (s.unbeaten > 0) {
        offer("longestUnbeatenStreak", {
          ...base,
          value: s.unbeaten,
          detail: `${name}: ${s.unbeaten} maç yenilgisiz`,
        });
      }
      if (s.winless > 0) {
        offer("longestWinlessStreak", {
          ...base,
          value: s.winless,
          detail: `${name}: ${s.winless} maç galibiyetsiz`,
        });
      }
    }
  }

  const playerDraft = (
    playerId: string,
    value: number,
    season: number,
    clubId: string | null,
    detail: string,
  ): Draft => ({
    ...EMPTY,
    value,
    season,
    clubId,
    clubName: clubId ? ctx.clubName(clubId) : null,
    playerId,
    playerName: ctx.playerName(playerId),
    detail,
  });
  // Sezon toplamları: eşitlikte önce o sayıya ulaşan değil, önceki sezon tutar (sezon sırasıyla).
  const bySeason = (map: Map<string, number>) =>
    [...map]
      .map(([k, n]) => {
        const [playerId, season] = k.split(":") as [string, string];
        return { playerId, season: Number(season), n };
      })
      .sort((a, b) => a.season - b.season);
  for (const g of bySeason(seasonGoals)) {
    offer(
      "mostGoalsSeason",
      playerDraft(g.playerId, g.n, g.season, null, `${g.season}. sezonda ${g.n} gol`),
    );
  }
  for (const a of bySeason(seasonAssists)) {
    offer(
      "mostAssistsSeason",
      playerDraft(a.playerId, a.n, a.season, null, `${a.season}. sezonda ${a.n} asist`),
    );
  }
  for (const [playerId, c] of careerGoals) {
    offer("careerGoals", playerDraft(playerId, c.n, c.season, c.clubId, `Kariyerinde ${c.n} gol`));
  }
  for (const [playerId, c] of careerApps) {
    offer(
      "careerApps",
      playerDraft(playerId, c.n, c.season, c.clubId, `Kariyerinde ${c.n} resmi maç`),
    );
  }
  if (ctx.highestFee) {
    const f = ctx.highestFee;
    offer(
      "highestFee",
      playerDraft(f.playerId, f.fee, f.season, f.clubId, `${f.season}. sezon açık artırması`),
    );
  }

  return LEAGUE_RECORD_KEYS.flatMap((key) => {
    const d = best.get(key);
    return d ? [{ key, ...d }] : [];
  });
}

async function loadContext(db: Db): Promise<RecordContext> {
  const rows = await db
    .select({
      fixtureId: fixtures.id,
      season: fixtures.season,
      scheduledAt: fixtures.scheduledAt,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      homeManagerUserId: matches.homeManagerUserId,
      awayManagerUserId: matches.awayManagerUserId,
      lineups: matches.lineups,
      ratings: matches.ratings,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(fixtures.status, "played"), eq(fixtures.forfeit, false), official()));
  const events = rows.length
    ? await db
        .select({
          fixtureId: matchEvents.fixtureId,
          type: matchEvents.type,
          side: matchEvents.side,
          playerId: matchEvents.playerId,
          targetPlayerId: matchEvents.targetPlayerId,
        })
        .from(matchEvents)
        .where(
          and(
            inArray(
              matchEvents.fixtureId,
              rows.map((r) => r.fixtureId),
            ),
            inArray(matchEvents.type, ["goal", "ownGoal", "substitution"]),
          ),
        )
        .orderBy(matchEvents.fixtureId, matchEvents.seq)
    : [];
  const byFixture = new Map<string, RecordMatch["events"]>();
  for (const { fixtureId, ...e } of events) {
    byFixture.set(fixtureId, [...(byFixture.get(fixtureId) ?? []), e]);
  }
  const [fee] = await db
    .select({
      playerId: auctionLots.playerId,
      clubId: auctionLots.winnerClubId,
      season: auctions.season,
      fee: bids.amount,
    })
    .from(auctionLots)
    .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
    .innerJoin(bids, and(eq(bids.lotId, auctionLots.id), eq(bids.clubId, auctionLots.winnerClubId)))
    .where(eq(auctionLots.status, "sold"))
    .orderBy(desc(bids.amount), auctions.season)
    .limit(1);
  const clubRows = await db.select({ id: clubs.id, name: clubs.name }).from(clubs);
  const userRows = await db.select({ id: users.id, name: users.displayName }).from(users);
  const playerRows = await db
    .select({
      id: players.id,
      firstName: players.firstName,
      lastName: players.lastName,
      age: players.age,
    })
    .from(players);
  const clubName = new Map(clubRows.map((c) => [c.id, c.name]));
  const userName = new Map(userRows.map((u) => [u.id, u.name]));
  const player = new Map(playerRows.map((p) => [p.id, p]));
  return {
    matches: rows.map((r) => ({ ...r, events: byFixture.get(r.fixtureId) ?? [] })),
    clubName: (id) => clubName.get(id) ?? "?",
    managerName: (id) => userName.get(id) ?? "?",
    playerName: (id) => {
      const p = player.get(id);
      return p ? `${p.firstName} ${p.lastName}` : "?";
    },
    playerAge: (id) => player.get(id)?.age,
    season: await currentSeason(db),
    highestFee: fee?.clubId ? { ...fee, clubId: fee.clubId } : null,
  };
}

/** Lig rekorları (uç). */
export async function leagueRecordsOverview(db: Db): Promise<LeagueRecords> {
  return { records: computeRecords(await loadContext(db)) };
}

const LAST_MATCH_KEY = "__lastMatchAt";

/** Rekor haberinin başlık öneki; sosyal akış rekor paylaşımını bu haberlerden yazar (`ai/feed.ts`). */
export const RECORD_NEWS_TITLE_PREFIX = "Rekor: ";

/**
 * Maç günü işi her dakika çağırır; yeni maç bittiyse rekorları yeniden hesaplar. Bilinen değerden
 * iyi olan rekor için "Rekor" haberi yazar (ilk hesapta haber yok: değerler sessizce kaydedilir).
 * Bilinen değerden kötüye düşen rekor (lig sıfırlandı) sessizce güncellenir. Dönen: kırılan
 * rekorların anahtarları.
 */
export async function runLeagueRecords(db: Db, now: Date): Promise<LeagueRecordKey[]> {
  const [last] = await db.select({ at: max(matches.playedAt) }).from(matches);
  const lastAt = last?.at ? new Date(last.at).getTime() : 0;
  const stored = new Map((await db.select().from(leagueRecords)).map((r) => [r.key, r]));
  if (stored.get(LAST_MATCH_KEY)?.value === lastAt) return [];
  const first = !stored.has(LAST_MATCH_KEY);
  const records = computeRecords(await loadContext(db));
  const broken: LeagueRecord[] = [];
  await db.transaction(async (tx) => {
    for (const r of records) {
      const prev = stored.get(r.key);
      const lower = LEAGUE_RECORD_META[r.key].lowerIsBetter;
      const better = prev && (lower ? r.value < prev.value : r.value > prev.value);
      if (better && !first) broken.push(r);
      if (!prev || prev.value !== r.value) {
        await tx
          .insert(leagueRecords)
          .values({ key: r.key, value: r.value, updatedAt: now })
          .onConflictDoUpdate({
            target: leagueRecords.key,
            set: { value: r.value, updatedAt: now },
          });
      }
    }
    await tx
      .insert(leagueRecords)
      .values({ key: LAST_MATCH_KEY, value: lastAt, updatedAt: now })
      .onConflictDoUpdate({ target: leagueRecords.key, set: { value: lastAt, updatedAt: now } });
    for (const r of broken) {
      const meta = LEAGUE_RECORD_META[r.key];
      const who = r.playerName ?? r.clubName ?? "";
      const value = r.key === "highestRating" ? r.value.toFixed(1) : String(r.value);
      await tx.insert(news).values({
        kind: "headline",
        title: `${RECORD_NEWS_TITLE_PREFIX}${meta.label}`,
        body:
          `Lig rekoru kırıldı! ${meta.label}: ${who ? `${who}, ` : ""}${value} ${meta.unit}. ` +
          `${r.detail}.` +
          (r.managerName ? ` Menajer: ${r.managerName}.` : ""),
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        fixtureId: r.fixtureId,
        clubIds: r.clubId ? [r.clubId] : [],
        playerIds: r.playerId ? [r.playerId] : [],
        createdAt: now,
      });
    }
  });
  return broken.map((r) => r.key);
}
