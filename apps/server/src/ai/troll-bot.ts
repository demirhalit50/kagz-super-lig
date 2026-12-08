import { createHash } from "node:crypto";
import type { Position } from "@kagz/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  aiNews,
  auctionLots,
  bids,
  clubs,
  fixtures,
  inboxMessages,
  matches,
  news,
  players,
} from "../db/schema";
import { trollReplies } from "../db/schema-social";
import { leagueOnly, official } from "../league/competition";
import { divisionTable } from "../league/divisions";
import { clubPlayingTimeRequests } from "../league/playing-time";
import { getSetting } from "../settings/service";
import { storyMatch } from "./commentary";
import { blockedReason, generate } from "./commentator";
import { parseNews, type NewsPrompt } from "./news-prompts";
import type { AiClients } from "./provider";
import {
  matchTrollPrompt,
  purchaseTrollPrompt,
  replyNewsBody,
  replyNewsPrompt,
  type FormLetter,
  type MatchOutcome,
} from "./troll-bot-prompts";

/**
 * Troll bot (GAME_DESIGN › Yapay zeka spiker › Troll bot; Halit kararı, 2026-12-07). Ligin "pislik
 * arkadaşı" (`trollBot.rules.name`) menajerlere kişiye özel dalga geçen mesajlar yazar:
 *
 * - resmi maç kesinleşince maçın menajerli kulüplerine, sonuca göre bir olasılıkla
 *   (`chance.loss/draw/win`),
 * - açık artırmada oyuncu alan menajere (`chance.purchase`).
 *
 * Mesajlar yalnızca mesaj kutusuna düşer (`topic: "troll"`), e-postayla gitmez. Kişi başına son 24
 * saatte en çok `maxPerUserPerDay` mesaj; fazlası yazılmadan atlanır. Menajer mesaja
 * `replyDays` gün içinde bir kez cevap yazabilir (`routes/inbox.ts`); cevap yazılırken
 * `replyPublishChance` olasılığıyla haber olacağı belirlenir ve bot cevabı alıntılayan bir "Troll
 * köşesi" haberi yazar.
 *
 * Haberler gibi arka planda yazılır (spiker işi); iş kaydı `ai_news`'te `trollBot:` ve `trollReply:`
 * önekli anahtarlarla tutulur. Spiker ya da "Sosyal akış" özelliği kapalıyken, `trollBot.rules`
 * kapalıyken, sınır doluyken ve `commentator.generation.maxAgeHours`'tan eski olaylar için yazılmaz.
 * Hangi olaya mesaj gideceği olay anahtarından türetilen sabit bir sayıyla seçilir (aynı olay her
 * çalışmada aynı kararı verir).
 */

const STALE_WORKING_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
const FORM_LENGTH = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Anahtardan [0, 1) aralığında sabit bir sayı (olasılık seçimi için). */
export function unitOf(key: string): number {
  return createHash("sha256").update(key).digest().readUInt32BE(0) / 2 ** 32;
}

type Draft =
  | { to: "inbox"; userId: string; path: string | null; prompt: NewsPrompt }
  | { to: "news"; club: string; clubId: string | null; reply: string; prompt: NewsPrompt };

interface Task {
  key: string;
  /** Kişi başı günlük sınır için mesajın gideceği kişi (haberde null). */
  userId: string | null;
  draft: () => Promise<Draft | null>;
}

export interface TrollBotRunSummary {
  written: string[];
  skipped: string[];
  failed: { key: string; error: string }[];
  stopped: string | null;
}

const outcomeOf = (mine: number, theirs: number): MatchOutcome =>
  mine > theirs ? "win" : mine < theirs ? "loss" : "draw";

/** Kulübün bu maç dahil son lig maçları (eskiden yeniye). */
async function formOf(db: Db, clubId: string, season: number, round: number) {
  const rows = await db
    .select({
      home: fixtures.homeClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        leagueOnly(),
        eq(fixtures.season, season),
        eq(fixtures.status, "played"),
        lte(fixtures.round, round),
        sql`(${fixtures.homeClubId} = ${clubId} or ${fixtures.awayClubId} = ${clubId})`,
      ),
    )
    .orderBy(desc(fixtures.round))
    .limit(FORM_LENGTH);
  return rows.reverse().map((r): FormLetter => {
    const home = r.home === clubId;
    const o = outcomeOf(home ? r.homeScore : r.awayScore, home ? r.awayScore : r.homeScore);
    return o === "win" ? "G" : o === "draw" ? "B" : "M";
  });
}

async function matchDraft(
  db: Db,
  name: string,
  fixtureId: string,
  clubId: string,
  userId: string,
  now: Date,
): Promise<Draft | null> {
  const match = await storyMatch(db, fixtureId);
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!match || !fixture) return null;
  const home = fixture.homeClubId === clubId;
  const league = fixture.competition === "league";
  const table = league
    ? await divisionTable(db, fixture.season, fixture.division, fixture.round)
    : [];
  const row = table.find((t) => t.clubId === clubId);
  return {
    to: "inbox",
    userId,
    path: `/matches/${fixtureId}`,
    prompt: matchTrollPrompt(
      name,
      {
        match,
        club: home ? match.home : match.away,
        outcome: home
          ? outcomeOf(match.score.home, match.score.away)
          : outcomeOf(match.score.away, match.score.home),
        form: league ? await formOf(db, clubId, fixture.season, fixture.round) : [],
        position: row ? { position: row.position, points: row.points, teams: table.length } : null,
        // Süre isteyen oyuncular (herkese açık etiket): menajere takılmak için malzeme.
        wantsTime: ((await clubPlayingTimeRequests(db, [clubId], now)).get(clubId) ?? []).map(
          (r) => r.name,
        ),
      },
      await getSetting(db, "commentator.trollTone"),
    ),
  };
}

async function purchaseDraft(
  db: Db,
  name: string,
  lotId: string,
  userId: string,
): Promise<Draft | null> {
  const [lot] = await db
    .select({
      firstName: players.firstName,
      lastName: players.lastName,
      position: players.position,
      age: players.age,
      sellerId: auctionLots.sellerClubId,
      buyerId: auctionLots.winnerClubId,
      basePrice: auctionLots.basePrice,
      price: sql<number>`max(${bids.amount})::float8`,
    })
    .from(auctionLots)
    .innerJoin(players, eq(players.id, auctionLots.playerId))
    .innerJoin(bids, eq(bids.lotId, auctionLots.id))
    .where(and(eq(auctionLots.id, lotId), eq(auctionLots.status, "sold")))
    .groupBy(auctionLots.id, players.id);
  if (!lot?.buyerId) return null;
  const ids = [lot.buyerId, ...(lot.sellerId ? [lot.sellerId] : [])];
  const names = new Map(
    (
      await db.select({ id: clubs.id, name: clubs.name }).from(clubs).where(inArray(clubs.id, ids))
    ).map((c) => [c.id, c.name]),
  );
  return {
    to: "inbox",
    userId,
    path: "/club",
    prompt: purchaseTrollPrompt(
      name,
      {
        club: names.get(lot.buyerId) ?? "?",
        player: `${lot.firstName} ${lot.lastName}`,
        position: lot.position as Position,
        age: lot.age,
        price: lot.price,
        basePrice: lot.basePrice,
        seller: lot.sellerId ? (names.get(lot.sellerId) ?? null) : null,
      },
      await getSetting(db, "commentator.trollTone"),
    ),
  };
}

async function replyDraft(db: Db, name: string, messageId: number): Promise<Draft | null> {
  const [row] = await db
    .select({
      title: inboxMessages.title,
      body: inboxMessages.body,
      reply: trollReplies.text,
      clubId: trollReplies.clubId,
      club: clubs.name,
    })
    .from(trollReplies)
    .innerJoin(inboxMessages, eq(inboxMessages.id, trollReplies.inboxMessageId))
    .leftJoin(clubs, eq(clubs.id, trollReplies.clubId))
    .where(eq(trollReplies.inboxMessageId, messageId));
  if (!row) return null;
  const club = row.club ?? "Kulüpsüz";
  return {
    to: "news",
    club,
    clubId: row.clubId,
    reply: row.reply,
    prompt: replyNewsPrompt(
      name,
      { club, botTitle: row.title, botBody: row.body, reply: row.reply },
      await getSetting(db, "commentator.trollTone"),
    ),
  };
}

/** Yazılması gereken mesajlar ve haberler, sırayla: cevaplar, maçlar, alımlar. */
async function pendingTasks(db: Db, name: string, now: Date): Promise<Task[]> {
  const rules = await getSetting(db, "trollBot.rules");
  const gen = await getSetting(db, "commentator.generation");
  const since = new Date(now.getTime() - gen.maxAgeHours * 3_600_000);
  const tasks: Task[] = [];

  const replies = await db
    .select({ id: trollReplies.inboxMessageId })
    .from(trollReplies)
    .where(and(eq(trollReplies.publish, true), gte(trollReplies.createdAt, since)))
    .orderBy(asc(trollReplies.createdAt));
  for (const { id } of replies) {
    tasks.push({ key: `trollReply:${id}`, userId: null, draft: () => replyDraft(db, name, id) });
  }

  // Menajerli (bot olmayan) kulüpler ve menajerleri.
  const owners = new Map(
    (
      await db
        .select({ id: clubs.id, userId: clubs.ownerUserId })
        .from(clubs)
        .where(and(eq(clubs.isBot, false), isNotNull(clubs.ownerUserId)))
    ).map((c) => [c.id, c.userId!]),
  );
  if (owners.size === 0) return finish(db, tasks, gen.attempts, rules.perRun, now);

  const played = await db
    .select({
      id: fixtures.id,
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        official(),
        gte(matches.playedAt, since),
      ),
    )
    .orderBy(asc(matches.playedAt), asc(fixtures.id));
  for (const f of played) {
    for (const [clubId, mine, theirs] of [
      [f.home, f.homeScore, f.awayScore],
      [f.away, f.awayScore, f.homeScore],
    ] as const) {
      const userId = owners.get(clubId);
      if (!userId) continue;
      const key = `trollBot:match:${f.id}:${clubId}`;
      if (unitOf(key) >= rules.chance[outcomeOf(mine, theirs)]) continue;
      tasks.push({ key, userId, draft: () => matchDraft(db, name, f.id, clubId, userId, now) });
    }
  }

  const sold = await db
    .select({ id: auctionLots.id, buyerId: auctionLots.winnerClubId })
    .from(auctionLots)
    .where(
      and(
        eq(auctionLots.status, "sold"),
        isNotNull(auctionLots.winnerClubId),
        gte(auctionLots.endsAt, since),
        lte(auctionLots.endsAt, now),
      ),
    )
    .orderBy(asc(auctionLots.endsAt), asc(auctionLots.id));
  for (const lot of sold) {
    const userId = owners.get(lot.buyerId!);
    if (!userId) continue;
    const key = `trollBot:purchase:${lot.id}`;
    if (unitOf(key) >= rules.chance.purchase) continue;
    tasks.push({ key, userId, draft: () => purchaseDraft(db, name, lot.id, userId) });
  }

  return finish(db, tasks, gen.attempts, rules.perRun, now);
}

/** Yazılmış, deneme hakkı bitmiş ya da şu an yazılmakta olanları çıkarır. */
async function finish(
  db: Db,
  tasks: Task[],
  attempts: number,
  perRun: number,
  now: Date,
): Promise<Task[]> {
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
          (r.status === "failed" && r.attempts >= attempts) ||
          (r.status === "working" && r.updatedAt.getTime() >= stale),
      )
      .map((r) => r.key),
  );
  return tasks.filter((t) => !done.has(t.key)).slice(0, perRun);
}

async function claim(db: Db, key: string, attempts: number, now: Date): Promise<boolean> {
  const stale = new Date(now.getTime() - STALE_WORKING_MS);
  const rows = await db.execute(sql`
    insert into ai_news (key, status, attempts, updated_at)
    values (${key}, 'working', 0, ${now.toISOString()}::timestamptz)
    on conflict (key) do update set status = 'working', updated_at = excluded.updated_at
    where (ai_news.status = 'failed' and ai_news.attempts < ${attempts})
       or (ai_news.status = 'working' and ai_news.updated_at < ${stale.toISOString()}::timestamptz)
    returning key`);
  return rows.length > 0;
}

/** Kişinin son 24 saatte aldığı troll mesajı sayısı. */
async function sentToday(db: Db, userId: string, now: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inboxMessages)
    .where(
      and(
        eq(inboxMessages.userId, userId),
        eq(inboxMessages.topic, "troll"),
        gte(inboxMessages.createdAt, new Date(now.getTime() - DAY_MS)),
      ),
    );
  return row?.n ?? 0;
}

/** Yazılması gereken troll mesajlarını ve haberlerini yazar (spiker işi; bkz. `runNews`). */
export async function runTrollBot(
  db: Db,
  clients: AiClients,
  now: Date,
): Promise<TrollBotRunSummary> {
  const summary: TrollBotRunSummary = { written: [], skipped: [], failed: [], stopped: null };
  const rules = await getSetting(db, "trollBot.rules");
  if (!rules.enabled) return { ...summary, stopped: "Troll bot kapalı" };
  const blocked = await blockedReason(db, clients, "social", now);
  if (blocked) return { ...summary, stopped: blocked.message };

  const { attempts } = await getSetting(db, "commentator.generation");
  for (const task of await pendingTasks(db, rules.name, now)) {
    if (task.userId && (await sentToday(db, task.userId, now)) >= rules.maxPerUserPerDay) {
      // Günlük sınır doldu: bu olay için mesaj hiç yazılmaz (sonradan geç gelmesin).
      await db
        .insert(aiNews)
        .values({ key: task.key, status: "ready", error: "Günlük sınır", updatedAt: now })
        .onConflictDoUpdate({
          target: aiNews.key,
          set: { status: "ready", error: "Günlük sınır", updatedAt: now },
        });
      summary.skipped.push(task.key);
      continue;
    }
    if (!(await claim(db, task.key, attempts, now))) continue;
    const draft = await task.draft();
    if (!draft) {
      await db.delete(aiNews).where(eq(aiNews.key, task.key));
      continue;
    }
    const out = await generate(db, clients, {
      feature: "social",
      tier: "routine",
      system: draft.prompt.system,
      prompt: draft.prompt.prompt,
      maxOutputTokens: draft.prompt.maxOutputTokens,
      temperature: 1,
      json: true,
      subject: task.key,
      now,
    });
    const parsed = out.ok && !out.truncated ? parseNews(out.text) : null;
    if (parsed) {
      await db.transaction(async (tx) => {
        let newsId: string | null = null;
        if (draft.to === "inbox") {
          await tx
            .insert(inboxMessages)
            .values({
              userId: draft.userId,
              topic: "troll",
              key: task.key,
              title: parsed.title,
              body: parsed.body,
              path: draft.path,
              createdAt: now,
            })
            .onConflictDoNothing({ target: [inboxMessages.userId, inboxMessages.key] });
        } else {
          const [item] = await tx
            .insert(news)
            .values({
              kind: "trollReply",
              title: parsed.title,
              body: replyNewsBody(draft.club, draft.reply, parsed.body),
              author: rules.name,
              source: "ai",
              fixtureId: null,
              clubIds: draft.clubId && UUID.test(draft.clubId) ? [draft.clubId] : [],
              playerIds: [],
              createdAt: now,
            })
            .returning({ id: news.id });
          newsId = item!.id;
        }
        await tx
          .update(aiNews)
          .set({
            status: "ready",
            newsId,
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
      await db
        .update(aiNews)
        .set({ status: "failed", error: out.message, updatedAt: now })
        .where(eq(aiNews.key, task.key));
      summary.stopped = out.message;
      break;
    }
    const error = out.ok ? "Yanıttan mesaj çıkmadı" : out.message;
    await db
      .update(aiNews)
      .set({ status: "failed", error, attempts: sql`${aiNews.attempts} + 1`, updatedAt: now })
      .where(eq(aiNews.key, task.key));
    summary.failed.push({ key: task.key, error });
  }
  return summary;
}
