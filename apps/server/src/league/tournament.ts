import {
  TOURNAMENT_HISTORY_LIMIT,
  tournamentRounds,
  type Tournament,
  type TournamentCancelReason,
  type TournamentErrorCode,
  type TournamentOverview,
  type TournamentRules,
  type TournamentSummary,
  type TournamentTie,
} from "@kagz/shared";
import type { EngineConfig } from "@kagz/engine";
import cronParser from "cron-parser";
import { and, asc, desc, eq, gte, inArray, isNotNull, max, notInArray, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  clubs,
  fixtures,
  matches,
  news,
  seasons,
  tournamentEntries,
  tournaments,
  tournamentTies,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { drawTournament, pairRound, tournamentDrawSeed } from "../domain/tournament-draw";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { ensureStart } from "../social/betting";
import { SYSTEM_NEWS_AUTHOR } from "./big-moments";
import { official } from "./competition";
import { dayIn } from "./season-redraw";
import { seasonClubIds } from "./service";

/**
 * Salı Turnuvası (GAME_DESIGN › Lig ve sezon yapısı › Salı Turnuvası; sözleşme ve kurallar shared
 * `tournament.ts`). Hafta ortasında isteyenlerin katıldığı, tek akşamda biten eleme turnuvası.
 *
 * - Dakikalık iş (`runDueTournaments`) sezon içinde sıradaki turnuvayı açar (kayıt başlar), kayıt
 *   kapanınca kurayı çeker ve ilk turun maçlarını fikstüre yazar.
 * - Maçlar `fixtures`'ta `competition = 'tournament'` ile durur: maç günü işi onları diğer maçlar
 *   gibi kilitler, oynatır ve yayınlar; dostluk maçındaki gibi maç sonrası hiçbir şey işlenmez
 *   (`isExhibition`), yalnızca turnuva ilerler (`recordTournamentResult`).
 * - Bir turun bütün maçları kesinleşince sonraki turun maçları yazılır; final bitince jeton ödülü
 *   menajerlerin cüzdanına girer ve şampiyon haber akışına düşer.
 */

type TournamentRow = typeof tournaments.$inferSelect;

/** Kurası çekilmiş ama bitmemiş turnuva bu kadar süre yenisinin açılmasını bekletir (takıldıysa). */
const STALLED_AFTER_MS = 24 * 3_600_000;
/** Sıradaki turnuva günü aranırken bakılan en fazla takvim anı. */
const MAX_SLOTS = 12;
/** O gün maç var mı diye bakılan (ertelenmemiş, iptal edilmemiş) maç durumları. */
const ON_CALENDAR = ["scheduled", "locked", "live", "played"] as const;
const PENDING = ["scheduled", "locked", "live"] as const;

const tournamentError = (code: TournamentErrorCode, message: string) =>
  new HttpError(409, code, message);

export async function tournamentRules(db: Db): Promise<TournamentRules> {
  return {
    entryCloseMinutes: await getSetting(db, "tournament.entryCloseMinutes"),
    speed: await getSetting(db, "tournament.speed"),
    roundGapMinutes: await getSetting(db, "tournament.roundGapMinutes"),
    prizeWinner: await getSetting(db, "tournament.prizeWinner"),
    prizeFinalist: await getSetting(db, "tournament.prizeFinalist"),
  };
}

/** Kilitte: turnuva maçının motor ayarları (tarafsız saha; berabere biterse uzatmasız penaltılar). */
export function tournamentMatchConfig(): Partial<EngineConfig> {
  return { penaltyShootout: true, homeAdvantage: 0 };
}

/** Süren sezon (bitmemiş, iptal edilmemiş); yoksa null. */
async function openSeason(db: Db) {
  const [row] = await db.select().from(seasons).orderBy(desc(seasons.season)).limit(1);
  return row && !row.endedAt && !row.cancelledAt ? row : null;
}

/** Sezonun oynanmamış son resmi maçının saati; kalmadıysa null. */
async function lastPendingOfficial(db: Db, season: number): Promise<Date | null> {
  const [row] = await db
    .select({ at: max(fixtures.scheduledAt) })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), official(), inArray(fixtures.status, [...PENDING])));
  return row?.at ?? null;
}

/** `from` anından sonra resmi maçı (lig, kupa, play-off) olan günler (lig saat diliminde). */
async function officialDays(db: Db, timezone: string, from: Date): Promise<Set<string>> {
  const rows = await db
    .select({ at: fixtures.scheduledAt })
    .from(fixtures)
    .where(
      and(
        official(),
        inArray(fixtures.status, [...ON_CALENDAR]),
        gte(fixtures.scheduledAt, new Date(from.getTime() - 36 * 3_600_000)),
      ),
    );
  return new Set(rows.map((r) => dayIn(timezone, r.at)));
}

/**
 * Sıradaki turnuvanın başlama anı: `tournament.cron`'un, kaydı hâlâ açılabilen, sezon içinde kalan
 * ve o gün resmi maç olmayan ilk anı. Sezon dışında (ya da sezonun kalan maçı yoksa) null.
 */
async function nextSlot(db: Db, now: Date): Promise<{ season: number; startsAt: Date } | null> {
  const season = await openSeason(db);
  if (!season) return null;
  const last = await lastPendingOfficial(db, season.season);
  if (!last) return null;
  const timezone = await getSetting(db, "league.timezone");
  const closeMs = (await getSetting(db, "tournament.entryCloseMinutes")) * 60_000;
  const busy = await officialDays(db, timezone, now);
  const slots = cronParser.parseExpression(await getSetting(db, "tournament.cron"), {
    currentDate: now,
    tz: timezone,
  });
  for (let i = 0; i < MAX_SLOTS; i++) {
    const startsAt = slots.next().toDate();
    // Sezonun son maçından sonraki gün turnuva günü değildir.
    if (startsAt.getTime() > last.getTime()) return null;
    if (startsAt.getTime() - closeMs <= now.getTime()) continue;
    const day = dayIn(timezone, startsAt);
    if (day < season.startsOn || busy.has(day)) continue;
    return { season: season.season, startsAt };
  }
  return null;
}

/** Turnuvaya katılabilen kulüp: ligde (çöpte değil), menajerli, bot değil. */
const eligibleClub = () => and(activeClub(), eq(clubs.isBot, false), isNotNull(clubs.ownerUserId));

/** Tek kalana rakip olabilen botlar: o sezon ligde oynayan (çöpte olmayan) bot kulüpler. */
async function leagueBots(tx: Db, season: number): Promise<string[]> {
  const playing = await seasonClubIds(tx, season);
  if (playing.length === 0) return [];
  const rows = await tx
    .select({ id: clubs.id })
    .from(clubs)
    .where(and(activeClub(), eq(clubs.isBot, true), inArray(clubs.id, playing)));
  return rows.map((r) => r.id);
}

const lockTournament = (tx: Db, id: string) =>
  tx.execute(sql`select id from tournaments where id = ${id} for update`);

/** Bir dakikanın başına yuvarlar (yukarı): tur aralarındaki maç saati tam dakikada olsun. */
const nextMinute = (at: number) => new Date(Math.ceil(at / 60_000) * 60_000);

/**
 * Turnuva maçlarının `round`'u sezondaki sıra numarasıdır (fikstürün tekillik kuralı için; dostluk
 * maçlarıyla aynı çözüm). Turun kendisi `tournament_ties.round`'dadır.
 */
async function insertTies(
  tx: Db,
  tournament: Pick<TournamentRow, "id" | "season">,
  round: number,
  pairs: readonly (readonly [string, string])[],
  scheduledAt: Date,
): Promise<void> {
  const [last] = await tx
    .select({ round: max(fixtures.round) })
    .from(fixtures)
    .where(and(eq(fixtures.season, tournament.season), eq(fixtures.competition, "tournament")));
  let next = (last?.round ?? 0) + 1;
  for (const [slot, [home, away]] of pairs.entries()) {
    const seed = generateMatchSeed();
    const [fixture] = await tx
      .insert(fixtures)
      .values({
        season: tournament.season,
        round: next++,
        competition: "tournament",
        homeClubId: home,
        awayClubId: away,
        scheduledAt,
        seed,
        seedHash: hashSeed(seed),
      })
      .returning({ id: fixtures.id });
    await tx
      .insert(tournamentTies)
      .values({ tournamentId: tournament.id, round, slot, fixtureId: fixture!.id });
  }
}

/** Kulüplerin en son oynadığı turnuvanın başlama anı (kurası çekilmiş turnuvalardan). */
async function lastPlayedAt(tx: Db, clubIds: readonly string[]): Promise<Map<string, Date>> {
  if (clubIds.length === 0) return new Map();
  const rows = await tx
    .select({ startsAt: tournaments.startsAt, participants: tournaments.participantClubIds })
    .from(tournaments)
    .where(inArray(tournaments.status, ["drawn", "finished"]));
  const out = new Map<string, Date>();
  for (const row of rows) {
    for (const clubId of row.participants) {
      const previous = out.get(clubId);
      if (!previous || previous.getTime() < row.startsAt.getTime()) out.set(clubId, row.startsAt);
    }
  }
  return out;
}

/**
 * Kayıt kapanınca: turnuva oynanabiliyorsa kura çekilir ve ilk turun maçları yazılır; oynanamıyorsa
 * (sezon bitti, o gün resmi maç var, 3'ten az kulüp) iptal edilir. Kura tohumu açıklanır ve işlem
 * kaydına yazılır.
 */
async function closeEntries(db: Db, id: string, now: Date): Promise<"drawn" | "cancelled" | null> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockTournament(tx, id);
    const [row] = await tx.select().from(tournaments).where(eq(tournaments.id, id));
    if (!row || row.status !== "open" || row.entryClosesAt.getTime() > now.getTime()) return null;

    const cancel = async (reason: TournamentCancelReason, entrants: readonly string[]) => {
      await tx
        .update(tournaments)
        .set({ status: "cancelled", cancelReason: reason })
        .where(eq(tournaments.id, id));
      await writeAudit(tx, {
        actor: null,
        action: "tournament.cancel",
        target: id,
        after: { reason, startsAt: row.startsAt.toISOString(), entrants, seed: row.seed },
      });
      return "cancelled" as const;
    };

    // Katılanlar: kayıt kapanırken hâlâ katılabilen kulüpler (botlaşan, sahipsiz kalan düşer).
    const entered = await tx
      .select({ clubId: tournamentEntries.clubId })
      .from(tournamentEntries)
      .innerJoin(clubs, eq(clubs.id, tournamentEntries.clubId))
      .where(and(eq(tournamentEntries.tournamentId, id), eligibleClub()))
      .orderBy(asc(tournamentEntries.joinedAt), asc(tournamentEntries.clubId));
    const entrantIds = entered.map((e) => e.clubId);
    await tx
      .delete(tournamentEntries)
      .where(
        entrantIds.length > 0
          ? and(
              eq(tournamentEntries.tournamentId, id),
              notInArray(tournamentEntries.clubId, entrantIds),
            )
          : eq(tournamentEntries.tournamentId, id),
      );

    const season = await openSeason(tx);
    if (!season || !(await lastPendingOfficial(tx, season.season))) {
      return cancel("seasonOver", entrantIds);
    }
    const timezone = await getSetting(tx, "league.timezone");
    if ((await officialDays(tx, timezone, row.startsAt)).has(dayIn(timezone, row.startsAt))) {
      return cancel("matchday", entrantIds);
    }
    const played = await lastPlayedAt(tx, entrantIds);
    const draw = drawTournament({
      startsAt: row.startsAt,
      seed: row.seed,
      entrants: entrantIds.map((clubId) => ({ clubId, lastPlayedAt: played.get(clubId) ?? null })),
    });
    if (!draw) return cancel("tooFew", entrantIds);

    const first = pairRound({
      drawSeed: draw.drawSeed,
      participants: draw.order,
      played: [],
      bots: await leagueBots(tx, season.season),
    });
    await insertTies(tx, { id, season: season.season }, 0, first.pairs, row.startsAt);
    await tx
      .update(tournaments)
      .set({
        status: "drawn",
        season: season.season,
        size: draw.size,
        participantClubIds: draw.order,
        drawnAt: now,
      })
      .where(eq(tournaments.id, id));
    await tx
      .update(tournamentEntries)
      .set({ selected: inArray(tournamentEntries.clubId, draw.order) })
      .where(eq(tournamentEntries.tournamentId, id));
    await writeAudit(tx, {
      actor: null,
      action: "tournament.draw",
      target: id,
      after: {
        startsAt: row.startsAt.toISOString(),
        seed: row.seed,
        seedHash: row.seedHash,
        drawSeed: draw.drawSeed,
        entrants: entrantIds,
        size: draw.size,
        order: draw.order,
        left: draw.left,
        ...(first.bot ? { bot: first.bot } : {}),
        ...(first.bye ? { bye: first.bye } : {}),
      },
    });
    return "drawn" as const;
  });
}

export interface TournamentRun {
  /** Bu çalışmada kaydı açılan turnuva. */
  opened: string | null;
  /** Kaydı kapanıp kurası çekilenler. */
  drawn: string[];
  /** Kaydı kapanıp iptal edilenler. */
  cancelled: string[];
}

/**
 * Dakikalık iş (maç günü işinin bir adımı): kaydı dolan turnuvanın kurasını çeker ya da iptal
 * eder; sezon içindeyse ve bekleyen turnuva yoksa sıradakini açar. Kayıt, önceki turnuva bitince
 * (ya da iptal olunca) açılır: aynı anda tek turnuva vardır.
 */
export async function runDueTournaments(db: Db, now: Date): Promise<TournamentRun> {
  const out: TournamentRun = { opened: null, drawn: [], cancelled: [] };
  const active = await db
    .select({
      id: tournaments.id,
      status: tournaments.status,
      entryClosesAt: tournaments.entryClosesAt,
      startsAt: tournaments.startsAt,
    })
    .from(tournaments)
    .where(inArray(tournaments.status, ["open", "drawn"]));
  for (const row of active) {
    if (row.status !== "open" || row.entryClosesAt.getTime() > now.getTime()) continue;
    const result = await closeEntries(db, row.id, now);
    if (result === "drawn") out.drawn.push(row.id);
    else if (result === "cancelled") out.cancelled.push(row.id);
  }
  const waiting = active.some(
    (row) =>
      (row.status === "open" && !out.cancelled.includes(row.id)) ||
      (row.status === "drawn" && row.startsAt.getTime() > now.getTime() - STALLED_AFTER_MS),
  );
  if (waiting || out.drawn.length > 0 || !(await getSetting(db, "tournament.enabled"))) return out;

  const slot = await nextSlot(db, now);
  if (!slot) return out;
  const seed = generateMatchSeed();
  const closeMs = (await getSetting(db, "tournament.entryCloseMinutes")) * 60_000;
  const [created] = await db
    .insert(tournaments)
    .values({
      season: slot.season,
      startsAt: slot.startsAt,
      entryClosesAt: new Date(slot.startsAt.getTime() - closeMs),
      seed,
      seedHash: hashSeed(seed),
      createdAt: now,
    })
    // Aynı anın turnuvası bir kez açılır (başka işçi açtıysa ya da o gün iptal edildiyse yok).
    .onConflictDoNothing()
    .returning({ id: tournaments.id });
  out.opened = created?.id ?? null;
  return out;
}

const winnerOf = (
  fixture: { homeClubId: string; awayClubId: string },
  match: {
    homeScore: number;
    awayScore: number;
    penaltiesHome: number | null;
    penaltiesAway: number | null;
  },
): string => {
  if (match.homeScore !== match.awayScore) {
    return match.homeScore > match.awayScore ? fixture.homeClubId : fixture.awayClubId;
  }
  // Penaltı atışı eşit bitemez; olmazsa ev sahibi (kayıt bozuk).
  return (match.penaltiesAway ?? 0) > (match.penaltiesHome ?? 0)
    ? fixture.awayClubId
    : fixture.homeClubId;
};

/**
 * Turnuva maçı kesinleşince (maçla aynı transaction'da): kazanan yazılır. Turun bütün maçları
 * bittiyse sonraki turun maçları `tournament.roundGapMinutes` sonraya yazılır; final bittiyse
 * turnuva kapanır, jeton ödülleri ve şampiyon haberi yazılır. Hükmen biten maçta da çağrılır.
 */
export async function recordTournamentResult(
  tx: Db,
  fixture: { id: string; homeClubId: string; awayClubId: string },
  at: Date,
): Promise<void> {
  const [tie] = await tx
    .select()
    .from(tournamentTies)
    .where(eq(tournamentTies.fixtureId, fixture.id));
  const [match] = await tx.select().from(matches).where(eq(matches.fixtureId, fixture.id));
  if (!tie || !match) return;
  // Aynı turun iki maçı aynı anda kesinleşirse biri ötekinin sonucunu görsün.
  await lockTournament(tx, tie.tournamentId);
  const [tournament] = await tx
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tie.tournamentId));
  if (!tournament || tournament.status !== "drawn" || tournament.size === null) return;
  const winner = winnerOf(fixture, match);
  await tx
    .update(tournamentTies)
    .set({ winnerClubId: winner })
    .where(eq(tournamentTies.id, tie.id));

  const ties = await tx
    .select({
      round: tournamentTies.round,
      winnerClubId: tournamentTies.winnerClubId,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
    })
    .from(tournamentTies)
    .innerJoin(fixtures, eq(fixtures.id, tournamentTies.fixtureId))
    .where(eq(tournamentTies.tournamentId, tournament.id))
    .orderBy(asc(tournamentTies.round), asc(tournamentTies.slot));
  if (ties.some((t) => t.round === tie.round && t.winnerClubId === null)) return;

  const final = tie.round === tournamentRounds(tournament.size).length - 1;
  if (!final) {
    const entrants = await tx
      .select({ clubId: tournamentEntries.clubId })
      .from(tournamentEntries)
      .where(eq(tournamentEntries.tournamentId, tournament.id));
    const { pairs } = pairRound({
      drawSeed: tournamentDrawSeed(
        tournament.startsAt,
        entrants.map((e) => e.clubId),
        tournament.seed,
      ),
      participants: tournament.participantClubIds,
      played: Array.from({ length: tie.round + 1 }, (_, r) => ties.filter((t) => t.round === r)),
      bots: await leagueBots(tx, tournament.season),
    });
    const gapMs = (await getSetting(tx, "tournament.roundGapMinutes")) * 60_000;
    await insertTies(tx, tournament, tie.round + 1, pairs, nextMinute(at.getTime() + gapMs));
    return;
  }

  const loser = winner === fixture.homeClubId ? fixture.awayClubId : fixture.homeClubId;
  await tx
    .update(tournaments)
    .set({ status: "finished", championClubId: winner, runnerUpClubId: loser, finishedAt: at })
    .where(eq(tournaments.id, tournament.id));

  // Jeton ödülü: finali yöneten menajerlere (kulüp kasasına değil, cüzdana).
  const rules = await tournamentRules(tx);
  const startBalance = await getSetting(tx, "betting.startBalance");
  const managerOf = (clubId: string) =>
    clubId === fixture.homeClubId ? match.homeManagerUserId : match.awayManagerUserId;
  for (const [key, clubId, amount] of [
    ["winner", winner, rules.prizeWinner],
    ["finalist", loser, rules.prizeFinalist],
  ] as const) {
    const userId = managerOf(clubId);
    if (!userId || amount <= 0) continue;
    await ensureStart(tx, userId, startBalance, at);
    await tx
      .insert(walletTransactions)
      .values({
        userId,
        kind: "tournament",
        amount,
        refId: tournament.id,
        dedupeKey: `tournament:${tournament.id}:${key}`,
        at,
      })
      .onConflictDoNothing();
  }

  const names = new Map(
    (
      await tx
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [winner, loser]))
    ).map((c) => [c.id, c.name]),
  );
  const champion = names.get(winner) ?? "Kulüp";
  const runnerUp = names.get(loser) ?? "rakibini";
  const score =
    match.homeScore === match.awayScore
      ? `penaltılarla (${match.homeScore}-${match.awayScore})`
      : winner === fixture.homeClubId
        ? `${match.homeScore}-${match.awayScore}`
        : `${match.awayScore}-${match.homeScore}`;
  await tx.insert(news).values({
    kind: "headline",
    title: `Salı Turnuvası şampiyonu: ${champion}`,
    body:
      `${tournament.participantClubIds.length} kulübün katıldığı Salı Turnuvası'nda kupayı ${champion} kaldırdı: finalde ` +
      `${runnerUp} karşısında ${score} kazandı.`,
    author: SYSTEM_NEWS_AUTHOR,
    source: "system",
    clubIds: [winner, loser],
    fixtureId: fixture.id,
    createdAt: at,
  });
}

// --- Okuma ---

async function toTournament(db: Db, row: TournamentRow): Promise<Tournament> {
  const entries = await db
    .select()
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, row.id))
    .orderBy(asc(tournamentEntries.joinedAt), asc(tournamentEntries.clubId));
  const tieRows = await db
    .select({ tie: tournamentTies, fixture: fixtures, match: matches })
    .from(tournamentTies)
    .innerJoin(fixtures, eq(fixtures.id, tournamentTies.fixtureId))
    .leftJoin(matches, eq(matches.fixtureId, tournamentTies.fixtureId))
    .where(eq(tournamentTies.tournamentId, row.id))
    .orderBy(asc(tournamentTies.round), asc(tournamentTies.slot));
  const rounds = row.size === null ? [] : tournamentRounds(row.size);
  const ties: TournamentTie[] = tieRows.flatMap((r) => {
    const round = rounds[r.tie.round];
    if (!round) return [];
    // Canlı maçın sonucu yayın bitene kadar görünmez.
    const m = r.fixture.status === "played" ? r.match : null;
    return [
      {
        id: r.tie.id,
        round,
        slot: r.tie.slot,
        fixtureId: r.fixture.id,
        homeClubId: r.fixture.homeClubId,
        awayClubId: r.fixture.awayClubId,
        scheduledAt: r.fixture.scheduledAt.toISOString(),
        status: r.fixture.status,
        score: m ? { home: m.homeScore, away: m.awayScore } : null,
        penalties:
          m && m.penaltiesHome !== null && m.penaltiesAway !== null
            ? { home: m.penaltiesHome, away: m.penaltiesAway }
            : null,
        winnerClubId: m ? r.tie.winnerClubId : null,
      },
    ];
  });
  return {
    id: row.id,
    season: row.season,
    status: row.status,
    cancelReason: row.status === "cancelled" ? row.cancelReason : null,
    entryClosesAt: row.entryClosesAt.toISOString(),
    startsAt: row.startsAt.toISOString(),
    entrants: entries.map((e) => ({
      clubId: e.clubId,
      joinedAt: e.joinedAt.toISOString(),
      selected: e.selected,
    })),
    size: row.size,
    participantClubIds: row.participantClubIds,
    ties,
    championClubId: row.championClubId,
    runnerUpClubId: row.runnerUpClubId,
    seedHash: row.seedHash,
    // Reveal: tohum kayıt kapanınca açıklanır.
    seed: row.status === "open" ? null : row.seed,
  };
}

const latest = async (db: Db, status: TournamentRow["status"]) =>
  (
    await db
      .select()
      .from(tournaments)
      .where(eq(tournaments.status, status))
      .orderBy(desc(tournaments.startsAt))
      .limit(1)
  )[0] ?? null;

/** Turnuva sayfası: kaydı açık ya da oynanan turnuva, son biten turnuva ve kurallar. */
export async function tournamentOverview(db: Db): Promise<TournamentOverview> {
  const current = (await latest(db, "open")) ?? (await latest(db, "drawn"));
  const last = await latest(db, "finished");
  const rules = await tournamentRules(db);
  return {
    current: current ? await toTournament(db, current) : null,
    last: last ? await toTournament(db, last) : null,
    rules: { ...rules, speed: current?.speed ?? rules.speed },
  };
}

/** Oynanmış (kurası çekilmiş) turnuvalar, yeniden eskiye. */
export async function tournamentHistory(db: Db): Promise<TournamentSummary[]> {
  const rows = await db
    .select()
    .from(tournaments)
    .where(inArray(tournaments.status, ["drawn", "finished"]))
    .orderBy(desc(tournaments.startsAt))
    .limit(TOURNAMENT_HISTORY_LIMIT);
  return rows.map((row) => ({
    id: row.id,
    season: row.season,
    startsAt: row.startsAt.toISOString(),
    status: row.status,
    size: row.size,
    participantCount: row.participantClubIds.length,
    championClubId: row.championClubId,
    runnerUpClubId: row.runnerUpClubId,
  }));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function tournamentById(db: Db, id: string): Promise<Tournament> {
  if (!UUID.test(id)) throw notFound("Turnuva");
  const [row] = await db.select().from(tournaments).where(eq(tournaments.id, id));
  if (!row) throw notFound("Turnuva");
  return toTournament(db, row);
}

/**
 * Kulüplerin Salı Turnuvası şampiyonlukları (kulüp müzesindeki sayaç için; yeniden eskiye).
 * `clubIds` verilmezse bütün kulüpler.
 */
export async function tournamentTitlesOf(
  db: Db,
  clubIds?: readonly string[],
): Promise<Map<string, { tournamentId: string; season: number; startsAt: Date }[]>> {
  const rows = await db
    .select({
      tournamentId: tournaments.id,
      season: tournaments.season,
      startsAt: tournaments.startsAt,
      clubId: tournaments.championClubId,
    })
    .from(tournaments)
    .where(
      and(
        eq(tournaments.status, "finished"),
        clubIds ? inArray(tournaments.championClubId, [...clubIds]) : undefined,
      ),
    )
    .orderBy(desc(tournaments.startsAt));
  const out = new Map<string, { tournamentId: string; season: number; startsAt: Date }[]>();
  for (const { clubId, ...title } of rows) {
    if (!clubId) continue;
    out.set(clubId, [...(out.get(clubId) ?? []), title]);
  }
  return out;
}

// --- Katılım ---

/** Kaydı açık turnuvayı bu işlem için kilitler; yoksa ya da kayıt kapandıysa 409. */
async function lockOpen(tx: Db, now: Date): Promise<TournamentRow> {
  const held = await tx.execute<{ id: string }>(
    sql`select id from tournaments where status = 'open' order by starts_at limit 1 for update`,
  );
  const id = held[0]?.id;
  const [row] = id ? await tx.select().from(tournaments).where(eq(tournaments.id, id)) : [];
  if (!row || row.status !== "open" || row.entryClosesAt.getTime() <= now.getTime()) {
    throw tournamentError("tournament_closed", "Kaydı açık bir Salı Turnuvası yok");
  }
  return row;
}

/** "Katıl" (shared `joinTournament`): kulüp kaydı açık turnuvaya yazılır; ikinci kez bir şey değişmez. */
export async function joinTournament(
  db: Db,
  input: { clubId: string; now: Date },
): Promise<Tournament> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const row = await lockOpen(tx, input.now);
    const [club] = await tx
      .select({ id: clubs.id })
      .from(clubs)
      .where(and(eq(clubs.id, input.clubId), eligibleClub()));
    if (!club) throw tournamentError("not_eligible", "Bu kulüp Salı Turnuvası'na katılamaz");
    await tx
      .insert(tournamentEntries)
      .values({ tournamentId: row.id, clubId: input.clubId, joinedAt: input.now })
      .onConflictDoNothing();
    return toTournament(tx, row);
  });
}

/** "Vazgeç" (shared `leaveTournament`): kayıt kapanana kadar; kayıtlı değilse bir şey değişmez. */
export async function leaveTournament(
  db: Db,
  input: { clubId: string; now: Date },
): Promise<Tournament> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const row = await lockOpen(tx, input.now);
    await tx
      .delete(tournamentEntries)
      .where(
        and(eq(tournamentEntries.tournamentId, row.id), eq(tournamentEntries.clubId, input.clubId)),
      );
    return toTournament(tx, row);
  });
}
