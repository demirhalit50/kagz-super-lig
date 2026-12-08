import {
  TROLL_KINDS,
  TROLL_LABELS,
  renderFakeNews,
  trollPrice,
  trollProblem,
  type AdminTrollsSchema,
  type DefenseKind,
  type NewsItem,
  type PlaceTrollBody,
  type PlaceTrollResult,
  type Troll,
  type TrollEffect,
  type TrollRules,
  type TrollShop,
  type User,
} from "@kagz/shared";
import { and, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, inboxMessages, news, players, users } from "../db/schema";
import { clubDefenses, trolls, walletTransactions } from "../db/schema-social";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { balanceOf, ensureStart, type Tx } from "./betting";

/**
 * Kara market: trol (GAME_DESIGN › İddia ve kara market; sözleşme shared `trolls.ts`). Troller
 * yalnızca görünüştür; maça, kadroya ve ekonomiye etkisi yoktur.
 *
 * Gizlilik: trolü yapan (`authorId`) trol sürerken hiçbir yanıtta görünmez; yapan kendisi ya da
 * ayna çevirdiyse hariç. Anonim trolde bittikten sonra da gizli kalır. Yalan haber, haber akışında
 * gerçek gibi durur; açıklanana kadar `fake` alanı hiç gönderilmez (`fakeNewsStamps`).
 */

const HOUR = 3_600_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAKE_NEWS_AUTHOR = "Spiker Rıza";
const FAKE_NEWS_BODY = "Kulis kaynaklarımız bu iddiayı doğruluyor. Gelişmeleri takip ediyoruz.";
/** Yazısı olmayan türlerde saklanan metin (görünüşte kullanılmaz). */
const PLACEHOLDER: Partial<Record<TrollRow["kind"], string>> = {
  emblemScribble: "Karalandı",
  pinkKit: "Pembe",
};

type TrollRow = typeof trolls.$inferSelect;
type Author = { userId: string; displayName: string };

export async function trollRules(db: Db): Promise<TrollRules> {
  const prices = {} as TrollRules["prices"];
  for (const k of TROLL_KINDS) prices[k] = await getSetting(db, `troll.price.${k}`);
  return {
    prices,
    anonMultiplier: await getSetting(db, "troll.anonMultiplier"),
    mirrorPrice: await getSetting(db, "troll.mirrorPrice"),
    mirrorHours: await getSetting(db, "troll.mirrorHours"),
    fakeNewsRevealHours: await getSetting(db, "troll.fakeNewsRevealHours"),
    nicknameMaxLength: await getSetting(db, "troll.nicknameMaxLength"),
    stadiumNameMaxLength: await getSetting(db, "troll.stadiumNameMaxLength"),
    extraMaxLength: await getSetting(db, "troll.extraMaxLength"),
  };
}

const statusOf = (t: TrollRow, now: Date): Troll["status"] =>
  t.removedAt ? "removed" : t.endsAt <= now ? "expired" : "active";

/** Yazar görünür mü: yapan kendisi, ayna çevirdi ya da bitti ve anonim değil. */
const authorVisible = (t: TrollRow, viewerId: string, now: Date) =>
  t.authorId === viewerId || t.reflected || (statusOf(t, now) !== "active" && !t.anonymous);

function toTroll(t: TrollRow, viewerId: string, author: Author | null, now: Date): Troll {
  return {
    id: t.id,
    kind: t.kind,
    targetClubId: t.targetClubId,
    playerId: t.playerId,
    text: t.text,
    createdAt: t.createdAt.toISOString(),
    endsAt: t.endsAt.toISOString(),
    status: statusOf(t, now),
    reflected: t.reflected,
    anonymous: t.anonymous,
    mine: t.authorId === viewerId,
    author: authorVisible(t, viewerId, now) ? author : null,
  };
}

async function authorsOf(db: Db | Tx, rows: TrollRow[]): Promise<Map<string, Author>> {
  const ids = [...new Set(rows.map((r) => r.authorId))];
  if (!ids.length) return new Map();
  const list = await db
    .select({ userId: users.id, displayName: users.displayName })
    .from(users)
    .where(inArray(users.id, ids));
  return new Map(list.map((a) => [a.userId, a]));
}

async function views(db: Db | Tx, rows: TrollRow[], viewerId: string, now: Date) {
  const authors = await authorsOf(db, rows);
  return rows.map((t) => toTroll(t, viewerId, authors.get(t.authorId) ?? null, now));
}

const activeWhere = (now: Date) => and(isNull(trolls.removedAt), gt(trolls.endsAt, now));

const iso = (d: Date | null | undefined, now: Date) => (d && d > now ? d.toISOString() : null);

export async function trollShop(db: Db, user: User, now: Date): Promise<TrollShop> {
  await ensureStart(db, user.id, await getSetting(db, "betting.startBalance"), now);
  const [def] = user.clubId
    ? await db.select().from(clubDefenses).where(eq(clubDefenses.clubId, user.clubId))
    : [];
  const sent = await db
    .select()
    .from(trolls)
    .where(eq(trolls.authorId, user.id))
    .orderBy(desc(trolls.createdAt), desc(trolls.id))
    .limit(50);
  const received = user.clubId
    ? await db
        .select()
        .from(trolls)
        .where(eq(trolls.targetClubId, user.clubId))
        .orderBy(desc(trolls.createdAt), desc(trolls.id))
        .limit(50)
    : [];
  return {
    rules: await trollRules(db),
    balance: Math.max(0, await balanceOf(db, user.id)),
    defenses: { mirrorUntil: iso(def?.mirrorUntil, now) },
    sent: await views(db, sent, user.id, now),
    received: await views(db, received, user.id, now),
  };
}

const clubRequired = (what: string) =>
  new HttpError(403, "club_required", `${what} için kulübün olmalı`);

/** Kulüp satırlarını sırayla kilitler (iki trol aynı anda aynı kulübe yazılmasın, ayna bir kez). */
async function lockClubs(tx: Tx, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) {
    await tx.execute(sql`select 1 from ${clubs} where ${clubs.id} = ${id} for update`);
  }
}

async function lockUser(tx: Tx, userId: string) {
  await tx.execute(sql`select 1 from ${users} where ${users.id} = ${userId} for update`);
}

async function activeOfKind(tx: Tx, clubId: string, kind: TrollRow["kind"], now: Date) {
  const [row] = await tx
    .select()
    .from(trolls)
    .where(and(eq(trolls.targetClubId, clubId), eq(trolls.kind, kind), activeWhere(now)));
  return row;
}

async function playerInClub(tx: Tx, playerId: string, clubId: string) {
  if (!UUID.test(playerId)) return null;
  const [p] = await tx
    .select({ id: players.id, firstName: players.firstName, lastName: players.lastName })
    .from(players)
    .where(and(eq(players.id, playerId), eq(players.clubId, clubId)));
  return p ?? null;
}

/** Ayna dönüşünde oyunculu trol yapanın en yüksek mevcut yetenekli oyuncusuna gider. */
async function bestPlayer(tx: Tx, clubId: string) {
  const [p] = await tx
    .select({ id: players.id, firstName: players.firstName, lastName: players.lastName })
    .from(players)
    .where(eq(players.clubId, clubId))
    .orderBy(desc(players.currentAbility), players.id)
    .limit(1);
  return p ?? null;
}

async function clubNames(tx: Tx, clubId: string) {
  const [row] = await tx
    .select({ name: clubs.name, manager: users.displayName })
    .from(clubs)
    .leftJoin(users, eq(users.id, clubs.ownerUserId))
    .where(eq(clubs.id, clubId));
  return { club: row?.name ?? "", manager: row?.manager ?? "Teknik direktör" };
}

export async function placeTroll(
  db: Db,
  user: User,
  body: PlaceTrollBody,
  now: Date,
): Promise<PlaceTrollResult> {
  const rules = await trollRules(db);
  const problem = trollProblem(body, rules);
  if (problem) throw new HttpError(400, "invalid_troll", problem);
  if (!user.clubId) throw clubRequired("Trol");
  const ownClubId = user.clubId;
  if (body.targetClubId === ownClubId) {
    throw new HttpError(400, "own_club", "Kendi kulübüne trol yapamazsın");
  }
  if (!UUID.test(body.targetClubId)) throw notFound("Kulüp");
  const price = trollPrice(body.kind, body.hours, body.anonymous, rules);
  const startBalance = await getSetting(db, "betting.startBalance");

  return db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    await lockClubs(tx, [body.targetClubId, ownClubId]);
    const [target] = await tx
      .select({ id: clubs.id, ownerUserId: clubs.ownerUserId })
      .from(clubs)
      .where(eq(clubs.id, body.targetClubId));
    if (!target) throw notFound("Kulüp");
    if (body.kind === "managerNickname" && !target.ownerUserId) {
      throw new HttpError(409, "no_manager", "Bu kulübün menajeri yok");
    }
    if (body.playerId && !(await playerInClub(tx, body.playerId, target.id))) {
      throw new HttpError(400, "invalid_troll", "Oyuncu bu kulüpte değil");
    }
    const [def] = await tx.select().from(clubDefenses).where(eq(clubDefenses.clubId, target.id));
    if (await activeOfKind(tx, target.id, body.kind, now)) {
      throw new HttpError(409, "troll_active", "Bu kulüpte aynı türden bir trol zaten sürüyor");
    }
    await ensureStart(tx, user.id, startBalance, now);
    if ((await balanceOf(tx, user.id)) < price) {
      throw new HttpError(409, "insufficient_balance", "Jetonun yetmiyor");
    }

    // Ayna: trol yapana döner, yapanın adı hemen açıklanır, ayna tükenir, jeton yanar.
    const reflected = !!def?.mirrorUntil && def.mirrorUntil > now;
    let targetClubId = target.id;
    let player = body.playerId ? await playerInClub(tx, body.playerId, target.id) : null;
    if (reflected) {
      await tx
        .update(clubDefenses)
        .set({ mirrorUntil: null })
        .where(eq(clubDefenses.clubId, target.id));
      targetClubId = ownClubId;
      if (player) player = await bestPlayer(tx, ownClubId);
      // Kulüp başına türden bir trol: yapanın üstünde aynısı varsa yerini dönen trol alır.
      const old = await activeOfKind(tx, ownClubId, body.kind, now);
      if (old) await removeRow(tx, old, now);
    }

    let text = body.text?.trim() || PLACEHOLDER[body.kind] || "";
    let newsId: string | null = null;
    const extra = body.extra?.trim() || null;
    if (body.kind === "fakeNews") {
      const names = await clubNames(tx, targetClubId);
      const title = renderFakeNews(body.templateId!, {
        ...names,
        player: player ? `${player.firstName} ${player.lastName}` : null,
      });
      if (!title) throw new HttpError(400, "invalid_troll", "Haber kalıbı bu kulübe uymuyor");
      text = title;
      const [row] = await tx
        .insert(news)
        .values({
          kind: player ? "transferRumor" : "headline",
          title,
          body: extra ?? FAKE_NEWS_BODY,
          author: FAKE_NEWS_AUTHOR,
          source: "ai",
          clubIds: [targetClubId],
          playerIds: player ? [player.id] : [],
          createdAt: now,
        })
        .returning({ id: news.id });
      newsId = row!.id;
    }
    const hours = body.kind === "fakeNews" ? rules.fakeNewsRevealHours : body.hours;
    const keepsPlayer = body.kind === "playerNickname" || body.kind === "fakeNews";
    const [row] = await tx
      .insert(trolls)
      .values({
        kind: body.kind,
        authorId: user.id,
        targetClubId,
        playerId: keepsPlayer ? (player?.id ?? null) : null,
        text,
        extra,
        anonymous: body.anonymous,
        reflected,
        newsId,
        createdAt: now,
        endsAt: new Date(now.getTime() + hours * HOUR),
      })
      .returning();
    await tx.insert(walletTransactions).values({
      userId: user.id,
      kind: "purchase",
      amount: -price,
      refId: row!.id,
      dedupeKey: `troll:${row!.id}`,
      at: now,
    });
    await notifyTrolled(tx, row!, reflected ? user.id : target.ownerUserId);
    const author = { userId: user.id, displayName: user.displayName };
    return { troll: toTroll(row!, user.id, author, now), reflected };
  });
}

/**
 * Trol yapılan kulübün menajerine mesaj kutusunda haber (oradan telefon bildirimi; GAME_DESIGN ›
 * Teknik notlar › Telefon bildirimi). Yapanın adı yazılmaz. Yalan haber bildirilmez: haber akışında
 * gerçek gibi durması trolün kendisidir. Ayna trolü döndürdüyse yapana yazılır.
 */
async function notifyTrolled(tx: Tx, row: TrollRow, userId: string | null) {
  if (!userId || row.kind === "fakeNews") return;
  const label = TROLL_LABELS[row.kind];
  const hasText = row.kind !== "emblemScribble" && row.kind !== "pinkKit";
  await tx
    .insert(inboxMessages)
    .values({
      userId,
      topic: "trolled",
      key: `trolled:${row.id}`,
      title: row.reflected ? "Trolün aynaya çarptı, sana döndü" : "Kulübüne trol yapıldı",
      body: hasText ? `${label}: “${row.text}”` : label,
      path: "/club",
      createdAt: row.createdAt,
    })
    .onConflictDoNothing({ target: [inboxMessages.userId, inboxMessages.key] });
}

export async function buyDefense(
  db: Db,
  user: User,
  kind: DefenseKind,
  now: Date,
): Promise<TrollShop> {
  if (!user.clubId) throw clubRequired("Savunma");
  const clubId = user.clubId;
  const rules = await trollRules(db);
  const price = rules.mirrorPrice;
  const hours = rules.mirrorHours;
  const startBalance = await getSetting(db, "betting.startBalance");
  await db.transaction(async (tx) => {
    await lockUser(tx, user.id);
    await lockClubs(tx, [clubId]);
    const [def] = await tx.select().from(clubDefenses).where(eq(clubDefenses.clubId, clubId));
    const until = def?.mirrorUntil;
    if (until && until > now) throw new HttpError(409, "defense_active", "Bu savunma zaten açık");
    await ensureStart(tx, user.id, startBalance, now);
    if ((await balanceOf(tx, user.id)) < price) {
      throw new HttpError(409, "insufficient_balance", "Jetonun yetmiyor");
    }
    const end = new Date(now.getTime() + hours * HOUR);
    const set = { mirrorUntil: end };
    await tx
      .insert(clubDefenses)
      .values({ clubId, ...set })
      .onConflictDoUpdate({ target: clubDefenses.clubId, set });
    await tx.insert(walletTransactions).values({
      userId: user.id,
      kind: "purchase",
      amount: -price,
      refId: `defense-${kind}`,
      dedupeKey: `defense:${clubId}:${kind}:${now.getTime()}`,
      at: now,
    });
  });
  return trollShop(db, user, now);
}

/** Görünüşe uygulanan etkin troller: yalan haber hariç, yazar yok. */
export async function activeTrollEffects(db: Db, now: Date): Promise<TrollEffect[]> {
  const rows = await db
    .select()
    .from(trolls)
    .where(and(activeWhere(now), ne(trolls.kind, "fakeNews")))
    .orderBy(desc(trolls.createdAt))
    .limit(200);
  return rows.map((t) => ({
    id: t.id,
    kind: t.kind as TrollEffect["kind"],
    targetClubId: t.targetClubId,
    playerId: t.playerId,
    text: t.text,
    endsAt: t.endsAt.toISOString(),
  }));
}

/**
 * Haber akışı için yalan haber damgaları (`routes/news.ts` çağırır). Açıklanmamış yalan haberin
 * damgası yoktur, haber gerçek gibi durur. Açıklananda anonimse ad yazılmaz (ayna çevirdiyse yazılır).
 */
export async function fakeNewsStamps(
  db: Db,
  newsIds: string[],
  now: Date,
): Promise<Map<string, NonNullable<NewsItem["fake"]>>> {
  const out = new Map<string, NonNullable<NewsItem["fake"]>>();
  if (!newsIds.length) return out;
  const rows = await db
    .select({
      newsId: trolls.newsId,
      reflected: trolls.reflected,
      anonymous: trolls.anonymous,
      endsAt: trolls.endsAt,
      authorName: users.displayName,
    })
    .from(trolls)
    .innerJoin(users, eq(users.id, trolls.authorId))
    .where(inArray(trolls.newsId, newsIds));
  for (const r of rows) {
    if (!r.newsId || !(r.reflected || r.endsAt <= now)) continue;
    out.set(r.newsId, { authorName: r.anonymous && !r.reflected ? null : r.authorName });
  }
  return out;
}

/** Haber listesine açıklanmış yalan haberlerin damgasını ekler (diğer haberler aynen kalır). */
export async function withFakeNewsStamps<T extends { id: string }>(
  db: Db,
  items: T[],
  now: Date,
): Promise<(T & Pick<NewsItem, "fake">)[]> {
  const stamps = await fakeNewsStamps(
    db,
    items.map((i) => i.id),
    now,
  );
  return items.map((i) => {
    const fake = stamps.get(i.id);
    return fake ? { ...i, fake } : i;
  });
}

/** Admin: etkin troller yazarıyla (anonimler dahil; yalan haber açıklanana kadar etkin). */
export async function adminListTrolls(
  db: Db,
  admin: User,
  now: Date,
): Promise<z.infer<typeof AdminTrollsSchema>> {
  const rows = await db
    .select()
    .from(trolls)
    .where(activeWhere(now))
    .orderBy(desc(trolls.createdAt), desc(trolls.id))
    .limit(200);
  const authors = await authorsOf(db, rows);
  return rows.map((t) => {
    const author = authors.get(t.authorId) ?? { userId: t.authorId, displayName: "" };
    return { ...toTroll(t, admin.id, author, now), author };
  });
}

async function removeRow(tx: Tx, t: TrollRow, now: Date) {
  await tx.update(trolls).set({ removedAt: now, newsId: null }).where(eq(trolls.id, t.id));
  if (t.newsId) await tx.delete(news).where(eq(news.id, t.newsId));
}

/** Admin: trolü kaldırır; yalan haberse haber de silinir. İşlem kaydına düşer. */
export async function adminRemoveTroll(
  db: Db,
  actor: User,
  trollId: string,
  reason: string,
  now: Date,
): Promise<void> {
  if (!UUID.test(trollId)) throw notFound("Trol");
  await db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(trolls)
      .where(and(eq(trolls.id, trollId), isNull(trolls.removedAt)))
      .for("update");
    if (!t) throw notFound("Trol");
    await removeRow(tx, t, now);
    await writeAudit(tx, {
      actor,
      action: "troll.remove",
      target: t.id,
      before: {
        kind: t.kind,
        targetClubId: t.targetClubId,
        authorId: t.authorId,
        text: t.text,
        endsAt: t.endsAt.toISOString(),
      },
      after: { removed: true, newsDeleted: !!t.newsId, reason },
    });
  });
}
