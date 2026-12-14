import {
  couponPayout,
  type BetCancellationSummary,
  type ClearMatchFixingBody,
  type MatchFixingPenalty,
  type MatchFixingPenaltyBody,
  type MatchFixingPenaltyResult,
  type User,
} from "@kagz/shared";
import { and, asc, count, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, fixtures, news, pointDeductions } from "../db/schema";
import {
  coupons,
  liveBets,
  matchFixingBetCancels,
  matchFixingPenalties,
  matchFixingScores,
  walletTransactions,
} from "../db/schema-social";
import { HttpError, badRequest, notFound } from "../http/errors";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { addTransaction } from "../league/finance";
import { money } from "../mail/notifications";
import { getSetting } from "../settings/service";
import { balanceOf } from "./betting";
import { ownClubIds } from "./match-fixing";

/**
 * Şike cezaları (GAME_DESIGN › Admin paneli ve güven › Şike tespiti › Cezalar). Her ceza tek
 * transaction'dır ve işlem kaydına (herkese açık) yazılır. Admin kendi kulübünün maçında karar
 * veremez (403 `own_club_match`).
 */

type Actor = Pick<User, "id" | "email">;
type FixtureRow = typeof fixtures.$inferSelect;

/** Oynanmış lig maçı ve admin karar verebilir mi; değilse hata. */
export async function decidableFixture(
  tx: Db,
  fixtureId: string,
  actor: Actor,
): Promise<FixtureRow> {
  const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  if (!fixture) throw notFound("Maç");
  if (fixture.competition !== "league" || fixture.status !== "played") {
    throw new HttpError(409, "fixture_not_played", "Yalnızca oynanmış lig maçı için karar verilir");
  }
  const mine = await ownClubIds(tx, actor.id);
  if (mine.has(fixture.homeClubId) || mine.has(fixture.awayClubId)) {
    throw new HttpError(
      403,
      "own_club_match",
      "Kendi kulübünün maçında karar veremezsin; başka bir admin karar verir",
    );
  }
  return fixture;
}

/**
 * Maçın bütün kuponlarını ve canlı bahislerini iptal eder (maç iptali kuralıyla aynı): maçın
 * seçimi void (oran 1) sayılır, kupon kalan seçimleriyle yeniden hesaplanır; canlı bahiste
 * yatırılan iade edilir. Eski ödeme ile yenisinin farkı cüzdana `betCancel` olarak yazılır
 * (eksiye düşebilir). Açık kupon sonuçlanınca bu maçın seçimi void sayılır (`selectionStatuses`).
 */
export async function cancelFixtureBets(
  tx: Db,
  fixtureId: string,
  now: Date,
): Promise<BetCancellationSummary> {
  const inserted = await tx
    .insert(matchFixingBetCancels)
    .values({ fixtureId, at: now })
    .onConflictDoNothing()
    .returning({ id: matchFixingBetCancels.fixtureId });
  if (inserted.length === 0) {
    throw new HttpError(409, "bets_already_cancelled", "Bu maçın kuponları zaten iptal edildi");
  }
  const users = new Set<string>();
  let reclaimed = 0;
  const rows = await tx
    .select()
    .from(coupons)
    .where(sql`${coupons.selections} @> ${JSON.stringify([{ fixtureId }])}::jsonb`);
  for (const c of rows) {
    const selections = c.selections.map((s) =>
      s.fixtureId === fixtureId ? { ...s, status: "void" as const } : s,
    );
    if (c.status === "open") {
      await tx.update(coupons).set({ selections }).where(eq(coupons.id, c.id));
      continue;
    }
    const r = couponPayout(
      c.stake,
      selections.map((s) => ({ ...s, status: s.status ?? "pending" })),
    );
    const payout = r.payout ?? 0;
    const delta = payout - (c.payout ?? 0);
    await tx
      .update(coupons)
      .set({ selections, payout, status: r.status === "open" ? c.status : r.status })
      .where(eq(coupons.id, c.id));
    if (delta !== 0) {
      await tx
        .insert(walletTransactions)
        .values({
          userId: c.userId,
          kind: "betCancel",
          amount: delta,
          refId: c.id,
          dedupeKey: `betCancel:${c.id}`,
          at: now,
        })
        .onConflictDoNothing();
      reclaimed -= delta;
    }
    users.add(c.userId);
  }
  const live = await tx.select().from(liveBets).where(eq(liveBets.fixtureId, fixtureId));
  for (const b of live) {
    const delta = b.stake - (b.status === "open" ? 0 : (b.payout ?? 0));
    await tx
      .update(liveBets)
      .set({ status: "void", payout: b.stake, settledAt: b.settledAt ?? now })
      .where(eq(liveBets.id, b.id));
    if (delta !== 0) {
      await tx
        .insert(walletTransactions)
        .values({
          userId: b.userId,
          kind: "betCancel",
          amount: delta,
          refId: fixtureId,
          dedupeKey: `betCancel:live:${b.id}`,
          at: now,
        })
        .onConflictDoNothing();
      reclaimed -= delta;
    }
    users.add(b.userId);
  }
  let negativeWallets = 0;
  for (const u of users) if ((await balanceOf(tx, u)) < 0) negativeWallets++;
  return { coupons: rows.length, liveBets: live.length, reclaimed, negativeWallets };
}

/** Ağır ve hafif trol dille duyuru; şablon cezalardan kurulur. */
function announcement(
  clubName: string,
  match: string,
  p: { points: number; fine: number; cancelBets: boolean; morale: boolean; closedDoors: number },
  message: string | undefined,
): { title: string; body: string } {
  const lines = [
    `Lig yönetimi ${match} maçını mercek altına aldı ve hüküm verdi: ${clubName} bu maçı bilerek bıraktı.`,
    "Kale direğine bile utanç veren bu performansın bedeli ağır:",
  ];
  if (p.points > 0)
    lines.push(
      `• ${p.points} puan silindi. Tabloya bakarken gözlük takmanıza gerek yok, eksik olan sizin puanınız.`,
    );
  if (p.fine > 0)
    lines.push(`• ${money(p.fine)} idari para cezası. Kasadan çıktı, vicdandan çıkması daha zor.`);
  if (p.cancelBets)
    lines.push(
      "• Maçın bütün kuponları iptal. O maçtan kazanılan jetonlar geri alındı; cebinde jeton kalmayan eksiye düştü.",
    );
  if (p.morale)
    lines.push(
      "• Soyunma odasında moral sıfırın altında: oyuncular bir süre başlarını kaldıramayacak.",
    );
  if (p.closedDoors > 0)
    lines.push(
      `• Sonraki ${p.closedDoors === 1 ? "iç saha maçı" : `${p.closedDoors} iç saha maçı`} taraftarsız. Tribünler boş, gişe kapalı; alkışı da yuhayı da duvarlar yapacak.`,
    );
  lines.push("Futbol sahada oynanır, masada değil. Bir dahaki sefere top da sizi affetmez.");
  if (message) lines.push(`Lig yönetiminin notu: ${message}`);
  return { title: `ŞİKE: ${clubName} cezayı yedi`, body: lines.join("\n") };
}

export async function penalizeMatchFixing(
  db: Db,
  fixtureId: string,
  body: MatchFixingPenaltyBody,
  actor: Actor,
  now: Date,
): Promise<MatchFixingPenaltyResult> {
  if (
    body.points === 0 &&
    body.fine === 0 &&
    !body.cancelBets &&
    !body.morale &&
    !body.closedDoors &&
    !body.announce
  ) {
    throw new HttpError(400, "no_penalty", "En az bir ceza seç");
  }
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const fixture = await decidableFixture(tx, fixtureId, actor);
    if (body.clubId !== fixture.homeClubId && body.clubId !== fixture.awayClubId) {
      throw badRequest("Kulüp bu maçta oynamadı");
    }
    const names = new Map(
      (
        await tx
          .select({ id: clubs.id, name: clubs.name })
          .from(clubs)
          .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]))
      ).map((c) => [c.id, c.name]),
    );
    const clubName = names.get(body.clubId) ?? "?";
    const match = `${names.get(fixture.homeClubId) ?? "?"} – ${names.get(fixture.awayClubId) ?? "?"}`;
    const morale = body.morale ? await getSetting(tx, "matchFixing.moralePenalty") : null;
    const closedDoors = body.closedDoors
      ? await getSetting(tx, "matchFixing.closedDoorMatches")
      : 0;

    const bets = body.cancelBets ? await cancelFixtureBets(tx, fixture.id, now) : null;
    if (body.points > 0) {
      await tx.insert(pointDeductions).values({
        season: fixture.season,
        clubId: body.clubId,
        points: body.points,
        round: fixture.round,
        reason: `Şike cezası: ${body.reason}`,
        createdAt: now,
      });
    }
    if (body.fine > 0) {
      await addTransaction(tx, {
        clubId: body.clubId,
        amount: -body.fine,
        kind: "fine",
        description: `Şike cezası (${match})`,
        season: fixture.season,
        reference: `matchFixing:${fixture.id}`,
        at: now,
      });
    }
    if (body.announce) {
      const text = announcement(clubName, match, { ...body, closedDoors }, body.message);
      await tx.insert(news).values({
        kind: "matchFixing",
        title: text.title,
        body: text.body,
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        fixtureId: fixture.id,
        clubIds: [body.clubId],
        playerIds: [],
        createdAt: now,
      });
    }
    const [row] = await tx
      .insert(matchFixingPenalties)
      .values({
        fixtureId: fixture.id,
        clubId: body.clubId,
        season: fixture.season,
        points: body.points,
        fine: body.fine,
        cancelBets: body.cancelBets,
        morale: body.morale,
        moraleMatches: morale?.matches ?? 0,
        moraleAmount: morale?.amount ?? 0,
        closedDoorMatches: closedDoors,
        announced: body.announce,
        reason: body.reason,
        actorUserId: actor.id,
        createdAt: now,
      })
      .returning();
    await tx
      .update(matchFixingScores)
      .set({ status: "punished" })
      .where(
        and(eq(matchFixingScores.fixtureId, fixture.id), eq(matchFixingScores.clubId, body.clubId)),
      );
    await writeAudit(tx, {
      actor,
      action: "matchFixing.penalty",
      target: fixture.id,
      after: {
        club: clubName,
        match,
        points: body.points,
        fine: body.fine,
        cancelBets: body.cancelBets,
        morale: body.morale,
        closedDoorMatches: closedDoors,
        announce: body.announce,
        reason: body.reason,
        ...(bets ? { bets } : {}),
      },
    });
    return { penalty: toPenalty(row!, clubName), bets };
  });
}

export function toPenalty(
  r: typeof matchFixingPenalties.$inferSelect,
  clubName: string,
): MatchFixingPenalty {
  return {
    id: r.id,
    clubId: r.clubId,
    clubName,
    points: r.points,
    fine: r.fine,
    cancelBets: r.cancelBets,
    morale: r.morale,
    closedDoorMatches: r.closedDoorMatches,
    announced: r.announced,
    reason: r.reason,
    createdAt: r.createdAt.toISOString(),
  };
}

/** İnceleme sonucu "temiz" duyurusu (Halit isteği, 2026-12-14). */
function clearAnnouncement(
  clubName: string,
  match: string,
  message: string | undefined,
): { title: string; body: string } {
  const lines = [
    `Lig yönetimi ${match} maçını mercek altına aldı ve inceledi: ${clubName} için şike bulunmadı.`,
    "Dosya kapandı. Kötü oynamak suç değil, sadece üzücü.",
  ];
  if (message) lines.push(`Lig yönetiminin notu: ${message}`);
  return { title: `Şike incelemesi: ${clubName} temize çıktı`, body: lines.join("\n") };
}

/** Kulüp için vakayı temiz say (puan satırı varsa durumu `cleared`); istenirse haberde duyurur. */
export async function clearMatchFixing(
  db: Db,
  fixtureId: string,
  body: ClearMatchFixingBody,
  actor: Actor,
  now: Date = new Date(),
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const fixture = await decidableFixture(tx, fixtureId, actor);
    if (body.clubId !== fixture.homeClubId && body.clubId !== fixture.awayClubId) {
      throw badRequest("Kulüp bu maçta oynamadı");
    }
    const updated = await tx
      .update(matchFixingScores)
      .set({ status: "cleared" })
      .where(
        and(eq(matchFixingScores.fixtureId, fixture.id), eq(matchFixingScores.clubId, body.clubId)),
      )
      .returning({ id: matchFixingScores.clubId });
    if (updated.length === 0) throw notFound("Şüphe puanı");
    const names = new Map(
      (
        await tx
          .select({ id: clubs.id, name: clubs.name })
          .from(clubs)
          .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]))
      ).map((c) => [c.id, c.name]),
    );
    const clubName = names.get(body.clubId) ?? null;
    if (body.announce) {
      const match = `${names.get(fixture.homeClubId) ?? "?"} – ${names.get(fixture.awayClubId) ?? "?"}`;
      const text = clearAnnouncement(clubName ?? "?", match, body.message);
      await tx.insert(news).values({
        kind: "matchFixing",
        title: text.title,
        body: text.body,
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        fixtureId: fixture.id,
        clubIds: [body.clubId],
        playerIds: [],
        createdAt: now,
      });
    }
    await writeAudit(tx, {
      actor,
      action: "matchFixing.clear",
      target: fixture.id,
      after: { club: clubName, reason: body.reason, announce: body.announce === true },
    });
  });
}

/**
 * Şike moral cezası (GAME_DESIGN › Şike tespiti › Cezalar): kulübün cezadan sonraki ilk
 * `moraleMatches` lig maçında bütün oyuncuların özelliklerinden `moraleAmount` düşülür. Maç
 * kilitlenirken çağrılır (`jobs/matchday.ts` › `loadTeam`); dönüş eksi ya da 0.
 */
export async function matchFixingMorale(
  db: Db,
  clubId: string,
  fixture: Pick<FixtureRow, "id" | "scheduledAt" | "competition">,
): Promise<number> {
  if (fixture.competition !== "league") return 0;
  const penalties = await db
    .select()
    .from(matchFixingPenalties)
    .where(
      and(
        eq(matchFixingPenalties.clubId, clubId),
        eq(matchFixingPenalties.morale, true),
        lt(matchFixingPenalties.createdAt, fixture.scheduledAt),
      ),
    )
    .orderBy(asc(matchFixingPenalties.createdAt));
  let total = 0;
  for (const p of penalties) {
    const [before] = await db
      .select({ n: count() })
      .from(fixtures)
      .where(
        and(
          eq(fixtures.competition, "league"),
          sql`(${fixtures.homeClubId} = ${clubId} or ${fixtures.awayClubId} = ${clubId})`,
          gt(fixtures.scheduledAt, p.createdAt),
          lt(fixtures.scheduledAt, fixture.scheduledAt),
        ),
      );
    if ((before?.n ?? 0) < p.moraleMatches) total -= p.moraleAmount;
  }
  return total;
}

/**
 * Taraftarsız maç cezası (GAME_DESIGN › Şike tespiti › Cezalar): kulübün cezadan sonraki ilk
 * `closedDoorMatches` iç saha lig maçı seyircisiz oynanır. Bilet geliri (`league/finance.ts`) ve
 * ev sahibi avantajı (`jobs/matchday.ts`) bu fonksiyona bakar.
 */
export async function isClosedDoorFixture(
  db: Db,
  fixture: Pick<FixtureRow, "homeClubId" | "scheduledAt" | "competition">,
): Promise<boolean> {
  if (fixture.competition !== "league") return false;
  const clubId = fixture.homeClubId;
  const penalties = await db
    .select()
    .from(matchFixingPenalties)
    .where(
      and(
        eq(matchFixingPenalties.clubId, clubId),
        gt(matchFixingPenalties.closedDoorMatches, 0),
        lt(matchFixingPenalties.createdAt, fixture.scheduledAt),
      ),
    );
  for (const p of penalties) {
    const [before] = await db
      .select({ n: count() })
      .from(fixtures)
      .where(
        and(
          eq(fixtures.competition, "league"),
          eq(fixtures.homeClubId, clubId),
          gt(fixtures.scheduledAt, p.createdAt),
          lt(fixtures.scheduledAt, fixture.scheduledAt),
        ),
      );
    if ((before?.n ?? 0) < p.closedDoorMatches) return true;
  }
  return false;
}
