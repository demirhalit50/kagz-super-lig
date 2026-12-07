import {
  Rng,
  bigMomentChance,
  detectBigMoments,
  lineupStrength,
  rollBigMoment,
  type BigMomentKind,
  type BigMomentMatch,
  type BigMomentRules,
} from "@kagz/engine";
import type { MatchInput, MatchRatings, Score, Side } from "@kagz/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { bigMoments, clubs, fixtures, matches, news, players } from "../db/schema";
import { secretSeed } from "../domain/secret-seed";
import { clinchedChampion, type TitleFixture } from "../domain/title";
import { seasonDeductions } from "./point-deductions";
import { getSetting } from "../settings/service";
import { seasonLotOrder } from "./service";
import { leagueOnly } from "./competition";

type FixtureRow = typeof fixtures.$inferSelect;

/** Sistem haberlerinin yazarı (shared `NewsItem.author`). */
export const SYSTEM_NEWS_AUTHOR = "Lig yönetimi";
const NEWS_TITLE = "Kariyerinde dönüm noktası";
const POTENTIAL_MAX = 100;

/** Büyük an sayıları (`settings` › `bigMoments.*`). */
export async function bigMomentRules(db: Db): Promise<BigMomentRules> {
  return {
    baseChance: await getSetting(db, "bigMoments.baseChance"),
    importance: await getSetting(db, "bigMoments.importance"),
    lateMinute: await getSetting(db, "bigMoments.lateMinute"),
    starRating: await getSetting(db, "bigMoments.starRating"),
    strongerGap: await getSetting(db, "bigMoments.strongerGap"),
    titleSaveMinute: await getSetting(db, "bigMoments.titleSaveMinute"),
    age: await getSetting(db, "bigMoments.age"),
    underdog: await getSetting(db, "bigMoments.underdog"),
    gain: await getSetting(db, "bigMoments.gain"),
    careerMax: await getSetting(db, "bigMoments.careerMax"),
  };
}

/** Kesinleşen maçın büyük anlar için gereken çıktısı (motor sonucu ya da kayıttaki maç). */
export interface FinishedMatch {
  score: Score;
  events: BigMomentMatch["events"];
  ratings: MatchRatings | null;
  playerOfTheMatchId: string | null;
}

export interface TriggeredBigMoment {
  playerId: string;
  name: string;
  kind: BigMomentKind;
}

/**
 * Şampiyonluğu **bu maçla** kesinleşen taraf (yoksa null): maç sayılmadan önce kimse kesin
 * şampiyon değilken, bu maçın sonucuyla iki takımdan biri kesin şampiyon oluyorsa. Şampiyonluk
 * rakibin başka bir maçtaki puan kaybıyla geldiyse o maçta kimseye an yazılmaz.
 */
export async function titleSide(tx: Db, fixture: FixtureRow, score: Score): Promise<Side | null> {
  // Şampiyonluk yalnızca lig maçıyla kesinleşir.
  if (fixture.competition !== "league") return null;
  const rows = await tx
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      round: fixtures.round,
      scheduledAt: fixtures.scheduledAt,
      status: fixtures.status,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
    })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, fixture.season),
        leagueOnly(),
        // İki ligde şampiyonluk maçın kendi liginde (1. Lig'de "şampiyonluk" da sayılır).
        fixture.division === null ? undefined : eq(fixtures.division, fixture.division),
      ),
    );
  const others: TitleFixture[] = rows
    .filter((r) => r.id !== fixture.id)
    .map((r) => ({
      homeClubId: r.homeClubId,
      awayClubId: r.awayClubId,
      round: r.round,
      scheduledAt: r.scheduledAt.toISOString(),
      status: r.status,
      // Yayındaki maçın skoru kayıtlıdır ama henüz sayılmaz.
      score:
        r.status === "played" && r.homeScore !== null && r.awayScore !== null
          ? { home: r.homeScore, away: r.awayScore }
          : null,
    }));
  const self = {
    homeClubId: fixture.homeClubId,
    awayClubId: fixture.awayClubId,
    round: fixture.round,
    scheduledAt: fixture.scheduledAt.toISOString(),
  };
  const clubIds = await seasonLotOrder(tx, fixture.season, [
    ...new Set(rows.flatMap((r) => [r.homeClubId, r.awayClubId])),
  ]);
  const deductions = await seasonDeductions(tx, fixture.season);
  const before = clinchedChampion(
    clubIds,
    [...others, { ...self, status: "locked", score: null }],
    deductions,
  );
  if (before !== null) return null;
  const champion = clinchedChampion(
    clubIds,
    [...others, { ...self, status: "played", score }],
    deductions,
  );
  if (champion === fixture.homeClubId) return "home";
  return champion === fixture.awayClubId ? "away" : null;
}

/** Haber metni. Artışın miktarı ve gizli değerler YAZILMAZ (GAME_DESIGN › Büyük anlar). */
function momentBody(
  kind: BigMomentKind,
  who: string,
  club: string,
  opponent: string,
  minute: number | null,
): string {
  const story: Record<BigMomentKind, string> = {
    titleGoal: `${who}, ${opponent} karşısında attığı golle ${club} takımına şampiyonluğu getirdi.`,
    titleSave: `${club} kalecisi ${who}, ${opponent} maçının ${minute}. dakikasındaki kurtarışıyla takımına şampiyonluğu getirdi.`,
    lateWinner: `${who}, ${opponent} karşısında ${minute}. dakikada attığı golle ${club} takımına galibiyeti getirdi.`,
    giantKilling: `${who}, kendilerinden güçlü ${opponent} karşısında ${club} takımına galibiyeti getiren golü attı.`,
    hatTrick: `${who}, ${opponent} karşısında hat-trick yaptı.`,
    starPerformance: `${who}, ${opponent} karşısında maçın oyuncusu seçildi.`,
  };
  return `${story[kind]} Bu maç genç oyuncunun kariyerinde bir dönüm noktası oldu.`;
}

/**
 * Kesinleşen maçın büyük anları (GAME_DESIGN › Büyük anlar). Adaylar motorun saf fonksiyonuyla
 * maçın olaylarından çıkarılır; her aday için zar, maçın tohumundan ve oyuncudan türeyen
 * üreticiyle atılır (maç oynanana kadar tohum gizli olduğundan önceden bilinemez, sonradan
 * yeniden hesaplanabilir). Tutarsa oyuncunun gizli potansiyeli +2 … +5 artar, kullanım sayısı
 * bir artar (kariyerde en fazla `careerMax`) ve haber akışına "Kariyerinde dönüm noktası" düşer.
 * Artışın miktarı yalnızca `big_moments` tablosunda (sunucuda) kalır.
 *
 * Maç yeniden oynatılırsa (admin) önceki maçta yaşanan an geçerli kalır (kartlar ve sakatlıklar
 * gibi).
 */
export async function recordBigMoments(
  tx: Db,
  fixture: FixtureRow,
  input: MatchInput,
  match: FinishedMatch,
  at: Date,
): Promise<TriggeredBigMoment[]> {
  const rules = await bigMomentRules(tx);
  const strength = { home: lineupStrength(input.home), away: lineupStrength(input.away) };
  const moments = detectBigMoments(
    {
      score: match.score,
      events: match.events,
      ratings: match.ratings ?? { home: [], away: [] },
      playerOfTheMatchId: match.playerOfTheMatchId,
      strength,
      title: await titleSide(tx, fixture, match.score),
    },
    rules,
  );
  if (moments.length === 0) return [];

  const rows = await tx
    .select({
      id: players.id,
      firstName: players.firstName,
      lastName: players.lastName,
      age: players.age,
      potential: players.potential,
      used: players.bigMomentsUsed,
      retiredSeason: players.retiredSeason,
    })
    .from(players)
    .where(
      inArray(
        players.id,
        moments.map((m) => m.playerId),
      ),
    );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const clubRows = await tx
    .select({ id: clubs.id, name: clubs.name })
    .from(clubs)
    .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]));
  const clubName = new Map(clubRows.map((c) => [c.id, c.name]));
  const clubOf = { home: fixture.homeClubId, away: fixture.awayClubId };

  const triggered: TriggeredBigMoment[] = [];
  for (const m of moments) {
    const p = byId.get(m.playerId);
    if (!p || p.retiredSeason !== null) continue;
    if (p.used >= rules.careerMax || p.potential >= POTENTIAL_MAX) continue;
    const rival: Side = m.side === "home" ? "away" : "home";
    const chance = bigMomentChance(
      { importance: m.importance, age: p.age, own: strength[m.side], opponent: strength[rival] },
      rules,
    );
    if (chance <= 0) continue;
    const roll = rollBigMoment(
      new Rng(secretSeed(`kagz-big-moment:${fixture.seed}:${p.id}`)),
      chance,
      rules,
    );
    if (roll === null) continue;

    const potential = Math.min(POTENTIAL_MAX, p.potential + roll);
    const name = `${p.firstName} ${p.lastName}`;
    await tx
      .update(players)
      .set({ potential, bigMomentsUsed: p.used + 1, updatedAt: at })
      .where(eq(players.id, p.id));
    await tx.insert(bigMoments).values({
      playerId: p.id,
      fixtureId: fixture.id,
      season: fixture.season,
      kind: m.kind,
      importance: m.importance,
      chance,
      gain: potential - p.potential,
      potentialBefore: p.potential,
      potentialAfter: potential,
      createdAt: at,
    });
    await tx.insert(news).values({
      kind: "milestone",
      title: `${NEWS_TITLE}: ${name}`,
      body: momentBody(
        m.kind,
        name,
        clubName.get(clubOf[m.side]) ?? "",
        clubName.get(clubOf[rival]) ?? "",
        m.minute,
      ),
      author: SYSTEM_NEWS_AUTHOR,
      source: "system",
      fixtureId: fixture.id,
      clubIds: [clubOf[m.side]],
      playerIds: [p.id],
      createdAt: at,
    });
    triggered.push({ playerId: p.id, name, kind: m.kind });
  }
  return triggered;
}
