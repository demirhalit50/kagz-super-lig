import { TransfersPageSchema, type Transfer } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auctionLots, auctions, bids, clubs, players, tradePlayers, trades } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;

const HIDDEN = ['potential"', "growthRate", "agingProfile", "attributeProgress"];
const HOUR = 3_600_000;
const T0 = Date.parse("2027-01-10T12:00:00Z");
const at = (hours: number) => new Date(T0 + hours * HOUR);

describe.runIf(HAS_TEST_DB)("son transferler (gerçek veritabanı)", () => {
  /** Beklenen sıra: en yeniden eskiye satır kimlikleri. */
  let order: string[];
  /** Kulüp adları (kimliğe göre). */
  let names: Map<string, string>;
  const ids = { lots: {} as Record<string, string>, trades: {} as Record<string, string> };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    names = new Map((await db.select().from(clubs)).map((c) => [c.id, c.name]));

    const [auction] = await db
      .insert(auctions)
      .values({ season: 2, kind: "summer", startsAt: at(-48), endsAt: at(48), status: "closed" })
      .returning();
    const lot = async (
      key: string,
      playerId: string,
      v: Partial<typeof auctionLots.$inferInsert>,
      offers: [string, number][] = [],
    ) => {
      const [row] = await db
        .insert(auctionLots)
        .values({
          auctionId: auction!.id,
          playerId,
          basePrice: 400_000,
          salary: 72_000,
          contractSeasons: 2,
          endsAt: at(0),
          ...v,
        })
        .returning();
      ids.lots[key] = row!.id;
      if (offers.length) {
        await db
          .insert(bids)
          .values(offers.map(([clubId, amount]) => ({ lotId: row!.id, clubId, amount })));
      }
    };
    // Havuzdan (ligin ürettiği) A aldı: iki teklif, kazanan en yükseği.
    await lot(
      "league",
      A.first[0]!,
      { origin: "league", status: "sold", winnerClubId: A.id, endsAt: at(1) },
      [
        [B.id, 450_000],
        [A.id, 500_000],
      ],
    );
    // B'nin havuza koyduğu oyuncuyu C aldı.
    await lot(
      "listed",
      C.first[0]!,
      {
        origin: "listed",
        sellerClubId: B.id,
        status: "sold",
        winnerClubId: C.id,
        basePrice: 300_000,
        endsAt: at(2),
      },
      [[C.id, 300_000]],
    );
    // Serbest oyuncuyu B aldı.
    await lot(
      "free",
      B.first[0]!,
      { origin: "free", status: "sold", winnerClubId: B.id, endsAt: at(3) },
      [[B.id, 410_000]],
    );
    // Satılmayan ve açık lot listede yok.
    await lot("unsold", A.first[5]!, { origin: "league", status: "unsold", endsAt: at(3) });
    await lot("open", A.first[6]!, { origin: "league", status: "open", endsAt: at(30) }, [
      [C.id, 400_000],
    ]);

    const trade = async (
      key: string,
      v: Partial<typeof trades.$inferInsert> & { proposerClubId: string; receiverClubId: string },
      moved: [string, string][],
    ) => {
      const [row] = await db
        .insert(trades)
        .values({
          auctionId: auction!.id,
          proposerValue: 0,
          receiverValue: 0,
          expiresAt: at(100),
          ...v,
        })
        .returning();
      ids.trades[key] = row!.id;
      await db.insert(tradePlayers).values(
        moved.map(([playerId, fromClubId]) => ({
          tradeId: row!.id,
          playerId,
          fromClubId,
          basePrice: 350_000,
        })),
      );
    };
    // Takas: A ile B birer oyuncu verdi, A üstüne 100 bin € ödedi.
    await trade(
      "swap",
      {
        proposerClubId: A.id,
        receiverClubId: B.id,
        money: 100_000,
        moneyPayer: "proposer",
        status: "accepted",
        respondedAt: at(4),
      },
      [
        [A.first[1]!, A.id],
        [B.first[1]!, B.id],
      ],
    );
    // Doğrudan satış: C oyuncusunu B'ye 250 bin €'ya verdi.
    await trade(
      "sale",
      {
        proposerClubId: B.id,
        receiverClubId: C.id,
        money: 250_000,
        moneyPayer: "proposer",
        status: "accepted",
        respondedAt: at(5),
      },
      [[C.first[1]!, C.id]],
    );
    // Kiralık: C'nin genci A'ya, bedelsiz.
    await trade(
      "loan",
      {
        proposerClubId: A.id,
        receiverClubId: C.id,
        kind: "loan",
        status: "accepted",
        respondedAt: at(6),
      },
      [[C.paf, C.id]],
    );
    // Çok oyunculu satış: A iki oyuncusunu C'ye 300 bin €'ya verdi (bedel oyuncuya ayrılamaz).
    await trade(
      "bulk",
      {
        proposerClubId: A.id,
        receiverClubId: C.id,
        money: 300_000,
        moneyPayer: "receiver",
        status: "accepted",
        respondedAt: at(7),
      },
      [
        [A.first[2]!, A.id],
        [A.first[3]!, A.id],
      ],
    );
    // Bekleyen ve reddedilen teklif listede yok.
    await trade("pending", { proposerClubId: A.id, receiverClubId: B.id, status: "pending" }, [
      [A.first[4]!, A.id],
    ]);
    await trade(
      "rejected",
      { proposerClubId: B.id, receiverClubId: A.id, status: "rejected", respondedAt: at(8) },
      [[B.first[4]!, B.id]],
    );

    const bulk = [A.first[2]!, A.first[3]!].map((p) => `trade:${ids.trades.bulk}:${p}`).sort();
    const swap = [A.first[1]!, B.first[1]!].map((p) => `trade:${ids.trades.swap}:${p}`).sort();
    order = [
      ...bulk,
      `trade:${ids.trades.loan}:${C.paf}`,
      `trade:${ids.trades.sale}:${C.first[1]!}`,
      ...swap,
      `auction:${ids.lots.free}`,
      `auction:${ids.lots.listed}`,
      `auction:${ids.lots.league}`,
    ];
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const get = async (qs = "") => {
    const res = await app.inject({ method: "GET", url: `/api/league/transfers${qs}` });
    expect(res.statusCode).toBe(200);
    for (const hidden of HIDDEN) expect(res.body).not.toContain(hidden);
    return TransfersPageSchema.parse(res.json());
  };
  const row = (list: Transfer[], id: string) => list.find((t) => t.id === id)!;
  const nameOf = async (playerId: string) => {
    const [p] = await db.select().from(players).where(eq(players.id, playerId));
    return `${p!.firstName} ${p!.lastName}`;
  };

  it("herkese açık; satılan lotlar ve kabul edilen takaslar en yeniden eskiye", async () => {
    const page = await get();
    expect(page.total).toBe(9);
    expect(page.transfers.map((t) => t.id)).toEqual(order);
    expect(page.transfers.every((t) => t.season === 2)).toBe(true);
  });

  it("açık artırma: bedel kazanan teklif; havuzdan, serbestten ya da kulüpten", async () => {
    const { transfers } = await get();
    expect(row(transfers, `auction:${ids.lots.league}`)).toMatchObject({
      kind: "auction",
      at: at(1).toISOString(),
      player: { playerId: A.first[0], name: await nameOf(A.first[0]!) },
      source: "league",
      fromClubId: null,
      fromClubName: null,
      toClubId: A.id,
      toClubName: names.get(A.id),
      fee: 500_000,
      dealMoney: null,
      valueThen: 400_000,
    });
    expect(row(transfers, `auction:${ids.lots.listed}`)).toMatchObject({
      source: "club",
      fromClubId: B.id,
      fromClubName: names.get(B.id),
      toClubId: C.id,
      fee: 300_000,
      valueThen: 300_000,
    });
    expect(row(transfers, `auction:${ids.lots.free}`)).toMatchObject({
      source: "free",
      fromClubId: null,
      toClubId: B.id,
      fee: 410_000,
    });
  });

  it("takas, doğrudan satış ve kiralık: bedel tek oyuncuya ayrılabiliyorsa oyuncuda, yoksa anlaşmada", async () => {
    const { transfers } = await get();
    const swapA = row(transfers, `trade:${ids.trades.swap}:${A.first[1]!}`);
    const swapB = row(transfers, `trade:${ids.trades.swap}:${B.first[1]!}`);
    expect(swapA).toMatchObject({
      kind: "trade",
      dealId: `trade:${ids.trades.swap}`,
      source: "club",
      fromClubId: A.id,
      toClubId: B.id,
      fee: null,
      dealMoney: { amount: 100_000, payerClubId: A.id },
      valueThen: 350_000,
    });
    expect(swapB).toMatchObject({ kind: "trade", fromClubId: B.id, toClubId: A.id, fee: null });
    expect(swapB.dealId).toBe(swapA.dealId);

    expect(row(transfers, `trade:${ids.trades.sale}:${C.first[1]!}`)).toMatchObject({
      kind: "sale",
      fromClubId: C.id,
      fromClubName: names.get(C.id),
      toClubId: B.id,
      fee: 250_000,
      dealMoney: null,
    });
    expect(row(transfers, `trade:${ids.trades.loan}:${C.paf}`)).toMatchObject({
      kind: "loan",
      fromClubId: C.id,
      toClubId: A.id,
      fee: 0,
      dealMoney: null,
    });
    for (const playerId of [A.first[2]!, A.first[3]!]) {
      expect(row(transfers, `trade:${ids.trades.bulk}:${playerId}`)).toMatchObject({
        kind: "sale",
        fromClubId: A.id,
        toClubId: C.id,
        fee: null,
        dealMoney: { amount: 300_000, payerClubId: C.id },
      });
    }
  });

  it("sayfalı: limit ve offset; sayfalar birleşince bütün liste", async () => {
    const first = await get("?limit=4");
    const second = await get("?limit=4&offset=4");
    const third = await get("?limit=4&offset=8");
    expect([first, second, third].map((p) => p.transfers.length)).toEqual([4, 4, 1]);
    expect([first, second, third].map((p) => p.total)).toEqual([9, 9, 9]);
    expect([...first.transfers, ...second.transfers, ...third.transfers].map((t) => t.id)).toEqual(
      order,
    );
    expect((await get("?offset=50")).transfers).toEqual([]);
    for (const bad of ["?limit=0", "?limit=101", "?offset=-1", "?x=1"]) {
      const res = await app.inject({ method: "GET", url: `/api/league/transfers${bad}` });
      expect(res.statusCode).toBe(400);
    }
  });

  it("kulübe göre süzülür: aldığı ve verdiği oyuncular", async () => {
    const ofC = await get(`?clubId=${C.id}`);
    expect(ofC.total).toBe(5);
    expect(ofC.transfers.map((t) => t.id)).toEqual(
      order.filter(
        (id) =>
          id.startsWith(`trade:${ids.trades.bulk}:`) ||
          id.startsWith(`trade:${ids.trades.loan}:`) ||
          id.startsWith(`trade:${ids.trades.sale}:`) ||
          id === `auction:${ids.lots.listed}`,
      ),
    );
    expect(ofC.transfers.every((t) => t.fromClubId === C.id || t.toClubId === C.id)).toBe(true);
  });

  it("çöpe atılan kulübün transferleri adıyla görünmeye devam eder", async () => {
    await db.update(clubs).set({ deletedAt: new Date() }).where(eq(clubs.id, C.id));
    const { transfers, total } = await get();
    expect(total).toBe(9);
    expect(row(transfers, `auction:${ids.lots.listed}`)).toMatchObject({
      toClubName: names.get(C.id),
    });
  });
});
