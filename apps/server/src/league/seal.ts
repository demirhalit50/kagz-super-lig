import { createHash } from "node:crypto";
import {
  SEAL_LEAF_KINDS,
  SEAL_LIST_LIMIT,
  type DailySeal,
  type DailySealDetail,
  type SealLeaf,
  type SealLeafKind,
} from "@kagz/shared";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  auctionLots,
  bids,
  budgetTransactions,
  dailySeals,
  fixtures,
  matches,
  news,
  trades,
} from "../db/schema";
import { notFound } from "../http/errors";
import { getSetting } from "../settings/service";

/**
 * Zincirleme kayıt: günün mührü (GAME_DESIGN › Admin paneli ve güven › Zincirleme kayıt; shared
 * `seal.ts` hesabı anlatır). Maç günü işi her çalışmada, lig saatiyle `seal.hour`'u geçmişse
 * mühürlenmemiş geçmiş günleri sırayla mühürler ve kaydı olan her gün için haber akışına "Günün
 * mührü" yazar. Zincir hiç başlamamışsa yalnızca dün mühürlenir (geçmiş geriye doğru doldurulmaz).
 */

const AUTHOR = "Lig kâtibi";
/** Sunucu uzun süre kapalı kaldıysa bir çalışmada en çok bu kadar gün mühürlenir. */
const MAX_DAYS_PER_RUN = 31;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Anahtarları sıralı JSON (aynı kayıt her zaman aynı metni verir). */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const leafHash = (record: Record<string, unknown>) => sha256(canonicalJson(record));

/** Mühür: önceki mühür (ilkinde `genesis`), gün ve kayıt özetleri satır satır. */
export function sealHash(prevHash: string | null, day: string, leaves: readonly SealLeaf[]) {
  return sha256([prevHash ?? "genesis", day, ...leaves.map((l) => l.hash)].join("\n"));
}

/** `YYYY-MM-DD` gününe `n` gün ekler. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Anın lig saat dilimindeki günü ve saati. */
export function localDayHour(now: Date, timezone: string): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

/** Günün kayıtları (lig saat dilimiyle), türüne ve kimliğine göre sıralı. */
export async function dayLeaves(db: Db, day: string, timezone: string): Promise<SealLeaf[]> {
  const onDay = (column: unknown) => sql`(${column} at time zone ${timezone})::date = ${day}::date`;
  const leaves: SealLeaf[] = [];
  const push = (kind: SealLeafKind, ref: string, record: Record<string, unknown>) =>
    leaves.push({ kind, ref, hash: leafHash(record) });

  const played = await db
    .select({
      fixtureId: fixtures.id,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      seedHash: fixtures.seedHash,
      inputHash: fixtures.inputHash,
    })
    .from(matches)
    .innerJoin(fixtures, eq(fixtures.id, matches.fixtureId))
    .where(onDay(matches.playedAt))
    .orderBy(asc(fixtures.id));
  for (const m of played) push("match", m.fixtureId, m);

  const sold = await db
    .select({
      lotId: auctionLots.id,
      playerId: auctionLots.playerId,
      sellerClubId: auctionLots.sellerClubId,
      buyerClubId: auctionLots.winnerClubId,
      price: sql<number>`coalesce(max(${bids.amount}), 0)::float8`,
    })
    .from(auctionLots)
    .leftJoin(bids, eq(bids.lotId, auctionLots.id))
    .where(
      and(
        eq(auctionLots.status, "sold"),
        isNotNull(auctionLots.winnerClubId),
        onDay(auctionLots.endsAt),
      ),
    )
    .groupBy(auctionLots.id)
    .orderBy(asc(auctionLots.id));
  for (const l of sold) push("auction", l.lotId, l);

  const accepted = await db
    .select({
      tradeId: trades.id,
      proposerClubId: trades.proposerClubId,
      receiverClubId: trades.receiverClubId,
      respondedAt: trades.respondedAt,
    })
    .from(trades)
    .where(and(eq(trades.status, "accepted"), onDay(trades.respondedAt)))
    .orderBy(asc(trades.id));
  for (const t of accepted) {
    push("trade", t.tradeId, { ...t, respondedAt: t.respondedAt?.toISOString() ?? null });
  }

  const budget = await db
    .select()
    .from(budgetTransactions)
    .where(onDay(budgetTransactions.createdAt))
    .orderBy(asc(budgetTransactions.id));
  for (const b of budget) {
    push("budget", String(b.id), {
      id: String(b.id),
      clubId: b.clubId,
      amount: b.amount,
      kind: b.kind,
      description: b.description,
      at: b.createdAt.toISOString(),
    });
  }
  return leaves;
}

function countsOf(leaves: readonly SealLeaf[]): Record<SealLeafKind, number> {
  const counts = Object.fromEntries(SEAL_LEAF_KINDS.map((k) => [k, 0])) as Record<
    SealLeafKind,
    number
  >;
  for (const l of leaves) counts[l.kind]++;
  return counts;
}

const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", day: "numeric", month: "long" }).format(
    new Date(`${day}T12:00:00Z`),
  );

function sealNewsBody(day: string, hash: string, prevHash: string | null, leaves: SealLeaf[]) {
  const c = countsOf(leaves);
  return [
    `${dayLabel(day)} kayıtları mühürlendi: ${c.match} maç, ${c.auction} açık artırma satışı, ${c.trade} takas, ${c.budget} bütçe hareketi.`,
    `Mühür: ${hash}`,
    `Önceki mühür: ${prevHash ?? "yok (zincirin ilk halkası)"}`,
    `Bu kayıtlardan biri sonradan değişirse günün mührü tutmaz. Kayıt özetleri: /api/seals/${day}`,
  ].join("\n\n");
}

/** Mühürlenmesi gereken geçmiş günleri sırayla mühürler; mühürlenen günleri döner. */
export async function sealDueDays(db: Db, now: Date): Promise<string[]> {
  const timezone = await getSetting(db, "league.timezone");
  const { hour: sealHour } = await getSetting(db, "seal.rules");
  const local = localDayHour(now, timezone);
  if (local.hour < sealHour) return [];
  const yesterday = addDays(local.day, -1);
  const [last] = await db.select().from(dailySeals).orderBy(desc(dailySeals.day)).limit(1);
  if (last && last.day >= yesterday) return [];
  let day = last ? addDays(last.day, 1) : yesterday;
  let prevHash = last?.hash ?? null;
  const sealed: string[] = [];
  while (day <= yesterday && sealed.length < MAX_DAYS_PER_RUN) {
    const leaves = await dayLeaves(db, day, timezone);
    const hash = sealHash(prevHash, day, leaves);
    const prev = prevHash;
    const current = day;
    const inserted = await db.transaction(async (tx) => {
      const rows = await tx
        .insert(dailySeals)
        .values({ day: current, prevHash: prev, hash, leaves, sealedAt: now })
        .onConflictDoNothing()
        .returning({ day: dailySeals.day });
      if (rows.length === 0) return false;
      if (leaves.length > 0) {
        await tx.insert(news).values({
          kind: "seal",
          title: `${dayLabel(current)} mührü`,
          body: sealNewsBody(current, hash, prev, leaves),
          author: AUTHOR,
          source: "system",
          fixtureId: null,
          clubIds: [],
          playerIds: [],
          createdAt: now,
        });
      }
      return true;
    });
    // Başka bir işçi aynı anda mühürledi: zincir onun kaydından sürer.
    if (!inserted) break;
    sealed.push(current);
    prevHash = hash;
    day = addDays(day, 1);
  }
  return sealed;
}

const toSeal = (r: typeof dailySeals.$inferSelect): DailySeal => ({
  day: r.day,
  prevHash: r.prevHash,
  hash: r.hash,
  counts: countsOf(r.leaves),
  sealedAt: r.sealedAt.toISOString(),
});

export async function listSeals(db: Db): Promise<DailySeal[]> {
  const rows = await db
    .select()
    .from(dailySeals)
    .orderBy(desc(dailySeals.day))
    .limit(SEAL_LIST_LIMIT);
  return rows.map(toSeal);
}

export async function sealOf(db: Db, day: string): Promise<DailySealDetail> {
  const [row] = await db.select().from(dailySeals).where(eq(dailySeals.day, day));
  if (!row) throw notFound("Mühür");
  return { ...toSeal(row), leaves: row.leaves };
}
