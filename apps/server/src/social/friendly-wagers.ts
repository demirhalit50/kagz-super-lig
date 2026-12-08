import type { FriendlyErrorCode, FriendlyRules, FriendlyWager } from "@kagz/shared";
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, friendlies, matches, news } from "../db/schema";
import { friendlyWagers, walletTransactions } from "../db/schema-social";
import { HttpError } from "../http/errors";
import { SYSTEM_NEWS_AUTHOR } from "../league/big-moments";
import { getSetting } from "../settings/service";
import { balanceOf, ensureStart } from "./betting";
import { localDate, mondayOf } from "./goal-of-week";

/**
 * Bahisli dostluk maçı (GAME_DESIGN › Bahisli dostluk maçı; shared `friendly.ts`). Dostluk maçının
 * kendisi `league/friendlies.ts`'te; burada yalnızca jeton: teklifte gönderenin, kabulde karşı
 * tarafın jetonu cüzdandan düşer; maç kesinleşince kazanan ikisini alır, aksi hâlde herkes kendi
 * jetonunu geri alır. Sonuçlandırma maç günü işinde (`settleFriendlyWagers`) yapılır; reddetme ve
 * geri çekmede iade hemen yapılır.
 *
 * Seçilen ayrıntılar (GAME_DESIGN'da yok): jeton menajerindir (teklifte ve kabulde kulübü yöneten
 * kullanıcı), sonradan kulüp el değiştirse de ödeme ve iade ona gider. Hafta, maçın lig saat
 * dilimindeki Pazartesi–Pazar haftasıdır. Sınıra kabul edilmiş ve iptal edilmemiş bahisli maçlar
 * sayılır (bekleyen teklif sayılmaz; sınır kabulde yeniden denetlenir).
 */

type WagerRow = typeof friendlyWagers.$inferSelect;
type Tx = Db;

const wagerError = (code: FriendlyErrorCode, message: string) => new HttpError(409, code, message);

export async function wagerRules(db: Db): Promise<NonNullable<FriendlyRules["wager"]>> {
  return {
    min: await getSetting(db, "friendly.wagerMin"),
    max: await getSetting(db, "friendly.wagerMax"),
    perWeek: await getSetting(db, "friendly.wagersPerWeek"),
  };
}

async function ownerOf(tx: Tx, clubId: string): Promise<string> {
  const [row] = await tx
    .select({ owner: clubs.ownerUserId })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!row?.owner) throw wagerError("invalid_opponent", "Bu kulüple dostluk maçı yapılamaz");
  return row.owner;
}

async function lockUsers(tx: Tx, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) {
    await tx.execute(sql`select 1 from users where id = ${id} for update`);
  }
}

/** Haftada oynanan (kabul edilmiş, iptal edilmemiş) bahisli maçlar. */
const countedInWeek = (week: string, exceptId?: string) =>
  and(
    eq(friendlyWagers.week, week),
    isNotNull(friendlyWagers.receiverUserId),
    or(isNull(friendlyWagers.outcome), inArray(friendlyWagers.outcome, ["win", "draw"])),
    exceptId ? ne(friendlyWagers.friendlyId, exceptId) : undefined,
  );

async function assertLimits(
  tx: Tx,
  input: { week: string; users: [string, string]; perWeek: number; exceptId?: string },
) {
  const { week, users, perWeek, exceptId } = input;
  if (perWeek <= 0) throw wagerError("wager_limit", "Bahisli dostluk maçı şu an kapalı");
  for (const userId of users) {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(friendlyWagers)
      .where(
        and(
          countedInWeek(week, exceptId),
          or(eq(friendlyWagers.proposerUserId, userId), eq(friendlyWagers.receiverUserId, userId)),
        ),
      );
    if ((row?.n ?? 0) >= perWeek) {
      throw wagerError(
        "wager_limit",
        `Bir menajer haftada en çok ${perWeek} bahisli dostluk maçı oynar`,
      );
    }
  }
  const [a, b] = users;
  const [pair] = await tx
    .select({ id: friendlyWagers.friendlyId })
    .from(friendlyWagers)
    .where(
      and(
        countedInWeek(week, exceptId),
        or(
          and(eq(friendlyWagers.proposerUserId, a), eq(friendlyWagers.receiverUserId, b)),
          and(eq(friendlyWagers.proposerUserId, b), eq(friendlyWagers.receiverUserId, a)),
        ),
      ),
    )
    .limit(1);
  if (pair) {
    throw wagerError("wager_pair_limit", "Bu iki menajer bu hafta zaten bahisli oynuyor");
  }
}

async function debit(tx: Tx, userId: string, amount: number, key: string, ref: string, now: Date) {
  await ensureStart(tx, userId, await getSetting(tx, "betting.startBalance"), now);
  if ((await balanceOf(tx, userId)) < amount) {
    throw wagerError("insufficient_balance", "Jetonun yetmiyor");
  }
  await tx.insert(walletTransactions).values({
    userId,
    kind: "friendlyWager",
    amount: -amount,
    refId: ref,
    dedupeKey: key,
    at: now,
  });
}

/** Teklif gönderilirken (aynı işlemde): tutar ve sınırlar denetlenir, gönderenin jetonu düşer. */
export async function placeFriendlyWager(
  tx: Tx,
  input: {
    friendlyId: string;
    amount: number;
    proposerClubId: string;
    receiverClubId: string;
    scheduledAt: Date;
    now: Date;
  },
): Promise<void> {
  const rules = await wagerRules(tx);
  if (input.amount < rules.min || input.amount > rules.max) {
    throw wagerError("invalid_wager", `Bahis ${rules.min}–${rules.max} jeton arasında olur`);
  }
  const proposer = await ownerOf(tx, input.proposerClubId);
  const receiver = await ownerOf(tx, input.receiverClubId);
  const week = mondayOf(localDate(input.scheduledAt, await getSetting(tx, "league.timezone")));
  await lockUsers(tx, [proposer, receiver]);
  await assertLimits(tx, { week, users: [proposer, receiver], perWeek: rules.perWeek });
  await debit(
    tx,
    proposer,
    input.amount,
    `friendlyWager:${input.friendlyId}:p`,
    input.friendlyId,
    input.now,
  );
  await tx.insert(friendlyWagers).values({
    friendlyId: input.friendlyId,
    amount: input.amount,
    week,
    proposerUserId: proposer,
  });
}

/** Teklif kabul edilirken (aynı işlemde): sınırlar yeniden denetlenir, karşı tarafın jetonu düşer. */
export async function acceptFriendlyWager(
  tx: Tx,
  input: { friendlyId: string; receiverClubId: string; now: Date },
): Promise<void> {
  const [row] = await tx
    .select()
    .from(friendlyWagers)
    .where(eq(friendlyWagers.friendlyId, input.friendlyId));
  if (!row || row.settledAt) return;
  const receiver = await ownerOf(tx, input.receiverClubId);
  await lockUsers(tx, [row.proposerUserId, receiver]);
  const rules = await wagerRules(tx);
  await assertLimits(tx, {
    week: row.week,
    users: [row.proposerUserId, receiver],
    perWeek: rules.perWeek,
    exceptId: row.friendlyId,
  });
  await debit(
    tx,
    receiver,
    row.amount,
    `friendlyWager:${row.friendlyId}:r`,
    row.friendlyId,
    input.now,
  );
  await tx
    .update(friendlyWagers)
    .set({ receiverUserId: receiver })
    .where(eq(friendlyWagers.friendlyId, row.friendlyId));
}

async function refund(tx: Tx, row: WagerRow, now: Date) {
  const users = [
    ["p", row.proposerUserId],
    ...(row.receiverUserId ? [["r", row.receiverUserId]] : []),
  ] as const;
  for (const [side, userId] of users) {
    await tx
      .insert(walletTransactions)
      .values({
        userId,
        kind: "friendlyWagerRefund",
        amount: row.amount,
        refId: row.friendlyId,
        dedupeKey: `friendlyWagerRefund:${row.friendlyId}:${side}`,
        at: now,
      })
      .onConflictDoNothing();
  }
}

/** Kilitler ve hâlâ açıksa satırı döner. */
async function lockOpen(tx: Tx, friendlyId: string): Promise<WagerRow | null> {
  await tx.execute(sql`select 1 from friendly_wagers where friendly_id = ${friendlyId} for update`);
  const [row] = await tx
    .select()
    .from(friendlyWagers)
    .where(and(eq(friendlyWagers.friendlyId, friendlyId), isNull(friendlyWagers.settledAt)));
  return row ?? null;
}

/** Teklif reddedildi, geri çekildi ya da süresi doldu: gönderen jetonunu geri alır. */
export async function declineFriendlyWager(tx: Tx, friendlyId: string, now: Date): Promise<void> {
  const row = await lockOpen(tx, friendlyId);
  if (!row) return;
  await refund(tx, row, now);
  await tx
    .update(friendlyWagers)
    .set({ outcome: "declined", settledAt: now })
    .where(eq(friendlyWagers.friendlyId, friendlyId));
}

/** Okuma: tekliflerin bahisleri (bahissiz teklif listede yoktur). */
export async function friendlyWagersOf(
  db: Db,
  friendlyIds: readonly string[],
): Promise<Map<string, FriendlyWager>> {
  if (friendlyIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(friendlyWagers)
    .where(inArray(friendlyWagers.friendlyId, [...friendlyIds]));
  return new Map(
    rows.map((r) => [
      r.friendlyId,
      {
        amount: r.amount,
        status: r.settledAt === null ? "held" : r.outcome === "win" ? "won" : "refunded",
        winnerClubId: r.outcome === "win" ? r.winnerClubId : null,
      },
    ]),
  );
}

const fmt = (n: number) => n.toLocaleString("tr-TR");

/**
 * Maç günü işi: açık bahisleri sonuçlandırır. Süresi dolan teklif iade; iptal edilen, ertelenen,
 * silinen ya da hükmen biten maç iade; kesinleşen maçta kazanan iki tarafın jetonunu alır,
 * beraberlikte iade. Sonuçlanan maç haber akışına düşer.
 */
export async function settleFriendlyWagers(db: Db, now: Date): Promise<number> {
  const open = await db
    .select({ id: friendlyWagers.friendlyId })
    .from(friendlyWagers)
    .where(isNull(friendlyWagers.settledAt));
  let settled = 0;
  for (const { id } of open) {
    const done = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const row = await lockOpen(tx, id);
      if (!row) return false;
      const [f] = await tx.select().from(friendlies).where(eq(friendlies.id, id));
      if (!f) return false;
      if (f.status === "pending") {
        if (f.expiresAt.getTime() > now.getTime()) return false;
        await declineFriendlyWager(tx, id, now);
        return true;
      }
      if (f.status !== "accepted") {
        await refund(tx, row, now);
        await tx
          .update(friendlyWagers)
          .set({ outcome: f.status === "cancelled" ? "void" : "declined", settledAt: now })
          .where(eq(friendlyWagers.friendlyId, id));
        return true;
      }
      const [fx] = f.fixtureId
        ? await tx
            .select({
              status: fixtures.status,
              forfeit: fixtures.forfeit,
              home: fixtures.homeClubId,
              away: fixtures.awayClubId,
              homeScore: matches.homeScore,
              awayScore: matches.awayScore,
            })
            .from(fixtures)
            .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
            .where(eq(fixtures.id, f.fixtureId))
        : [];
      if (fx && ["scheduled", "locked", "live"].includes(fx.status)) return false;
      const played = fx?.status === "played" && !fx.forfeit && fx.homeScore !== null;
      if (!fx || !played) {
        await refund(tx, row, now);
        await tx
          .update(friendlyWagers)
          .set({ outcome: "void", settledAt: now })
          .where(eq(friendlyWagers.friendlyId, id));
        return true;
      }
      const home = fx.homeScore ?? 0;
      const away = fx.awayScore ?? 0;
      const winnerClubId = home > away ? fx.home : away > home ? fx.away : null;
      if (winnerClubId === null) {
        await refund(tx, row, now);
      } else {
        // Ev sahibi teklif edendir (dostluk maçı kuralı).
        const winnerUser =
          winnerClubId === f.proposerClubId ? row.proposerUserId : row.receiverUserId;
        if (winnerUser) {
          await tx
            .insert(walletTransactions)
            .values({
              userId: winnerUser,
              kind: "friendlyWagerWin",
              amount: row.amount * 2,
              refId: id,
              dedupeKey: `friendlyWagerWin:${id}`,
              at: now,
            })
            .onConflictDoNothing();
        }
      }
      await tx
        .update(friendlyWagers)
        .set({ outcome: winnerClubId ? "win" : "draw", winnerClubId, settledAt: now })
        .where(eq(friendlyWagers.friendlyId, id));
      const names = new Map(
        (
          await tx
            .select({ id: clubs.id, name: clubs.name })
            .from(clubs)
            .where(inArray(clubs.id, [fx.home, fx.away]))
        ).map((c) => [c.id, c.name]),
      );
      const homeName = names.get(fx.home) ?? "Ev sahibi";
      const awayName = names.get(fx.away) ?? "Deplasman";
      const pot = fmt(row.amount * 2);
      await tx.insert(news).values({
        kind: "headline",
        title: `Bahisli dostluk: ${homeName} ${home}-${away} ${awayName}`,
        body: winnerClubId
          ? `${names.get(winnerClubId) ?? "Kazanan"} ortadaki ${pot} jetonu aldı (iki taraf ` +
            `${fmt(row.amount)}'er jeton koymuştu).`
          : `Maç berabere bitti; iki menajer de koyduğu ${fmt(row.amount)} jetonu geri aldı.`,
        author: SYSTEM_NEWS_AUTHOR,
        source: "system",
        clubIds: [fx.home, fx.away],
        fixtureId: f.fixtureId,
        createdAt: now,
      });
      return true;
    });
    if (done) settled++;
  }
  return settled;
}
