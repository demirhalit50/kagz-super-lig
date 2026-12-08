import { minutesPlayed } from "@kagz/engine";
import {
  SEASON_GOAL_ERROR_MESSAGES,
  SEASON_GOAL_KINDS,
  SEASON_GOAL_LABELS,
  seasonGoalMet,
  topThirdCutoff,
  type Cup,
  type CupRoundKey,
  type Division,
  type ManagerSeasonGoal,
  type MatchLineups,
  type SeasonGoal,
  type SeasonGoalErrorCode,
  type SeasonGoalKind,
  type SeasonGoalProgress,
  type SeasonGoalStatus,
  type SeasonGoals,
  type SetSeasonGoalBody,
  type User,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  clubs,
  cupRounds,
  fixtures,
  matchEvents,
  matches,
  news,
  players,
  seasonGoals,
  seasons,
  users,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { ensureStart } from "../social/betting";
import { SYSTEM_NEWS_AUTHOR } from "./big-moments";
import { leagueOnly } from "./competition";
import { cupState } from "./cup";
import { divisionMapOf, divisionTable } from "./divisions";
import { currentSeason } from "./service";

/**
 * Sezon hedefi (GAME_DESIGN › Sezon hedefi; sözleşme shared `season-goal.ts`).
 * - **Seçim:** sezon başlatıldıktan sonra, sezonun ilk lig maçı başlayana kadar (maç yayına girince
 *   ya da saati gelince kapanır). O ana kadar seçim değiştirilebilir; sonra kilitlenir.
 * - **İlerleme** hep mevcut kayıtlardan hesaplanır (puan tablosu, kupa, maç kadroları); yalnızca
 *   kesinleşmiş maçlar sayılır, yayını süren maçın sonucu sızmaz.
 * - **Değerlendirme** sezon kapanırken bir kez (`seasonEndInTx`, oyuncular yaş almadan önce): hedef,
 *   kulübü hâlâ onu seçen menajer yönetiyorsa değerlendirilir; kulüp el değiştirdiyse düşer
 *   (`void`). İptal edilen sezonda değerlendirme, ödül ve haber yoktur (hedefler düşer).
 * - **Ödül** jetondur (kulüp kasasına para girmez): cüzdana `seasonGoal` hareketi, bir kez.
 */

export interface SeasonGoalRules {
  reward: number;
  youthMinutes: number;
  youthMaxAge: number;
}

export async function seasonGoalRules(db: Db): Promise<SeasonGoalRules> {
  return {
    reward: await getSetting(db, "seasonGoal.reward"),
    youthMinutes: await getSetting(db, "seasonGoal.youthMinutes"),
    youthMaxAge: await getSetting(db, "seasonGoal.youthMaxAge"),
  };
}

const goalError = (code: SeasonGoalErrorCode) =>
  new HttpError(409, code, SEASON_GOAL_ERROR_MESSAGES[code]);

/** Kupa hedefinin turu. Kupada bu tur yoksa (4 ve daha az kulüp) hedef seçilemez. */
const CUP_TARGET: CupRoundKey = "semiFinal";

// --- Saf hesaplar ---

/**
 * Kulübün kupadaki ilerlemesi (shared `Cup`'tan: yalnızca herkesin gördüğü veri). Kupa yoksa ya da
 * yarı final turu yoksa null.
 */
export function cupProgress(
  cup: Cup | null,
  clubId: string,
): Extract<SeasonGoalProgress, { kind: "cup" }> | null {
  if (!cup || !cup.rounds.some((r) => r.round === CUP_TARGET)) return null;
  const inTie = (t: { homeClubId: string; awayClubId: string }) =>
    t.homeClubId === clubId || t.awayClubId === clubId;
  let reached = -1;
  cup.rounds.forEach((round, i) => {
    if (round.ties.some(inTie) || round.byeClubIds.includes(clubId)) reached = i;
  });
  const furthest = cup.rounds[reached];
  if (!furthest) return { kind: "cup", round: null, target: CUP_TARGET, eliminated: false };
  const tie = furthest.ties.find(inTie);
  const lost = !!tie && tie.winnerClubId !== null && tie.winnerClubId !== clubId;
  const next = cup.rounds[reached + 1];
  // 1. turda kaybeden "şanslı kaybeden" olarak üst tura çıkabilir: sonraki turun kurası çekilene
  // kadar elenmiş sayılmaz.
  const eliminated = lost && (furthest.round !== "firstRound" || !next || next.drawn);
  return { kind: "cup", round: furthest.round, target: CUP_TARGET, eliminated };
}

type MinuteEvent = Parameters<typeof minutesPlayed>[0][number];

/**
 * Bir maçta bir tarafın genç oyuncularının oynadığı toplam dakika. Taraf, ilk 11'den ve oyuna giren
 * yedeklerden bulunur (oyuncu sonradan kulüp değiştirse de dakika o maçtaki takımına yazılır).
 */
export function youthMinutesIn(
  lineups: MatchLineups,
  events: readonly MinuteEvent[],
  side: "home" | "away",
  isYoung: (playerId: string) => boolean,
): number {
  const minutes = minutesPlayed(events, lineups);
  const ids = new Set(lineups[side].map((p) => p.playerId));
  for (const e of events) {
    if (e.type === "substitution" && e.side === side && e.playerId) ids.add(e.playerId);
  }
  let sum = 0;
  for (const id of ids) if (isYoung(id)) sum += minutes[id] ?? 0;
  return sum;
}

/** Değerlendirme: tuttuysa `achieved`, tutmadıysa `failed`. */
export const goalResult = (progress: SeasonGoalProgress): "achieved" | "failed" =>
  seasonGoalMet(progress) ? "achieved" : "failed";

// --- Veritabanı ---

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface GoalContext {
  /** Kulüp bu sezonun liginde oynuyor mu. */
  inSeason: (clubId: string) => boolean;
  /** Hedefin ilerlemesi; hedef bu kulüp için hesaplanamıyorsa (sezonda değil, kupa yok) null. */
  progress: (clubId: string, kind: SeasonGoalKind) => SeasonGoalProgress | null;
}

/** Sezonun lig maçlarında kulüplerin genç oyuncularının oynadığı toplam dakika. */
async function youthMinutes(db: Db, season: number, maxAge: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  // Yalnızca kesinleşmiş maçlar; hükmen biten maç oynanmadı.
  const played = await db
    .select({ id: fixtures.id, home: fixtures.homeClubId, away: fixtures.awayClubId })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.season, season),
        leagueOnly(),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
      ),
    );
  if (played.length === 0) return out;
  const ids = played.map((f) => f.id);
  const lineupRows = await db
    .select({ fixtureId: matches.fixtureId, lineups: matches.lineups })
    .from(matches)
    .where(inArray(matches.fixtureId, ids));
  const events = await db
    .select({
      fixtureId: matchEvents.fixtureId,
      type: matchEvents.type,
      minute: matchEvents.minute,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
    })
    .from(matchEvents)
    .where(
      and(
        inArray(matchEvents.fixtureId, ids),
        inArray(matchEvents.type, ["substitution", "redCard"]),
      ),
    )
    .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
  const eventsOf = new Map<string, MinuteEvent[]>();
  for (const e of events) {
    const list = eventsOf.get(e.fixtureId) ?? [];
    list.push(e as MinuteEvent);
    eventsOf.set(e.fixtureId, list);
  }
  const playerIds = new Set<string>();
  for (const m of lineupRows) {
    for (const p of [...m.lineups.home, ...m.lineups.away]) playerIds.add(p.playerId);
  }
  for (const e of events) if (e.type === "substitution" && e.playerId) playerIds.add(e.playerId);
  const known = [...playerIds].filter((id) => UUID.test(id));
  // Yaş sezon boyunca sabittir (sezon kapanırken artar); değerlendirme yaşlanmadan önce yapılır.
  const ages = new Map(
    (known.length
      ? await db
          .select({ id: players.id, age: players.age })
          .from(players)
          .where(inArray(players.id, known))
      : []
    ).map((p) => [p.id, p.age]),
  );
  const isYoung = (id: string) => (ages.get(id) ?? Number.POSITIVE_INFINITY) <= maxAge;
  const lineupsOf = new Map(lineupRows.map((m) => [m.fixtureId, m.lineups]));
  for (const f of played) {
    const lineups = lineupsOf.get(f.id);
    if (!lineups) continue;
    const list = eventsOf.get(f.id) ?? [];
    for (const [clubId, side] of [
      [f.home, "home"],
      [f.away, "away"],
    ] as const) {
      out.set(clubId, (out.get(clubId) ?? 0) + youthMinutesIn(lineups, list, side, isYoung));
    }
  }
  return out;
}

/** Sezonun üç hedefi için ortak veriler (puan tabloları, kupa, genç dakikaları). */
async function goalContext(db: Db, season: number, rules: SeasonGoalRules): Promise<GoalContext> {
  const map = await divisionMapOf(db, season);
  const places = new Map<string, { position: number; clubs: number; division?: Division }>();
  for (const division of map ? (["super", "first"] as const) : [null]) {
    const table = await divisionTable(db, season, division);
    for (const row of table) {
      places.set(row.clubId, {
        position: row.position,
        clubs: table.length,
        ...(division ? { division } : {}),
      });
    }
  }
  const [hasCup] = await db
    .select({ season: cupRounds.season })
    .from(cupRounds)
    .where(eq(cupRounds.season, season))
    .limit(1);
  const cup = hasCup ? await cupState(db, season) : null;
  const young = await youthMinutes(db, season, rules.youthMaxAge);
  return {
    inSeason: (clubId) => places.has(clubId),
    progress: (clubId, kind) => {
      const place = places.get(clubId);
      if (!place) return null;
      switch (kind) {
        case "topThird":
          return { kind, ...place, target: topThirdCutoff(place.clubs) };
        case "cup":
          return cupProgress(cup, clubId);
        case "youth":
          return {
            kind,
            minutes: young.get(clubId) ?? 0,
            target: rules.youthMinutes,
            maxAge: rules.youthMaxAge,
          };
      }
    },
  };
}

interface Selection {
  open: boolean;
  /** Sezonun ilk lig maçının saati. */
  closesAt: Date | null;
}

/**
 * Seçim açık mı: sezon başlatılmış, kapanmamış ve iptal edilmemiş olmalı; sezonun hiçbir lig maçı
 * başlamamış (yayında ya da oynanmış) ve sıradaki ilk lig maçının saati gelmemiş olmalı (maç günü
 * işi gecikse de saat geçince seçim kapanır).
 */
async function selectionOf(db: Db, season: number, now: Date): Promise<Selection> {
  const [row] = await db
    .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  const league = await db
    .select({ status: fixtures.status, scheduledAt: fixtures.scheduledAt })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  const times = league.map((f) => f.scheduledAt.getTime());
  const closesAt = times.length ? new Date(Math.min(...times)) : null;
  if (!row || row.endedAt || row.cancelledAt || league.length === 0) {
    return { open: false, closesAt };
  }
  const started = league.some((f) => f.status === "live" || f.status === "played");
  const pending = league
    .filter((f) => f.status === "scheduled" || f.status === "locked")
    .map((f) => f.scheduledAt.getTime());
  const due = pending.length > 0 && now.getTime() >= Math.min(...pending);
  return { open: !started && !due, closesAt };
}

type GoalRow = typeof seasonGoals.$inferSelect;

/** Satırın herkese görünen hâli; ilerlemesi hesaplanamıyorsa null. */
function present(
  row: GoalRow,
  ctx: GoalContext,
  opts: { cancelled: boolean; ownerOf: (clubId: string) => string | null; name: string },
): SeasonGoal | null {
  const progress =
    (row.status !== "active" ? row.progress : null) ?? ctx.progress(row.clubId, row.kind);
  if (!progress) return null;
  // Süren sezonda: sezon iptal edildiyse ya da kulübü artık seçen menajer yönetmiyorsa hedef düşer.
  const status: SeasonGoalStatus =
    row.status !== "active"
      ? row.status
      : opts.cancelled || opts.ownerOf(row.clubId) !== row.userId
        ? "void"
        : "active";
  return {
    id: row.id,
    season: row.season,
    clubId: row.clubId,
    manager: { userId: row.userId, name: opts.name },
    kind: row.kind,
    status,
    met:
      status === "achieved"
        ? true
        : status === "failed" || status === "void"
          ? false
          : seasonGoalMet(progress),
    progress,
    reward: row.status === "achieved" ? (row.reward ?? 0) : null,
    pickedAt: row.pickedAt.toISOString(),
  };
}

async function ownersOf(db: Db): Promise<(clubId: string) => string | null> {
  const rows = await db
    .select({ id: clubs.id, owner: clubs.ownerUserId, deletedAt: clubs.deletedAt })
    .from(clubs);
  // Çöp kutusundaki kulübün menajeri yoktur.
  const map = new Map(rows.map((c) => [c.id, c.deletedAt ? null : c.owner]));
  return (clubId) => map.get(clubId) ?? null;
}

async function namesOf(db: Db, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.displayName })
    .from(users)
    .where(inArray(users.id, userIds));
  return new Map(rows.map((u) => [u.id, u.name]));
}

/** Sezonun hedefleri, ilerlemeleri ve soran menajerin seçenekleri (herkese açık). */
export async function seasonGoalsOf(
  db: Db,
  user: User | null,
  season: number | undefined,
  now: Date,
): Promise<SeasonGoals> {
  const target = season ?? (await currentSeason(db));
  const rules = await seasonGoalRules(db);
  const [seasonRow] = await db
    .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, target));
  const selection = await selectionOf(db, target, now);
  const base = {
    season: target,
    selectionOpen: selection.open,
    selectionClosesAt: selection.closesAt?.toISOString() ?? null,
    reward: rules.reward,
  };
  if (!seasonRow) return { ...base, goals: [], options: null };

  const rows = await db
    .select()
    .from(seasonGoals)
    .where(eq(seasonGoals.season, target))
    .orderBy(asc(seasonGoals.pickedAt), asc(seasonGoals.id));
  const ctx = await goalContext(db, target, rules);
  const ownerOf = await ownersOf(db);
  const names = await namesOf(db, [...new Set(rows.map((r) => r.userId))]);
  const ownClub = user?.clubId ?? null;
  // Seçenekler yalnızca süren sezonda (biten sezonda yaşlar değişti, seçim de yok).
  const running = !seasonRow.endedAt && !seasonRow.cancelledAt;
  return {
    ...base,
    goals: rows.flatMap((row) => {
      const goal = present(row, ctx, {
        cancelled: seasonRow.cancelledAt !== null,
        ownerOf,
        name: names.get(row.userId) ?? "?",
      });
      return goal ? [goal] : [];
    }),
    options:
      running && ownClub && ctx.inSeason(ownClub)
        ? SEASON_GOAL_KINDS.flatMap((kind) => {
            const progress = ctx.progress(ownClub, kind);
            return progress ? [progress] : [];
          })
        : null,
  };
}

/** Hedef seç (ya da seçim kapanana kadar değiştir). Çağıran, kulübün sahibi olduğunu denetler. */
export async function setSeasonGoal(
  db: Db,
  user: User,
  clubId: string,
  body: SetSeasonGoalBody,
  now: Date,
): Promise<SeasonGoal> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const season = await currentSeason(tx);
    if (!(await selectionOf(tx, season, now)).open) {
      throw goalError("selection_closed");
    }
    const ctx = await goalContext(tx, season, await seasonGoalRules(tx));
    if (!ctx.inSeason(clubId)) {
      throw goalError("club_not_in_season");
    }
    if (!ctx.progress(clubId, body.kind)) {
      throw goalError("goal_unavailable");
    }
    const [row] = await tx
      .insert(seasonGoals)
      .values({ season, clubId, userId: user.id, kind: body.kind, pickedAt: now })
      .onConflictDoUpdate({
        target: [seasonGoals.season, seasonGoals.clubId],
        set: {
          userId: user.id,
          kind: body.kind,
          pickedAt: now,
          status: "active",
          progress: null,
          reward: null,
          settledAt: null,
        },
      })
      .returning();
    const goal = present(row!, ctx, {
      cancelled: false,
      ownerOf: () => user.id,
      name: user.displayName,
    });
    if (!goal) throw goalError("goal_unavailable");
    return goal;
  });
}

/** Menajerin tutan hedefleri (menajer sayfasındaki rozetler), yeniden eskiye. */
export async function achievedSeasonGoals(db: Db, userId: string): Promise<ManagerSeasonGoal[]> {
  return db
    .select({ season: seasonGoals.season, kind: seasonGoals.kind, clubId: seasonGoals.clubId })
    .from(seasonGoals)
    .where(and(eq(seasonGoals.userId, userId), eq(seasonGoals.status, "achieved")))
    .orderBy(desc(seasonGoals.season));
}

/**
 * Sezon kapanırken hedeflerin değerlendirilmesi (`seasonEndInTx`; oyuncular yaş almadan önce
 * çağrılmalı: Gençlik hedefi sezondaki yaşlara bakar). Yalnızca `active` hedefler işlenir, bu
 * yüzden yeniden çalışması zararsızdır; jeton hareketinin `dedupeKey`'i de tekildir.
 * - İptal edilen sezonda hedefler düşer (`void`): ödül ve haber yok.
 * - Kulübü artık hedefi seçen menajer yönetmiyorsa hedef düşer.
 * - Tutan hedefin menajerine `seasonGoal.reward` jeton; tutan ve tutmayan hedefler tek haberde.
 *
 * @returns Değerlendirilen hedefler: "Kulüp (Menajer): Hedef tuttu / tutmadı".
 */
export async function settleSeasonGoals(tx: Db, season: number, now: Date): Promise<string[]> {
  const rows = await tx
    .select()
    .from(seasonGoals)
    .where(and(eq(seasonGoals.season, season), eq(seasonGoals.status, "active")))
    .orderBy(asc(seasonGoals.pickedAt), asc(seasonGoals.id));
  if (rows.length === 0) return [];
  const [seasonRow] = await tx
    .select({ cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  const rules = await seasonGoalRules(tx);
  const ctx = await goalContext(tx, season, rules);
  const ownerOf = await ownersOf(tx);
  const names = await namesOf(tx, [...new Set(rows.map((r) => r.userId))]);
  const clubNames = new Map(
    (await tx.select({ id: clubs.id, name: clubs.name }).from(clubs)).map((c) => [c.id, c.name]),
  );
  const startBalance = await getSetting(tx, "betting.startBalance");

  const lines: string[] = [];
  const clubIds: string[] = [];
  for (const row of rows) {
    const progress = ctx.progress(row.clubId, row.kind);
    const kept = !seasonRow?.cancelledAt && ownerOf(row.clubId) === row.userId && progress !== null;
    const status: SeasonGoalStatus = kept ? goalResult(progress) : "void";
    const reward = status === "achieved" ? rules.reward : null;
    const settled = await tx
      .update(seasonGoals)
      .set({ status, progress, reward, settledAt: now })
      .where(and(eq(seasonGoals.id, row.id), eq(seasonGoals.status, "active")))
      .returning({ id: seasonGoals.id });
    if (settled.length === 0 || status === "void") continue;
    if (reward !== null && reward > 0) {
      await ensureStart(tx, row.userId, startBalance, now);
      await tx
        .insert(walletTransactions)
        .values({
          userId: row.userId,
          kind: "seasonGoal",
          amount: reward,
          refId: row.id,
          dedupeKey: `seasonGoal:${row.id}`,
          at: now,
        })
        .onConflictDoNothing();
    }
    lines.push(
      `${clubNames.get(row.clubId) ?? "?"} (${names.get(row.userId) ?? "?"}): ${
        SEASON_GOAL_LABELS[row.kind]
      } hedefi ${status === "achieved" ? "tuttu" : "tutmadı"}`,
    );
    clubIds.push(row.clubId);
  }
  if (lines.length > 0) {
    await tx.insert(news).values({
      kind: "headline",
      title: `${season}. sezonun hedefleri: kim tutturdu?`,
      body: lines.join("\n"),
      author: SYSTEM_NEWS_AUTHOR,
      source: "system",
      clubIds: [...new Set(clubIds)],
      createdAt: now,
    });
  }
  return lines;
}
