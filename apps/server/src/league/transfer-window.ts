import { randomBytes } from "node:crypto";
import { Rng } from "@kagz/engine";
import type { Auction, Position } from "@kagz/shared";
import { and, asc, eq, gt, inArray, isNull, max, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { auctionLots, auctions, fixtures, players } from "../db/schema";
import { basePrice, contractSeasons, seasonSalary } from "../domain/pricing";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { AUCTION_LOCK, openAuction, pricingRules } from "./auction";
import { insertPoolPlayers, leagueAbility } from "./auction-pool";
import {
  openedWaves,
  poolPositions,
  waveCount,
  waveEndsAt,
  waveOpensAt,
  waveRules,
} from "./auction-waves";
import { leagueOnly } from "./competition";
import { seasonState } from "./contracts";
import { unfinished } from "./fixture-status";
import { viewAuction } from "./interim";

/**
 * Admin transfer dönemini erken açar / kapatır (Halit kararı, 2026-12-04; GAME_DESIGN › Transfer ›
 * Admin aç/kapat) ve açık dönemin havuzunu mevki sayısına tamamlar.
 */

type Admin = { id: string; email?: string | null } | null;

const lock = (tx: Db) => tx.execute(sql`select pg_advisory_xact_lock(${AUCTION_LOCK})`);

/**
 * Takvimde dönem yokken admin'in açtığı dönemin sezonu ve türü (GAME_DESIGN'da ayrıntısı yok,
 * sunucunun seçimi): sezon bittiyse (ya da iptal edildiyse) sıradaki sezonun yaz dönemi; sezon
 * sürüyorsa ilk yarı bitmediyse yaz, bittiyse kış; hiç maç yoksa (ilk sezon, ara dönem) yaz. Aynı
 * sezonda aynı türden ikinci dönem olabilir. Sezon başlatılırken o sezonun açılmış türleri yeniden
 * kurulmaz (`scheduleAuctions`).
 */
async function extraWindowSlot(tx: Db): Promise<{ season: number; kind: Auction["kind"] }> {
  const { season, ended, paused } = await seasonState(tx);
  const inSeason = and(eq(fixtures.season, season), leagueOnly());
  const [rounds] = await tx
    .select({ last: max(fixtures.round) })
    .from(fixtures)
    .where(inSeason);
  if (rounds?.last == null) return { season, kind: "summer" };
  const [open] = await tx
    .select({ first: sql<number | null>`min(${fixtures.round})` })
    .from(fixtures)
    .where(and(inSeason, unfinished()));
  if (ended || paused || open?.first == null) return { season: season + 1, kind: "summer" };
  return { season, kind: open.first > Math.floor(rounds.last / 2) ? "winter" : "summer" };
}

/**
 * Transfer dönemini hemen açar: sıradaki planlanmış dönem (takvimdeki yerine geçer, dalgalar şimdi
 * başlar), yoksa yeni bir dönem (`extraWindowSlot`). `auction.enabled` kapalıyken de açılır. 409
 * `auction_open`: açık bir dönem var (erken kapatılmış olsa bile, açık dalgaları bitene kadar).
 */
export async function openTransferWindow(
  db: Db,
  opts: { actor: Admin; reason: string; now: Date },
): Promise<Auction> {
  const { actor, reason, now } = opts;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lock(tx);
    const windows = await tx
      .select()
      .from(auctions)
      .where(inArray(auctions.status, ["scheduled", "open"]))
      .orderBy(asc(auctions.startsAt));
    if (windows.some((w) => w.status === "open")) {
      throw new HttpError(409, "auction_open", "Açık bir transfer dönemi var");
    }
    const { windowMs } = await waveRules(tx);
    const times = { startsAt: now, endsAt: new Date(now.getTime() + windowMs) };
    const scheduled = windows[0];
    const [window] = scheduled
      ? await tx.update(auctions).set(times).where(eq(auctions.id, scheduled.id)).returning()
      : await tx
          .insert(auctions)
          .values({ ...(await extraWindowSlot(tx)), ...times })
          .returning();
    await openAuction(tx, window!, { actor, reason });
    const [opened] = await tx.select().from(auctions).where(eq(auctions.id, window!.id));
    return viewAuction(tx, opened!, now);
  });
}

/**
 * Açık dönemi erken kapatır: yeni dalga açılmaz, açık dalgaların oyuncuları süresini doldurur;
 * dönemin bitişi son açılan dalganın bitişine çekilir. Dalgası açılmamış oyuncular çıkmaz
 * (kullanıcı kararı, 2026-12-04): ligin ürettiği oyuncu silinir; serbest oyuncu ve 21 yaş genci
 * serbest kalır, sıradaki dönemde yeniden çıkar (genç eski kulübü adına); kulübün koyduğu oyuncu
 * havuzdan çıkar, kulübünde kalır. 409 `no_open_auction` (erken kapatılmış dönemde de).
 */
export async function closeTransferWindow(
  db: Db,
  opts: { actor: Admin; reason: string; now: Date },
): Promise<Auction> {
  const { actor, reason, now } = opts;
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lock(tx);
    const [window] = await tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.status, "open"), isNull(auctions.closedEarlyAt)))
      .orderBy(asc(auctions.startsAt))
      .limit(1);
    if (!window) throw new HttpError(409, "no_open_auction", "Açık transfer dönemi yok");

    const pending = await tx
      .select({
        id: auctionLots.id,
        playerId: auctionLots.playerId,
        origin: auctionLots.origin,
        sellerClubId: auctionLots.sellerClubId,
      })
      .from(auctionLots)
      .where(
        and(
          eq(auctionLots.auctionId, window.id),
          eq(auctionLots.status, "open"),
          gt(auctionLots.opensAt, now),
        ),
      );
    if (pending.length > 0) {
      await tx.delete(auctionLots).where(
        inArray(
          auctionLots.id,
          pending.map((l) => l.id),
        ),
      );
      const league = pending.filter((l) => l.origin === "league").map((l) => l.playerId);
      if (league.length > 0) {
        await tx.delete(players).where(and(inArray(players.id, league), isNull(players.clubId)));
      }
      for (const youth of pending.filter((l) => l.origin === "youth" && l.sellerClubId)) {
        await tx
          .update(players)
          .set({ pooledByClubId: youth.sellerClubId })
          .where(and(eq(players.id, youth.playerId), isNull(players.clubId)));
      }
    }

    const rules = await waveRules(tx);
    const last = openedWaves(window, rules, now);
    const lastEnds = waveEndsAt(waveOpensAt(window.startsAt, Math.max(1, last), rules), rules);
    const endsAt = new Date(Math.min(window.endsAt.getTime(), lastEnds.getTime()));
    const [closed] = await tx
      .update(auctions)
      .set({ closedEarlyAt: now, endsAt })
      .where(eq(auctions.id, window.id))
      .returning();
    await writeAudit(tx, {
      actor,
      action: "auction.close",
      target: `${window.season}:${window.kind}`,
      after: {
        season: window.season,
        kind: window.kind,
        reason,
        early: true,
        lastWave: last,
        ...(pending.length ? { withdrawn: pending.length } : {}),
        endsAt: endsAt.toISOString(),
      },
    });
    return viewAuction(tx, closed!, now);
  });
}

export interface PoolTopUp {
  season: number;
  kind: Auction["kind"];
  added: number;
}

/**
 * Açık dönemin henüz açılmamış dalgalarını mevki sayısına tamamlar (kullanıcı kararı, 2026-12-04):
 * her dalgada her mevkiden ligin en az `auction.poolPerPosition` oyuncusu olmalı. Kural gelmeden
 * açılmış dönem ve dönem sürerken artırılan ayar için; maç günü işi her dakika çağırır. Açılmış
 * dalgalara ve erken kapatılmış döneme dokunulmaz. Kulüplerin koyduğu oyuncular sayılmaz.
 */
export async function topUpOpenPools(db: Db, now: Date): Promise<PoolTopUp[]> {
  const open = await db
    .select({ id: auctions.id })
    .from(auctions)
    .where(and(eq(auctions.status, "open"), isNull(auctions.closedEarlyAt)));
  const done: PoolTopUp[] = [];
  for (const { id } of open) {
    const result = await db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const missing = await missingPositions(tx, id, now);
      if (missing === null || missing.positions.length === 0) return null;
      await lock(tx);
      // Kilidi beklerken dönem kapanmış ya da başka bir çağrı doldurmuş olabilir.
      const again = await missingPositions(tx, id, now);
      if (again === null || again.positions.length === 0) return null;
      const ability = await leagueAbility(tx);
      if (ability === null) return null;
      const { window, rules } = again;
      const rng = new Rng(randomBytes(16).toString("hex"));
      const generated = await insertPoolPlayers(
        tx,
        rng,
        again.positions.map((p) => p.position),
        ability,
      );
      // Üretici sırayı karıştırır: her oyuncu kendi mevkisinin eksik dalgalarından birine girer.
      const slots = new Map<Position, number[]>();
      for (const { position, wave } of again.positions) {
        slots.set(position, [...(slots.get(position) ?? []), wave]);
      }
      const pricing = await pricingRules(tx);
      await tx.insert(auctionLots).values(
        generated.map((p) => {
          const opensAt = waveOpensAt(window.startsAt, slots.get(p.position)!.shift()!, rules);
          return {
            auctionId: window.id,
            playerId: p.id,
            origin: "league" as const,
            sellerClubId: null,
            basePrice: basePrice(p.ability, p.age, pricing),
            salary: seasonSalary(p.ability, p.age, pricing),
            contractSeasons: contractSeasons(p.age, pricing),
            opensAt,
            endsAt: waveEndsAt(opensAt, rules),
          };
        }),
      );
      const summary = { season: window.season, kind: window.kind, added: generated.length };
      await writeAudit(tx, {
        actor: null,
        action: "auction.topUp",
        target: `${window.season}:${window.kind}`,
        after: summary,
      });
      return summary;
    });
    if (result) done.push(result);
  }
  return done;
}

/** Açılmamış dalgalarda eksik lig oyuncuları (mevki ve dalga); dönem açık değilse null. */
async function missingPositions(tx: Db, auctionId: string, now: Date) {
  const [window] = await tx.select().from(auctions).where(eq(auctions.id, auctionId));
  if (!window || window.status !== "open" || window.closedEarlyAt) return null;
  const rules = await waveRules(tx);
  const first = openedWaves(window, rules, now) + 1;
  const total = waveCount(rules);
  if (first > total) return { window, rules, positions: [] };
  const perPosition = (await getSetting(tx, "auction.poolPerPosition"))[window.kind];
  const rows = await tx
    .select({
      position: players.position,
      opensAt: auctionLots.opensAt,
      n: sql<number>`count(*)::int`,
    })
    .from(auctionLots)
    .innerJoin(players, eq(players.id, auctionLots.playerId))
    .where(
      and(
        eq(auctionLots.auctionId, window.id),
        inArray(auctionLots.origin, ["league", "free", "youth"]),
        gt(auctionLots.opensAt, now),
      ),
    )
    .groupBy(players.position, auctionLots.opensAt);
  const have = new Map(rows.map((r) => [`${r.position}@${r.opensAt.getTime()}`, r.n]));
  const positions: { position: Position; wave: number }[] = [];
  for (let wave = first; wave <= total; wave++) {
    const at = waveOpensAt(window.startsAt, wave, rules).getTime();
    for (const position of poolPositions(perPosition, 1)) {
      const key = `${position}@${at}`;
      const n = have.get(key) ?? 0;
      if (n > 0) have.set(key, n - 1);
      else positions.push({ position, wave });
    }
  }
  return { window, rules, positions };
}
