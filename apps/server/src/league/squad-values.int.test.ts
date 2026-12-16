import { startingElevenStrength } from "@kagz/engine";
import {
  ClubDetailSchema,
  PlayerProfileSchema,
  PlayerValuesPageSchema,
  SquadValuesSchema,
  roundToTenth,
  type ClubSquadValue,
} from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { clubs, players } from "../db/schema";
import { basePrice } from "../domain/pricing";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { pricingRules } from "./auction";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let C: TestClub;

const HIDDEN = ['potential"', "growthRate", "agingProfile", "attributeProgress"];

describe.runIf(HAS_TEST_DB)("oyuncu ve kadro değerleri (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const values = async () => {
    const res = await app.inject({ method: "GET", url: "/api/league/squad-values" });
    expect(res.statusCode).toBe(200);
    for (const hidden of HIDDEN) expect(res.body).not.toContain(hidden);
    return SquadValuesSchema.parse(res.json());
  };

  /** Sunucudan bağımsız hesap: taban fiyat, ilk 11 gücü, A takım yaş ortalaması. */
  const expected = async (clubId: string): Promise<ClubSquadValue> => {
    const rules = await pricingRules(db);
    const squad = (await db.select().from(players).where(eq(players.clubId, clubId))).map((p) => ({
      ...p,
      value: basePrice(p.currentAbility, p.age, rules),
    }));
    const first = squad.filter((p) => p.squad === "first");
    const paf = squad.filter((p) => p.squad === "paf");
    const sum = (ps: typeof squad) => ps.reduce((s, p) => s + p.value, 0);
    const top = [...squad].sort(
      (a, b) =>
        b.value - a.value || b.currentAbility - a.currentAbility || a.id.localeCompare(b.id),
    )[0]!;
    return {
      clubId,
      totalValue: sum(squad),
      firstValue: sum(first),
      pafValue: sum(paf),
      firstCount: first.length,
      pafCount: paf.length,
      startingElevenAbility: roundToTenth(startingElevenStrength(first)),
      averageAge: roundToTenth(first.reduce((s, p) => s + p.age, 0) / first.length),
      topPlayer: {
        playerId: top.id,
        name: `${top.firstName} ${top.lastName}`,
        position: top.position,
        value: top.value,
      },
    };
  };

  it("herkese açık; her kulüp için kadro değeri, ilk 11 MY, yaş ortalaması ve en değerli oyuncu", async () => {
    const body = await values();
    expect(body.clubs).toHaveLength(3);
    for (const club of [A, B, C]) {
      const row = body.clubs.find((c) => c.clubId === club.id);
      expect(row).toEqual(await expected(club.id));
      expect(row).toMatchObject({ firstCount: 20, pafCount: 1 });
    }
    // Kadro değerine göre sıralı.
    const totals = body.clubs.map((c) => c.totalValue);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
  });

  const playerValues = async (qs = "") => {
    const res = await app.inject({ method: "GET", url: `/api/league/player-values${qs}` });
    expect(res.statusCode).toBe(200);
    for (const hidden of HIDDEN) expect(res.body).not.toContain(hidden);
    return PlayerValuesPageSchema.parse(res.json());
  };

  it("oyuncu değer sıralaması: ligdeki bütün oyuncular değere göre; sayfalı, mevkiye ve kulübe göre süzülür", async () => {
    const rules = await pricingRules(db);
    const all = await playerValues("?limit=200");
    // 3 kulüp × (20 A takım + 1 PAF).
    expect(all.total).toBe(63);
    expect(all.players.map((p) => p.rank)).toEqual(Array.from({ length: 63 }, (_, i) => i + 1));
    const order = all.players.map((p) => p.value);
    expect(order).toEqual([...order].sort((a, b) => b - a));
    const rows = new Map((await db.select().from(players)).map((p) => [p.id, p]));
    for (const p of all.players) {
      const row = rows.get(p.playerId)!;
      expect(p).toMatchObject({
        name: `${row.firstName} ${row.lastName}`,
        position: row.position,
        age: row.age,
        clubId: row.clubId,
        squad: row.squad,
        currentAbility: row.currentAbility,
        value: basePrice(row.currentAbility, row.age, rules),
      });
    }

    // Varsayılan sayfa 50; ikinci sayfa kalanlar.
    const first = await playerValues();
    expect(first.players).toEqual(all.players.slice(0, 50));
    expect(first.total).toBe(63);
    expect((await playerValues("?offset=50")).players).toEqual(all.players.slice(50));

    // Süzgeç genel sırayı değiştirmez.
    const keepers = await playerValues("?position=GK&limit=200");
    expect(keepers.players.length).toBeGreaterThan(0);
    expect(keepers.players).toEqual(all.players.filter((p) => p.position === "GK"));
    expect(keepers.total).toBe(keepers.players.length);
    const ofA = await playerValues(`?clubId=${A.id}&limit=200`);
    expect(ofA.total).toBe(21);
    expect(ofA.players).toEqual(all.players.filter((p) => p.clubId === A.id));

    for (const bad of ["?limit=0", "?limit=201", "?offset=-1", "?position=XX"]) {
      const res = await app.inject({ method: "GET", url: `/api/league/player-values${bad}` });
      expect(res.statusCode).toBe(400);
    }
  });

  it("MY artınca değer ve sıra güncellenir; çöpteki kulüp listede yok", async () => {
    // C'nin bütün oyuncuları güçlenir: kadro değeri en yüksek olur.
    await db.update(players).set({ currentAbility: 90 }).where(eq(players.clubId, C.id));
    let body = await values();
    expect(body.clubs[0]!.clubId).toBe(C.id);
    expect(body.clubs[0]).toEqual(await expected(C.id));

    await db.update(clubs).set({ deletedAt: new Date() }).where(eq(clubs.id, B.id));
    body = await values();
    expect(body.clubs.map((c) => c.clubId)).not.toContain(B.id);
    expect(body.clubs).toHaveLength(2);
    // Oyuncu sıralamasında da çöpteki kulübün oyuncuları yok; C'nin oyuncuları başta.
    const ranked = await playerValues("?limit=200");
    expect(ranked.total).toBe(42);
    expect(ranked.players.some((p) => p.clubId === B.id)).toBe(false);
    expect(ranked.players.slice(0, 21).every((p) => p.clubId === C.id)).toBe(true);
  });

  it("oyuncu profili ve kadro listesi oyuncunun değerini taşır", async () => {
    const rules = await pricingRules(db);
    const cookie = await login(app, A.email);
    const id = A.first[0]!;
    const [row] = await db.select().from(players).where(eq(players.id, id));
    const profile = PlayerProfileSchema.parse(
      (await app.inject({ method: "GET", url: `/api/players/${id}`, headers: { cookie } })).json(),
    );
    expect(profile.player.marketValue).toBe(basePrice(row!.currentAbility, row!.age, rules));

    const res = await app.inject({ method: "GET", url: `/api/clubs/${A.id}` });
    expect(res.statusCode).toBe(200);
    const squad = ClubDetailSchema.parse(res.json());
    const rows = await db.select().from(players).where(eq(players.clubId, A.id));
    for (const p of squad.players) {
      const r = rows.find((x) => x.id === p.id)!;
      expect(p.marketValue).toBe(basePrice(r.currentAbility, r.age, rules));
    }
  });

  it("kalecisi kalmayan kulüp de listelenir: ilk 11 gücü 0–100 arasında (sezon provasında yakalandı)", async () => {
    // A'nın kalecileri saha oyuncusu olur: ilk 11'de kaleye bir saha oyuncusu geçer.
    await db
      .update(players)
      .set({ position: "CB" })
      .where(and(eq(players.clubId, A.id), eq(players.position, "GK")));
    const a = (await values()).clubs.find((c) => c.clubId === A.id)!;
    expect(a).toEqual(await expected(A.id));
    expect(a.startingElevenAbility).toBeGreaterThanOrEqual(1);
  });
});
