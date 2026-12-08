import { autoPickTactic, minutesPlayed } from "@kagz/engine";
import {
  ClubDetailSchema,
  PlayerProfileSchema,
  SECRET_PLAYER_FIELDS,
  TradeBoardSchema,
  type Competition,
  type PlayerPublic,
} from "@kagz/shared";
import { and, asc, eq, inArray, like } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  clubs,
  emailOutbox,
  fixtures,
  inboxMessages,
  matchEvents,
  matchInputs,
  matches,
  playingTimeRequests,
  players,
  settings,
  tactics,
} from "../db/schema";
import { injuredAt } from "../domain/discipline";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { clubPlayingTimeRequests, playingTimeRequestsOf, updatePlayingTime } from "./playing-time";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Bir tarafın maçı: ilk 11, maç kadrosunda olmayanlar, oyuna girenler. */
interface Side {
  eleven?: string[];
  /** Maç kadrosunda olmayanlar (ör. o maçta henüz kulüpte olmayan oyuncu). */
  missing?: string[];
  /** Oyuncu değişiklikleri: [giren, çıkan, dakika]. */
  subs?: [string, string, number][];
}

describe.runIf(HAS_TEST_DB)("süre isteyen oyuncu (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let ownerA: string;
  let ownerB: string;
  let cookieA: string;
  let cookieB: string;
  /** A'nın yedekte oturan iyi oyuncusu (MY 90; ilk 11 MY 70) ve ikinci bir yedeği (MY 50). */
  let star: string;
  let second: string;
  let round = 0;
  let tick = -100_000;
  const T0 = Date.now();

  const ownerOf = async (clubId: string) =>
    (await db.select({ id: clubs.ownerUserId }).from(clubs).where(eq(clubs.id, clubId)))[0]!.id!;
  const nameOf = async (playerId: string) => {
    const [p] = await db
      .select({ firstName: players.firstName, lastName: players.lastName })
      .from(players)
      .where(eq(players.id, playerId));
    return `${p!.firstName} ${p!.lastName}`;
  };
  const labels = async (clubId: string) =>
    (
      await db
        .select({ playerId: playingTimeRequests.playerId })
        .from(playingTimeRequests)
        .where(eq(playingTimeRequests.clubId, clubId))
    )
      .map((r) => r.playerId)
      .sort();
  const labelOf = async (playerId: string) =>
    (
      await db.select().from(playingTimeRequests).where(eq(playingTimeRequests.playerId, playerId))
    )[0];
  const inbox = (userId: string) =>
    db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.userId, userId), like(inboxMessages.key, "playingTime:%")))
      .orderBy(asc(inboxMessages.id));
  const setPlayer = (id: string, set: Partial<typeof players.$inferInsert>) =>
    db.update(players).set(set).where(eq(players.id, id));
  const entries = (ids: readonly string[]) =>
    ids.map((playerId, slot) => ({
      slot,
      playerId,
      shirtNumber: null,
      name: "",
      position: "CM",
    }));
  /** Maç kadrosu (kilitteki gibi): kulübün A takımından sakat ve cezalı olmayanlar. */
  const matchSquadOf = async (clubId: string, missing: readonly string[], at: Date) =>
    (
      await db
        .select()
        .from(players)
        .where(and(eq(players.clubId, clubId), eq(players.squad, "first")))
    )
      .filter((p) => !injuredAt(p, at) && p.suspendedMatches === 0 && !missing.includes(p.id))
      .map((p) => ({ id: p.id }));

  /**
   * A (ev) ile B'nin (deplasman) bir maçı: kayıtlar elle yazılır (ilk 11, maç kadrosu, oyuncu
   * değişiklikleri) ve maç kesinleşmiş gibi etiketler güncellenir. Maçlar sırayla ileri tarihlidir.
   */
  async function play(
    opts: {
      home?: Side;
      away?: Side;
      competition?: Competition;
      season?: number;
      forfeit?: boolean;
    } = {},
  ): Promise<{ id: string; at: Date }> {
    const { home = {}, away = {}, competition = "league", season = 1, forfeit = false } = opts;
    tick += 60;
    const at = new Date(T0 + ++round * 1000);
    const id = await addFixture(db, A.id, B.id, tick, "played", round);
    await db.update(fixtures).set({ competition, season, forfeit }).where(eq(fixtures.id, id));
    await db.insert(matches).values({
      fixtureId: id,
      homeScore: forfeit ? 3 : 1,
      awayScore: 0,
      stats: {} as never,
      lineups: forfeit
        ? ({ home: [], away: [] } as never)
        : {
            home: entries(home.eleven ?? A.first.slice(0, 11)),
            away: entries(away.eleven ?? B.first.slice(0, 11)),
          },
      engineInput: {},
      positions: [],
    });
    if (!forfeit) {
      await db.insert(matchInputs).values({
        fixtureId: id,
        input: {
          home: { players: await matchSquadOf(A.id, home.missing ?? [], at) },
          away: { players: await matchSquadOf(B.id, away.missing ?? [], at) },
        } as never,
      });
      const subs = [
        ...(home.subs ?? []).map((s) => ({ side: "home", s })),
        ...(away.subs ?? []).map((s) => ({ side: "away", s })),
      ];
      if (subs.length) {
        await db.insert(matchEvents).values(
          subs.map(({ side, s: [playerId, targetPlayerId, minute] }, seq) => ({
            fixtureId: id,
            seq,
            t: minute * 60,
            minute,
            type: "substitution",
            side,
            playerId,
            targetPlayerId,
            snapshot: {} as never,
          })),
        );
      }
    }
    await updatePlayingTime(
      db,
      { id, season, competition, homeClubId: A.id, awayClubId: B.id },
      at,
    );
    return { id, at };
  }
  /** Art arda `n` lig maçı (yıldız yedekte, hiç oynamaz); sonuncusunu döner. */
  async function playMany(n: number, opts: Parameters<typeof play>[0] = {}) {
    let last = await play(opts);
    for (let i = 1; i < n; i++) last = await play(opts);
    return last;
  }

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 3)) as [TestClub, TestClub, TestClub];
    app = await buildApp({ db, config: testConfig });
    ownerA = await ownerOf(A.id);
    ownerB = await ownerOf(B.id);
    cookieA = await login(app, A.email);
    cookieB = await login(app, B.email);
    star = A.first[11]!;
    second = A.first[12]!;
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  beforeEach(async () => {
    await db.delete(fixtures);
    await db.delete(playingTimeRequests);
    await db.delete(inboxMessages);
    await db.delete(emailOutbox);
    await db.delete(tactics);
    await db.delete(settings).where(like(settings.key, "playingTime.%"));
    await db.update(clubs).set({ isBot: false, ownerUserId: ownerA }).where(eq(clubs.id, A.id));
    // Yıldız A'nın A takımında; herkes sağlam, cezasız ve standart kişilikte.
    await setPlayer(star, { clubId: A.id, squad: "first" });
    await db
      .update(players)
      .set({
        injuredMatches: 0,
        injuredUntil: null,
        suspendedMatches: 0,
        personality: "standard",
        currentAbility: 70,
      })
      .where(inArray(players.id, [...A.first, ...B.first]));
    // A'nın ilk 11'i (ve B'nin herkesi) MY 70; A'nın yedekleri 50, yıldız 90.
    await db
      .update(players)
      .set({ currentAbility: 50 })
      .where(inArray(players.id, A.first.slice(11)));
    await setPlayer(star, { currentAbility: 90 });
  });

  it("son 4 lig maçında oynamayan iyi oyuncu etiket alır; menajere tek mesaj gider", async () => {
    // İlk 3 maçta kimse istemez: kulüp yeterince lig maçı oynamadı.
    await playMany(3);
    expect(await labels(A.id)).toEqual([]);
    expect(await inbox(ownerA)).toEqual([]);

    const fourth = await play();
    // Yalnızca yıldız: diğer yedekler ilk 11 ortalamasının (70) altında; B'de herkes eşit (70).
    expect(await labels(A.id)).toEqual([star]);
    expect(await labels(B.id)).toEqual([]);
    expect(await labelOf(star)).toMatchObject({ clubId: A.id, fixtureId: fourth.id });
    expect((await labelOf(star))!.since.toISOString()).toBe(fourth.at.toISOString());

    const name = await nameOf(star);
    const messages = await inbox(ownerA);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      topic: "squad",
      key: `playingTime:${fourth.id}`,
      title: `${name} süre istiyor`,
      path: "/club",
    });
    expect(messages[0]!.body).toContain("en az 45 dakika");
    // E-posta kuyruğuna da girer (saatlik toplu e-posta); rakibin menajerine bir şey gitmez.
    const outbox = await db.select().from(emailOutbox);
    expect(outbox.map((o) => ({ userId: o.userId, key: o.key, topic: o.topic }))).toEqual([
      { userId: ownerA, key: `playingTime:${fourth.id}`, topic: "squad" },
    ]);
    expect(await inbox(ownerB)).toEqual([]);

    // Oynamamaya devam ederse etiket durur: an değişmez, mesaj yinelenmez.
    await play();
    expect((await labelOf(star))!.since.toISOString()).toBe(fourth.at.toISOString());
    expect((await labelOf(star))!.fixtureId).toBe(fourth.id);
    expect(await inbox(ownerA)).toHaveLength(1);
  });

  it("aynı maçta birden çok oyuncu isterse tek mesajda yazılır", async () => {
    await setPlayer(second, { currentAbility: 85 });
    const { id } = await playMany(4);
    expect(await labels(A.id)).toEqual([star, second].sort());
    const messages = await inbox(ownerA);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      key: `playingTime:${id}`,
      title: "2 oyuncun süre istiyor",
    });
    // MY sırasıyla: önce yıldız (90), sonra ikinci (85).
    expect(messages[0]!.body).toContain(`${await nameOf(star)} ve ${await nameOf(second)} son lig`);
  });

  it("bir lig maçında en az 45 dakika oynayınca kalkar; azı yetmez", async () => {
    await playMany(4);
    expect(await labels(A.id)).toEqual([star]);

    // 60. dakikada girer (30 dakika): etiket durur.
    await play({ home: { subs: [[star, A.first[10]!, 60]] } });
    expect(await labels(A.id)).toEqual([star]);
    // 40. dakikada girer (50 dakika): kalkar.
    await play({ home: { subs: [[star, A.first[10]!, 40]] } });
    expect(await labels(A.id)).toEqual([]);

    // Yeniden yedekte: son 4 maçta toplam 45 dakikayı bulduğu sürece istemez.
    await playMany(2);
    expect(await labels(A.id)).toEqual([]);
    // Art arda 4 maç oynamayınca yeniden ister; yeni maçın mesajı ayrıca gider.
    await play();
    const again = await play();
    expect(await labels(A.id)).toEqual([star]);
    expect((await labelOf(star))!.fixtureId).toBe(again.id);
    expect((await inbox(ownerA)).map((m) => m.key).at(-1)).toBe(`playingTime:${again.id}`);
    expect(await inbox(ownerA)).toHaveLength(2);

    // İlk 11'de başlayıp 45. dakikada çıkarsa (tam 45 dakika) da kalkar.
    await play({
      home: {
        eleven: [...A.first.slice(0, 10), star],
        subs: [[A.first[10]!, star, 45]],
      },
    });
    expect(await labels(A.id)).toEqual([]);
  });

  it("sakatlanınca kalkar (kupa maçında da); ceza etiketi kaldırmaz, cezalı oyuncu yeni etiket almaz", async () => {
    await playMany(4);
    expect(await labels(A.id)).toEqual([star]);

    // Cezalı: maç kadrosunda yok, etiketi durur.
    await setPlayer(star, { suspendedMatches: 1 });
    await play();
    expect(await labels(A.id)).toEqual([star]);
    expect((await playingTimeRequestsOf(db, [star], new Date())).has(star)).toBe(true);
    await setPlayer(star, { suspendedMatches: 0 });

    // Sakat: okurken hemen görünmez olur, kulübün sonraki resmi maçında (kupa) satır silinir.
    await setPlayer(star, { injuredUntil: new Date(Date.now() + 30 * DAY) });
    expect((await playingTimeRequestsOf(db, [star], new Date())).has(star)).toBe(false);
    expect(await labels(A.id)).toEqual([star]);
    await play({ competition: "cup" });
    expect(await labels(A.id)).toEqual([]);

    // Sakatken ve cezalıyken kaçırdığı maçlar için istemez: dönünce 4 maç kadroda olması gerekir.
    await play();
    await setPlayer(star, { injuredUntil: null, suspendedMatches: 1 });
    await play();
    await setPlayer(star, { suspendedMatches: 0 });
    await playMany(3);
    expect(await labels(A.id)).toEqual([]);
    await play();
    expect(await labels(A.id)).toEqual([star]);
  });

  it("kupa maçı etiket vermez ve oynanan dakika etiketi kaldırmaz", async () => {
    await playMany(3);
    await play({ competition: "cup" });
    expect(await labels(A.id)).toEqual([]);
    await play();
    expect(await labels(A.id)).toEqual([star]);
    // Kupada 90 dakika oynasa da etiket durur (kural: lig maçında 45 dakika).
    await play({ competition: "cup", home: { eleven: [...A.first.slice(0, 10), star] } });
    expect(await labels(A.id)).toEqual([star]);
    // Kupa maçı son 4 lig maçına sayılmaz: ligde hâlâ hiç oynamadı.
    await play({ competition: "playoff" });
    expect(await labels(A.id)).toEqual([star]);
  });

  it("kulüpten ayrılan ya da PAF'a inen oyuncunun etiketi kalkar", async () => {
    await playMany(4);
    expect(await labels(A.id)).toEqual([star]);

    // PAF'a indi: hemen görünmez, sonraki maçta silinir.
    await setPlayer(star, { squad: "paf" });
    expect((await playingTimeRequestsOf(db, [star], new Date())).size).toBe(0);
    await play();
    expect(await labels(A.id)).toEqual([]);

    // Yeniden etiket alır (PAF'tayken kaçırdığı maç sayılmaz), sonra B'ye gider.
    await setPlayer(star, { squad: "first" });
    await playMany(4);
    expect(await labels(A.id)).toEqual([star]);
    await setPlayer(star, { clubId: B.id });
    expect((await playingTimeRequestsOf(db, [star], new Date())).size).toBe(0);
    expect((await clubPlayingTimeRequests(db, [A.id, B.id], new Date())).size).toBe(0);
    await play();
    expect(await labelOf(star)).toBeUndefined();
  });

  it("yeni gelen oyuncu, gelmeden önceki maçlar için süre istemez; eski kulüpten kalan satır yenilenir", async () => {
    // Yıldız B'ye gitti ama A henüz maç oynamadı: satır A'da kaldı (görünmez).
    await playMany(4);
    await setPlayer(star, { clubId: B.id });
    const stale = await labelOf(star);
    expect(stale).toMatchObject({ clubId: A.id });

    // B'de (herkes MY 70, yıldız 90) ilk 3 maçta istemez: kulübün önceki maçlarında yoktu.
    await playMany(3);
    expect(await labelOf(star)).toBeUndefined();
    expect(await labels(B.id)).toEqual([]);
    const fourth = await play();
    expect(await labelOf(star)).toMatchObject({ clubId: B.id, fixtureId: fourth.id });
    expect((await inbox(ownerB)).map((m) => m.key)).toEqual([`playingTime:${fourth.id}`]);

    // Eski kulüpten kalmış satır varken yeni kulüpte etiket alırsa satır yeni kulübe geçer.
    await db
      .update(playingTimeRequests)
      .set({ clubId: C.id })
      .where(eq(playingTimeRequests.playerId, star));
    expect((await playingTimeRequestsOf(db, [star], new Date())).size).toBe(0);
    const fifth = await play();
    expect(await labelOf(star)).toMatchObject({ clubId: B.id, fixtureId: fifth.id });
    expect((await playingTimeRequestsOf(db, [star], new Date())).has(star)).toBe(true);
  });

  it("medya düşkünü oyuncuda 3 maç yeter", async () => {
    await setPlayer(star, { personality: "mediaDarling" });
    await setPlayer(second, { currentAbility: 85 });
    await playMany(2);
    expect(await labels(A.id)).toEqual([]);
    const third = await play();
    expect(await labels(A.id)).toEqual([star]);
    const fourth = await play();
    expect(await labels(A.id)).toEqual([star, second].sort());
    const messages = await inbox(ownerA);
    expect(messages.map((m) => m.key)).toEqual([
      `playingTime:${third.id}`,
      `playingTime:${fourth.id}`,
    ]);
    expect(messages[1]!.title).toBe(`${await nameOf(second)} süre istiyor`);
  });

  it("kural sayıları ayardan okunur", async () => {
    await db.insert(settings).values([
      { key: "playingTime.matches", value: 2 },
      { key: "playingTime.minMinutes", value: 20 },
    ]);
    // 2 maçta toplam 20 dakika: az değil.
    await play({ home: { subs: [[star, A.first[10]!, 80]] } });
    await play({ home: { subs: [[star, A.first[10]!, 80]] } });
    expect(await labels(A.id)).toEqual([]);
    // Son 2 maçta toplam 10 dakika: ister.
    await play();
    expect(await labels(A.id)).toEqual([star]);
    expect((await inbox(ownerA))[0]!.body).toContain("en az 20 dakika");
    // 20 dakika oynayınca kalkar.
    await play({ home: { subs: [[star, A.first[10]!, 70]] } });
    expect(await labels(A.id)).toEqual([]);
  });

  it("bot ya da menajersiz kulüpte etiket verilmez; kalan etiketler silinir", async () => {
    await db.update(clubs).set({ isBot: true }).where(eq(clubs.id, A.id));
    await playMany(4);
    expect(await labels(A.id)).toEqual([]);
    expect(await inbox(ownerA)).toEqual([]);

    await db.update(clubs).set({ isBot: false }).where(eq(clubs.id, A.id));
    await play();
    expect(await labels(A.id)).toEqual([star]);
    // Menajer ayrıldı: kulübün sonraki maçında etiketler silinir.
    await db.update(clubs).set({ ownerUserId: null }).where(eq(clubs.id, A.id));
    await play({ competition: "cup" });
    expect(await labels(A.id)).toEqual([]);
    await play();
    expect(await labels(A.id)).toEqual([]);
    expect(await inbox(ownerA)).toHaveLength(1);
  });

  it("hükmen biten maç ve önceki sezonun maçları sayılmaz; dostluk maçı hiçbir şeyi değiştirmez", async () => {
    // Önceki sezondan 3 maç + bu sezon 3 maç: yetmez.
    await playMany(3);
    await playMany(3, { season: 2 });
    expect(await labels(A.id)).toEqual([]);
    // Hükmen biten maç (oynanmadı) sayılmaz.
    await play({ season: 2, forfeit: true });
    expect(await labels(A.id)).toEqual([]);
    await play({ season: 2 });
    expect(await labels(A.id)).toEqual([star]);

    // Sezon değişince etiket durur (yaz transfer döneminde takas tahtasında görünür).
    await play({
      season: 3,
      competition: "friendly",
      home: { eleven: [...A.first.slice(0, 10), star] },
    });
    expect(await labels(A.id)).toEqual([star]);
    // Dostluk maçı sakatlanan oyuncunun satırını da silmez (okurken zaten görünmez).
    await setPlayer(star, { injuredMatches: 1 });
    await play({ season: 3, competition: "friendly" });
    expect(await labels(A.id)).toEqual([star]);
    expect((await playingTimeRequestsOf(db, [star], new Date())).size).toBe(0);
    await setPlayer(star, { injuredMatches: 0 });
    // Yeni sezonun ilk lig maçında oynarsa kalkar.
    await play({ season: 3, home: { eleven: [...A.first.slice(0, 10), star] } });
    expect(await labels(A.id)).toEqual([]);
  });

  it("kadro, oyuncu profili ve takas tahtası etiketi gösterir; gizli değer sızmaz", async () => {
    const { at } = await playMany(4);
    const since = at.toISOString();
    const flagged = (list: PlayerPublic[]) =>
      list.filter((p) => p.wantsPlayingTime).map((p) => [p.id, p.wantsPlayingTime!.since]);

    // Kadro (herkese açık).
    const squad = await app.inject({ method: "GET", url: `/api/clubs/${A.id}` });
    expect(squad.statusCode).toBe(200);
    expect(flagged(ClubDetailSchema.parse(squad.json()).players)).toEqual([[star, since]]);
    const other = await app.inject({ method: "GET", url: `/api/clubs/${B.id}` });
    expect(flagged(ClubDetailSchema.parse(other.json()).players)).toEqual([]);

    // Oyuncu profili (başka kulübün menajeri de görür).
    const profile = await app.inject({
      method: "GET",
      url: `/api/players/${star}`,
      headers: { cookie: cookieB },
    });
    expect(profile.statusCode).toBe(200);
    expect(PlayerProfileSchema.parse(profile.json()).player.wantsPlayingTime).toEqual({ since });
    const plain = await app.inject({
      method: "GET",
      url: `/api/players/${second}`,
      headers: { cookie: cookieB },
    });
    expect(PlayerProfileSchema.parse(plain.json()).player.wantsPlayingTime).toBeUndefined();

    // Takas tahtası: karşı tarafta da kendi tarafında da.
    const fromB = await app.inject({
      method: "GET",
      url: `/api/clubs/${B.id}/trades/board/${A.id}`,
      headers: { cookie: cookieB },
    });
    expect(fromB.statusCode).toBe(200);
    const boardB = TradeBoardSchema.parse(fromB.json());
    expect(flagged(boardB.partner.players.map((p) => p.player))).toEqual([[star, since]]);
    expect(flagged(boardB.own.players.map((p) => p.player))).toEqual([]);
    const fromA = await app.inject({
      method: "GET",
      url: `/api/clubs/${A.id}/trades/board/${B.id}`,
      headers: { cookie: cookieA },
    });
    const boardA = TradeBoardSchema.parse(fromA.json());
    expect(flagged(boardA.own.players.map((p) => p.player))).toEqual([[star, since]]);

    for (const res of [squad, profile, fromB, fromA]) {
      for (const secret of SECRET_PLAYER_FIELDS) expect(res.body).not.toContain(`"${secret}"`);
    }

    // Sosyal akış ve troll bot malzemesi: kulübe göre adlarıyla.
    const material = await clubPlayingTimeRequests(db, [A.id, B.id, A.id], new Date());
    expect([...material.keys()]).toEqual([A.id]);
    expect(material.get(A.id)).toEqual([
      { playerId: star, clubId: A.id, name: await nameOf(star), since: at },
    ]);
  });

  it("maç günü işi: etiket maç kesinleşince verilir (yayındayken sızmaz), oynayınca kalkar", async () => {
    await db.insert(settings).values([
      { key: "playingTime.matches", value: 1 },
      { key: "playingTime.mediaDarlingMatches", value: 1 },
    ]);
    const ownerC = await ownerOf(C.id);
    await db.delete(inboxMessages).where(eq(inboxMessages.userId, ownerC));
    const squad = await db
      .select({
        id: players.id,
        position: players.position,
        currentAbility: players.currentAbility,
      })
      .from(players)
      .where(and(eq(players.clubId, C.id), eq(players.squad, "first")))
      .orderBy(asc(players.shirtNumber));
    // Kulübün en iyi oyuncusu yapılan bir stoper, kadro dışı bırakılır.
    const best = squad.find((p) => p.position === "CB")!.id;
    await setPlayer(best, { currentAbility: 99 });
    const saveTactic = async (pool: typeof squad) => {
      const tactic = autoPickTactic(pool);
      await db
        .insert(tactics)
        .values({ clubId: C.id, tactic })
        .onConflictDoUpdate({ target: tactics.clubId, set: { tactic } });
      return tactic;
    };
    /** Oyuncunun maçta oynadığı dakika (maç kayıtlarından). */
    const minutesIn = async (fixtureId: string, playerId: string) => {
      const [match] = await db.select().from(matches).where(eq(matches.fixtureId, fixtureId));
      const events = await db
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.fixtureId, fixtureId))
        .orderBy(asc(matchEvents.seq));
      return (
        minutesPlayed(events as Parameters<typeof minutesPlayed>[0], match!.lineups)[playerId] ?? 0
      );
    };
    const statusOf = async (id: string) =>
      (await db.select().from(fixtures).where(eq(fixtures.id, id)))[0]!;

    const out = await saveTactic(squad.filter((p) => p.id !== best));
    expect(out.lineup.map((s) => s.playerId)).not.toContain(best);
    expect(out.bench).not.toContain(best);
    const first = await addFixture(db, C.id, B.id, 30, "scheduled", 901, "playing-time-1");
    const kickoff = (await statusOf(first)).scheduledAt.getTime();

    // Maç yayında: sonuç açıklanmadı, etiket de yok.
    await runMatchday(db, { now: new Date(kickoff - MINUTE), broadcast: true });
    expect((await statusOf(first)).status).toBe("live");
    expect(await labels(C.id)).toEqual([]);
    expect(await inbox(ownerC)).toEqual([]);

    const end = await runMatchday(db, { now: new Date(kickoff + 180 * MINUTE), broadcast: true });
    expect(end.failed).toEqual([]);
    expect((await statusOf(first)).status).toBe("played");
    // Kadro dışıydı; yine de oyuna girdiyse (otomatik değişiklik) dakikasına göre.
    const sat = (await minutesIn(first, best)) < 45;
    expect(sat).toBe(true);
    expect((await labels(C.id)).includes(best)).toBe(sat);
    expect((await inbox(ownerC)).map((m) => m.key)).toEqual([`playingTime:${first}`]);
    const club = await app.inject({ method: "GET", url: `/api/clubs/${C.id}` });
    const shown = ClubDetailSchema.parse(club.json()).players.find((p) => p.id === best)!;
    expect(shown.wantsPlayingTime).toBeDefined();

    // Sonraki lig maçında ilk 11'de: en az 45 dakika oynadıysa etiket kalkar.
    const picked = await saveTactic(
      squad.map((p) => (p.id === best ? { ...p, currentAbility: 99 } : p)),
    );
    expect(picked.lineup.map((s) => s.playerId)).toContain(best);
    const next = await addFixture(db, B.id, C.id, 24 * 60, "scheduled", 902, "playing-time-2");
    const nextKickoff = (await statusOf(next)).scheduledAt.getTime();
    const after = await runMatchday(db, { now: new Date(nextKickoff + MINUTE) });
    expect(after.failed).toEqual([]);
    expect((await statusOf(next)).status).toBe("played");
    expect(await minutesIn(next, best)).toBeGreaterThan(0);
    const [row] = await db.select().from(players).where(eq(players.id, best));
    const cleared =
      (await minutesIn(next, best)) >= 45 || injuredAt(row!, new Date(nextKickoff + MINUTE));
    expect((await labels(C.id)).includes(best)).toBe(!cleared);
    // İlk maçın mesajı yinelenmez.
    expect((await inbox(ownerC)).filter((m) => m.key === `playingTime:${first}`)).toHaveLength(1);
  });
});
