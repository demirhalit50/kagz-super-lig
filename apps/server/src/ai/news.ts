import {
  AWARD_LABELS,
  TENSION_REASON_LABELS,
  type Division,
  type NewsKind,
  type Position,
} from "@kagz/shared";
import { and, asc, desc, eq, gt, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  aiNews,
  auctionLots,
  awardSeasons,
  pressQuestions,
  auctions,
  bids,
  clubs,
  fixtures,
  matches,
  news,
  players,
} from "../db/schema";
import { getSetting } from "../settings/service";
import { storyMatch } from "./commentary";
import { blockedReason, commentatorSettings, generate } from "./commentator";
import { seasonAwards } from "../league/awards";
import { leagueOnly, official } from "../league/competition";
import { divisionMapOf, divisionTable } from "../league/divisions";
import { pairEntries, tensionOf } from "../league/derby";
import { pressAnswers } from "../league/press";
import {
  awardsPrompt,
  derbyPreviewPrompt,
  headlinePrompt,
  interviewPrompt,
  matchReportPrompt,
  parseNews,
  rumorPrompt,
  type NewsPrompt,
  type RoundFacts,
  type RumorLot,
} from "./news-prompts";
import type { AiClients } from "./provider";

/**
 * Spikerin haberleri (GAME_DESIGN › Yapay zeka spiker): basın toplantısı röportajı (kilit geçince),
 * maç raporu (her kesinleşen maç), haftanın manşeti (haftanın bütün maçları bitince) ve transfer
 * dedikodusu (hafta bitince açık artırma sürüyorsa), sezon ödül töreni (kazananlar açıklanınca). Haberler `news` tablosuna `source: "ai"` olarak düşer; akış (`listNews`) aynıdır.
 *
 * Anlatım gibi arka planda, maç günü işinden bağımsız yazılır; aynı haber iki kez yazılmasın diye
 * `ai_news`'te iş kaydı tutulur. Spiker kapalıyken, sınır doluyken ya da `maxAgeHours`'tan eski
 * maç ve haftalar için sonradan yazılmaz.
 */

const STALE_WORKING_MS = 15 * 60_000;
/** Dedikoduda anlatılan en çok oyuncu (en çok teklif alanlar). */
const RUMOR_LOTS = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Draft {
  kind: NewsKind;
  tier: "routine" | "featured";
  prompt: NewsPrompt;
  fixtureId: string | null;
  clubIds: string[];
  playerIds: string[];
}

interface Task {
  key: string;
  /** Haberin istemi ve bağlantıları; artık yazılamıyorsa (kayıt silindi) null. */
  draft: () => Promise<Draft | null>;
}

export interface NewsRunSummary {
  /** Yazılan haberlerin iş anahtarları (ör. `matchReport:<maç>`). */
  written: string[];
  failed: { key: string; error: string }[];
  stopped: string | null;
}

type Persona = { name: string; style: string };

async function reportDraft(db: Db, persona: Persona, fixtureId: string): Promise<Draft | null> {
  const match = await storyMatch(db, fixtureId);
  const [fixture] = await db
    .select({ home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(eq(fixtures.id, fixtureId));
  if (!match || !fixture) return null;
  const scorers = match.events.filter((e) => e.type === "goal").map((e) => e.playerId);
  const playerIds = [...new Set([...scorers, match.playerOfTheMatchId])].filter(
    (id): id is string => typeof id === "string" && UUID.test(id),
  );
  return {
    kind: "matchReport",
    tier: "routine",
    prompt: matchReportPrompt(persona, match),
    fixtureId,
    clubIds: [fixture.home, fixture.away],
    playerIds,
  };
}

/** Sezonun (iki ligde maçın liginin) puan durumu, `maxRound`. haftaya kadar. */
async function seasonTable(
  db: Db,
  season: number,
  maxRound: number,
  division: Division | null = null,
) {
  return divisionTable(db, season, division, maxRound);
}

async function derbyDraft(db: Db, persona: Persona, fixtureId: string): Promise<Draft | null> {
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture?.derby) return null;
  const entries = await pairEntries(db, fixture.homeClubId, fixture.awayClubId, fixture.season, 8);
  const names = new Map(
    (
      await db
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]))
    ).map((c) => [c.id, c.name]),
  );
  const club = (id: string) => names.get(id) ?? "?";
  // Lig maçında o haftadan önceki tablo; kupa maçında güncel tablo.
  const table = await seasonTable(
    db,
    fixture.season,
    fixture.competition === "league" ? fixture.round - 1 : Number.MAX_SAFE_INTEGER,
    fixture.division,
  );
  return {
    kind: "headline",
    tier: "featured",
    prompt: derbyPreviewPrompt(
      persona,
      {
        cup: fixture.competition === "cup",
        home: club(fixture.homeClubId),
        away: club(fixture.awayClubId),
        round: fixture.round,
        tension: await tensionOf(db, fixture.homeClubId, fixture.awayClubId, fixture.season),
        reasons: entries.map(
          (e) =>
            `${TENSION_REASON_LABELS[e.reason]}${e.count > 1 ? ` ×${e.count}` : ""}: ${e.points} puan`,
        ),
        standings: table
          .filter((t) => t.clubId === fixture.homeClubId || t.clubId === fixture.awayClubId)
          .map((t) => ({ club: club(t.clubId), position: t.position, points: t.points })),
      },
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId,
    clubIds: [fixture.homeClubId, fixture.awayClubId],
    playerIds: [],
  };
}

async function headlineDraft(
  db: Db,
  persona: Persona,
  season: number,
  round: number,
): Promise<Draft | null> {
  const rows = await db
    .select({
      fixture: fixtures,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      lineups: matches.lineups,
      playerOfTheMatchId: matches.playerOfTheMatchId,
    })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(fixtures.season, season), leagueOnly(), eq(fixtures.round, round)));
  const names = new Map(
    (await db.select({ id: clubs.id, name: clubs.name }).from(clubs)).map((c) => [c.id, c.name]),
  );
  const club = (id: string) => names.get(id) ?? "?";
  const thisRound = rows;
  if (
    thisRound.length === 0 ||
    // İptal edilen maç beklenmez (GAME_DESIGN › Maç iptali).
    thisRound.some(
      (r) =>
        r.fixture.status !== "cancelled" && (r.fixture.status !== "played" || r.homeScore === null),
    ) ||
    thisRound.every((r) => r.fixture.status === "cancelled")
  )
    return null;

  // İki ligde haftanın manşeti Süper Lig tablosuyla (sonuçlar iki ligden).
  const standings = await seasonTable(
    db,
    season,
    round,
    (await divisionMapOf(db, season)) ? "super" : null,
  );
  const potm = (r: (typeof thisRound)[number]) => {
    if (!r.playerOfTheMatchId || !r.lineups) return null;
    const all = [
      ...r.lineups.home,
      ...r.lineups.away,
      ...(r.lineups.bench?.home ?? []),
      ...(r.lineups.bench?.away ?? []),
    ];
    return all.find((p) => p.playerId === r.playerOfTheMatchId)?.name ?? null;
  };
  const facts: RoundFacts = {
    season,
    round,
    results: thisRound
      .sort((a, b) => a.fixture.scheduledAt.getTime() - b.fixture.scheduledAt.getTime())
      .map((r) => ({
        home: club(r.fixture.homeClubId),
        away: club(r.fixture.awayClubId),
        score: { home: r.homeScore!, away: r.awayScore! },
        playerOfTheMatch: potm(r),
      })),
    table: standings.map((s) => ({
      club: club(s.clubId),
      played: s.played,
      points: s.points,
      goalDifference: s.goalDifference,
    })),
  };
  return {
    kind: "headline",
    tier: "featured",
    prompt: headlinePrompt(persona, facts),
    fixtureId: null,
    clubIds: [...new Set(thisRound.flatMap((r) => [r.fixture.homeClubId, r.fixture.awayClubId]))],
    playerIds: [],
  };
}

async function interviewDraft(
  db: Db,
  persona: Persona,
  fixtureId: string,
  clubId: string,
): Promise<Draft | null> {
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  const answers = await pressAnswers(db, fixtureId, clubId);
  if (!fixture || answers.length === 0) return null;
  const home = fixture.homeClubId === clubId;
  const opponentId = home ? fixture.awayClubId : fixture.homeClubId;
  const names = new Map(
    (
      await db
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [clubId, opponentId]))
    ).map((c) => [c.id, c.name]),
  );
  return {
    kind: "interview",
    tier: "routine",
    prompt: interviewPrompt(persona, {
      club: names.get(clubId) ?? "?",
      opponent: names.get(opponentId) ?? "?",
      round: fixture.round,
      home,
      answers,
    }),
    fixtureId,
    clubIds: [clubId, opponentId],
    playerIds: [],
  };
}

async function awardsDraft(db: Db, persona: Persona, season: number): Promise<Draft | null> {
  const state = await seasonAwards(db, null, season);
  if (state.status !== "revealed") return null;
  const ids = [
    ...state.awards.flatMap((a) => a.candidates.map((c) => c.clubId)),
    ...(state.championClubId ? [state.championClubId] : []),
    ...(state.cupWinnerClubId ? [state.cupWinnerClubId] : []),
  ];
  const names = new Map(
    (ids.length
      ? await db
          .select({ id: clubs.id, name: clubs.name })
          .from(clubs)
          .where(inArray(clubs.id, [...new Set(ids)]))
      : []
    ).map((c) => [c.id, c.name]),
  );
  const winners = state.awards.flatMap((a) => {
    const w = a.candidates.find((c) => c.id === a.winnerId);
    return w
      ? [
          {
            award: AWARD_LABELS[a.kind],
            player: w.playerName,
            club: names.get(w.clubId) ?? "?",
            votes: w.votes,
            playerId: w.playerId,
            clubId: w.clubId,
          },
        ]
      : [];
  });
  if (winners.length === 0) return null;
  return {
    kind: "headline",
    tier: "featured",
    prompt: awardsPrompt(
      persona,
      {
        season,
        winners,
        champion: state.championClubId ? (names.get(state.championClubId) ?? null) : null,
        cupWinner: state.cupWinnerClubId ? (names.get(state.cupWinnerClubId) ?? null) : null,
      },
      await getSetting(db, "commentator.trollTone"),
    ),
    fixtureId: null,
    clubIds: [...new Set(winners.map((w) => w.clubId))],
    playerIds: winners.map((w) => w.playerId),
  };
}

/** Açık artırmada en çok teklif alan oyuncular (yalnızca herkese açık bilgi). */
async function rumorLots(
  db: Db,
  now: Date,
): Promise<(RumorLot & { playerId: string; sellerId: string | null })[]> {
  const [auction] = await db
    .select({ id: auctions.id })
    .from(auctions)
    .where(eq(auctions.status, "open"))
    .orderBy(desc(auctions.startsAt))
    .limit(1);
  if (!auction) return [];
  const bidCount = sql<number>`count(${bids.id})::int`;
  const highest = sql<number | null>`max(${bids.amount})::float8`;
  const rows = await db
    .select({
      playerId: players.id,
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      age: players.age,
      sellerId: auctionLots.sellerClubId,
      seller: clubs.name,
      basePrice: auctionLots.basePrice,
      bidCount,
      highestBid: highest,
    })
    .from(auctionLots)
    .innerJoin(players, eq(players.id, auctionLots.playerId))
    .leftJoin(clubs, eq(clubs.id, auctionLots.sellerClubId))
    .leftJoin(bids, eq(bids.lotId, auctionLots.id))
    .where(
      and(
        eq(auctionLots.auctionId, auction.id),
        eq(auctionLots.status, "open"),
        // Dalgası açılmamış oyuncu henüz kimseye görünmez (GAME_DESIGN › Dalgalı havuz).
        lte(auctionLots.opensAt, now),
        gt(auctionLots.endsAt, now),
      ),
    )
    .groupBy(auctionLots.id, players.id, clubs.id)
    .orderBy(desc(bidCount), sql`${highest} desc nulls last`, desc(auctionLots.basePrice))
    .limit(RUMOR_LOTS);
  return rows.map((r) => ({
    playerId: r.playerId,
    sellerId: r.sellerId,
    player: `${r.firstName} ${r.lastName}`,
    position: r.position as Position,
    age: r.age,
    seller: r.seller,
    basePrice: r.basePrice,
    highestBid: r.highestBid,
    bidCount: r.bidCount,
  }));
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
 * Yazılması gereken haberler, sırayla: basın toplantısı röportajları (kilit geçince, maçtan önce),
 * maç raporları, haftanın manşetleri, dedikodular.
 */
async function pendingTasks(db: Db, persona: Persona, now: Date): Promise<Task[]> {
  const gen = await getSetting(db, "commentator.generation");
  const since = new Date(now.getTime() - gen.maxAgeHours * 3_600_000);
  const tasks: Task[] = [];

  // Cevaplar kilitle kesinleşir: kilitlenmiş (ya da oynanmış) maçların cevaplanmış toplantıları.
  const conferences = await db
    .selectDistinct({ fixtureId: pressQuestions.fixtureId, clubId: pressQuestions.clubId })
    .from(pressQuestions)
    .innerJoin(fixtures, eq(fixtures.id, pressQuestions.fixtureId))
    .where(
      and(
        isNotNull(pressQuestions.tone),
        inArray(fixtures.status, ["locked", "live", "played"]),
        sql`${fixtures.scheduledAt} >= ${since.toISOString()}::timestamptz`,
      ),
    );
  for (const { fixtureId, clubId } of conferences) {
    tasks.push({
      key: `interview:${fixtureId}:${clubId}`,
      draft: () => interviewDraft(db, persona, fixtureId, clubId),
    });
  }

  // Derbi öncesi haber: kilitte derbi olan, henüz kesinleşmemiş maçlar.
  const derbies = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.derby, true),
        inArray(fixtures.status, ["locked", "live"]),
        sql`${fixtures.scheduledAt} >= ${since.toISOString()}::timestamptz`,
      ),
    );
  for (const { id } of derbies) {
    tasks.push({ key: `derbyPreview:${id}`, draft: () => derbyDraft(db, persona, id) });
  }

  const played = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        // Hükmen maçın raporu yazılmaz: oynanmadı.
        eq(fixtures.forfeit, false),
        official(),
        sql`${matches.playedAt} >= ${since.toISOString()}::timestamptz`,
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));
  for (const { id } of played) {
    tasks.push({ key: `matchReport:${id}`, draft: () => reportDraft(db, persona, id) });
  }

  // Bütün maçları biten ve son maçı yakın zamanda oynanan haftalar.
  const rounds = await db.execute<{ season: number; round: number }>(sql`
    select f.season, f.round
    from fixtures f left join matches m on m.fixture_id = f.id
    where f.competition = 'league'
    group by f.season, f.round
    having bool_and(f.status in ('played', 'cancelled')) and max(m.played_at) >= ${since.toISOString()}::timestamptz
    order by f.season, f.round`);
  for (const { season, round } of rounds) {
    tasks.push({
      key: `headline:${season}:${round}`,
      draft: () => headlineDraft(db, persona, season, round),
    });
  }
  if (rounds.length > 0) {
    const lots = await rumorLots(db, now);
    if (lots.length > 0) {
      for (const { season, round } of rounds) {
        tasks.push({
          key: `transferRumor:${season}:${round}`,
          draft: async () => ({
            kind: "transferRumor",
            tier: "routine",
            prompt: rumorPrompt(persona, lots, await getSetting(db, "commentator.trollTone")),
            fixtureId: null,
            clubIds: [...new Set(lots.flatMap((l) => (l.sellerId ? [l.sellerId] : [])))],
            playerIds: lots.map((l) => l.playerId),
          }),
        });
      }
    }
  }

  // Sezon ödülleri açıklandıysa tören haberi.
  const revealed = await db
    .select({ season: awardSeasons.season })
    .from(awardSeasons)
    .where(sql`${awardSeasons.revealedAt} >= ${since.toISOString()}::timestamptz`);
  for (const { season } of revealed) {
    tasks.push({ key: `awards:${season}`, draft: () => awardsDraft(db, persona, season) });
  }

  // Yazılmış, deneme hakkı bitmiş ya da şu an yazılmakta olanlar çıkarılır.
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
  return tasks.filter((t) => !done.has(t.key)).slice(0, gen.perRun);
}

/** Yazılması gereken haberleri yazar (arka plan işi; bkz. `runMatchCommentaries`). */
export async function runNews(db: Db, clients: AiClients, now: Date): Promise<NewsRunSummary> {
  const summary: NewsRunSummary = { written: [], failed: [], stopped: null };
  const blocked = await blockedReason(db, clients, "news", now);
  if (blocked) return { ...summary, stopped: blocked.message };

  const { attempts } = await getSetting(db, "commentator.generation");
  const { persona } = await commentatorSettings(db);
  for (const task of await pendingTasks(db, persona, now)) {
    if (!(await claim(db, task.key, attempts, now))) continue;
    const draft = await task.draft();
    if (!draft) {
      // Kaynağı kalmadı (maç yeniden oynatılıyor): iş kaydı silinir, gerekirse sonra yazılır.
      await db.delete(aiNews).where(eq(aiNews.key, task.key));
      continue;
    }
    const out = await generate(db, clients, {
      feature: "news",
      tier: draft.tier,
      system: draft.prompt.system,
      prompt: draft.prompt.prompt,
      maxOutputTokens: draft.prompt.maxOutputTokens,
      temperature: 0.9,
      json: true,
      subject: task.key,
      now,
    });
    const parsed = out.ok ? parseNews(out.text) : null;
    if (parsed) {
      await db.transaction(async (tx) => {
        const [item] = await tx
          .insert(news)
          .values({
            kind: draft.kind,
            title: parsed.title,
            body: parsed.body,
            author: persona.name,
            source: "ai",
            fixtureId: draft.fixtureId,
            clubIds: draft.clubIds,
            playerIds: draft.playerIds,
            createdAt: now,
          })
          .returning({ id: news.id });
        await tx
          .update(aiNews)
          .set({
            status: "ready",
            newsId: item!.id,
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
      // Çalışma sırasında sınır doldu ya da spiker kapatıldı: deneme sayılmaz.
      await db
        .update(aiNews)
        .set({ status: "failed", error: out.message, updatedAt: now })
        .where(eq(aiNews.key, task.key));
      summary.stopped = out.message;
      break;
    }
    const error = out.ok ? "Yanıttan haber çıkmadı" : out.message;
    await db
      .update(aiNews)
      .set({ status: "failed", error, attempts: sql`${aiNews.attempts} + 1`, updatedAt: now })
      .where(eq(aiNews.key, task.key));
    summary.failed.push({ key: task.key, error });
  }
  return summary;
}
