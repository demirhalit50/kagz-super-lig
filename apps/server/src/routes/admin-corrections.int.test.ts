import { autoPickTactic, computeCurrentAbility } from "@kagz/engine";
import {
  AuditLogPageSchema,
  ClubFinanceDetailSchema,
  ClubFinanceSummarySchema,
  ClubSchema,
  PlayerPublicSchema,
  TacticSchema,
  type Attributes,
} from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { auditLog, budgetTransactions, clubs, players, tactics } from "../db/schema";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let A: TestClub;
let B: TestClub;
let adminCookie: string;
let userCookie: string;

const REASON = "Yanlış girilmiş veri düzeltildi";

describe.runIf(HAS_TEST_DB)("süper admin düzeltme uçları (gerçek veritabanı)", () => {
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    const admin = await addAdmin(db);
    app = await buildApp({ db, config: testConfig });
    adminCookie = await login(app, admin);
    userCookie = await login(app, A.email);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const put = (url: string, payload: unknown, cookie: string | null = adminCookie) =>
    app.inject({
      method: "PUT",
      url,
      headers: cookie ? { cookie } : {},
      payload: payload as object,
    });
  const updatePlayer = (id: string, changes: unknown, reason: unknown = REASON) =>
    put(`/api/admin/players/${id}`, { changes, reason });
  const updateClub = (id: string, changes: unknown, reason: unknown = REASON) =>
    put(`/api/admin/clubs/${id}`, { changes, reason });
  const playerRow = async (id: string) =>
    (await db.select().from(players).where(eq(players.id, id)))[0]!;
  const latestAudit = async (action: string) =>
    (
      await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, action))
        .orderBy(sql`${auditLog.id} desc`)
        .limit(1)
    )[0]!;
  const auditCount = async () =>
    (await db.select({ n: sql<number>`count(*)::int` }).from(auditLog))[0]!.n;
  const UNKNOWN = "00000000-0000-4000-8000-000000000000";

  describe("oyuncu", () => {
    it("yalnızca admin; gerekçe ve en az bir alan zorunlu; bilinmeyen oyuncu 404", async () => {
      const id = A.first[1]!;
      const body = { changes: { firstName: "Yeni" }, reason: REASON };
      expect((await put(`/api/admin/players/${id}`, body, null)).statusCode).toBe(401);
      expect((await put(`/api/admin/players/${id}`, body, userCookie)).statusCode).toBe(403);
      expect((await updatePlayer(id, { firstName: "Yeni" }, "kısa")).statusCode).toBe(400);
      expect((await updatePlayer(id, {})).statusCode).toBe(400);
      // Gizli değerler bu uçla gönderilemez (şema reddeder).
      expect((await updatePlayer(id, { potential: 99 })).statusCode).toBe(400);
      expect((await updatePlayer(id, { currentAbility: 99 })).statusCode).toBe(400);
      expect((await updatePlayer(UNKNOWN, { firstName: "Yeni" })).statusCode).toBe(404);
      expect((await updatePlayer(id, { clubId: UNKNOWN })).statusCode).toBe(404);
    });

    it("ad ve yaş düzeltmesi: yalnızca değişen alanlar kayda geçer; aynı değer 400 no_changes", async () => {
      const id = A.first[1]!;
      const old = await playerRow(id);
      const count = await auditCount();
      const res = await updatePlayer(id, {
        firstName: "Düzeltilmiş",
        lastName: old.lastName,
        age: old.age + 1,
      });
      expect(res.statusCode).toBe(200);
      const player = PlayerPublicSchema.parse(res.json());
      expect(player).toMatchObject({ id, firstName: "Düzeltilmiş", age: old.age + 1 });
      // MY ve potansiyel aralığı değişmez; gizli değerler yanıtta yok (şema strict).
      expect(player.currentAbility).toBe(old.currentAbility);
      expect(res.body).not.toContain("growthRate");

      const entry = await latestAudit("player.update");
      expect(entry.target).toBe(id);
      expect(entry.before).toEqual({ firstName: old.firstName, age: old.age });
      expect(entry.after).toEqual({
        firstName: "Düzeltilmiş",
        age: old.age + 1,
        player: `Düzeltilmiş ${old.lastName}`,
        reason: REASON,
      });
      expect(await auditCount()).toBe(count + 1);

      const same = await updatePlayer(id, { firstName: "Düzeltilmiş", age: old.age + 1 });
      expect(same.statusCode).toBe(400);
      expect(same.json().error.code).toBe("no_changes");
      expect(await auditCount()).toBe(count + 1);
    });

    it("özellik ve mevki düzeltmesi: MY yeniden hesaplanır; potansiyel MY'nin altında kalmaz", async () => {
      const id = A.first[2]!;
      const old = await playerRow(id);
      // Ara puanlar (GAME_DESIGN › Ara puanlar): oyuncunun kayıtlı ilerlemesi var.
      await db
        .update(players)
        .set({ attributeProgress: { passing: 0.65, shooting: 0.65 } })
        .where(eq(players.id, id));
      const attributes: Attributes = structuredClone(old.attributes);
      attributes.technical.passing = old.attributes.technical.passing === 19 ? 18 : 19;
      const res = await updatePlayer(id, { attributes });
      expect(res.statusCode).toBe(200);
      const ca = computeCurrentAbility(attributes, old.position);
      const corrected = PlayerPublicSchema.parse(res.json());
      expect(corrected.currentAbility).toBe(ca);
      // Düzeltme tam puanladır: değişen özelliğin ara puanı sıfırlanır, değişmeyeninki kalır.
      expect(corrected.attributes.technical.passing).toBe(attributes.technical.passing);
      if (old.attributes.technical.shooting < 20) {
        expect(corrected.attributes.technical.shooting).toBe(
          old.attributes.technical.shooting + 0.6,
        );
      }
      expect((await playerRow(id)).attributeProgress).toEqual({ passing: 0, shooting: 0.65 });
      expect(JSON.stringify(await latestAudit("player.update"))).not.toContain("attributeProgress");
      const entry = await latestAudit("player.update");
      expect(entry.before).toMatchObject({ passing: old.attributes.technical.passing });
      expect(entry.after).toMatchObject({ passing: attributes.technical.passing });
      // Değişmeyen özellikler kayıtta yok.
      expect(Object.keys(entry.before as object)).not.toContain("finishing");
      if (ca !== old.currentAbility) {
        expect(entry.before).toMatchObject({ currentAbility: old.currentAbility });
        expect(entry.after).toMatchObject({ currentAbility: ca });
      }

      // Bütün özellikler 20: MY 100; gizli potansiyel onun altında kalamaz, aralık MY'den başlar.
      const top = structuredClone(attributes);
      for (const group of Object.values(top) as Record<string, number>[]) {
        for (const key of Object.keys(group)) group[key] = 20;
      }
      const maxed = PlayerPublicSchema.parse((await updatePlayer(id, { attributes: top })).json());
      expect(maxed.currentAbility).toBe(100);
      expect(maxed.potentialRange.min).toBeGreaterThanOrEqual(maxed.currentAbility);
      expect((await playerRow(id)).potential).toBe(100);
      // Kayıtta gizli değer yok.
      expect(JSON.stringify(await latestAudit("player.update"))).not.toContain("potential");

      // Mevki değişince de MY yeniden hesaplanır.
      const other = await playerRow(A.first[3]!);
      const position = other.position === "ST" ? "CB" : "ST";
      const moved = PlayerPublicSchema.parse((await updatePlayer(other.id, { position })).json());
      expect(moved.position).toBe(position);
      expect(moved.currentAbility).toBe(computeCurrentAbility(other.attributes, position));
      expect((await latestAudit("player.update")).before).toMatchObject({
        position: other.position,
      });
    });

    it("forma numarası kulüpte tekildir", async () => {
      const [first, second] = [await playerRow(A.first[4]!), await playerRow(A.first[5]!)];
      const taken = await updatePlayer(first.id, { shirtNumber: second.shirtNumber });
      expect(taken.statusCode).toBe(409);
      expect(taken.json().error.code).toBe("shirt_number_taken");
      expect((await updatePlayer(first.id, { shirtNumber: 77 })).statusCode).toBe(200);
      expect((await playerRow(first.id)).shirtNumber).toBe(77);
    });

    it("kulüp değişikliği: kayıtta kulüp adı; eski kulübün taktiğinden çıkar; serbest bırakılabilir", async () => {
      const squad = await db
        .select()
        .from(players)
        .where(and(eq(players.clubId, A.id), eq(players.squad, "first")));
      const tactic = autoPickTactic(
        squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
      );
      await db.insert(tactics).values({ clubId: A.id, tactic });
      // Forma numarası rakip kulüpte de olan bir ilk 11 oyuncusu (önceki test birini 77 yaptı;
      // eşit MY'de dizilim sırası rastgele id'ye bağlı olduğundan sabit yuva seçilmez).
      const taken = new Set(
        (await db.select().from(players).where(eq(players.clubId, B.id))).map((p) => p.shirtNumber),
      );
      const old = squad.find(
        (p) => tactic.lineup.some((s) => s.playerId === p.id) && taken.has(p.shirtNumber),
      )!;
      const id = old.id;

      // Yeni kulüpte aynı numara var: önce 409, numarayla birlikte geçer.
      const clash = await updatePlayer(id, { clubId: B.id });
      expect(clash.statusCode).toBe(409);
      expect((await playerRow(id)).clubId).toBe(A.id);
      const res = await updatePlayer(id, { clubId: B.id, shirtNumber: 88 });
      expect(res.statusCode).toBe(200);
      expect(PlayerPublicSchema.parse(res.json())).toMatchObject({ clubId: B.id, shirtNumber: 88 });
      const entry = await latestAudit("player.update");
      expect(entry.before).toEqual({ club: "Test Kulübü 1", shirtNumber: old.shirtNumber });
      expect(entry.after).toMatchObject({ club: "Test Kulübü 2", shirtNumber: 88 });

      // Eski kulübün taktiği geçerli kalır: oyuncu yok, 11 farklı oyuncu, hepsi kulüpten.
      const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, A.id));
      const repaired = TacticSchema.parse(saved!.tactic);
      const ids = repaired.lineup.map((s) => s.playerId);
      expect(ids).not.toContain(id);
      expect(repaired.bench).not.toContain(id);
      expect(new Set(ids).size).toBe(11);
      const left = new Set(squad.filter((p) => p.id !== id).map((p) => p.id));
      expect(ids.every((p) => left.has(p))).toBe(true);
      expect(repaired.formation).toBe(tactic.formation);

      const freed = await updatePlayer(id, { clubId: null });
      expect(freed.statusCode).toBe(200);
      expect(PlayerPublicSchema.parse(freed.json()).clubId).toBeNull();
      expect((await latestAudit("player.update")).after).toMatchObject({ club: "Serbest" });
    });
  });

  describe("kulüp", () => {
    it("yalnızca admin; gerekçe zorunlu; bilinmeyen kulüp 404; geçersiz renk 400", async () => {
      const body = { changes: { stadiumName: "Yeni Arena" }, reason: REASON };
      expect((await put(`/api/admin/clubs/${A.id}`, body, null)).statusCode).toBe(401);
      expect((await put(`/api/admin/clubs/${A.id}`, body, userCookie)).statusCode).toBe(403);
      expect((await updateClub(A.id, { stadiumName: "Yeni Arena" }, "")).statusCode).toBe(400);
      expect((await updateClub(A.id, { primaryColor: "kırmızı" })).statusCode).toBe(400);
      // Sahiplik ve bot durumu bu uçla değişmez.
      expect((await updateClub(A.id, { isBot: true })).statusCode).toBe(400);
      expect((await updateClub(UNKNOWN, { stadiumName: "Yeni Arena" })).statusCode).toBe(404);
    });

    it("ad, renk ve stadyum düzeltmesi kayda önceki/sonraki değerle geçer", async () => {
      const [old] = await db.select().from(clubs).where(eq(clubs.id, A.id));
      const res = await updateClub(A.id, {
        name: "Kağızman Gücü",
        shortName: old!.shortName,
        primaryColor: "#112233",
        stadiumName: "Kağızman Arena",
      });
      expect(res.statusCode).toBe(200);
      expect(ClubSchema.parse(res.json())).toMatchObject({
        id: A.id,
        name: "Kağızman Gücü",
        shortName: old!.shortName,
        ownerName: "Sahip 1",
        isBot: false,
        primaryColor: "#112233",
        stadiumName: "Kağızman Arena",
      });
      const entry = await latestAudit("club.update");
      expect(entry.target).toBe(A.id);
      expect(entry.before).toEqual({
        name: old!.name,
        primaryColor: old!.primaryColor,
        stadiumName: old!.stadiumName,
      });
      expect(entry.after).toEqual({
        name: "Kağızman Gücü",
        primaryColor: "#112233",
        stadiumName: "Kağızman Arena",
        reason: REASON,
      });

      const same = await updateClub(A.id, { name: "Kağızman Gücü" });
      expect(same.statusCode).toBe(400);
      expect(same.json().error.code).toBe("no_changes");
    });

    it("ad ve kısaltma ligde tekildir (büyük/küçük harf ayrımı olmadan)", async () => {
      const [other] = await db.select().from(clubs).where(eq(clubs.id, B.id));
      for (const changes of [
        { name: other!.name.toLocaleUpperCase("tr") },
        { shortName: other!.shortName.toLocaleLowerCase("tr") },
      ]) {
        const res = await updateClub(A.id, changes);
        expect(res.statusCode).toBe(409);
        expect(res.json().error.code).toBe("club_name_taken");
      }
      // Kendi adının yalnızca harf büyüklüğünü değiştirmek serbest.
      expect((await updateClub(A.id, { name: "KAĞIZMAN GÜCÜ" })).statusCode).toBe(200);
    });
  });

  describe("bütçe", () => {
    const adjust = (id: string, payload: unknown, cookie: string | null = adminCookie) =>
      app.inject({
        method: "POST",
        url: `/api/admin/clubs/${id}/budget`,
        headers: cookie ? { cookie } : {},
        payload: payload as object,
      });
    const budgetOf = async (id: string) =>
      (await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, id)))[0]!.budget;

    it("yalnızca admin; gerekçe zorunlu; tutar sıfır olamaz; bilinmeyen kulüp 404", async () => {
      const body = { amount: 500_000, reason: REASON };
      expect((await adjust(A.id, body, null)).statusCode).toBe(401);
      expect((await adjust(A.id, body, userCookie)).statusCode).toBe(403);
      expect((await adjust(A.id, { amount: 500_000, reason: "kısa" })).statusCode).toBe(400);
      expect((await adjust(A.id, { amount: 0, reason: REASON })).statusCode).toBe(400);
      expect((await adjust(A.id, { amount: 1.5, reason: REASON })).statusCode).toBe(400);
      expect((await adjust(UNKNOWN, body)).statusCode).toBe(404);
    });

    it("para ekler ve düşer: bütçe hareketi ve önceki/sonraki bütçeyle işlem kaydı", async () => {
      const start = await budgetOf(A.id);
      const res = await adjust(A.id, { amount: 750_000, reason: "Lige satış parası gelmedi" });
      expect(res.statusCode).toBe(200);
      expect(ClubFinanceSummarySchema.parse(res.json())).toMatchObject({
        clubId: A.id,
        budget: start + 750_000,
      });
      const [row] = await db
        .select()
        .from(budgetTransactions)
        .where(eq(budgetTransactions.kind, "adminAdjustment"));
      expect(row).toMatchObject({
        clubId: A.id,
        amount: 750_000,
        description: "Admin düzeltmesi: Lige satış parası gelmedi",
      });
      const entry = await latestAudit("club.budget");
      expect(entry).toMatchObject({ target: A.id });
      expect(entry.before).toEqual({ budget: start });
      expect(entry.after).toMatchObject({
        budget: start + 750_000,
        amount: 750_000,
        reason: "Lige satış parası gelmedi",
      });

      expect((await adjust(A.id, { amount: -250_000, reason: REASON })).statusCode).toBe(200);
      expect(await budgetOf(A.id)).toBe(start + 500_000);
    });

    it("eksi bütçe gizlenmez: özet ve ayrıntı eksi gösterir, harcanabilir tutar sıfırda kalır", async () => {
      const start = await budgetOf(B.id);
      const res = await adjust(B.id, { amount: -(start + 1_000_000), reason: REASON });
      expect(res.json()).toMatchObject({ budget: -1_000_000 });
      const cookieB = await login(app, B.email);
      const detail = ClubFinanceDetailSchema.parse(
        (
          await app.inject({
            method: "GET",
            url: `/api/clubs/${B.id}/finance`,
            headers: { cookie: cookieB },
          })
        ).json(),
      );
      expect(detail.summary.budget).toBe(-1_000_000);
      expect(detail.available).toBe(0);
      const list = await app.inject({
        method: "GET",
        url: "/api/finances",
        headers: { cookie: cookieB },
      });
      expect(
        (list.json() as { clubId: string; budget: number }[]).find((c) => c.clubId === B.id),
      ).toMatchObject({ budget: -1_000_000 });
    });
  });

  it("herkese açık işlem kaydı düzeltmeleri gösterir; gizli değer ve e-posta yok", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/audit-log",
      headers: { cookie: userCookie },
    });
    expect(res.statusCode).toBe(200);
    const page = AuditLogPageSchema.parse(res.json());
    const actions = page.entries.map((e) => e.action);
    expect(actions).toContain("player.update");
    expect(actions).toContain("club.update");
    expect(actions).toContain("club.budget");
    expect(page.entries.every((e) => e.actor?.displayName === "Lig Yöneticisi")).toBe(true);
  });
});
