import {
  type MatchdaySpeeds,
  HeadToHeadSchema,
  ManagerProfileSchema,
  TournamentHistorySchema,
  TournamentOverviewSchema,
  TournamentSchema,
  WalletSchema,
  tournamentFills,
  tournamentRounds,
  type MatchStats,
  type Tournament,
  type TournamentTie,
} from "@kagz/shared";
import cronParser from "cron-parser";
import { and, eq, inArray, like } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  matchInputs,
  matches,
  news,
  players,
  seasons,
  tournaments,
} from "../db/schema";
import { walletTransactions } from "../db/schema-social";
import { hashSeed } from "../domain/commit-reveal";
import { drawTournament } from "../domain/tournament-draw";
import { runMatchday } from "../jobs/matchday";
import { getSetting } from "../settings/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { fixtureManagers } from "./managers";
import { dayIn } from "./season-redraw";
import { recordTournamentResult, tournamentTitlesOf } from "./tournament";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const TIMEZONE = "Europe/Istanbul";

describe.runIf(HAS_TEST_DB)("Salı Turnuvası (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let all: TestClub[];
  /** J bot kulüp (sahibi duruyor: katılamadığı denenir). */
  let J: TestClub;
  const cookies = new Map<string, string>();
  const owners = new Map<string, string>();
  let adminCookie: string;
  /** İlk turnuva günü (Salı 21:00, lig saatiyle); sonraki haftalar `week(n)`. */
  let T0: number;
  let clock = Date.now();
  /** 4 kulüplük turnuvaya girenler (sonraki turnuvada öncelik denemesi için). */
  let firstParticipants: string[] = [];
  let firstId = "";

  const week = (n: number) => T0 + n * WEEK;
  const iso = (ms: number) => new Date(ms).toISOString();
  const call = (method: "GET" | "POST" | "PUT", url: string, cookie?: string, payload?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: cookie ? { cookie } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const errorOf = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string; message: string } }).error;
  const ok = (res: { statusCode: number; json: () => unknown }): Tournament => {
    expect(res.statusCode).toBe(200);
    return TournamentSchema.parse(res.json());
  };
  const join = (club: TestClub) =>
    call("POST", `/clubs/${club.id}/tournament/join`, cookies.get(club.id));
  const leave = (club: TestClub) =>
    call("POST", `/clubs/${club.id}/tournament/leave`, cookies.get(club.id));
  const overview = async () => {
    const res = await call("GET", "/tournament", cookies.get(all[0]!.id));
    expect(res.statusCode).toBe(200);
    return TournamentOverviewSchema.parse(res.json());
  };
  const byId = async (id: string) =>
    ok(await call("GET", `/tournaments/${id}`, cookies.get(all[0]!.id)));
  const history = async () =>
    TournamentHistorySchema.parse(
      (await call("GET", "/tournaments", cookies.get(all[0]!.id))).json(),
    );
  /** Maç günü işi, `at` anında; hata vermediği de denetlenir. */
  const run = async (at: number, broadcast = false) => {
    clock = at;
    const summary = await runMatchday(db, { now: new Date(at), broadcast });
    expect(summary.failed).toEqual([]);
    return summary;
  };
  const addOfficial = async (
    home: TestClub,
    away: TestClub,
    at: number,
    round: number,
    competition: "league" | "cup" = "league",
  ) => {
    const [row] = await db
      .insert(fixtures)
      .values({
        season: 1,
        round,
        competition,
        homeClubId: home.id,
        awayClubId: away.id,
        scheduledAt: new Date(at),
        seed: `resmi-${round}`,
        seedHash: hashSeed(`resmi-${round}`),
      })
      .returning({ id: fixtures.id });
    return row!.id;
  };
  const snapshot = (clubIds: string[]) =>
    db
      .select({
        id: players.id,
        condition: players.condition,
        conditionAt: players.conditionAt,
        injuredUntil: players.injuredUntil,
        injuredMatches: players.injuredMatches,
        suspendedMatches: players.suspendedMatches,
        yellowCards: players.yellowCards,
      })
      .from(players)
      .where(inArray(players.clubId, clubIds))
      .orderBy(players.id);
  const money = async () =>
    (await db.select({ id: budgetTransactions.id }).from(budgetTransactions)).length;
  const wallet = async (clubId: string) =>
    WalletSchema.parse((await call("GET", "/wallet", cookies.get(clubId))).json());
  /** Kesinleşen eşleşmenin kazananı skora, berabereyse penaltılara göredir. */
  const expectDecided = (tie: TournamentTie) => {
    expect(tie.status).toBe("played");
    const { score, penalties } = tie;
    expect(score).not.toBeNull();
    if (score!.home !== score!.away) {
      expect(penalties).toBeNull();
      expect(tie.winnerClubId).toBe(score!.home > score!.away ? tie.homeClubId : tie.awayClubId);
    } else {
      // Berabere biten maç uzatmasız penaltılara gider.
      expect(penalties).not.toBeNull();
      expect(penalties!.home).not.toBe(penalties!.away);
      expect(tie.winnerClubId).toBe(
        penalties!.home > penalties!.away ? tie.homeClubId : tie.awayClubId,
      );
    }
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    all = await seedTestLeague(db, 10);
    J = all[9]!;
    await db.update(clubs).set({ isBot: true }).where(eq(clubs.id, J.id));
    for (const row of await db.select({ id: clubs.id, owner: clubs.ownerUserId }).from(clubs)) {
      owners.set(row.id, row.owner!);
    }
    // İlk turnuva: bugünden en az iki gün sonraki ilk Salı 21:00.
    T0 = cronParser
      .parseExpression("0 21 * * 2", { currentDate: new Date(Date.now() + 2 * DAY), tz: TIMEZONE })
      .next()
      .toDate()
      .getTime();
    // Süren sezon: geçen ay başladı, son resmi maçı çok ileride.
    await db.insert(seasons).values({
      season: 1,
      startsOn: dayIn(TIMEZONE, new Date(T0 - 30 * DAY)),
      drawSeed: "test",
    });
    await addOfficial(all[0]!, all[1]!, T0 + 60 * DAY, 30);
    app = await buildApp({
      db,
      config: testConfig,
      now: () => new Date(clock),
      liveTickMs: 0,
      liveWatchPresence: false,
    });
    for (const club of all) cookies.set(club.id, await login(app, club.email));
    adminCookie = await login(app, await addAdmin(db));
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon içinde sıradaki Salı'nın kaydı açılır: tohum gizli, özeti açık", async () => {
    expect(await getSetting(db, "league.timezone")).toBe(TIMEZONE);
    expect(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: TIMEZONE,
        weekday: "long",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(T0)),
    ).toBe("Tuesday 21:00");
    expect((await call("GET", "/tournament")).statusCode).toBe(401);

    const summary = await run(T0 - 2 * DAY);
    expect(summary.tournaments).toMatchObject({ drawn: [], cancelled: [] });
    expect(summary.tournaments.opened).not.toBeNull();
    const page = await overview();
    expect(page.current).toMatchObject({
      id: summary.tournaments.opened,
      season: 1,
      status: "open",
      cancelReason: null,
      startsAt: iso(T0),
      entryClosesAt: iso(T0 - HOUR),
      entrants: [],
      size: null,
      participantClubIds: [],
      ties: [],
      championClubId: null,
      seed: null,
    });
    expect(page.current!.seedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(page.last).toBeNull();
    expect(page.rules).toEqual({
      entryCloseMinutes: 60,
      speed: 2,
      roundGapMinutes: 3,
      prizeWinner: 1500,
      prizeFinalist: 500,
    });
    // Aynı turnuva iki kez açılmaz.
    expect((await run(T0 - 2 * DAY + MIN)).tournaments.opened).toBeNull();
    expect(await db.select().from(tournaments)).toHaveLength(1);
    expect(await history()).toEqual([]);
  });

  it("katıl ve vazgeç: yalnızca kulübün sahibi; bot katılamaz; yinelenince bir şey değişmez", async () => {
    const [A, B] = all as [TestClub, TestClub];
    let t = ok(await join(A));
    expect(t.entrants).toEqual([{ clubId: A.id, joinedAt: iso(clock), selected: null }]);
    expect(ok(await join(A)).entrants).toHaveLength(1);
    // Başkasının kulübü adına olmaz.
    expect(
      (await call("POST", `/clubs/${B.id}/tournament/join`, cookies.get(A.id))).statusCode,
    ).toBe(403);
    expect(
      (await call("POST", `/clubs/${B.id}/tournament/leave`, cookies.get(A.id))).statusCode,
    ).toBe(403);
    const bot = await join(J);
    expect(bot.statusCode).toBe(409);
    expect(errorOf(bot).code).toBe("not_eligible");
    t = ok(await leave(A));
    expect(t.entrants).toEqual([]);
    expect(ok(await leave(A)).entrants).toEqual([]);
  });

  it("3'ten az kulüp katılırsa oynanmaz; kayıt kapanınca katılınamaz, sıradaki hafta açılır", async () => {
    const [A, B, C] = all as [TestClub, TestClub, TestClub];
    for (const club of [A, B]) ok(await join(club));
    const id = (await overview()).current!.id;

    // Kayıt saati doldu (iş henüz çalışmadı): katılma ve vazgeçme kapalı.
    clock = T0 - HOUR;
    for (const res of [await join(C), await leave(A)]) {
      expect(res.statusCode).toBe(409);
      expect(errorOf(res).code).toBe("tournament_closed");
    }

    const summary = await run(T0 - HOUR);
    expect(summary.tournaments.cancelled).toEqual([id]);
    expect(summary.tournaments.drawn).toEqual([]);
    const cancelled = await byId(id);
    expect(cancelled).toMatchObject({
      status: "cancelled",
      cancelReason: "tooFew",
      size: null,
      ties: [],
      participantClubIds: [],
    });
    expect(cancelled.entrants.map((e) => e.clubId).sort()).toEqual([A.id, B.id].sort());
    expect(cancelled.entrants.every((e) => e.selected === null)).toBe(true);
    // Tohum açıklandı ve baştan yayımlanan özete uyuyor.
    expect(hashSeed(cancelled.seed!)).toBe(cancelled.seedHash);
    expect(await db.select().from(fixtures).where(eq(fixtures.competition, "tournament"))).toEqual(
      [],
    );
    // Aynı çalışmada sıradaki haftanın kaydı açıldı.
    const next = (await overview()).current!;
    expect(next).toMatchObject({ id: summary.tournaments.opened, status: "open", entrants: [] });
    expect(next.startsAt).toBe(iso(week(1)));
    expect(await history()).toEqual([]);
    expect((await call("GET", "/tournaments/yok", cookies.get(A.id))).statusCode).toBe(404);
  });

  it("o gün resmi maç varsa oynanmaz; maç günü olan Salı atlanır", async () => {
    const [A, B, C, D, , , , H, I] = all as TestClub[];
    for (const club of [A!, B!, C!, D!]) ok(await join(club));
    const id = (await overview()).current!.id;
    // Kayıt açıldıktan sonra o Salı'ya (ve sonraki Salı'ya) resmi maç kondu.
    const clashes = [
      await addOfficial(H!, I!, week(1) + 2 * HOUR, 31),
      await addOfficial(I!, H!, week(2) + 2 * HOUR, 1, "cup"),
    ];

    const summary = await run(week(1) - HOUR);
    expect(summary.tournaments.cancelled).toEqual([id]);
    expect(await byId(id)).toMatchObject({
      status: "cancelled",
      cancelReason: "matchday",
      ties: [],
    });
    // Sonraki Salı da maç günü: kayıt bir sonraki haftaya açılır.
    const next = (await overview()).current!;
    expect(next.id).toBe(summary.tournaments.opened);
    expect(next.startsAt).toBe(iso(week(3)));
    await db.delete(fixtures).where(inArray(fixtures.id, clashes));
  });

  it("4 kulüplük turnuva, canlı yayında: admin hızı 15x yapar, sonuç gizli, etkisiz; şampiyona jeton ve haber", async () => {
    const four = all.slice(0, 4);
    const start = week(3);
    clock = start - 2 * DAY;
    for (const club of four) ok(await join(club));
    const id = (await overview()).current!.id;
    firstId = id;
    // Admin bu turnuvayı 15x yapar: yanıtta, kurallarda ve işlem kaydında görünür.
    const setSpeed = (speed: number, target = id, cookie = adminCookie) =>
      call("PUT", `/admin/tournaments/${target}/speed`, cookie, { speed });
    const panel = async () =>
      (await call("GET", "/admin/matchday-speeds", adminCookie)).json<MatchdaySpeeds>().tournament;
    expect(await panel()).toMatchObject({ id, speed: 2, live: 0 });
    expect((await setSpeed(15, id, cookies.get(four[0]!.id)!)).statusCode).toBe(403);
    expect((await setSpeed(15, "yok")).statusCode).toBe(404);
    expect((await setSpeed(15)).json()).toMatchObject({ id, speed: 15, live: 0 });
    expect((await overview()).rules.speed).toBe(15);
    const clubIds = four.map((c) => c.id);
    const before = await snapshot(clubIds);
    const moneyBefore = await money();

    // --- Kura ---
    let summary = await run(start - HOUR, true);
    expect(summary.tournaments).toEqual({ opened: null, drawn: [id], cancelled: [] });
    let t = await byId(id);
    expect(t).toMatchObject({ status: "drawn", size: 4, championClubId: null });
    expect(hashSeed(t.seed!)).toBe(t.seedHash);
    // Kura, açıklanan tohumdan yeniden hesaplanır.
    const draw = drawTournament({
      startsAt: new Date(start),
      seed: t.seed!,
      entrants: clubIds.map((clubId) => ({ clubId, lastPlayedAt: null })),
    })!;
    expect(t.participantClubIds).toEqual(draw.order);
    expect(t.entrants.every((e) => e.selected)).toBe(true);
    firstParticipants = t.participantClubIds;
    expect(t.ties.map((x) => [x.round, x.slot, x.homeClubId, x.awayClubId, x.status])).toEqual([
      ["semiFinal", 0, draw.order[0], draw.order[1], "scheduled"],
      ["semiFinal", 1, draw.order[2], draw.order[3], "scheduled"],
    ]);
    expect(t.ties.every((x) => x.scheduledAt === iso(start) && x.score === null)).toBe(true);
    const [logged] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "tournament.draw"), eq(auditLog.target, id)));
    expect(logged!.after).toMatchObject({ seed: t.seed, order: draw.order, left: draw.left });
    const semis = t.ties.map((x) => x.fixtureId);
    const rows = await db.select().from(fixtures).where(inArray(fixtures.id, semis));
    expect(rows.every((f) => f.competition === "tournament" && f.season === 1)).toBe(true);
    // Kayıt kapandı.
    expect(errorOf(await join(all[5]!)).code).toBe("tournament_closed");

    // --- Kilit: tarafsız saha, uzatmasız penaltılar, sakatlık yok ---
    summary = await run(start - 30 * MIN, true);
    expect([...summary.locked].sort()).toEqual([...semis].sort());
    const inputs = await db.select().from(matchInputs).where(inArray(matchInputs.fixtureId, semis));
    for (const { input } of inputs) {
      expect(input.config).toMatchObject({ penaltyShootout: true, homeAdvantage: 0 });
      expect(input.config?.extraTimeSeconds).toBeUndefined();
      expect(input.home.staff?.injuryRisk).toBe(0);
      expect(input.away.staff?.injuryRisk).toBe(0);
    }

    // --- Yayın: 15x, sonuç gizli ---
    summary = await run(start - MIN, true);
    expect([...summary.started].sort()).toEqual([...semis].sort());
    const live = await db.select().from(matches).where(inArray(matches.fixtureId, semis));
    for (const m of live) expect(m.liveSpeedChanges).toEqual([{ realMs: 0, speed: 15 }]);
    clock = start + 30_000;
    t = (await overview()).current!;
    expect(t.id).toBe(id);
    for (const tie of t.ties) {
      expect(tie).toMatchObject({
        status: "live",
        score: null,
        penalties: null,
        winnerClubId: null,
      });
    }
    // Menajer hızı değiştiremez; adminin maç günü hızı turnuva maçına uygulanmaz.
    const locked = await call(
      "POST",
      `/matches/${semis[0]}/live/speed`,
      cookies.get(t.ties[0]!.homeClubId),
      { action: "request" },
    );
    expect(locked.statusCode).toBe(409);
    expect(errorOf(locked).code).toBe("speed_locked");
    expect(errorOf(locked).message).toContain("Salı Turnuvası");
    const room = await app.liveRooms.open(semis[0]!);
    expect(room).toMatchObject({ adminSpeed: 15, fixedSpeed: true });
    // Süren turnuvada hız değişir: yayındaki iki maç hemen geçer.
    expect((await setSpeed(5)).json()).toMatchObject({ speed: 5, live: 2 });
    for (const m of await db.select().from(matches).where(inArray(matches.fixtureId, semis))) {
      expect(m.liveSpeedChanges).toEqual([
        { realMs: 0, speed: 15 },
        { realMs: 30_000, speed: 5 },
      ]);
    }
    await setSpeed(15);
    const speedLog = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "tournament.speed"));
    expect(speedLog.map((l) => l.after)).toEqual([
      { speed: 15, liveFixtures: 0 },
      { speed: 5, liveFixtures: 2 },
      { speed: 15, liveFixtures: 2 },
    ]);
    expect(
      (
        await call(
          "PUT",
          `/admin/matchday-speeds/${dayIn(TIMEZONE, new Date(start))}`,
          adminCookie,
          { speed: 5 },
        )
      ).statusCode,
    ).toBe(404);

    // --- Yarı finaller biter (15x: iki dakika), final 3 dakika sonraya yazılır ---
    summary = await run(start + 5 * MIN, true);
    expect(summary.played.map((p) => p.fixtureId).sort()).toEqual([...semis].sort());
    t = await byId(id);
    expect(t.status).toBe("drawn");
    expect(t.ties).toHaveLength(3);
    const [s0, s1, final] = t.ties as [TournamentTie, TournamentTie, TournamentTie];
    expectDecided(s0);
    expectDecided(s1);
    expect(final).toMatchObject({
      round: "final",
      slot: 0,
      homeClubId: s0.winnerClubId,
      awayClubId: s1.winnerClubId,
      scheduledAt: iso(start + 8 * MIN),
      status: "scheduled",
    });

    // --- Final ---
    summary = await run(start + 7 * MIN, true);
    expect(summary.started).toEqual([final.fixtureId]);
    summary = await run(start + 13 * MIN, true);
    expect(summary.played.map((p) => p.fixtureId)).toEqual([final.fixtureId]);
    // Turnuva bitti: aynı çalışmada sıradaki haftanın kaydı açıldı.
    expect(summary.tournaments.opened).not.toBeNull();
    const page = await overview();
    expect(page.current).toMatchObject({ status: "open", startsAt: iso(week(4)) });
    t = page.last!;
    expect(t.id).toBe(id);
    const decided = t.ties[2]!;
    expectDecided(decided);
    const champion = decided.winnerClubId!;
    const runnerUp = champion === decided.homeClubId ? decided.awayClubId : decided.homeClubId;
    expect(t).toMatchObject({
      status: "finished",
      championClubId: champion,
      runnerUpClubId: runnerUp,
    });

    // Ödül yalnızca jeton: şampiyona 1500, finalde kaybedene 500 (menajerin cüzdanına).
    const startBalance = await getSetting(db, "betting.startBalance");
    for (const [clubId, prize] of [
      [champion, 1500],
      [runnerUp, 500],
    ] as const) {
      const w = await wallet(clubId);
      expect(w.balance).toBe(startBalance + prize);
      expect(w.transactions.filter((x) => x.kind === "tournament")).toEqual([
        expect.objectContaining({ amount: prize, refId: id }),
      ]);
    }
    const loser = firstParticipants.find((c) => c !== champion && c !== runnerUp)!;
    expect((await wallet(loser)).transactions.filter((x) => x.kind === "tournament")).toEqual([]);
    // Şampiyon haber akışında.
    const headlines = await db.select().from(news).where(like(news.title, "Salı Turnuvası%"));
    expect(headlines).toHaveLength(1);
    expect(headlines[0]).toMatchObject({
      kind: "headline",
      source: "system",
      clubIds: [champion, runnerUp],
      fixtureId: decided.fixtureId,
    });
    // Oyunculara ve kasaya hiçbir etkisi yok.
    expect(await snapshot(clubIds)).toEqual(before);
    expect(await money()).toBe(moneyBefore);
    // Geçmişte ve kulübün şampiyonluk sayacında.
    expect(await history()).toEqual([
      {
        id,
        season: 1,
        startsAt: iso(start),
        status: "finished",
        size: 4,
        participantCount: 4,
        championClubId: champion,
        runnerUpClubId: runnerUp,
      },
    ]);
    const titles = await tournamentTitlesOf(db);
    expect([...titles.keys()]).toEqual([champion]);
    expect(titles.get(champion)).toEqual([
      { tournamentId: id, season: 1, startsAt: new Date(start) },
    ]);
  });

  it("8 kulüplük turnuva: yer yetmezse uzun süredir oynamayan girer; penaltılar, hükmen, menajer sayfası", async () => {
    const nine = all.slice(0, 9);
    const start = week(4);
    clock = start - 2 * DAY;
    for (const club of nine) ok(await join(club));
    const id = (await overview()).current!.id;

    let summary = await run(start - HOUR);
    expect(summary.tournaments.drawn).toEqual([id]);
    let t = await byId(id);
    expect(t.size).toBe(8);
    // Geçen turnuvada oynamayan beş kulüp kesin girer; dışarıda kalan geçen turnuvada oynayanlardan.
    const left = t.entrants.filter((e) => e.selected === false).map((e) => e.clubId);
    expect(left).toHaveLength(1);
    expect(firstParticipants).toContain(left[0]);
    for (const clubId of all.slice(4, 9).map((c) => c.id)) {
      expect(t.participantClubIds).toContain(clubId);
    }
    expect(t.ties.map((x) => [x.round, x.slot])).toEqual([
      ["quarterFinal", 0],
      ["quarterFinal", 1],
      ["quarterFinal", 2],
      ["quarterFinal", 3],
    ]);
    const [q0, q1, q2, q3] = t.ties as [TournamentTie, TournamentTie, TournamentTie, TournamentTie];

    // Çeyrek final 1: berabere biten maç (elle yazılan kayıt) penaltılarla deplasmana gider.
    await db.insert(matches).values({
      fixtureId: q0.fixtureId,
      homeScore: 1,
      awayScore: 1,
      penaltiesHome: 3,
      penaltiesAway: 4,
      stats: {} as MatchStats,
      lineups: { home: [], away: [] },
      engineInput: {},
      positions: [],
      ...(await fixtureManagers(db, q0)),
    });
    await db.update(fixtures).set({ status: "played" }).where(eq(fixtures.id, q0.fixtureId));
    await db.transaction(async (tx) =>
      recordTournamentResult(
        tx as unknown as Db,
        { id: q0.fixtureId, homeClubId: q0.homeClubId, awayClubId: q0.awayClubId },
        new Date(clock),
      ),
    );
    // Çeyrek final 2: admin hükmen bitirir (oynanmamış sayılamaz: eşleşmenin kazananı olmalı).
    const cancel = (body: object) =>
      call("POST", `/admin/fixtures/${q1.fixtureId}/cancel`, adminCookie, body);
    expect((await cancel({ mode: "void", reason: "Deneme: oynanmamış sayılsın" })).statusCode).toBe(
      409,
    );
    expect(
      (await cancel({ mode: "forfeit", winner: "home", reason: "Deneme: hükmen galibiyet" }))
        .statusCode,
    ).toBe(200);
    t = await byId(id);
    expect(t.ties[0]).toMatchObject({
      status: "played",
      score: { home: 1, away: 1 },
      penalties: { home: 3, away: 4 },
      winnerClubId: q0.awayClubId,
    });
    expect(t.ties[1]).toMatchObject({ status: "played", winnerClubId: q1.homeClubId });
    expect(t.ties).toHaveLength(4);

    // Kalan iki çeyrek final oynanır: yarı finaller 3 dakika sonraya, sabit tabloya göre.
    summary = await run(start);
    expect(summary.played.map((p) => p.fixtureId).sort()).toEqual(
      [q2.fixtureId, q3.fixtureId].sort(),
    );
    t = await byId(id);
    expect(t.ties).toHaveLength(6);
    expectDecided(t.ties[2]!);
    expectDecided(t.ties[3]!);
    expect(t.ties.slice(4).map((x) => [x.round, x.slot, x.homeClubId, x.awayClubId])).toEqual([
      ["semiFinal", 0, q0.awayClubId, q1.homeClubId],
      ["semiFinal", 1, t.ties[2]!.winnerClubId, t.ties[3]!.winnerClubId],
    ]);
    expect(t.ties.slice(4).every((x) => x.scheduledAt === iso(start + 3 * MIN))).toBe(true);

    summary = await run(start + 3 * MIN);
    expect(summary.played).toHaveLength(2);
    summary = await run(start + 6 * MIN);
    expect(summary.played).toHaveLength(1);
    t = await byId(id);
    expect(t.ties).toHaveLength(7);
    for (const tie of t.ties.slice(4)) expectDecided(tie);
    const final = t.ties[6]!;
    expect(final).toMatchObject({ round: "final", scheduledAt: iso(start + 6 * MIN) });
    expect(t).toMatchObject({ status: "finished", championClubId: final.winnerClubId });
    expect((await history()).map((h) => h.id)).toEqual([id, firstId]);

    // Menajer sayfası: şampiyonluk ayrı listede; turnuva maçı resmi sayılara girmez.
    const viewer = cookies.get(all[0]!.id);
    const championOwner = owners.get(t.championClubId!)!;
    const profile = ManagerProfileSchema.parse(
      (await call("GET", `/managers/${championOwner}`, viewer)).json(),
    );
    expect(profile.record.played).toBe(0);
    expect(profile.titles).toEqual([]);
    expect(profile.tournamentTitles).toContainEqual({
      tournamentId: id,
      season: 1,
      startsAt: iso(start),
      clubId: t.championClubId,
    });
    // İkili geçmiş: turnuva maçı kendi satırında (penaltılarla biten maç skora göre beraberlik).
    const h2h = HeadToHeadSchema.parse(
      (
        await call(
          "GET",
          `/managers/${owners.get(q0.homeClubId)}/head-to-head/${owners.get(q0.awayClubId)}`,
          viewer,
        )
      ).json(),
    );
    expect(h2h.record.played).toBe(0);
    expect(h2h.recent).toEqual([]);
    expect(h2h.friendly?.played ?? 0).toBe(0);
    expect(h2h.tournament!.played).toBeGreaterThanOrEqual(1);
    expect(h2h.tournament!.draws).toBeGreaterThanOrEqual(1);
  });

  /** Kaydı açar, turnuvayı finale kadar oynatır (yayınsız: tur o an kesinleşir). */
  const playOut = async (entrants: TestClub[], start: number) => {
    clock = start - 2 * DAY;
    for (const club of entrants) ok(await join(club));
    const id = (await overview()).current!.id;
    expect((await run(start - HOUR)).tournaments.drawn).toEqual([id]);
    const drawn = await byId(id);
    const [log] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, "tournament.draw"), eq(auditLog.target, id)));
    for (const min of [0, 3, 6]) await run(start + min * MIN);
    const t = await byId(id);
    for (const tie of t.ties) expectDecided(tie);
    const rounds = tournamentRounds(t.size!).map((r) => t.ties.filter((x) => x.round === r));
    const fills = tournamentFills(t.participantClubIds, rounds);
    // Son maç finaldir ve şampiyonu belirler.
    expect(rounds.at(-1)).toHaveLength(1);
    expect(t).toMatchObject({
      status: "finished",
      championClubId: rounds.at(-1)![0]!.winnerClubId,
    });
    expect((await history())[0]).toMatchObject({ id, participantCount: entrants.length });
    return { drawn, t, rounds, fills, log: log!.after as Record<string, unknown> };
  };

  it("tek sayıda katılım, ligde bot yok: rastgele biri bay geçer, herkes oynar", async () => {
    // J bot ama bu sezon ligde oynamıyor: rakip olmaz.
    const { drawn, t, rounds, fills, log } = await playOut(all.slice(0, 5), week(5));
    expect(drawn).toMatchObject({ size: 8, status: "drawn" });
    expect(drawn.entrants.every((e) => e.selected)).toBe(true);
    expect(drawn.participantClubIds).toHaveLength(5);
    expect(drawn.ties.map((x) => [x.round, x.slot])).toEqual([
      ["quarterFinal", 0],
      ["quarterFinal", 1],
    ]);
    const bye = drawn.participantClubIds[4]!;
    expect(log).toMatchObject({ bye });
    expect(log).not.toHaveProperty("bot");
    // Çeyrek final 2 maç + bay, yarı final 1 maç + bay (başkası), final.
    expect(rounds.map((r) => r.length)).toEqual([2, 1, 1]);
    expect(fills[0]).toMatchObject({ byeClubId: bye, botClubId: null });
    expect(fills[1]!.byeClubId).not.toBeNull();
    expect(fills[1]!.byeClubId).not.toBe(bye);
    expect(t.ties.flatMap((x) => [x.homeClubId, x.awayClubId])).not.toContain(J.id);
    const headline = await db
      .select({ body: news.body })
      .from(news)
      .where(eq(news.fixtureId, t.ties.at(-1)!.fixtureId));
    expect(headline[0]!.body).toContain("5 kulübün katıldığı");
  });

  it("tek sayıda katılım, ligde bot var: tek kalan botla oynar; bot ödül almaz", async () => {
    // J bu sezon ligde (ve gerçek botlar gibi sahipsiz).
    await addOfficial(J, all[1]!, T0 + 61 * DAY, 32);
    await db.update(clubs).set({ ownerUserId: null }).where(eq(clubs.id, J.id));
    const three = all.slice(0, 3);
    const { drawn, t, rounds, log } = await playOut(three, week(6));
    expect(drawn.size).toBe(4);
    expect(drawn.participantClubIds).toHaveLength(3);
    expect(drawn.participantClubIds).not.toContain(J.id);
    expect(drawn.ties.map((x) => [x.homeClubId, x.awayClubId])).toEqual([
      [drawn.participantClubIds[0], drawn.participantClubIds[1]],
      [drawn.participantClubIds[2], J.id],
    ]);
    expect(log).toMatchObject({ bot: J.id });
    expect(log).not.toHaveProperty("bye");
    expect(rounds.map((r) => r.length)).toEqual([2, 1]);
    // Ödül yalnızca menajerli finalistlere.
    const paid = await db
      .select({ userId: walletTransactions.userId })
      .from(walletTransactions)
      .where(and(eq(walletTransactions.kind, "tournament"), eq(walletTransactions.refId, t.id)));
    const finalists = [t.championClubId!, t.runnerUpClubId!].filter((id) => id !== J.id);
    expect(paid.map((p) => p.userId).sort()).toEqual(finalists.map((id) => owners.get(id)!).sort());
  });

  it("tek bot çeyrek finalde kullanıldıysa yarı finalde tek kalan bay geçer", async () => {
    const { rounds, fills } = await playOut(all.slice(0, 5), week(7));
    expect(rounds.map((r) => r.length)).toEqual([3, 1, 1]);
    expect(fills[0]).toMatchObject({ botClubId: J.id, byeClubId: null });
    expect(fills[1]!.botClubId).toBeNull();
    expect(fills[1]!.byeClubId).not.toBeNull();
    // Çeyrek finalde botla oynayan yarı finalde bir daha tek kalmaz.
    expect(fills[1]!.byeClubId).not.toBe(fills[0]!.oddClubId);
    expect(fills[1]!.byeClubId).not.toBe(J.id);
  });

  it("sezon bittiyse kayıt kapanırken iptal edilir ve yenisi açılmaz", async () => {
    const start = week(8);
    const open = (await overview()).current!;
    expect(open).toMatchObject({ status: "open", startsAt: iso(start) });
    clock = start - 2 * DAY;
    for (const club of all.slice(0, 4)) ok(await join(club));
    await db
      .update(seasons)
      .set({ endedAt: new Date(clock) })
      .where(eq(seasons.season, 1));

    const summary = await run(start - HOUR);
    expect(summary.tournaments).toEqual({ opened: null, drawn: [], cancelled: [open.id] });
    expect(await byId(open.id)).toMatchObject({ status: "cancelled", cancelReason: "seasonOver" });
    const page = await overview();
    expect(page.current).toBeNull();
    expect(page.last).not.toBeNull();
    // Sezon dışında katılınacak turnuva yok.
    expect(errorOf(await join(all[0]!)).code).toBe("tournament_closed");
    expect((await run(start + DAY)).tournaments.opened).toBeNull();
  });
});
