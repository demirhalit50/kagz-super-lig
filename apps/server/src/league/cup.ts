import {
  CUP_ROUND_LABELS,
  cupBracket,
  cupSchedule,
  type Cup,
  type CupRules,
  type CupTie,
  type Score,
} from "@kagz/shared";
import { createHash } from "node:crypto";
import cronParser from "cron-parser";
import { and, asc, eq, max } from "drizzle-orm";
import type { EngineConfig } from "@kagz/engine";
import type { Db } from "../db/client";
import { cupRounds, cupTies, fixtures, matches, seasons } from "../db/schema";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { drawOrder } from "../domain/fixture-draw";
import { notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { generalPositions, generalStandings } from "./divisions";
import { addTransaction } from "./finance";

/**
 * Lig kupası (GAME_DESIGN › Lig kupası). Ligle paralel, tek maçlık eleme:
 * - Sezon başında bütün turların günü yazılır (`cupSchedule`: ligin k. haftasından sonraki
 *   Perşembe 21:00) ve 1. turun kurası çekilir. Takım sayısı tekse ligde en altta olan bay geçer.
 * - Bir turun bütün maçları bitince sonraki turun kurası çekilir. 1. turdan sonra eksik kalan yer
 *   en iyi kaybedenlerle ("şanslı kaybeden") doldurulur (`cupBracket`).
 * - Kura tohumu açık verilerden türetilir (`cupDrawSeed`): sezonun kura tohumu ve önceki turun
 *   (oynanınca açıklanan) maç tohumları. Ligde daha altta olan iç sahada oynar; final tarafsız.
 * - Maç berabere biterse uzatma, yine eşitse penaltı atışları; ligde en az `cup.underdogGap` sıra
 *   aşağıdaki takım kupa ateşi alır (maç kilitlenirken güncel sıraya göre, `cupUnderdog`). Tur
 *   geçene, finalistlere ödül.
 * Kupa maçları `fixtures`'ta `competition = 'cup'` ile durur; lig hesaplarına girmez.
 */

export const CUP_DRAW_VERSION = "kagz-cup-draw:v1";
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export async function cupRules(db: Db): Promise<CupRules> {
  return {
    underdogGap: await getSetting(db, "cup.underdogGap"),
    underdogBonus: await getSetting(db, "cup.underdogBonus"),
    extraTimeMinutes: await getSetting(db, "cup.extraTimeMinutes"),
    prizes: {
      roundWin: await getSetting(db, "cup.prize.roundWin"),
      runnerUp: await getSetting(db, "cup.prize.runnerUp"),
      winner: await getSetting(db, "cup.prize.winner"),
    },
  };
}

/**
 * Bir turun kura tohumu: sezonun kura tohumu ve önceki turun maç tohumları (sıralı). Önceki turun
 * tohumları maçlar oynanınca açıklanır; isteyen herkes kurayı yeniden hesaplar.
 */
export function cupDrawSeed(
  season: number,
  position: number,
  seasonDrawSeed: string,
  previousRoundSeeds: readonly string[],
): string {
  return sha256(
    [
      CUP_DRAW_VERSION,
      String(season),
      String(position),
      seasonDrawSeed,
      [...previousRoundSeeds].sort().join(","),
    ].join("|"),
  );
}

/**
 * Ligdeki sıra (1 = lider), o ana kadar oynanmış lig maçlarından; eşitlikte sezonun kura sırası.
 * İki ligde genel sıra: önce Süper Lig, sonra 1. Lig (GAME_DESIGN › Lig yapısı › Ortak olanlar).
 */
export async function leaguePositions(db: Db, season: number): Promise<Map<string, number>> {
  return generalPositions(db, season);
}

/**
 * Kupa ateşi alan takım (GAME_DESIGN › Lig kupası): güncel genel sırada rakibinden en az `gap` sıra
 * aşağıda olan. İki takımdan biri ligde henüz maç oynamadıysa sıra kuradan ibarettir: kimse almaz.
 */
export function cupUnderdog(
  standings: ReadonlyMap<string, { position: number; played: number }>,
  homeClubId: string,
  awayClubId: string,
  gap: number,
): string | null {
  const home = standings.get(homeClubId);
  const away = standings.get(awayClubId);
  if (!home || !away || home.played === 0 || away.played === 0) return null;
  if (Math.abs(home.position - away.position) < gap) return null;
  return home.position > away.position ? homeClubId : awayClubId;
}

/** `after` anından sonraki ilk kupa maç saati (`cup.matchCron`, lig saat diliminde). */
export async function nextCupSlot(db: Db, after: Date): Promise<Date> {
  const iterator = cronParser.parseExpression(await getSetting(db, "cup.matchCron"), {
    currentDate: after,
    tz: await getSetting(db, "league.timezone"),
  });
  return iterator.next().toDate();
}

/**
 * Sezon başında (sezon başlatma transaction'ı içinde): turların takvimi ve 1. turun kurası.
 * `leagueDates`: lig haftalarının maç günleri. Kupa kapalıysa ya da kulüp yetmiyorsa null.
 */
export async function scheduleCup(
  tx: Db,
  season: number,
  clubIds: readonly string[],
  leagueDates: readonly Date[],
  now: Date,
): Promise<{ rounds: number; ties: number } | null> {
  if (!(await getSetting(tx, "cup.enabled")) || clubIds.length < 2 || clubIds.length > 64) {
    return null;
  }
  const bracket = cupBracket(clubIds.length);
  const after = cupSchedule(leagueDates.length, bracket.rounds.length);
  const rows = [];
  for (const [i, key] of bracket.rounds.entries()) {
    const afterLeagueRound = Math.min(after[i]!, leagueDates.length);
    rows.push({
      season,
      position: i,
      key,
      afterLeagueRound,
      scheduledAt: await nextCupSlot(tx, leagueDates[afterLeagueRound - 1]!),
    });
  }
  await tx.insert(cupRounds).values(rows);

  // 1. tur: herkes oynar; tekse ligde en altta olan bay geçer.
  const positions = await leaguePositions(tx, season);
  const byes =
    bracket.byes > 0
      ? [...clubIds]
          .sort((a, b) => (positions.get(b) ?? 0) - (positions.get(a) ?? 0))
          .slice(0, bracket.byes)
      : [];
  if (byes.length > 0) {
    await tx
      .update(cupRounds)
      .set({ byeClubIds: byes })
      .where(and(eq(cupRounds.season, season), eq(cupRounds.position, 0)));
  }
  const ties = await drawRound(
    tx,
    season,
    0,
    clubIds.filter((id) => !byes.includes(id)),
    now,
  );
  return { rounds: rows.length, ties };
}

/**
 * Bir turun kurası: katılanlar tohuma göre dizilir, ardışık ikililer eşleşir. Ligde daha altta
 * olan iç sahada; son tur (final) tarafsız sahada. Turun günü geçtiyse (önceki tur gecikti) maç
 * kilit süresi tanınarak bir sonraki kupa gününe alınır.
 */
async function drawRound(
  tx: Db,
  season: number,
  position: number,
  participants: readonly string[],
  now: Date,
): Promise<number> {
  const [round] = await tx
    .select()
    .from(cupRounds)
    .where(and(eq(cupRounds.season, season), eq(cupRounds.position, position)));
  if (!round) throw new Error(`Kupa turu yok: ${season}/${position}`);
  const [last] = await tx
    .select({ position: max(cupRounds.position) })
    .from(cupRounds)
    .where(eq(cupRounds.season, season));
  const final = position === last?.position;
  const [seasonRow] = await tx.select().from(seasons).where(eq(seasons.season, season));
  const previousSeeds =
    position === 0
      ? []
      : (
          await tx
            .select({ seed: fixtures.seed })
            .from(cupTies)
            .innerJoin(fixtures, eq(fixtures.id, cupTies.fixtureId))
            .where(and(eq(cupTies.season, season), eq(cupTies.position, position - 1)))
        ).map((r) => r.seed);
  const seed = cupDrawSeed(season, position, seasonRow?.drawSeed ?? "", previousSeeds);
  const order = drawOrder(participants, seed);
  const positions = await leaguePositions(tx, season);
  const rank = (id: string) => positions.get(id) ?? 0;

  const lockMinutes = await getSetting(tx, "league.tacticLockMinutes");
  const earliest = new Date(now.getTime() + (lockMinutes + 60) * 60_000);
  const scheduledAt =
    round.scheduledAt.getTime() >= earliest.getTime()
      ? round.scheduledAt
      : await nextCupSlot(tx, earliest);

  let ties = 0;
  for (let i = 0; i + 1 < order.length; i += 2) {
    const a = order[i]!;
    const b = order[i + 1]!;
    // Ligde daha altta olan (sıra numarası büyük) iç sahada.
    const [home, away] = rank(a) >= rank(b) ? [a, b] : [b, a];
    const matchSeed = generateMatchSeed();
    const [fixture] = await tx
      .insert(fixtures)
      .values({
        season,
        round: position + 1,
        competition: "cup",
        homeClubId: home,
        awayClubId: away,
        scheduledAt,
        seed: matchSeed,
        seedHash: hashSeed(matchSeed),
      })
      .returning({ id: fixtures.id });
    await tx.insert(cupTies).values({
      season,
      position,
      fixtureId: fixture!.id,
      neutral: final,
      // Kupa ateşi kurada değil, maç kilitlenirken belli olur (`cupMatchSetup`).
      underdogClubId: null,
    });
    ties++;
  }
  await tx
    .update(cupRounds)
    .set({ drawSeed: seed, drawnAt: now, scheduledAt })
    .where(and(eq(cupRounds.season, season), eq(cupRounds.position, position)));
  return ties;
}

/**
 * Kilitte: kupa maçının motor ayarları (uzatma, penaltı, tarafsız saha) ve kupa ateşi. Kupa ateşi
 * o anki lig sırasına göre belirlenir ve eşleşmeye yazılır (kura anındaki sıra değil: 1. turun
 * kurası sezon başında, herkes 0 puandayken çekilir).
 */
export async function cupMatchSetup(
  tx: Db,
  fixture: { id: string; season: number; homeClubId: string; awayClubId: string },
): Promise<{
  config: Partial<EngineConfig>;
  underdogClubId: string | null;
  underdogBonus: number;
  /** Final mi (tarafsız saha yalnızca finaldedir): büyük maç (GAME_DESIGN › Kişilik maçta). */
  final: boolean;
}> {
  const [tie] = await tx.select().from(cupTies).where(eq(cupTies.fixtureId, fixture.id));
  const rules = await cupRules(tx);
  const underdogClubId =
    tie && rules.underdogBonus > 0
      ? cupUnderdog(
          await generalStandings(tx, fixture.season),
          fixture.homeClubId,
          fixture.awayClubId,
          rules.underdogGap,
        )
      : null;
  if (tie && tie.underdogClubId !== underdogClubId) {
    await tx.update(cupTies).set({ underdogClubId }).where(eq(cupTies.id, tie.id));
  }
  return {
    final: tie?.neutral === true,
    config: {
      extraTimeSeconds: rules.extraTimeMinutes * 60,
      penaltyShootout: true,
      ...(tie?.neutral ? { homeAdvantage: 0 } : {}),
    },
    underdogClubId,
    underdogBonus: rules.underdogBonus,
  };
}

const winnerOf = (
  home: string,
  away: string,
  score: Score,
  penalties: Score | null,
): string | null => {
  if (score.home !== score.away) return score.home > score.away ? home : away;
  if (penalties && penalties.home !== penalties.away) {
    return penalties.home > penalties.away ? home : away;
  }
  return null;
};

/**
 * Kupa maçı kesinleşince (maçla aynı transaction'da): kazanan ve ödül yazılır; turun bütün maçları
 * bittiyse sonraki turun kurası çekilir.
 */
export async function recordCupResult(
  tx: Db,
  fixture: { id: string; season: number; homeClubId: string; awayClubId: string },
  at: Date,
): Promise<void> {
  const [tie] = await tx.select().from(cupTies).where(eq(cupTies.fixtureId, fixture.id));
  const [match] = await tx.select().from(matches).where(eq(matches.fixtureId, fixture.id));
  if (!tie || !match) return;
  const penalties =
    match.penaltiesHome === null || match.penaltiesAway === null
      ? null
      : { home: match.penaltiesHome, away: match.penaltiesAway };
  const winner =
    winnerOf(
      fixture.homeClubId,
      fixture.awayClubId,
      { home: match.homeScore, away: match.awayScore },
      penalties,
    ) ?? fixture.homeClubId; // Penaltı atışı eşit bitemez; olmazsa ev sahibi (kayıt bozuk).
  const loser = winner === fixture.homeClubId ? fixture.awayClubId : fixture.homeClubId;
  await tx.update(cupTies).set({ winnerClubId: winner }).where(eq(cupTies.id, tie.id));

  const rounds = await tx
    .select()
    .from(cupRounds)
    .where(eq(cupRounds.season, tie.season))
    .orderBy(asc(cupRounds.position));
  const round = rounds[tie.position]!;
  const final = tie.position === rounds.length - 1;
  const { prizes } = await cupRules(tx);
  const base = { season: tie.season, reference: fixture.id, at, kind: "performance" as const };
  if (final) {
    if (prizes.winner > 0) {
      await addTransaction(tx, {
        ...base,
        clubId: winner,
        amount: prizes.winner,
        description: "Kupa şampiyonluğu ödülü",
      });
    }
    if (prizes.runnerUp > 0) {
      await addTransaction(tx, {
        ...base,
        clubId: loser,
        amount: prizes.runnerUp,
        description: "Kupa finali ödülü",
      });
    }
    return;
  }
  if (prizes.roundWin > 0) {
    await addTransaction(tx, {
      ...base,
      clubId: winner,
      amount: prizes.roundWin,
      description: `Kupa: ${CUP_ROUND_LABELS[round.key]} geçildi`,
    });
  }

  // Tur bitti mi?
  const roundTies = await tx
    .select()
    .from(cupTies)
    .where(and(eq(cupTies.season, tie.season), eq(cupTies.position, tie.position)));
  if (roundTies.some((t) => t.winnerClubId === null)) return;
  const winners = roundTies.map((t) => t.winnerClubId!);
  let participants = winners;
  if (tie.position === 0) {
    const bracket = cupBracket(roundTies.length * 2 + round.byeClubIds.length);
    const lucky = await luckyLosers(tx, tie.season, bracket.luckyLosers);
    await tx
      .update(cupRounds)
      .set({ luckyLoserClubIds: lucky })
      .where(and(eq(cupRounds.season, tie.season), eq(cupRounds.position, 0)));
    participants = [...winners, ...round.byeClubIds, ...lucky];
  }
  await drawRound(tx, tie.season, tie.position + 1, participants, at);
}

/**
 * 1. turun en iyi kaybedenleri: önce penaltılarla elenenler, sonra en az farkla kaybedenler, sonra
 * en çok gol atanlar, sonra ligde daha altta olanlar.
 */
async function luckyLosers(tx: Db, season: number, count: number): Promise<string[]> {
  if (count <= 0) return [];
  const rows = await tx
    .select({
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
      winner: cupTies.winnerClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      penaltiesHome: matches.penaltiesHome,
    })
    .from(cupTies)
    .innerJoin(fixtures, eq(fixtures.id, cupTies.fixtureId))
    .innerJoin(matches, eq(matches.fixtureId, cupTies.fixtureId))
    .where(and(eq(cupTies.season, season), eq(cupTies.position, 0)));
  const positions = await leaguePositions(tx, season);
  const losers = rows.map((r) => {
    const homeLost = r.winner === r.away;
    return {
      clubId: homeLost ? r.home : r.away,
      penalties: r.penaltiesHome !== null,
      margin: Math.abs(r.homeScore - r.awayScore),
      goals: homeLost ? r.homeScore : r.awayScore,
      position: positions.get(homeLost ? r.home : r.away) ?? 0,
    };
  });
  return losers
    .sort(
      (a, b) =>
        Number(b.penalties) - Number(a.penalties) ||
        a.margin - b.margin ||
        b.goals - a.goals ||
        b.position - a.position,
    )
    .slice(0, count)
    .map((l) => l.clubId);
}

/** Kupanın durumu (shared `Cup`). Kupası olmayan sezon 404. */
export async function cupState(db: Db, season?: number): Promise<Cup> {
  const target =
    season ??
    (await db.select({ season: max(cupRounds.season) }).from(cupRounds))[0]?.season ??
    null;
  if (target === null) throw notFound("Kupa");
  const rounds = await db
    .select()
    .from(cupRounds)
    .where(eq(cupRounds.season, target))
    .orderBy(asc(cupRounds.position));
  if (rounds.length === 0) throw notFound("Kupa");
  const rows = await db
    .select({ tie: cupTies, fixture: fixtures, match: matches })
    .from(cupTies)
    .innerJoin(fixtures, eq(fixtures.id, cupTies.fixtureId))
    .leftJoin(matches, eq(matches.fixtureId, cupTies.fixtureId))
    .where(eq(cupTies.season, target))
    .orderBy(asc(cupTies.position), asc(cupTies.createdAt), asc(cupTies.id));
  // Kupa ateşi: kilitlenen maçta uygulanan (kayıtlı) takım; kilitlenmemiş maçta o anki lig
  // sırasına göre alacak olan (maç kilitlenene kadar sıra değişirse o da değişir).
  const rules = await cupRules(db);
  const standings =
    rules.underdogBonus > 0 && rows.some((r) => r.fixture.status === "scheduled")
      ? await generalStandings(db, target)
      : null;
  const toTie = (r: (typeof rows)[number]): CupTie => {
    const played = r.fixture.status === "played" && r.match !== null;
    const m = r.match;
    const penalties =
      played && m!.penaltiesHome !== null && m!.penaltiesAway !== null
        ? { home: m!.penaltiesHome, away: m!.penaltiesAway }
        : null;
    return {
      id: r.tie.id,
      round: rounds[r.tie.position]!.key,
      fixtureId: r.fixture.id,
      homeClubId: r.fixture.homeClubId,
      awayClubId: r.fixture.awayClubId,
      neutral: r.tie.neutral,
      scheduledAt: r.fixture.scheduledAt.toISOString(),
      status: r.fixture.status,
      // Canlı maçın sonucu yayın bitene kadar görünmez.
      score: played ? { home: m!.homeScore, away: m!.awayScore } : null,
      decidedBy: played ? (penalties ? "penalties" : m!.extraTime ? "extraTime" : "regular") : null,
      penalties,
      winnerClubId: played ? r.tie.winnerClubId : null,
      underdogClubId:
        r.fixture.status === "scheduled"
          ? standings &&
            cupUnderdog(standings, r.fixture.homeClubId, r.fixture.awayClubId, rules.underdogGap)
          : r.tie.underdogClubId,
    };
  };
  const finalRound = rounds.at(-1)!;
  const finalTie = rows.find((r) => r.tie.position === finalRound.position);
  return {
    season: target,
    rounds: rounds.map((round) => ({
      round: round.key,
      afterLeagueRound: round.afterLeagueRound,
      scheduledAt: round.scheduledAt.toISOString(),
      drawn: round.drawnAt !== null,
      ties: rows.filter((r) => r.tie.position === round.position).map(toTie),
      luckyLoserClubIds: round.luckyLoserClubIds,
      byeClubIds: round.byeClubIds,
    })),
    championClubId:
      finalTie && finalTie.fixture.status === "played" ? finalTie.tie.winnerClubId : null,
    rules,
  };
}

/** Kupa maçı mı ve sonraki tur çekildi mi (yeniden oynatma için). */
export async function cupTieOf(db: Db, fixtureId: string) {
  const [tie] = await db.select().from(cupTies).where(eq(cupTies.fixtureId, fixtureId));
  return tie ?? null;
}
