import { TENSION_REASON_LABELS, type FeedPostKind, type Position } from "@kagz/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  aiNews,
  auctionLots,
  bids,
  clubs,
  feedComments,
  feedPosts,
  fixtures,
  matches,
  news,
  players,
  pressQuestions,
  seasonGoals,
  tradePlayers,
  trades,
} from "../db/schema";
import { leagueOnly, official } from "../league/competition";
import { pairEntries, tensionOf } from "../league/derby";
import { divisionMapOf, divisionTable } from "../league/divisions";
import { clubPlayingTimeRequests } from "../league/playing-time";
import { pressAnswers } from "../league/press";
import { getSetting } from "../settings/service";
import { RECORD_NEWS_TITLE_PREFIX } from "../social/league-records";
import { storyMatch } from "./commentary";
import { blockedReason, generate } from "./commentator";
import { fanAccount, personaOf, type FeedClub, type FeedPersonaKey } from "./feed-accounts";
import {
  derbyPostPrompt,
  matchPostPrompt,
  parseFeed,
  pressPostPrompt,
  recordPostPrompt,
  salesPostPrompt,
  seasonGoalPostPrompt,
  tablePostPrompt,
  tradePostPrompt,
  type FeedPlayer,
  type FeedPrompt,
  type TablePosition,
} from "./feed-prompts";
import type { AiClients } from "./provider";

/**
 * Sosyal akışın paylaşımları (GAME_DESIGN › Sosyal akış): kurgusal hesaplar maç sonucu (kavga
 * çıktıysa kavga), derbi öncesi, gerçekleşen takas, günün en pahalı satışları, basın toplantısı,
 * hafta sonu puan tablosu, kırılan lig rekorları ve sezon sonunda tutmayan sezon hedefleri üzerine
 * yazar; altına başka hesaplar ilk yorumları yazar.
 *
 * Haberler gibi arka planda yazılır (`runNews` ile aynı iş); aynı paylaşım iki kez yazılmasın diye
 * `ai_news`'te `feed:` önekli iş kaydı tutulur. Spiker ya da "Sosyal akış" özelliği kapalıyken,
 * sınır doluyken ve `commentator.generation.maxAgeHours`'tan eski olaylar için yazılmaz.
 */

const STALE_WORKING_MS = 15 * 60_000;

const MATCH_PERSONAS: FeedPersonaKey[] = ["abi", "istifa", "var", "xg", "necmi", "caps"];
const DERBY_PERSONAS: FeedPersonaKey[] = ["abi", "var", "caps", "necmi"];
const TRANSFER_PERSONAS: FeedPersonaKey[] = ["muhbir", "xg", "istifa", "caps", "abi"];
const PRESS_PERSONAS: FeedPersonaKey[] = ["abi", "istifa", "necmi", "caps", "xg"];
const TABLE_PERSONAS: FeedPersonaKey[] = ["caps", "abi", "xg", "istifa", "necmi"];
const RECORD_PERSONAS: FeedPersonaKey[] = ["xg", "abi", "necmi", "caps", "istifa"];
const SEASON_GOAL_PERSONAS: FeedPersonaKey[] = ["istifa", "abi", "caps", "xg", "necmi"];

interface Draft {
  kind: FeedPostKind;
  tier: "routine" | "featured";
  prompt: FeedPrompt;
  fixtureId: string | null;
  clubIds: string[];
}

interface Task {
  key: string;
  /** Paylaşımın istemi ve bağlantıları; artık yazılamıyorsa (kayıt silindi) null. */
  draft: () => Promise<Draft | null>;
}

export interface FeedRunSummary {
  /** Yazılan paylaşımların iş anahtarları (ör. `feed:match:<maç>`). */
  written: string[];
  failed: { key: string; error: string }[];
  stopped: string | null;
}

async function clubMap(db: Db, ids: string[]): Promise<Map<string, FeedClub>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: clubs.id, name: clubs.name, shortName: clubs.shortName })
    .from(clubs)
    .where(inArray(clubs.id, [...new Set(ids)]));
  return new Map(rows.map((c) => [c.id, c]));
}

/** Sabit hesaplar ve verilen kulüplerin taraftar hesapları. */
function personas(keys: FeedPersonaKey[], fans: (FeedClub | undefined)[]) {
  return [
    ...keys.map(personaOf),
    ...fans.filter((c): c is FeedClub => c !== undefined).map(fanAccount),
  ];
}

const positions = (
  table: { clubId: string; position: number; points: number; played: number }[],
  names: Map<string, FeedClub>,
  ids: string[],
): TablePosition[] =>
  table
    .filter((t) => ids.includes(t.clubId))
    .map((t) => ({
      club: names.get(t.clubId)?.name ?? "?",
      position: t.position,
      points: t.points,
      played: t.played,
    }));

async function matchDraft(
  db: Db,
  fixtureId: string,
  replies: number,
  now: Date,
): Promise<Draft | null> {
  const match = await storyMatch(db, fixtureId);
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!match || !fixture) return null;
  const ids = [fixture.homeClubId, fixture.awayClubId];
  const names = await clubMap(db, ids);
  const cup = fixture.competition === "cup";
  const brawl = match.events.some((e) => e.type === "brawl");
  const table = cup ? [] : await divisionTable(db, fixture.season, fixture.division, fixture.round);
  // Süre isteyen oyuncular (herkese açık etiket) paylaşıma malzeme olur.
  const wantsTime = await clubPlayingTimeRequests(db, ids, now);
  return {
    kind: brawl ? "brawl" : "match",
    tier: "routine",
    prompt: matchPostPrompt(
      match,
      {
        brawl,
        cup,
        standings: positions(table, names, ids),
        wantsTime: ids.flatMap((id) => {
          const list = wantsTime.get(id) ?? [];
          return list.length
            ? [{ club: names.get(id)?.name ?? "?", players: list.map((r) => r.name) }]
            : [];
        }),
      },
      personas(
        MATCH_PERSONAS,
        ids.map((id) => names.get(id)),
      ),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId,
    clubIds: ids,
  };
}

async function derbyDraft(db: Db, fixtureId: string, replies: number): Promise<Draft | null> {
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture?.derby) return null;
  const ids = [fixture.homeClubId, fixture.awayClubId];
  const names = await clubMap(db, ids);
  const entries = await pairEntries(db, fixture.homeClubId, fixture.awayClubId, fixture.season, 8);
  // Lig maçında o haftadan önceki tablo; kupa maçında güncel tablo.
  const table = await divisionTable(
    db,
    fixture.season,
    fixture.division,
    fixture.competition === "league" ? fixture.round - 1 : Number.MAX_SAFE_INTEGER,
  );
  return {
    kind: "derby",
    tier: "routine",
    prompt: derbyPostPrompt(
      {
        home: names.get(fixture.homeClubId)?.name ?? "?",
        away: names.get(fixture.awayClubId)?.name ?? "?",
        round: fixture.round,
        cup: fixture.competition === "cup",
        tension: await tensionOf(db, fixture.homeClubId, fixture.awayClubId, fixture.season),
        reasons: entries.map(
          (e) =>
            `${TENSION_REASON_LABELS[e.reason]}${e.count > 1 ? ` ×${e.count}` : ""}: ${e.points} puan`,
        ),
        standings: positions(table, names, ids),
      },
      personas(
        DERBY_PERSONAS,
        ids.map((id) => names.get(id)),
      ),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId,
    clubIds: ids,
  };
}

async function tradeDraft(db: Db, tradeId: string, replies: number): Promise<Draft | null> {
  const [trade] = await db
    .select()
    .from(trades)
    .where(and(eq(trades.id, tradeId), eq(trades.status, "accepted")));
  if (!trade) return null;
  const ids = [trade.proposerClubId, trade.receiverClubId];
  const names = await clubMap(db, ids);
  const moved = await db
    .select({
      fromClubId: tradePlayers.fromClubId,
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      age: players.age,
    })
    .from(tradePlayers)
    .innerJoin(players, eq(players.id, tradePlayers.playerId))
    .where(eq(tradePlayers.tradeId, tradeId));
  const list = (from: string): FeedPlayer[] =>
    moved
      .filter((p) => p.fromClubId === from)
      .map((p) => ({
        name: `${p.firstName} ${p.lastName}`,
        position: p.position as Position,
        age: p.age,
      }));
  const name = (id: string) => names.get(id)?.name ?? "?";
  return {
    kind: "transfer",
    tier: "routine",
    prompt: tradePostPrompt(
      {
        from: name(trade.proposerClubId),
        to: name(trade.receiverClubId),
        toReceiver: list(trade.proposerClubId),
        toProposer: list(trade.receiverClubId),
        money:
          trade.money > 0 && trade.moneyPayer
            ? {
                amount: trade.money,
                payer: name(
                  trade.moneyPayer === "proposer" ? trade.proposerClubId : trade.receiverClubId,
                ),
              }
            : null,
      },
      personas(
        TRANSFER_PERSONAS,
        ids.map((id) => names.get(id)),
      ),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId: null,
    clubIds: ids,
  };
}

/** "5 Aralık Cumartesi" (gün `YYYY-AA-GG`). */
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    weekday: "long",
  }).format(new Date(`${day}T12:00:00Z`));

async function salesDraft(
  db: Db,
  auctionId: string,
  day: string,
  replies: number,
  limit: number,
): Promise<Draft | null> {
  const timezone = await getSetting(db, "league.timezone");
  const price = sql<number>`max(${bids.amount})::float8`;
  const rows = await db
    .select({
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      age: players.age,
      sellerId: auctionLots.sellerClubId,
      buyerId: auctionLots.winnerClubId,
      basePrice: auctionLots.basePrice,
      price,
    })
    .from(auctionLots)
    .innerJoin(players, eq(players.id, auctionLots.playerId))
    .innerJoin(bids, eq(bids.lotId, auctionLots.id))
    .where(
      and(
        eq(auctionLots.auctionId, auctionId),
        eq(auctionLots.status, "sold"),
        isNotNull(auctionLots.winnerClubId),
        sql`(${auctionLots.endsAt} at time zone ${timezone})::date = ${day}::date`,
      ),
    )
    .groupBy(auctionLots.id, players.id)
    .orderBy(desc(price), asc(auctionLots.id))
    .limit(limit);
  if (rows.length === 0) return null;
  const ids = rows.flatMap((r) => [r.buyerId!, ...(r.sellerId ? [r.sellerId] : [])]);
  const names = await clubMap(db, ids);
  const buyers = [...new Set(rows.map((r) => r.buyerId!))];
  return {
    kind: "transfer",
    tier: "routine",
    prompt: salesPostPrompt(
      {
        day: dayLabel(day),
        sales: rows.map((r) => ({
          name: `${r.firstName} ${r.lastName}`,
          position: r.position as Position,
          age: r.age,
          seller: r.sellerId ? (names.get(r.sellerId)?.name ?? null) : null,
          buyer: names.get(r.buyerId!)?.name ?? "?",
          price: r.price,
          basePrice: r.basePrice,
        })),
      },
      personas(
        TRANSFER_PERSONAS,
        buyers.slice(0, 2).map((id) => names.get(id)),
      ),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId: null,
    clubIds: [...new Set(ids)],
  };
}

async function pressDraft(
  db: Db,
  fixtureId: string,
  clubId: string,
  replies: number,
): Promise<Draft | null> {
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  const answers = await pressAnswers(db, fixtureId, clubId);
  if (!fixture || answers.length === 0) return null;
  const home = fixture.homeClubId === clubId;
  const opponentId = home ? fixture.awayClubId : fixture.homeClubId;
  const names = await clubMap(db, [clubId, opponentId]);
  return {
    kind: "press",
    tier: "routine",
    prompt: pressPostPrompt(
      {
        club: names.get(clubId)?.name ?? "?",
        opponent: names.get(opponentId)?.name ?? "?",
        round: fixture.round,
        home,
        answers,
      },
      personas(PRESS_PERSONAS, [names.get(clubId), names.get(opponentId)]),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId,
    clubIds: [clubId, opponentId],
  };
}

async function tableDraft(
  db: Db,
  season: number,
  round: number,
  replies: number,
): Promise<Draft | null> {
  const rows = await db
    .select({ fixture: fixtures, homeScore: matches.homeScore, awayScore: matches.awayScore })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(fixtures.season, season), leagueOnly(), eq(fixtures.round, round)));
  const played = rows.filter((r) => r.fixture.status === "played" && r.homeScore !== null);
  if (
    played.length === 0 ||
    rows.some((r) => r.fixture.status !== "cancelled" && r.fixture.status !== "played")
  ) {
    return null;
  }
  // İki ligde Süper Lig tablosu (sonuçlar iki ligden).
  const division = (await divisionMapOf(db, season)) ? "super" : null;
  const table = await divisionTable(db, season, division, round);
  if (table.length === 0) return null;
  const names = await clubMap(db, [
    ...table.map((t) => t.clubId),
    ...played.flatMap((r) => [r.fixture.homeClubId, r.fixture.awayClubId]),
  ]);
  const name = (id: string) => names.get(id)?.name ?? "?";
  return {
    kind: "table",
    tier: "featured",
    prompt: tablePostPrompt(
      {
        season,
        round,
        results: played
          .sort((a, b) => a.fixture.scheduledAt.getTime() - b.fixture.scheduledAt.getTime())
          .map((r) => ({
            home: name(r.fixture.homeClubId),
            away: name(r.fixture.awayClubId),
            score: { home: r.homeScore!, away: r.awayScore! },
          })),
        table: table.map((t) => ({
          position: t.position,
          club: name(t.clubId),
          played: t.played,
          points: t.points,
          goalDifference: t.goalDifference,
          form: t.form,
        })),
      },
      // Liderin ve sonuncunun taraftarı da tartışmaya katılır.
      personas(TABLE_PERSONAS, [names.get(table[0]!.clubId), names.get(table.at(-1)!.clubId)]),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId: null,
    clubIds: table.map((t) => t.clubId),
  };
}

/** Rekor haberleri (`social/league-records.ts`): aynı anda kırılan rekorlar tek paylaşımda. */
const recordNews = () =>
  and(
    eq(news.source, "system"),
    eq(news.kind, "headline"),
    sql`starts_with(${news.title}, ${RECORD_NEWS_TITLE_PREFIX})`,
  );

async function recordDraft(db: Db, at: Date, replies: number): Promise<Draft | null> {
  const rows = await db
    .select()
    .from(news)
    .where(and(recordNews(), eq(news.createdAt, at)))
    .orderBy(asc(news.title), asc(news.id));
  if (rows.length === 0) return null;
  const clubIds = [...new Set(rows.flatMap((r) => r.clubIds))];
  const names = await clubMap(db, clubIds);
  const fixtureIds = [...new Set(rows.map((r) => r.fixtureId))];
  return {
    kind: "record",
    tier: "routine",
    prompt: recordPostPrompt(
      rows.map((r) => ({ label: r.title.slice(RECORD_NEWS_TITLE_PREFIX.length), text: r.body })),
      // Rekoru kıran kulüplerin (en çok ikisinin) taraftarı da yorum yazar.
      personas(
        RECORD_PERSONAS,
        clubIds.slice(0, 2).map((id) => names.get(id)),
      ),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId: fixtureIds.length === 1 ? (fixtureIds[0] ?? null) : null,
    clubIds,
  };
}

/**
 * Sezon sonunda tutmayan sezon hedefleri (GAME_DESIGN › Sezon hedefi: "sosyal akış tutmayanla
 * dalga geçebilir"): sezonda bir paylaşım; hepsi tuttuysa yazılmaz. Menajerin adı dil modeline
 * gitmez, kulübü gider.
 */
async function seasonGoalDraft(db: Db, season: number, replies: number): Promise<Draft | null> {
  const rows = await db
    .select()
    .from(seasonGoals)
    .where(and(eq(seasonGoals.season, season), inArray(seasonGoals.status, ["achieved", "failed"])))
    .orderBy(asc(seasonGoals.pickedAt), asc(seasonGoals.id));
  const failed = rows.filter((r) => r.status === "failed");
  if (failed.length === 0) return null;
  const clubIds = [...new Set(rows.map((r) => r.clubId))];
  const names = await clubMap(db, clubIds);
  // Tutmayanlar önce: istemde ve taraftar hesaplarında onlar öne çıkar.
  const ordered = [...failed, ...rows.filter((r) => r.status === "achieved")];
  return {
    kind: "seasonGoal",
    tier: "featured",
    prompt: seasonGoalPostPrompt(
      season,
      ordered.map((r) => ({
        club: names.get(r.clubId)?.name ?? "?",
        kind: r.kind,
        achieved: r.status === "achieved",
        progress: r.progress,
      })),
      // Hedefi tutmayan kulüplerin (en çok ikisinin) taraftarı da yorum yazar.
      personas(
        SEASON_GOAL_PERSONAS,
        [...new Set(failed.map((r) => r.clubId))].slice(0, 2).map((id) => names.get(id)),
      ),
      replies,
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId: null,
    clubIds,
  };
}

async function claim(db: Db, key: string, attempts: number, now: Date): Promise<boolean> {
  const stale = new Date(now.getTime() - STALE_WORKING_MS);
  const rows = await db.execute<{ key: string }>(sql`
    insert into ai_news (key, status, attempts, updated_at)
    values (${key}, 'working', 0, ${now.toISOString()}::timestamptz)
    on conflict (key) do update set status = 'working', updated_at = excluded.updated_at
    where (ai_news.status = 'failed' and ai_news.attempts < ${attempts})
       or (ai_news.status = 'working' and ai_news.updated_at < ${stale.toISOString()}::timestamptz)
    returning key`);
  return rows.length > 0;
}

/**
 * Yazılması gereken paylaşımlar, sırayla: basın toplantıları (kilit geçince), derbi öncesi, maç
 * sonuçları, takaslar, günün satışları (gün bitince), hafta sonu puan tablosu, kırılan rekorlar,
 * sezon sonunda tutmayan sezon hedefleri.
 */
async function pendingTasks(db: Db, now: Date): Promise<Task[]> {
  const gen = await getSetting(db, "commentator.generation");
  const feed = await getSetting(db, "feed.generation");
  const since = new Date(now.getTime() - gen.maxAgeHours * 3_600_000);
  const sinceIso = since.toISOString();
  const { replies } = feed;
  const tasks: Task[] = [];

  const conferences = await db
    .selectDistinct({ fixtureId: pressQuestions.fixtureId, clubId: pressQuestions.clubId })
    .from(pressQuestions)
    .innerJoin(fixtures, eq(fixtures.id, pressQuestions.fixtureId))
    .where(
      and(
        isNotNull(pressQuestions.tone),
        inArray(fixtures.status, ["locked", "live", "played"]),
        sql`${fixtures.scheduledAt} >= ${sinceIso}::timestamptz`,
      ),
    );
  for (const { fixtureId, clubId } of conferences) {
    tasks.push({
      key: `feed:press:${fixtureId}:${clubId}`,
      draft: () => pressDraft(db, fixtureId, clubId, replies),
    });
  }

  const derbies = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.derby, true),
        inArray(fixtures.status, ["locked", "live"]),
        sql`${fixtures.scheduledAt} >= ${sinceIso}::timestamptz`,
      ),
    );
  for (const { id } of derbies) {
    tasks.push({ key: `feed:derby:${id}`, draft: () => derbyDraft(db, id, replies) });
  }

  const played = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        // Hükmen maç oynanmadı: paylaşılacak bir şey yok.
        eq(fixtures.forfeit, false),
        official(),
        sql`${matches.playedAt} >= ${sinceIso}::timestamptz`,
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));
  for (const { id } of played) {
    tasks.push({ key: `feed:match:${id}`, draft: () => matchDraft(db, id, replies, now) });
  }

  const accepted = await db
    .select({ id: trades.id })
    .from(trades)
    .where(and(eq(trades.status, "accepted"), gte(trades.respondedAt, since)))
    .orderBy(asc(trades.respondedAt), asc(trades.id));
  for (const { id } of accepted) {
    tasks.push({ key: `feed:trade:${id}`, draft: () => tradeDraft(db, id, replies) });
  }

  // Biten günlerin satışları (lig saat dilimine göre); gün bitmeden yazılmaz.
  const timezone = await getSetting(db, "league.timezone");
  const salesDays = await db.execute<{ auction_id: string; day: string }>(sql`
    select auction_id, to_char((ends_at at time zone ${timezone})::date, 'YYYY-MM-DD') as day
    from auction_lots
    where status = 'sold' and ends_at >= ${sinceIso}::timestamptz
      and (ends_at at time zone ${timezone})::date < (${now.toISOString()}::timestamptz at time zone ${timezone})::date
    group by 1, 2
    order by 2, 1`);
  for (const { auction_id: auctionId, day } of salesDays) {
    tasks.push({
      key: `feed:sales:${auctionId}:${day}`,
      draft: () => salesDraft(db, auctionId, day, replies, feed.salesPerDay),
    });
  }

  const rounds = await db.execute<{ season: number; round: number }>(sql`
    select f.season, f.round
    from fixtures f left join matches m on m.fixture_id = f.id
    where f.competition = 'league'
    group by f.season, f.round
    having bool_and(f.status in ('played', 'cancelled')) and max(m.played_at) >= ${sinceIso}::timestamptz
    order by f.season, f.round`);
  for (const { season, round } of rounds) {
    tasks.push({
      key: `feed:table:${season}:${round}`,
      draft: () => tableDraft(db, season, round, replies),
    });
  }

  // Kırılan rekorlar: aynı maç günü adımında yazılan rekor haberleri tek paylaşım olur.
  const recordRuns = await db
    .selectDistinct({ at: news.createdAt })
    .from(news)
    .where(and(recordNews(), gte(news.createdAt, since)))
    .orderBy(asc(news.createdAt));
  for (const { at } of recordRuns) {
    tasks.push({
      key: `feed:record:${at.toISOString()}`,
      draft: () => recordDraft(db, at, replies),
    });
  }

  // Sezon hedefleri sezon kapanırken değerlendirilir; tutmayan varsa sezonda bir paylaşım.
  const goalSeasons = await db
    .selectDistinct({ season: seasonGoals.season })
    .from(seasonGoals)
    .where(and(eq(seasonGoals.status, "failed"), gte(seasonGoals.settledAt, since)))
    .orderBy(asc(seasonGoals.season));
  for (const { season } of goalSeasons) {
    tasks.push({
      key: `feed:seasonGoal:${season}`,
      draft: () => seasonGoalDraft(db, season, replies),
    });
  }

  if (tasks.length === 0) return [];
  const rows = await db
    .select()
    .from(aiNews)
    .where(
      inArray(
        aiNews.key,
        tasks.map((t) => t.key),
      ),
    );
  const stale = now.getTime() - STALE_WORKING_MS;
  const done = new Set(
    rows
      .filter(
        (r) =>
          r.status === "ready" ||
          (r.status === "failed" && r.attempts >= gen.attempts) ||
          (r.status === "working" && r.updatedAt.getTime() >= stale),
      )
      .map((r) => r.key),
  );
  return tasks.filter((t) => !done.has(t.key)).slice(0, feed.perRun);
}

/** Yazılması gereken paylaşımları yazar (arka plan işi; bkz. `runNews`). */
export async function runFeed(db: Db, clients: AiClients, now: Date): Promise<FeedRunSummary> {
  const summary: FeedRunSummary = { written: [], failed: [], stopped: null };
  const blocked = await blockedReason(db, clients, "social", now);
  if (blocked) return { ...summary, stopped: blocked.message };

  const { attempts } = await getSetting(db, "commentator.generation");
  const { replies } = await getSetting(db, "feed.generation");
  for (const task of await pendingTasks(db, now)) {
    if (!(await claim(db, task.key, attempts, now))) continue;
    const draft = await task.draft();
    if (!draft) {
      // Kaynağı kalmadı (maç yeniden oynatılıyor): iş kaydı silinir, gerekirse sonra yazılır.
      await db.delete(aiNews).where(eq(aiNews.key, task.key));
      continue;
    }
    const out = await generate(db, clients, {
      feature: "social",
      tier: draft.tier,
      system: draft.prompt.system,
      prompt: draft.prompt.prompt,
      maxOutputTokens: draft.prompt.maxOutputTokens,
      temperature: 1,
      json: true,
      subject: task.key,
      now,
    });
    const parsed = out.ok ? parseFeed(out.text, draft.prompt.accounts, replies) : null;
    if (parsed) {
      await db.transaction(async (tx) => {
        const [post] = await tx
          .insert(feedPosts)
          .values({
            kind: draft.kind,
            accountKey: parsed.post.accountKey,
            text: parsed.post.text,
            fixtureId: draft.fixtureId,
            clubIds: draft.clubIds,
            createdAt: now,
          })
          .returning({ id: feedPosts.id });
        if (parsed.replies.length > 0) {
          await tx.insert(feedComments).values(
            // Yorumlar paylaşımdan sonra, birer saniye arayla (sıra kesin olsun).
            parsed.replies.map((r, i) => ({
              postId: post!.id,
              accountKey: r.accountKey,
              text: r.text,
              createdAt: new Date(now.getTime() + (i + 1) * 1000),
            })),
          );
        }
        await tx
          .update(aiNews)
          .set({
            status: "ready",
            attempts: sql`${aiNews.attempts} + 1`,
            error: null,
            updatedAt: now,
          })
          .where(eq(aiNews.key, task.key));
      });
      summary.written.push(task.key);
      continue;
    }
    if (!out.ok && out.reason !== "provider_error") {
      // Çalışma sırasında sınır doldu ya da özellik kapatıldı: deneme sayılmaz.
      await db
        .update(aiNews)
        .set({ status: "failed", error: out.message, updatedAt: now })
        .where(eq(aiNews.key, task.key));
      summary.stopped = out.message;
      break;
    }
    const error = out.ok ? "Yanıttan paylaşım çıkmadı" : out.message;
    await db
      .update(aiNews)
      .set({ status: "failed", error, attempts: sql`${aiNews.attempts} + 1`, updatedAt: now })
      .where(eq(aiNews.key, task.key));
    summary.failed.push({ key: task.key, error });
  }
  return summary;
}

/**
 * Yeniden oynatılan ya da silinen maçların sonuç paylaşımları (yorumları ve beğenileriyle) ve iş
 * kayıtları silinir; maç yeniden oynanınca yeniden yazılır. Derbi ve basın paylaşımları kalır.
 */
export async function discardMatchFeed(
  tx: Pick<Db, "delete">,
  fixtureIds: string[],
): Promise<void> {
  if (fixtureIds.length === 0) return;
  await tx
    .delete(feedPosts)
    .where(
      and(inArray(feedPosts.fixtureId, fixtureIds), inArray(feedPosts.kind, ["match", "brawl"])),
    );
  await tx.delete(aiNews).where(
    inArray(
      aiNews.key,
      fixtureIds.map((id) => `feed:match:${id}`),
    ),
  );
}
