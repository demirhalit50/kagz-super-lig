import { DEFAULT_GENERATOR_CONFIG, Rng } from "@kagz/engine";
import {
  AWARD_KINDS,
  AWARD_LABELS,
  BOOSTED_AWARDS,
  type AwardKind,
  type AwardRules,
  type MatchRatings,
  type SeasonAwards,
  type User,
} from "@kagz/shared";
import { and, asc, eq, inArray, isNotNull, isNull, lte, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  awardCandidates,
  awardSeasons,
  awardVotes,
  bids,
  cupRounds,
  cupTies,
  fixtures,
  matches,
  news,
  players,
} from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { secretSeed } from "../domain/secret-seed";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { SYSTEM_NEWS_AUTHOR } from "./big-moments";
import { leagueOnly, realSeason } from "./competition";
import { leaguePositions } from "./cup";
import { seasonCancelled, unfinished } from "./fixture-status";

/**
 * Sezon sonu ödülleri (GAME_DESIGN › Sezon sonu ödülleri): Kürdon'dor, Puskás, yılın genç oyuncusu,
 * Yılın Çöpü. Ligin son maçı bitince adaylar istatistikten seçilir ve oylama açılır; son maçtan
 * `awards.votingDays` gün sonra kazananlar birlikte açıklanır. Kürdon'dor, Puskás ve genç oyuncu
 * kazananının potansiyeli ve gelişim katsayısı bağımsız, tohumlu zarlarla gizlice artabilir; sonuç
 * kayda geçer ama istemciye dönmez.
 */

export async function awardRules(db: Db): Promise<AwardRules> {
  return {
    votingDays: await getSetting(db, "awards.votingDays"),
    candidates: await getSetting(db, "awards.candidates"),
    minMatchShare: await getSetting(db, "awards.minMatchShare"),
    youngMaxAge: await getSetting(db, "awards.youngMaxAge"),
    potentialChance: await getSetting(db, "awards.potentialChance"),
    potentialBoost: await getSetting(db, "awards.potentialBoost"),
    growthChance: await getSetting(db, "awards.growthChance"),
    growthBoost: await getSetting(db, "awards.growthBoost"),
  };
}

interface PlayerStats {
  matches: number;
  ratingSum: number;
}

/**
 * Sezonun lig maçlarından oyuncu başına maç ve puan toplamı; kulüp başına oynanan maç. Hükmen maç
 * oynanmadığı için sayılmaz.
 */
async function seasonStats(db: Db, season: number) {
  const rows = await db
    .select({
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
      ratings: matches.ratings,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, season),
        leagueOnly(),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
      ),
    );
  const byPlayer = new Map<string, PlayerStats>();
  const clubMatches = new Map<string, number>();
  for (const r of rows) {
    for (const club of [r.home, r.away]) clubMatches.set(club, (clubMatches.get(club) ?? 0) + 1);
    const ratings = r.ratings as MatchRatings | null;
    for (const p of [...(ratings?.home ?? []), ...(ratings?.away ?? [])]) {
      const s = byPlayer.get(p.playerId) ?? { matches: 0, ratingSum: 0 };
      s.matches++;
      s.ratingSum += p.rating;
      byPlayer.set(p.playerId, s);
    }
  }
  return { byPlayer, clubMatches };
}

const round1 = (v: number) => Math.round(v * 10) / 10;

interface Draft {
  playerId: string;
  transferFee?: number;
  goal?: {
    fixtureId: string;
    week: number;
    t: number;
    minute: number;
    added?: number;
    difficulty: number;
  };
}

/** Oylama açılırken adaylar (istatistik sırasıyla). */
async function pickCandidates(db: Db, season: number): Promise<Map<AwardKind, Draft[]>> {
  const rules = await awardRules(db);
  const flop = await getSetting(db, "awards.flop");
  const { byPlayer, clubMatches } = await seasonStats(db, season);
  const ids = [...byPlayer.keys()];
  const info = new Map(
    (ids.length
      ? await db
          .select({ id: players.id, clubId: players.clubId, age: players.age })
          .from(players)
          .where(inArray(players.id, ids))
      : []
    ).map((p) => [p.id, p]),
  );
  const average = (id: string) => {
    const s = byPlayer.get(id)!;
    return s.ratingSum / s.matches;
  };
  const eligible = ids.filter((id) => {
    const p = info.get(id);
    if (!p?.clubId) return false;
    const played = clubMatches.get(p.clubId) ?? 0;
    return played > 0 && byPlayer.get(id)!.matches >= rules.minMatchShare * played;
  });
  const best = (list: string[]) =>
    [...list]
      .sort(
        (a, b) =>
          average(b) - average(a) ||
          byPlayer.get(b)!.matches - byPlayer.get(a)!.matches ||
          (a < b ? -1 : 1),
      )
      .slice(0, rules.candidates)
      .map((playerId) => ({ playerId }));

  // Puskás: sezonun haftanın golü kazananları (en zor golden başlayarak).
  const weeks = await db
    .select()
    .from(goalOfWeekResults)
    .where(and(eq(goalOfWeekResults.season, season), isNotNull(goalOfWeekResults.winnerId)))
    .orderBy(asc(goalOfWeekResults.week));
  const goals = weeks
    .map((w) => {
      const c = w.candidates.find((x) => x.id === w.winnerId);
      return c
        ? {
            playerId: c.playerId,
            goal: {
              fixtureId: c.fixtureId,
              week: w.week,
              t: c.t,
              minute: c.minute,
              // Eklenen sürede atılan gol "90+2'" diye görünür.
              ...(c.added ? { added: c.added } : {}),
              difficulty: c.difficulty,
            },
          }
        : null;
    })
    .filter((g): g is NonNullable<typeof g> => g !== null)
    .sort((a, b) => b.goal.difficulty - a.goal.difficulty || a.goal.week - b.goal.week);
  const puskas: Draft[] = [];
  for (const g of goals) {
    // Bir oyuncu bir kez aday olur (en zor golüyle).
    if (puskas.some((p) => p.playerId === g.playerId)) continue;
    if (puskas.length >= rules.candidates) break;
    puskas.push(g);
  }

  // Yılın Çöpü: o sezon açık artırmada alınanlar; puan = bedel × (referans − ortalama).
  const bought = await db
    .select({
      playerId: auctionLots.playerId,
      fee: sql<number>`max(${bids.amount})::float8`,
    })
    .from(auctionLots)
    .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
    .innerJoin(bids, eq(bids.lotId, auctionLots.id))
    .where(and(eq(auctions.season, season), eq(auctionLots.status, "sold")))
    .groupBy(auctionLots.playerId);
  const flopScore = (playerId: string, fee: number) => {
    const s = byPlayer.get(playerId);
    const avg = s && s.matches >= flop.minMatches ? s.ratingSum / s.matches : flop.assumedRating;
    return fee * (flop.reference - avg);
  };
  const flops = bought
    .map((b) => ({ playerId: b.playerId, transferFee: Math.round(b.fee) }))
    .sort(
      (a, b) =>
        flopScore(b.playerId, b.transferFee) - flopScore(a.playerId, a.transferFee) ||
        (a.playerId < b.playerId ? -1 : 1),
    )
    .slice(0, rules.candidates);

  return new Map<AwardKind, Draft[]>([
    ["kurdondor", best(eligible)],
    ["puskas", puskas],
    ["youngPlayer", best(eligible.filter((id) => (info.get(id)?.age ?? 99) <= rules.youngMaxAge))],
    ["flop", flops],
  ]);
}

/** Ligin son maçı bitince: adaylar ve oylama. Açılan sezonu döner (yoksa null). */
async function openAwards(db: Db, season: number, now: Date): Promise<boolean> {
  const [last] = await db
    .select({
      at: max(fixtures.scheduledAt),
      open: sql<number>`count(*) filter (where ${unfinished()})::int`,
    })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), leagueOnly()));
  if (!last?.at || last.open > 0) return false;
  // İptal edilen ligde ödül töreni olmaz (GAME_DESIGN › Ligi iptal et).
  if (await seasonCancelled(db, season)) return false;
  const days = await getSetting(db, "awards.votingDays");
  const drafts = await pickCandidates(db, season);
  const { byPlayer } = await seasonStats(db, season);
  const ids = [...new Set([...drafts.values()].flat().map((d) => d.playerId))];
  const info = new Map(
    (ids.length
      ? await db
          .select({
            id: players.id,
            clubId: players.clubId,
            age: players.age,
            firstName: players.firstName,
            lastName: players.lastName,
          })
          .from(players)
          .where(inArray(players.id, ids))
      : []
    ).map((p) => [p.id, p]),
  );
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const inserted = await tx
      .insert(awardSeasons)
      .values({
        season,
        opensAt: now,
        closesAt: new Date(last.at!.getTime() + days * 86_400_000),
      })
      .onConflictDoNothing()
      .returning({ season: awardSeasons.season });
    if (inserted.length === 0) return false;
    for (const [kind, list] of drafts) {
      const values = list.flatMap((d, position) => {
        const p = info.get(d.playerId);
        // Kulübü olmayan (serbest) oyuncu aday olmaz.
        if (!p?.clubId) return [];
        const s = byPlayer.get(d.playerId);
        return [
          {
            season,
            kind,
            position,
            playerId: d.playerId,
            clubId: p.clubId,
            playerName: `${p.firstName} ${p.lastName}`,
            age: p.age,
            matches: s?.matches ?? 0,
            averageRating: s ? round1(s.ratingSum / s.matches) : null,
            transferFee: d.transferFee ?? null,
            goal: d.goal ?? null,
          },
        ];
      });
      if (values.length > 0) await tx.insert(awardCandidates).values(values);
    }
    return true;
  });
}

/**
 * Oylama kapanınca: her ödülde en çok oy alan kazanır (eşitlikte istatistik sırası; hiç oy yoksa
 * istatistikte en iyi aday). Gelişim şansı veren ödüllerin kazananına tohumlu zarlarla gizli
 * PO / GK artışı; duyuru haberi.
 */
async function revealAwards(db: Db, season: number, now: Date): Promise<boolean> {
  const rules = await awardRules(db);
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const claimed = await tx
      .update(awardSeasons)
      .set({ revealedAt: now })
      .where(and(eq(awardSeasons.season, season), isNull(awardSeasons.revealedAt)))
      .returning({ season: awardSeasons.season });
    if (claimed.length === 0) return false;
    const candidates = await tx
      .select()
      .from(awardCandidates)
      .where(eq(awardCandidates.season, season))
      .orderBy(asc(awardCandidates.position));
    const votes = await tx
      .select({ candidateId: awardVotes.candidateId, n: sql<number>`count(*)::int` })
      .from(awardVotes)
      .where(eq(awardVotes.season, season))
      .groupBy(awardVotes.candidateId);
    const count = new Map(votes.map((v) => [v.candidateId, v.n]));
    const winners: { kind: AwardKind; name: string; playerId: string; clubId: string | null }[] =
      [];
    for (const kind of AWARD_KINDS) {
      const list = candidates.filter((c) => c.kind === kind);
      if (list.length === 0) continue;
      const winner = [...list].sort(
        (a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || a.position - b.position,
      )[0]!;
      let potentialGain: number | null = null;
      let growthGain: number | null = null;
      if (BOOSTED_AWARDS.includes(kind)) {
        const [p] = await tx.select().from(players).where(eq(players.id, winner.playerId));
        if (p) {
          // Bağımsız iki zar; tohum gizli anahtarla (sonuç tahmin edilemez, yeniden hesaplanabilir).
          const rng = new Rng(secretSeed(`kagz-award:${season}:${kind}:${p.id}`));
          const potential = rng.chance(rules.potentialChance)
            ? Math.min(99, p.potential + rules.potentialBoost)
            : p.potential;
          const growth = rng.chance(rules.growthChance)
            ? Math.min(DEFAULT_GENERATOR_CONFIG.growthRateMax, p.growthRate + rules.growthBoost)
            : p.growthRate;
          potentialGain = potential - p.potential;
          growthGain = Math.round((growth - p.growthRate) * 1000) / 1000;
          await tx
            .update(players)
            .set({ potential, growthRate: growth })
            .where(eq(players.id, p.id));
        }
      }
      await tx
        .update(awardCandidates)
        .set({ winner: true, potentialGain, growthGain })
        .where(eq(awardCandidates.id, winner.id));
      winners.push({
        kind,
        name: winner.playerName,
        playerId: winner.playerId,
        clubId: winner.clubId,
      });
    }
    if (winners.length > 0) {
      await tx.insert(news).values({
        kind: "headline",
        title: `${season}. sezonun ödülleri açıklandı`,
        body: winners.map((w) => `${AWARD_LABELS[w.kind]}: ${w.name}`).join("\n"),
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        clubIds: [...new Set(winners.flatMap((w) => (w.clubId ? [w.clubId] : [])))],
        playerIds: winners.map((w) => w.playerId),
        createdAt: now,
      });
    }
    return true;
  });
}

/**
 * Maç günü işi: ligi biten sezonun oylamasını açar, süresi dolan oylamayı açıklar. Tekrar
 * çalışması zararsızdır. Açılan ve açıklanan sezonları döner.
 */
export async function runDueAwards(
  db: Db,
  now: Date,
): Promise<{ opened: number[]; revealed: number[] }> {
  const out = { opened: [] as number[], revealed: [] as number[] };
  const [current] = await db
    .select({ season: max(fixtures.season) })
    .from(fixtures)
    .where(realSeason());
  if (current?.season != null) {
    const [existing] = await db
      .select()
      .from(awardSeasons)
      .where(eq(awardSeasons.season, current.season));
    if (!existing && (await openAwards(db, current.season, now))) {
      out.opened.push(current.season);
    }
  }
  const due = await db
    .select({ season: awardSeasons.season })
    .from(awardSeasons)
    .where(and(isNull(awardSeasons.revealedAt), lte(awardSeasons.closesAt, now)));
  for (const { season } of due) {
    if (await revealAwards(db, season, now)) out.revealed.push(season);
  }
  return out;
}

/** Sezon ödülleri (shared `SeasonAwards`). Oylar ve kazananlar açıklanana kadar gizli. */
export async function seasonAwards(
  db: Db,
  user: Pick<User, "id"> | null,
  season?: number,
): Promise<SeasonAwards> {
  const target =
    season ??
    (
      await db
        .select({ season: max(fixtures.season) })
        .from(fixtures)
        .where(realSeason())
    )[0]?.season ??
    1;
  const rules = await awardRules(db);
  const [row] = await db.select().from(awardSeasons).where(eq(awardSeasons.season, target));
  const status = !row ? "notStarted" : row.revealedAt ? "revealed" : "voting";
  const revealed = status === "revealed";

  const candidates = row
    ? await db
        .select()
        .from(awardCandidates)
        .where(eq(awardCandidates.season, target))
        .orderBy(asc(awardCandidates.position))
    : [];
  const votes = revealed
    ? new Map(
        (
          await db
            .select({ candidateId: awardVotes.candidateId, n: sql<number>`count(*)::int` })
            .from(awardVotes)
            .where(eq(awardVotes.season, target))
            .groupBy(awardVotes.candidateId)
        ).map((v) => [v.candidateId, v.n]),
      )
    : null;
  const mine = user
    ? new Map(
        (
          await db
            .select({ kind: awardVotes.kind, candidateId: awardVotes.candidateId })
            .from(awardVotes)
            .where(and(eq(awardVotes.season, target), eq(awardVotes.userId, user.id)))
        ).map((v) => [v.kind, v.candidateId]),
      )
    : new Map<AwardKind, string>();

  // Lig şampiyonu (lig bittiyse) ve kupa şampiyonu.
  const [open] = await db
    .select({ n: sql<number>`count(*) filter (where ${unfinished()})::int` })
    .from(fixtures)
    .where(and(eq(fixtures.season, target), leagueOnly()));
  let championClubId: string | null = null;
  if (open && open.n === 0 && row) {
    const positions = await leaguePositions(db, target);
    championClubId = [...positions].find(([, p]) => p === 1)?.[0] ?? null;
  }
  const [finalRound] = await db
    .select({ position: max(cupRounds.position) })
    .from(cupRounds)
    .where(eq(cupRounds.season, target));
  const [cupFinal] =
    finalRound?.position != null
      ? await db
          .select({ winner: cupTies.winnerClubId })
          .from(cupTies)
          .where(and(eq(cupTies.season, target), eq(cupTies.position, finalRound.position)))
      : [];

  return {
    season: target,
    status,
    closesAt: row ? row.closesAt.toISOString() : null,
    awards: row
      ? AWARD_KINDS.map((kind) => {
          // Kulübü sonradan silinen aday listede görünmez.
          const list = candidates.filter((c) => c.kind === kind && c.clubId !== null);
          return {
            kind,
            candidates: list.map((c) => ({
              id: c.id,
              playerId: c.playerId,
              playerName: c.playerName,
              clubId: c.clubId!,
              age: c.age,
              matches: c.matches,
              averageRating: c.averageRating,
              transferFee: c.transferFee,
              goal: c.goal,
              votes: votes ? (votes.get(c.id) ?? 0) : null,
            })),
            myVoteId: mine.get(kind) ?? null,
            winnerId: revealed ? (list.find((c) => c.winner)?.id ?? null) : null,
            totalVotes: votes ? list.reduce((sum, c) => sum + (votes.get(c.id) ?? 0), 0) : null,
          };
        })
      : [],
    championClubId,
    cupWinnerClubId: cupFinal?.winner ?? null,
    rules,
  };
}

/**
 * Oy verir ya da değiştirir. 409 `voting_closed` (oylama başlamadı ya da bitti), 409
 * `own_club_player` (kendi kulübünün oyuncusu), 404 `not_candidate`.
 */
export async function voteAward(
  db: Db,
  user: Pick<User, "id" | "clubId">,
  body: { season: number; kind: AwardKind; candidateId: string },
  now: Date,
): Promise<void> {
  const [row] = await db.select().from(awardSeasons).where(eq(awardSeasons.season, body.season));
  if (!row || row.revealedAt || row.closesAt.getTime() <= now.getTime()) {
    throw new HttpError(409, "voting_closed", "Bu sezonun ödül oylaması açık değil");
  }
  const [candidate] = await db
    .select()
    .from(awardCandidates)
    .where(
      and(
        eq(awardCandidates.id, body.candidateId),
        eq(awardCandidates.season, body.season),
        eq(awardCandidates.kind, body.kind),
      ),
    );
  if (!candidate) throw notFound("Aday");
  if (user.clubId && candidate.clubId === user.clubId) {
    throw new HttpError(409, "own_club_player", "Kendi kulübünün oyuncusuna oy veremezsin");
  }
  await db
    .insert(awardVotes)
    .values({
      season: body.season,
      kind: body.kind,
      userId: user.id,
      candidateId: candidate.id,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [awardVotes.season, awardVotes.kind, awardVotes.userId],
      set: { candidateId: candidate.id, updatedAt: now },
    });
}
