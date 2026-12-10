import {
  AuctionStateSchema,
  ClubFinanceDetailSchema,
  ClubScoutSchema,
  YOUTH_SQUAD_MAX,
  YouthSquadSchema,
  type YouthSquad,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  players,
  settings,
  tactics,
} from "../db/schema";
import { contractSeasons, saleProceeds, seasonSalary } from "../domain/pricing";
import { pricingRules, runDueAuctions, settleAuctions } from "../league/auction";
import { runSeasonEnd } from "../league/season-end";
import { startSeason } from "../league/service";
import { youthIntake } from "../league/youth";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";

const DAY = 86_400_000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
type Row = typeof players.$inferSelect;

describe.runIf(HAS_TEST_DB)(
  "PAF takım: kadro, yukarı alma ve 21 yaş kuralı (gerçek veritabanı)",
  () => {
    let db: Db;
    let close: () => Promise<void>;
    let app: FastifyInstance;
    let A: TestClub;
    let B: TestClub;
    let cookieA: string;
    let cookieB: string;
    let botId: string;
    /** Sunucu saati (test ilerletir). */
    let clock = Date.now();

    const call = (
      method: "GET" | "PUT" | "POST",
      url: string,
      cookie?: string,
      payload?: unknown,
    ) =>
      app.inject({
        method,
        url,
        headers: cookie ? { cookie } : {},
        ...(payload !== undefined ? { payload: payload as object } : {}),
      });
    const squadOf = async (clubId: string, cookie: string): Promise<YouthSquad> => {
      const res = await call("GET", `/api/clubs/${clubId}/youth`, cookie);
      expect(res.statusCode).toBe(200);
      return YouthSquadSchema.parse(res.json());
    };
    const move = (cookie: string, clubId: string, playerId: string, to: "first" | "youth") =>
      call("POST", `/api/clubs/${clubId}/players/${playerId}/move`, cookie, { to });
    const decide = (cookie: string, clubId: string, playerId: string, decision: string | null) =>
      call("PUT", `/api/clubs/${clubId}/youth/decisions/${playerId}`, cookie, { decision });
    const errorCode = (res: { json: () => unknown }) =>
      (res.json() as { error: { code: string } }).error.code;
    const row = async (id: string): Promise<Row> =>
      (await db.select().from(players).where(eq(players.id, id)))[0]!;
    const squadRows = (clubId: string, squad: "first" | "paf") =>
      db
        .select()
        .from(players)
        .where(and(eq(players.clubId, clubId), eq(players.squad, squad)))
        .orderBy(asc(players.id));
    const setSetting = (key: string, value: unknown) =>
      db
        .insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } });

    beforeAll(async () => {
      ({ db, close } = await createTestDb());
      [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
      // İki kullanıcılı kulüp + iki bot.
      await setSetting("league.teams", 4);
      app = await buildApp({ db, config: testConfig, now: () => new Date(clock) });
      cookieA = await login(app, A.email);
      cookieB = await login(app, B.email);
      await startSeason(db, { startsOn: inDays(10), actor: null });
      botId = (await db.select().from(clubs).where(eq(clubs.isBot, true)))[0]!.id;
      // Sözleşme bitişleri bu dosyanın sayımlarına karışmasın.
      await db.update(players).set({ contractUntilSeason: 9 }).where(eq(players.squad, "first"));
    });

    afterAll(async () => {
      await app?.close();
      await close?.();
    });

    it("sezon başında her kulübe 12 kişilik PAF kadrosu kurulur (16–20 yaş, maaşsız)", async () => {
      const all = await db.select({ id: clubs.id }).from(clubs);
      expect(all).toHaveLength(4);
      for (const { id: clubId } of all) {
        const youth = await squadRows(clubId, "paf");
        expect(youth).toHaveLength(12);
        expect(youth.every((p) => p.age >= 16 && p.age <= 20)).toBe(true);
        expect(youth.every((p) => p.salary === 0 && p.contractUntilSeason === null)).toBe(true);
        expect(youth.some((p) => p.position === "GK")).toBe(true);
      }
      const [club] = await db.select().from(clubs).where(eq(clubs.id, A.id));
      expect(club).toMatchObject({ youthSeededSeason: 1, youthIntakeSeason: 1 });

      const own = await squadOf(A.id, cookieA);
      expect(own).toMatchObject({ clubId: A.id, season: 1, lineup: null, decisions: {} });
      expect(own.players).toHaveLength(12);
      // Başlangıç kadrosu "yeni gelen" sayılmaz; kimse bu hafta taşınmadı.
      expect(own.players.every((p) => !p.isNew && !p.movedThisWeek)).toBe(true);
      expect(own.players.map((p) => p.player.id)).toContain(A.paf);

      // Kadro herkese açık; maç kadrosu ve kararlar yalnızca sahibine.
      const seen = await squadOf(A.id, cookieB);
      expect(seen.players.map((p) => p.player.id).sort()).toEqual(
        own.players.map((p) => p.player.id).sort(),
      );
      expect(seen).toMatchObject({ lineup: null, decisions: null });
      expect((await call("GET", `/api/clubs/${A.id}/youth`)).statusCode).toBe(401);
      // A takım kadrosunda PAF oyuncusu görünmez.
      const first = (await call("GET", `/api/clubs/${A.id}`, cookieB)).json() as {
        players: { id: string }[];
      };
      expect(first.players).toHaveLength(20);

      const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "season.start"));
      // Test kulüplerinin birer PAF oyuncusu vardı: 12'ye tamamlandı; botlara 12'şer.
      expect((audit!.after as { youthSeeded: unknown }).youthSeeded).toEqual({
        clubs: 4,
        players: 11 + 11 + 12 + 12,
      });
    });

    it("maç kadrosu: 11 + yedekler kaydedilir; kadroda olmayan oyuncu reddedilir", async () => {
      const ids = (await squadOf(A.id, cookieA)).players.map((p) => p.player.id);
      const lineup = { starters: ids.slice(0, 11), bench: ids.slice(11) };
      const url = `/api/clubs/${A.id}/youth/lineup`;
      const saved = await call("PUT", url, cookieA, { lineup });
      expect(saved.statusCode).toBe(200);
      expect(YouthSquadSchema.parse(saved.json()).lineup).toEqual(lineup);
      expect((await squadOf(A.id, cookieB)).lineup).toBeNull();

      const foreign = await call("PUT", url, cookieA, {
        lineup: { starters: [...ids.slice(0, 10), A.first[0]!], bench: [] },
      });
      expect(foreign.statusCode).toBe(400);
      expect(errorCode(foreign)).toBe("invalid_lineup");
      expect((await call("PUT", url, cookieB, { lineup })).statusCode).toBe(403);
      expect(
        (await call("PUT", url, cookieA, { lineup: { starters: ids.slice(0, 5), bench: [] } }))
          .statusCode,
      ).toBe(400);
    });

    it("yukarı alma: genç sözleşme imzalar ve forma numarası alır; oyuncu başına haftada bir taşıma", async () => {
      const before = await squadOf(A.id, cookieA);
      const starter = before.lineup!.starters[0]!;
      const youth = await row(starter);
      const res = await move(cookieA, A.id, starter, "first");
      expect(res.statusCode).toBe(200);
      const after = YouthSquadSchema.parse(res.json());
      expect(after.players).toHaveLength(11);
      // İlk 11'den çıkanın yerine ilk yedek geçer.
      expect(after.lineup!.starters[0]).toBe(before.lineup!.bench[0]);
      expect(after.lineup!.bench).toEqual([]);

      const rules = await pricingRules(db);
      const promoted = await row(starter);
      expect(promoted).toMatchObject({
        squad: "first",
        salary: seasonSalary(youth.currentAbility, youth.age, rules),
        contractUntilSeason: contractSeasons(youth.age, rules),
      });
      expect(promoted.salary).toBeGreaterThan(0);
      expect(promoted.shirtNumber).not.toBeNull();
      expect(await squadRows(A.id, "first")).toHaveLength(21);

      // Aynı hafta geri gönderilemez; aynı hafta başka oyuncu taşınabilir.
      const again = await move(cookieA, A.id, starter, "youth");
      expect(again.statusCode).toBe(409);
      expect(errorCode(again)).toBe("moved_this_week");
      const there = await move(cookieA, A.id, starter, "first");
      expect(errorCode(there)).toBe("already_there");

      // Sonraki hafta PAF'a döner: sözleşmesi sürer, forma numarası boşalır, taktikten çıkar.
      clock += 7 * DAY;
      const back = await move(cookieA, A.id, starter, "youth");
      expect(back.statusCode).toBe(200);
      const returned = YouthSquadSchema.parse(back.json()).players.find(
        (p) => p.player.id === starter,
      );
      expect(returned).toMatchObject({ movedThisWeek: true });
      expect(await row(starter)).toMatchObject({
        squad: "paf",
        shirtNumber: null,
        salary: promoted.salary,
        contractUntilSeason: promoted.contractUntilSeason,
      });
    });

    it("taşıma hataları: yaş, dolu kadrolar, başkasının oyuncusu", async () => {
      expect((await move(cookieB, A.id, A.paf, "first")).statusCode).toBe(403);
      expect((await move(cookieA, A.id, B.paf, "first")).statusCode).toBe(404);

      // 21 yaşından büyük oyuncu PAF'a gönderilemez; 21 yaşındaki gönderilebilir.
      const [older, edge] = A.first as [string, string];
      await db.update(players).set({ age: 22 }).where(eq(players.id, older));
      await db.update(players).set({ age: 21 }).where(eq(players.id, edge));
      const tooOld = await move(cookieA, A.id, older, "youth");
      expect(tooOld.statusCode).toBe(409);
      expect(errorCode(tooOld)).toBe("too_old");

      // Taktikteki oyuncu PAF'a gidince kayıtlı taktikten çıkar.
      const squad = await squadRows(A.id, "first");
      const { autoPickTactic } = await import("@kagz/engine");
      const tactic = autoPickTactic(
        squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
      );
      const inLineup = tactic.lineup[5]!.playerId;
      await db.insert(tactics).values({ clubId: A.id, tactic });
      await db.update(players).set({ age: 20 }).where(eq(players.id, inLineup));
      expect((await move(cookieA, A.id, inLineup, "youth")).statusCode).toBe(200);
      const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, A.id));
      expect(saved!.tactic.lineup.some((s) => s.playerId === inLineup)).toBe(false);

      // PAF 15 kişiyle dolar.
      const count = (await squadRows(A.id, "paf")).length;
      expect(count).toBe(13);
      const fillers = (await squadRows(A.id, "first")).filter((p) => p.id !== edge).slice(0, 2);
      for (const p of fillers) {
        await db.update(players).set({ age: 19 }).where(eq(players.id, p.id));
        expect((await move(cookieA, A.id, p.id, "youth")).statusCode).toBe(200);
      }
      expect(await squadRows(A.id, "paf")).toHaveLength(YOUTH_SQUAD_MAX);
      const full = await move(cookieA, A.id, edge, "youth");
      expect(full.statusCode).toBe(409);
      expect(errorCode(full)).toBe("youth_full");

      // A takım dolu.
      await setSetting("league.squadMax", (await squadRows(A.id, "first")).length);
      const noRoom = await move(cookieA, A.id, A.paf, "first");
      expect(noRoom.statusCode).toBe(409);
      expect(errorCode(noRoom)).toBe("first_squad_full");
      await db.delete(settings).where(eq(settings.key, "league.squadMax"));
    });

    it("21 yaş kararı yalnızca sezon sonunda 21'i geçecek oyuncu için verilir", async () => {
      const youth = await squadRows(A.id, "paf");
      const young = youth.find((p) => p.age < 21)!;
      const early = await decide(cookieA, A.id, young.id, "release");
      expect(early.statusCode).toBe(409);
      expect(errorCode(early)).toBe("not_aging_out");

      await db.update(players).set({ age: 21 }).where(eq(players.id, young.id));
      const res = await decide(cookieA, A.id, young.id, "release");
      expect(res.statusCode).toBe(200);
      const squad = YouthSquadSchema.parse(res.json());
      expect(squad.decisions).toEqual({ [young.id]: "release" });
      expect(squad.players.find((p) => p.player.id === young.id)).toMatchObject({ agesOut: true });
      // Karar geri alınabilir; başkası veremez, A takım oyuncusuna verilemez.
      const undone = await decide(cookieA, A.id, young.id, null);
      expect(YouthSquadSchema.parse(undone.json()).decisions).toEqual({});
      expect((await decide(cookieB, A.id, young.id, "pool")).statusCode).toBe(403);
      // (Önceki testte bazı A takım oyuncuları PAF'a gönderildi: hâlâ A takımda olan biri seçilir.)
      const [inFirst] = await squadRows(A.id, "first");
      expect((await decide(cookieA, A.id, inFirst!.id, "pool")).statusCode).toBe(404);
      expect((await decide(cookieA, A.id, young.id, "sat")).statusCode).toBe(400);
    });

    describe("sezon sonu ve yeni sezon", () => {
      let promote: Row;
      let pool: Row;
      let release: Row;
      let botStrong: Row;
      let botWeak: Row;

      beforeAll(async () => {
        // A'nın üç genci 21 yaşında: biri kararsız (A takımda yer var), biri havuza, biri serbest.
        await db.update(players).set({ age: 18 }).where(eq(players.squad, "paf"));
        // Altyapıdan gelen (sözleşmesiz) gençler: daha önce A takıma alınıp dönen oyuncu değil.
        [promote, pool, release] = (await squadRows(A.id, "paf")).filter(
          (p) => p.contractUntilSeason === null,
        ) as [Row, Row, Row];
        for (const p of [promote, pool, release]) {
          await db.update(players).set({ age: 21 }).where(eq(players.id, p.id));
        }
        expect((await decide(cookieA, A.id, pool.id, "pool")).statusCode).toBe(200);
        expect((await decide(cookieA, A.id, release.id, "release")).statusCode).toBe(200);
        // Bot: biri kadrosunun en zayıfından iyi, diğeri değil (özellikleriyle birlikte: sezon
        // sonundaki gelişim MY'yi özelliklerden yeniden hesaplar).
        [botStrong, botWeak] = (await squadRows(botId, "paf")) as [Row, Row];
        const flat = (p: Row, value: number) =>
          Object.fromEntries(
            Object.entries(p.attributes).map(([group, keys]) => [
              group,
              Object.fromEntries(Object.keys(keys).map((k) => [k, value])),
            ]),
          ) as Row["attributes"];
        await db
          .update(players)
          .set({ age: 21, attributes: flat(botStrong, 20), currentAbility: 99, potential: 99 })
          .where(eq(players.id, botStrong.id));
        await db
          .update(players)
          .set({ age: 21, attributes: flat(botWeak, 1), currentAbility: 1, potential: 1 })
          .where(eq(players.id, botWeak.id));
        // Sezon 1'in transfer dönemleri açılıp kapanır (teklifsiz): sıradaki sezona taşmasın.
        const later = new Date(Date.now() + 90 * DAY);
        await runDueAuctions(db, later);
        await settleAuctions(db, later);
        await db.update(fixtures).set({ status: "played" });
      });

      it("21'i geçen PAF oyuncusu karara göre A takıma alınır, havuza konur ya da serbest kalır", async () => {
        const firstBefore = (await squadRows(A.id, "first")).length;
        const summary = await runSeasonEnd(db, 1, new Date(clock));
        // Özet satırı: "Ad Soyad (Kulüp)".
        const clubName = new Map(
          (await db.select({ id: clubs.id, name: clubs.name }).from(clubs)).map((c) => [
            c.id,
            c.name,
          ]),
        );
        const label = (p: Row, clubId: string) =>
          `${p.firstName} ${p.lastName} (${clubName.get(clubId)})`;
        expect([...summary!.youthAgedOut.promoted].sort()).toEqual(
          [label(promote, A.id), label(botStrong, botId)].sort(),
        );
        expect(summary!.youthAgedOut.pooled).toEqual([label(pool, A.id)]);
        expect([...summary!.youthAgedOut.released].sort()).toEqual(
          [label(release, A.id), label(botWeak, botId)].sort(),
        );

        // Kararsız: A takımda yer olduğu için A takıma alındı, sözleşmesi sıradaki sezondan başlar.
        const rules = await pricingRules(db);
        const up = await row(promote.id);
        expect(up).toMatchObject({ clubId: A.id, squad: "first", age: 22, ageOutDecision: null });
        expect(up.salary).toBe(seasonSalary(up.currentAbility, up.age, rules));
        expect(up.contractUntilSeason).toBe(1 + contractSeasons(up.age, rules));
        expect(up.shirtNumber).not.toBeNull();
        expect(await squadRows(A.id, "first")).toHaveLength(firstBefore + 1);

        // Havuza konan: kulüpten ayrıldı, sıradaki dönemde kulübü adına satışa çıkacak.
        expect(await row(pool.id)).toMatchObject({
          clubId: null,
          pooledByClubId: A.id,
          retiredSeason: null,
        });
        // Serbest bırakılan: kulüpsüz, kimse adına değil.
        expect(await row(release.id)).toMatchObject({
          clubId: null,
          pooledByClubId: null,
          retiredSeason: null,
        });
        // Bot: iyi olanı alır, zayıf olan ligden ayrılır (havuza girmez).
        expect(await row(botStrong.id)).toMatchObject({ clubId: botId, squad: "first" });
        expect(await row(botWeak.id)).toMatchObject({ clubId: null, retiredSeason: 1 });
        // PAF'ta 21'den büyük kimse kalmadı.
        const youth = await db.select().from(players).where(eq(players.squad, "paf"));
        expect(youth.filter((p) => p.clubId !== null).every((p) => p.age <= 21)).toBe(true);

        const [audit] = await db
          .select()
          .from(auditLog)
          .where(eq(auditLog.action, "season.end"))
          .orderBy(desc(auditLog.id));
        expect(audit!.after).toMatchObject({
          youthPromoted: summary!.youthAgedOut.promoted,
          youthPooled: summary!.youthAgedOut.pooled,
          youthReleased: summary!.youthAgedOut.released,
        });
      });

      /** Yeni sezon başlamadan önceki PAF kadro sayıları. */
      const before = new Map<string, number>();

      it("yeni sezon başlar; yeni gençler yaz transfer dönemi kapanınca gelecek", async () => {
        for (const clubId of [A.id, B.id, botId]) {
          before.set(clubId, (await squadRows(clubId, "paf")).length);
        }
        await startSeason(db, { startsOn: inDays(100), actor: null });
        // Henüz gelmediler: avcı havuzu kapanmadan gençlerin kalitesi belli olmaz.
        for (const clubId of [A.id, B.id, botId]) {
          expect(await squadRows(clubId, "paf")).toHaveLength(before.get(clubId)!);
        }
        const [club] = await db.select().from(clubs).where(eq(clubs.id, B.id));
        expect(club).toMatchObject({ youthSeededSeason: 1, youthIntakeSeason: 1 });
        expect((await squadOf(B.id, cookieB)).season).toBe(2);
        // Avcı kartı: avcının getireceği genç (seviye 1: 3) ve kadroyu tamamlayacak dolgu tahmini.
        const scout = ClubScoutSchema.parse(
          (await call("GET", `/api/clubs/${B.id}/scout`, cookieB)).json(),
        );
        const staying = (await squadRows(B.id, "paf")).filter((p) => p.age < 21).length;
        expect(scout.outlook).toMatchObject({
          intakeCount: 3,
          fillCount: Math.max(0, YOUTH_SQUAD_MAX - staying - 3),
          fillAveragePotential: 55,
        });
      });

      it("havuza konan genç kulübü adına satılır: bedeli kesintiden sonra eski kulübüne yatar", async () => {
        const [summer] = await db
          .select()
          .from(auctions)
          .where(and(eq(auctions.season, 2), eq(auctions.kind, "summer")));
        await runDueAuctions(db, summer!.startsAt);
        const [lot] = await db.select().from(auctionLots).where(eq(auctionLots.playerId, pool.id));
        expect(lot).toMatchObject({ origin: "youth", sellerClubId: A.id, status: "open" });
        // Genç de ligin havuzuyla birlikte dalgalardan birinde çıkar.
        clock = lot!.opensAt.getTime() + 3_600_000;
        expect((await row(pool.id)).pooledByClubId).toBeNull();
        const [freeLot] = await db
          .select()
          .from(auctionLots)
          .where(eq(auctionLots.playerId, release.id));
        expect(freeLot).toMatchObject({ origin: "free", sellerClubId: null });

        const state = AuctionStateSchema.parse((await call("GET", "/api/auction", cookieB)).json());
        expect(state.lots.find((l) => l.id === lot!.id)).toMatchObject({ sellerClubId: A.id });
        const bid = (cookie: string) =>
          call("POST", `/api/auction/lots/${lot!.id}/bids`, cookie, { amount: lot!.basePrice });
        // Eski kulübü kendi gencine teklif veremez.
        expect(errorCode(await bid(cookieA))).toBe("own_player");
        expect((await bid(cookieB)).statusCode).toBe(200);

        const budgetA = (await db.select().from(clubs).where(eq(clubs.id, A.id)))[0]!.budget;
        await settleAuctions(db, new Date(summer!.endsAt.getTime() + 1));
        expect(await row(pool.id)).toMatchObject({ clubId: B.id, squad: "first" });
        const levy = 0.15;
        const [sale] = await db
          .select()
          .from(budgetTransactions)
          .where(
            and(eq(budgetTransactions.clubId, A.id), eq(budgetTransactions.kind, "transferSale")),
          );
        expect(sale).toMatchObject({ amount: saleProceeds(lot!.basePrice, levy), season: 2 });
        expect((await db.select().from(clubs).where(eq(clubs.id, A.id)))[0]!.budget).toBe(
          budgetA + saleProceeds(lot!.basePrice, levy),
        );
        // Teklif almayan serbest genç ligden ayrılır.
        expect(await row(release.id)).toMatchObject({ clubId: null, retiredSeason: 2 });
        expect(
          await db
            .select()
            .from(players)
            .where(and(isNull(players.clubId), isNull(players.retiredSeason))),
        ).toEqual([]);

        // Dönem kapanınca altyapıdan 16–17 yaşında gençler gelir: önce avcının gençleri (seviye
        // 1: 3 genç), sonra kadro dolgu gençlerle 15'e tamamlanır.
        let fillerTotal = 0;
        for (const clubId of [A.id, B.id, botId]) {
          const youth = await squadRows(clubId, "paf");
          const room = YOUTH_SQUAD_MAX - before.get(clubId)!;
          expect(youth).toHaveLength(YOUTH_SQUAD_MAX);
          const fresh = youth.filter((p) => p.youthIntakeSeason === 2);
          expect(fresh).toHaveLength(room);
          expect(fresh.every((p) => p.age >= 16 && p.age <= 17 && p.salary === 0)).toBe(true);
          expect(fresh.filter((p) => !p.youthFiller)).toHaveLength(Math.min(3, room));
          expect(youth.filter((p) => p.youthFiller).every((p) => p.youthIntakeSeason === 2)).toBe(
            true,
          );
          fillerTotal += fresh.filter((p) => p.youthFiller).length;
        }
        expect(fillerTotal).toBeGreaterThan(0);
        const own = await squadOf(B.id, cookieB);
        const roomB = YOUTH_SQUAD_MAX - before.get(B.id)!;
        expect(own.players.filter((p) => p.isNew)).toHaveLength(roomB);
        expect(own.players.filter((p) => p.isFiller)).toHaveLength(roomB - Math.min(3, roomB));
        // Sezonda bir kez gelir.
        const [club] = await db.select().from(clubs).where(eq(clubs.id, B.id));
        expect(club).toMatchObject({ youthIntakeSeason: 2 });
        const [closed] = await db
          .select()
          .from(auditLog)
          .where(eq(auditLog.action, "auction.close"))
          .orderBy(desc(auditLog.id));
        expect((closed!.after as { youthIntake: { players: number } }).youthIntake.players).toBe(
          (await db.select().from(players)).filter((p) => p.youthIntakeSeason === 2).length,
        );
        expect((closed!.after as { youthIntake: { fillers: number } }).youthIntake.fillers).toBe(
          fillerTotal,
        );
      });

      it("dolgu genç lige satılamaz; bırakılınca havuza girmez, ligden ayrılır", async () => {
        // A'nın iki genci dolgu olarak işaretlenir (bu ligde A'ya dolgu gelmeyebilir).
        const [promoted, released] = (await squadRows(A.id, "paf")).filter(
          (p) => p.youthIntakeSeason === 2,
        ) as [Row, Row];
        await db
          .update(players)
          .set({ youthFiller: true })
          .where(inArray(players.id, [promoted.id, released.id]));
        // A takıma alınınca sözleşme imzalar ama lige satılamaz; satış fiyatı da görünmez.
        expect((await move(cookieA, A.id, promoted.id, "first")).statusCode).toBe(200);
        const sale = await call("POST", `/api/clubs/${A.id}/players/${promoted.id}/sale`, cookieA);
        expect(sale.statusCode).toBe(409);
        expect(errorCode(sale)).toBe("youth_filler");
        const wages = ClubFinanceDetailSchema.parse(
          (await call("GET", `/api/clubs/${A.id}/finance`, cookieA)).json(),
        ).wages;
        // Kilitli dolgu işaretlidir (ekran nedenini söyler) ve satış fiyatı dönmez.
        expect(wages.find((w) => w.playerId === promoted.id)).toMatchObject({ youthFiller: true });
        expect(wages.find((w) => w.playerId === promoted.id)?.quickSalePrice).toBeUndefined();
        // 21 yaşını geçince kilit kalkar.
        await db.update(players).set({ age: 22 }).where(eq(players.id, promoted.id));
        const unlocked = ClubFinanceDetailSchema.parse(
          (await call("GET", `/api/clubs/${A.id}/finance`, cookieA)).json(),
        ).wages.find((w) => w.playerId === promoted.id);
        expect(unlocked?.quickSalePrice).toBeGreaterThan(0);
        expect(unlocked?.youthFiller).toBeUndefined();
        await db.update(players).set({ age: promoted.age }).where(eq(players.id, promoted.id));

        const res = await call(
          "POST",
          `/api/clubs/${A.id}/players/${released.id}/release`,
          cookieA,
        );
        expect(res.statusCode).toBe(200);
        expect(await row(released.id)).toMatchObject({ clubId: null, retiredSeason: 2 });
      });

      it("sonraki alımda dolgu genç avcının gencine yer kaplamaz: en zayıf dolgular ayrılır", async () => {
        // B'nin dolu kadrosunda 5 dolgu genç var (işaretlenir): avcının 3 gencine yer gerekir.
        const marked = (await squadRows(B.id, "paf")).slice(0, 5).map((p) => p.id);
        await db.update(players).set({ youthFiller: true }).where(inArray(players.id, marked));
        const squad = await squadRows(B.id, "paf");
        expect(squad).toHaveLength(YOUTH_SQUAD_MAX);
        const fillers = squad
          .filter((p) => p.youthFiller)
          .sort((x, y) => x.currentAbility - y.currentAbility || (x.id < y.id ? -1 : 1));
        expect(fillers.length).toBeGreaterThanOrEqual(5);
        const scouted = Math.min(3, YOUTH_SQUAD_MAX - (squad.length - fillers.length));
        const leaving = fillers.slice(0, Math.min(fillers.length, scouted));
        expect(leaving).toHaveLength(3);

        const arrivals = await youthIntake(db, 3, new Date(clock));
        const after = await squadRows(B.id, "paf");
        expect(after).toHaveLength(YOUTH_SQUAD_MAX);
        const fresh = after.filter((p) => p.youthIntakeSeason === 3);
        expect(fresh).toHaveLength(scouted);
        expect(fresh.every((p) => !p.youthFiller)).toBe(true);
        for (const p of leaving) {
          expect(await row(p.id)).toMatchObject({ clubId: null, retiredSeason: 3 });
        }
        // Kalan dolgular yerinde.
        const kept = new Set(after.map((p) => p.id));
        for (const p of fillers.slice(leaving.length)) expect(kept.has(p.id)).toBe(true);
        expect(arrivals.fillersLeft).toBeGreaterThanOrEqual(leaving.length);
      });
    });
  },
);
