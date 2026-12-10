import type {
  MatchFixingCase,
  MatchFixingCases,
  MatchFixingSuspect,
  MatchInput,
  TeamInstructions,
  User,
} from "@kagz/shared";
import { MATCH_FIXING_SIGNAL_LABELS } from "@kagz/shared";
import { and, desc, eq, gte, inArray, lt, lte, max, ne, or, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import {
  clubs,
  fixtures,
  inboxMessages,
  matchInputs,
  matches,
  players,
  seasonGoals,
  trades,
  users,
} from "../db/schema";
import { coupons, liveBets, matchFixingScores } from "../db/schema-social";
import { divisionTable } from "../league/divisions";
import { getSetting } from "../settings/service";
import {
  betAgainst,
  computeSuspicion,
  type MatchFixingRules,
  type SuspicionContext,
} from "./match-fixing-score";

/**
 * Şike tespiti (GAME_DESIGN › Admin paneli ve güven › Şike tespiti; sözleşme shared
 * `match-fixing.ts`). Lig maçı kesinleşince (`jobs/matchday.ts` › `finalizeFixture`) her menajerli
 * kulübe şüphe puanı verilir; eşiği geçerse bütün adminlere kırmızı bülten gider. Puanlar yalnızca
 * admin uçlarından okunur; işlem kaydındaki `matchFixing.flag` satırlarını yalnızca adminler görür
 * (`routes/audit.ts`).
 */

type FixtureRow = typeof fixtures.$inferSelect;
type Side = "home" | "away";

/** İşlem kaydında yalnızca adminlerin gördüğü eylemler (suçlama karar değildir). */
export const ADMIN_ONLY_AUDIT_ACTIONS = [
  "matchFixing.flag",
  "matchFixing.claim",
  "matchFixing.claimDecision",
] as const;

const DAY_MS = 86_400_000;

/** Menajerin bu maçtan önceki son lig maçlarının (kilitteki) takım talimatları, yeniden eskiye. */
async function recentInstructions(
  tx: Db,
  fixture: FixtureRow,
  clubId: string,
  limit: number,
): Promise<TeamInstructions[]> {
  const rows = await tx
    .select({ home: fixtures.homeClubId, input: matchInputs.input })
    .from(fixtures)
    .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.competition, "league"),
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        lt(fixtures.scheduledAt, fixture.scheduledAt),
        ne(fixtures.id, fixture.id),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt))
    .limit(limit);
  return rows.map((r) => (r.home === clubId ? r.input.home : r.input.away).tactic.instructions);
}

/** Maça oynanan iddialar: menajerin kendi takımına karşı oynayıp oynamadığı, başkalarının toplamı. */
async function betsAgainst(
  tx: Db,
  fixtureId: string,
  side: Side,
  ownerUserId: string,
): Promise<{ own: boolean; others: number }> {
  let own = false;
  let others = 0;
  const couponRows = await tx
    .select({ userId: coupons.userId, stake: coupons.stake, selections: coupons.selections })
    .from(coupons)
    .where(sql`${coupons.selections} @> ${JSON.stringify([{ fixtureId }])}::jsonb`);
  for (const c of couponRows) {
    const against = c.selections.some(
      (s) => s.fixtureId === fixtureId && betAgainst(s.market, s.pick, side),
    );
    if (!against) continue;
    if (c.userId === ownerUserId) own = true;
    else others += c.stake;
  }
  const live = await tx
    .select({
      userId: liveBets.userId,
      stake: liveBets.stake,
      market: liveBets.market,
      pick: liveBets.pick,
    })
    .from(liveBets)
    .where(eq(liveBets.fixtureId, fixtureId));
  for (const b of live) {
    if (!betAgainst(b.market, b.pick, side)) continue;
    if (b.userId === ownerUserId) own = true;
    else others += b.stake;
  }
  return { own, others };
}

/** Rakip, sezonun ikinci yarısında lidere ya da son sıraya `gap` puan ve daha yakın mı. */
async function opponentInRace(
  tx: Db,
  fixture: FixtureRow,
  opponentId: string,
  gap: number,
): Promise<boolean> {
  const [last] = await tx
    .select({ round: max(fixtures.round) })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.season, fixture.season),
        eq(fixtures.competition, "league"),
        fixture.division ? eq(fixtures.division, fixture.division) : undefined,
      ),
    );
  const rounds = last?.round ?? 0;
  if (rounds === 0 || fixture.round <= rounds / 2) return false;
  const table = await divisionTable(
    tx,
    fixture.season,
    fixture.division ?? null,
    fixture.round - 1,
  );
  const row = table.find((r) => r.clubId === opponentId);
  const first = table[0];
  const bottom = table.at(-1);
  if (!row || !first || !bottom) return false;
  return first.points - row.points <= gap || row.points - bottom.points <= gap;
}

/** Son `days` günde iki kulüp arasında değeri dengesiz kabul edilmiş takas ya da kiralama var mı. */
async function unbalancedTrade(
  tx: Db,
  a: string,
  b: string,
  at: Date,
  rules: { days: number; ratio: number },
): Promise<boolean> {
  const rows = await tx
    .select({ pv: trades.proposerValue, rv: trades.receiverValue, money: trades.money })
    .from(trades)
    .where(
      and(
        eq(trades.status, "accepted"),
        gte(trades.respondedAt, new Date(at.getTime() - rules.days * DAY_MS)),
        or(
          and(eq(trades.proposerClubId, a), eq(trades.receiverClubId, b)),
          and(eq(trades.proposerClubId, b), eq(trades.receiverClubId, a)),
        ),
      ),
    );
  return rows.some((r) => {
    const hi = Math.max(r.pv, r.rv);
    const lo = Math.max(1, Math.min(r.pv, r.rv));
    return hi / lo >= rules.ratio;
  });
}

async function suspicionContext(
  tx: Db,
  fixture: FixtureRow,
  side: Side,
  clubId: string,
  ownerUserId: string,
  orders: readonly { side: Side; change?: { instructions?: TeamInstructions } }[],
  rules: MatchFixingRules,
): Promise<SuspicionContext> {
  const opponentId = side === "home" ? fixture.awayClubId : fixture.homeClubId;
  const bets = await betsAgainst(tx, fixture.id, side, ownerUserId);
  const [unavailable] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(players)
    .where(
      and(
        eq(players.clubId, clubId),
        eq(players.squad, "first"),
        or(sql`${players.injuredMatches} > 0`, sql`${players.suspendedMatches} > 0`),
      ),
    );
  const window = rules.exceptions.rotationDays * DAY_MS;
  const [rotation] = await tx
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        inArray(fixtures.competition, ["cup", "tournament"]),
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        gte(fixtures.scheduledAt, new Date(fixture.scheduledAt.getTime() - window)),
        lte(fixtures.scheduledAt, new Date(fixture.scheduledAt.getTime() + window)),
      ),
    )
    .limit(1);
  const [goal] = await tx
    .select({ kind: seasonGoals.kind })
    .from(seasonGoals)
    .where(and(eq(seasonGoals.season, fixture.season), eq(seasonGoals.clubId, clubId)));
  return {
    liveInstructions: orders.flatMap((o) =>
      o.side === side && o.change?.instructions ? [o.change.instructions] : [],
    ),
    recent: await recentInstructions(tx, fixture, clubId, rules.passive.recentMatches),
    ownBetAgainst: bets.own,
    othersAgainstStake: bets.others,
    opponentInRace: await opponentInRace(tx, fixture, opponentId, rules.race.gap),
    unbalancedTrade: await unbalancedTrade(
      tx,
      clubId,
      opponentId,
      fixture.scheduledAt,
      rules.trade,
    ),
    unavailable: unavailable?.n ?? 0,
    rotation: rotation !== undefined,
    youthGoal: goal?.kind === "youth",
  };
}

/**
 * Lig maçı kesinleşince (maçla aynı transaction'da, oyuncuların maç sonrası durumu yazılmadan
 * önce) iki menajerli kulübün şüphe puanını yazar; eşiği geçen kulüp için bütün adminlere kırmızı
 * bülten gider. Yeniden oynatılan maçta puan yenilenir, vakanın durumu ve bülten değişmez.
 */
export async function scoreMatchFixing(
  tx: Db,
  fixture: FixtureRow,
  input: MatchInput,
  at: Date,
): Promise<void> {
  if (fixture.competition !== "league") return;
  const rules = await getSetting(tx, "matchFixing.rules");
  const [match] = await tx
    .select({ orders: matches.liveOrders, home: matches.homeScore, away: matches.awayScore })
    .from(matches)
    .where(eq(matches.fixtureId, fixture.id));
  const rows = await tx
    .select({ id: clubs.id, name: clubs.name, ownerUserId: clubs.ownerUserId, isBot: clubs.isBot })
    .from(clubs)
    .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const side of ["home", "away"] as const) {
    const club = byId.get(side === "home" ? fixture.homeClubId : fixture.awayClubId);
    if (!club || club.isBot || !club.ownerUserId) continue;
    const ctx = await suspicionContext(
      tx,
      fixture,
      side,
      club.id,
      club.ownerUserId,
      (match?.orders ?? []) as Parameters<typeof suspicionContext>[5],
      rules,
    );
    const result = computeSuspicion(input[side], ctx, rules);
    const values = {
      fixtureId: fixture.id,
      clubId: club.id,
      season: fixture.season,
      points: result.points,
      flagged: result.flagged,
      signals: result.signals,
      exceptions: result.exceptions,
      played: result.played,
      best: result.best,
      tactic: result.tactic,
    };
    await tx
      .insert(matchFixingScores)
      .values(values)
      .onConflictDoUpdate({
        target: [matchFixingScores.fixtureId, matchFixingScores.clubId],
        set: { ...values, createdAt: at },
      });
    if (!result.flagged) continue;
    const homeName = byId.get(fixture.homeClubId)?.name ?? "?";
    const awayName = byId.get(fixture.awayClubId)?.name ?? "?";
    const score = match ? ` ${match.home}-${match.away} ` : " – ";
    await sendBulletin(tx, {
      key: `matchFixing:flag:${fixture.id}:${club.id}`,
      title: `Kırmızı bülten: ${club.name} (şüphe puanı ${result.points})`,
      body:
        `${homeName}${score}${awayName}, ${fixture.round}. hafta. ` +
        result.signals
          .map((s) => `${MATCH_FIXING_SIGNAL_LABELS[s.kind]} (${s.points})`)
          .join(", ") +
        ". Admin › Şüpheli maçlar'dan tara.",
      fixtureId: fixture.id,
      at,
    });
    await writeAudit(tx, {
      actor: null,
      action: "matchFixing.flag",
      target: fixture.id,
      after: {
        club: club.name,
        points: result.points,
        signals: result.signals.map((s) => s.kind),
      },
    });
  }
}

/** Kırmızı bülten: bütün adminlerin mesaj kutusuna (telefon bildirimi mesaj kutusundan gider). */
export async function sendBulletin(
  tx: Db,
  b: { key: string; title: string; body: string; fixtureId: string; at: Date },
): Promise<void> {
  const admins = await tx.select({ id: users.id }).from(users).where(eq(users.role, "admin"));
  if (admins.length === 0) return;
  await tx
    .insert(inboxMessages)
    .values(
      admins.map((a) => ({
        userId: a.id,
        topic: "matchFixing" as const,
        key: b.key,
        title: b.title,
        body: b.body,
        path: `/admin/match-fixing/${b.fixtureId}`,
        createdAt: b.at,
      })),
    )
    .onConflictDoNothing({ target: [inboxMessages.userId, inboxMessages.key] });
}

/** Admin kendi kulübünün maçında karar veremez. */
export async function ownClubIds(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.ownerUserId, userId));
  return new Set(rows.map((r) => r.id));
}

/**
 * Şüpheli maçlar listesi: bir kulübünün puanı izleme eşiğini geçen maçlar, en yenisi üstte (en çok
 * 200 maç). Şike iddiası olan maçlar `extraFixtureIds` ile eklenir.
 */
export async function matchFixingCases(
  db: Db,
  user: Pick<User, "id">,
  extra: { fixtureIds: readonly string[]; openClaims: ReadonlyMap<string, number> } = {
    fixtureIds: [],
    openClaims: new Map(),
  },
): Promise<MatchFixingCases> {
  const rules = await getSetting(db, "matchFixing.rules");
  const watched = await db
    .selectDistinct({ fixtureId: matchFixingScores.fixtureId })
    .from(matchFixingScores)
    .where(gte(matchFixingScores.points, rules.watch));
  const ids = [...new Set([...watched.map((w) => w.fixtureId), ...extra.fixtureIds])];
  if (ids.length === 0) return { threshold: rules.threshold, watch: rules.watch, cases: [] };
  const rows = await db
    .select({ fixture: fixtures, home: matches.homeScore, away: matches.awayScore })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(inArray(fixtures.id, ids))
    .orderBy(desc(fixtures.scheduledAt), desc(fixtures.id))
    .limit(200);
  const scores = await db
    .select({ s: matchFixingScores, name: clubs.name })
    .from(matchFixingScores)
    .innerJoin(clubs, eq(clubs.id, matchFixingScores.clubId))
    .where(inArray(matchFixingScores.fixtureId, ids));
  const clubIds = [...new Set(rows.flatMap((r) => [r.fixture.homeClubId, r.fixture.awayClubId]))];
  const names = new Map(
    (
      await db
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(
          inArray(clubs.id, clubIds.length ? clubIds : ["00000000-0000-0000-0000-000000000000"]),
        )
    ).map((c) => [c.id, c.name]),
  );
  const mine = await ownClubIds(db, user.id);
  const cases: MatchFixingCase[] = rows.map(({ fixture: f, home, away }) => ({
    fixtureId: f.id,
    season: f.season,
    round: f.round,
    playedAt: f.scheduledAt.toISOString(),
    homeClubId: f.homeClubId,
    homeName: names.get(f.homeClubId) ?? "?",
    awayClubId: f.awayClubId,
    awayName: names.get(f.awayClubId) ?? "?",
    score: { home: home ?? 0, away: away ?? 0 },
    suspects: scores
      .filter((x) => x.s.fixtureId === f.id && x.s.points >= rules.watch)
      .sort((a, b) => b.s.points - a.s.points)
      .map((x) => toSuspect(x.s, x.name)),
    openClaims: extra.openClaims.get(f.id) ?? 0,
    ownClub: mine.has(f.homeClubId) || mine.has(f.awayClubId),
  }));
  return { threshold: rules.threshold, watch: rules.watch, cases };
}

export function toSuspect(
  s: typeof matchFixingScores.$inferSelect,
  clubName: string,
): MatchFixingSuspect {
  return {
    clubId: s.clubId,
    clubName,
    points: s.points,
    flagged: s.flagged,
    signals: s.signals,
    exceptions: s.exceptions,
    status: s.status,
  };
}
