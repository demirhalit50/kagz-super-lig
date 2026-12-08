import { CupSchema, FixtureSchema, type Cup } from "@kagz/shared";
import { and, eq, like } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  budgetTransactions,
  cupRounds,
  cupTies,
  fixtures,
  matchInputs,
  matches,
  seasons,
  settings,
} from "../db/schema";
import { drawOrder } from "../domain/fixture-draw";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { cupDrawSeed, cupUnderdog } from "./cup";
import { startSeason } from "./service";

const STARTS_ON = "2027-03-01";

describe.runIf(HAS_TEST_DB)("lig kupası (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let clubsOf: TestClub[];
  let cookie: string;
  let adminCookie: string;

  const cup = async (query = ""): Promise<Cup> => {
    const res = await app.inject({ method: "GET", url: `/api/cup${query}`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    return CupSchema.parse(res.json());
  };
  /** Kupa turunun maçlarını şimdiye çekip oynatır (lig maçları ileri tarihte kalır). */
  const playCupRound = async (round: number) => {
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() - 60_000) })
      .where(and(eq(fixtures.competition, "cup"), eq(fixtures.round, round)));
    return runMatchday(db);
  };
  const istanbul = (d: string) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(d));

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    clubsOf = await seedTestLeague(db, 6);
    await db.insert(settings).values([
      { key: "league.teams", value: 6 },
      { key: "auction.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, clubsOf[0]!.email);
    adminCookie = await login(app, await addAdmin(db));
    await startSeason(db, { startsOn: STARTS_ON, actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("sezon başında takvim ve 1. tur kurası: 6 takım → 3 maç + 1 şanslı kaybeden, yarı final, final", async () => {
    const c = await cup();
    expect(c.season).toBe(1);
    expect(c.rounds.map((r) => r.round)).toEqual(["firstRound", "semiFinal", "final"]);
    // 10 haftalık sezonda turlar 3., 5. ve 8. haftadan sonra.
    expect(c.rounds.map((r) => r.afterLeagueRound)).toEqual([3, 5, 8]);
    const leagueDates = await db
      .select({ round: fixtures.round, at: fixtures.scheduledAt })
      .from(fixtures)
      .where(eq(fixtures.competition, "league"));
    for (const r of c.rounds) {
      // Ligin o haftasından sonraki Perşembe 21:00 (İstanbul).
      expect(istanbul(r.scheduledAt)).toBe("Thursday 21:00");
      const week = leagueDates.find((d) => d.round === r.afterLeagueRound)!.at.getTime();
      expect(Date.parse(r.scheduledAt)).toBeGreaterThan(week);
      expect(Date.parse(r.scheduledAt) - week).toBeLessThan(7 * 86_400_000);
    }
    expect(c.rounds.map((r) => r.drawn)).toEqual([true, false, false]);
    expect(c.rounds[0]!.ties).toHaveLength(3);
    expect(c.rounds[1]!.ties).toEqual([]);
    expect(c.rules).toEqual({
      underdogGap: 4,
      underdogBonus: 0.5,
      extraTimeMinutes: 30,
      prizes: { roundWin: 500_000, runnerUp: 1_000_000, winner: 2_000_000 },
    });
    expect(c.championClubId).toBeNull();
    // Bütün kulüpler 1. turda, her biri bir kez.
    const teams = c.rounds[0]!.ties.flatMap((t) => [t.homeClubId, t.awayClubId]);
    expect(new Set(teams).size).toBe(6);
    expect(c.rounds[0]!.ties.every((t) => !t.neutral && t.score === null)).toBe(true);
  });

  it("kura doğrulanabilir; ligde daha altta olan iç sahada", async () => {
    const c = await cup();
    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    const [round] = await db
      .select()
      .from(cupRounds)
      .where(and(eq(cupRounds.season, 1), eq(cupRounds.position, 0)));
    const seed = cupDrawSeed(1, 0, season!.drawSeed, []);
    expect(round!.drawSeed).toBe(seed);
    const teams = c.rounds[0]!.ties.flatMap((t) => [t.homeClubId, t.awayClubId]);
    const order = drawOrder(teams, seed);
    // Sezon başında puan yok: sıra sezonun kura sırası; ikililer tohum sırasıyla.
    const lot = drawOrder(teams, season!.drawSeed);
    for (let i = 0; i < 3; i++) {
      const pair = [order[2 * i]!, order[2 * i + 1]!];
      const tie = c.rounds[0]!.ties.find((t) => pair.includes(t.homeClubId))!;
      expect(new Set([tie.homeClubId, tie.awayClubId])).toEqual(new Set(pair));
      expect(lot.indexOf(tie.homeClubId)).toBeGreaterThan(lot.indexOf(tie.awayClubId));
      // Kupa ateşi kurada belli olmaz: ligde maç oynanmadan sıra kuradan ibarettir, kimse almaz.
      expect(tie.underdogClubId).toBeNull();
    }
  });

  it("kupa maçları lig fikstürüne ve puan tablosuna girmez; maç ekranında açılır", async () => {
    const list = await app.inject({ method: "GET", url: "/api/fixtures", headers: { cookie } });
    const fixturesList = FixtureSchema.array().parse(list.json());
    expect(fixturesList).toHaveLength(30);
    expect(fixturesList.every((f) => f.competition === "league")).toBe(true);
    const tie = (await cup()).rounds[0]!.ties[0]!;
    const match = await app.inject({
      method: "GET",
      url: `/api/matches/${tie.fixtureId}`,
      headers: { cookie },
    });
    expect(match.statusCode).toBe(200);
    expect((match.json() as { fixture: { competition: string } }).fixture.competition).toBe("cup");
  });

  it("admin kupa maçlarını listeler ve saatini öne alır (maç günü işi oynatır)", async () => {
    const list = await app.inject({
      method: "GET",
      url: "/api/fixtures?competition=cup",
      headers: { cookie: adminCookie },
    });
    const cupFixtures = FixtureSchema.array().parse(list.json());
    const ties = (await cup()).rounds[0]!.ties;
    expect(cupFixtures.map((f) => f.id).sort()).toEqual(ties.map((t) => t.fixtureId).sort());
    expect(cupFixtures.every((f) => f.competition === "cup" && f.round === 1)).toBe(true);
    const playoffs = await app.inject({
      method: "GET",
      url: "/api/fixtures?competition=playoff",
      headers: { cookie: adminCookie },
    });
    expect(playoffs.json()).toEqual([]);

    const tie = ties[0]!;
    const soon = new Date(Date.now() + 60_000);
    const res = await app.inject({
      method: "POST",
      url: `/api/admin/fixtures/${tie.fixtureId}/postpone`,
      headers: { cookie: adminCookie },
      payload: { scheduledAt: soon.toISOString(), reason: "Kupa maçını öne alıyoruz" },
    });
    expect(res.statusCode).toBe(200);
    expect(FixtureSchema.parse(res.json())).toMatchObject({
      competition: "cup",
      scheduledAt: soon.toISOString(),
      status: "scheduled",
    });
    // Saati gelince maç günü işi kupa maçını (uzatma ve penaltıyla) oynatır; turun öbür maçları
    // kendi saatinde kalır.
    const summary = await runMatchday(db, { now: new Date(soon.getTime() + 1_000) });
    expect(summary.played.map((p) => p.fixtureId)).toEqual([tie.fixtureId]);
    const after = (await cup()).rounds[0]!.ties;
    expect(after.find((t) => t.fixtureId === tie.fixtureId)).toMatchObject({ status: "played" });
    expect(after.find((t) => t.fixtureId === tie.fixtureId)!.winnerClubId).not.toBeNull();
    expect(after.filter((t) => t.status === "played")).toHaveLength(1);
  });

  it("1. tur oynanır: uzatma / penaltı, ödül, şanslı kaybeden, yarı final kurası", async () => {
    const summary = await playCupRound(1);
    // Biri admin öne aldığı için önceki testte oynandı.
    expect(summary.played).toHaveLength(2);
    expect(summary.developed).toEqual([]);

    const c = await cup();
    const ties = c.rounds[0]!.ties;
    for (const t of ties) {
      expect(t.status).toBe("played");
      expect(t.score).not.toBeNull();
      expect(t.winnerClubId).not.toBeNull();
      // Kupa ayarları maç girdisinde: uzatma, penaltı. Ligde maç oynanmadı: kupa ateşi yok.
      const [input] = await db
        .select()
        .from(matchInputs)
        .where(eq(matchInputs.fixtureId, t.fixtureId));
      expect(input!.input.config).toMatchObject({ extraTimeSeconds: 1800, penaltyShootout: true });
      expect(input!.input.config.homeAdvantage).not.toBe(0);
      // Final dışındaki kupa maçı büyük maç değil (GAME_DESIGN › Kişilik maçta).
      expect(input!.input.config.personality!.ambitiousBonus).toBe(0);
      expect(t.underdogClubId).toBeNull();
      expect(input!.input.home.underdogBonus).toBeUndefined();
      expect(input!.input.away.underdogBonus).toBeUndefined();
      const s = t.score!;
      if (s.home !== s.away) {
        expect(t.winnerClubId).toBe(s.home > s.away ? t.homeClubId : t.awayClubId);
        expect(t.penalties).toBeNull();
      } else {
        expect(t.decidedBy).toBe("penalties");
        expect(t.penalties!.home).not.toBe(t.penalties!.away);
        expect(t.winnerClubId).toBe(
          t.penalties!.home > t.penalties!.away ? t.homeClubId : t.awayClubId,
        );
      }
      const [m] = await db.select().from(matches).where(eq(matches.fixtureId, t.fixtureId));
      expect(t.decidedBy).toBe(t.penalties ? "penalties" : m!.extraTime ? "extraTime" : "regular");
    }

    // Tur geçene 0,5 mn.
    const prizes = await db
      .select()
      .from(budgetTransactions)
      .where(like(budgetTransactions.description, "Kupa: 1. tur geçildi"));
    expect(prizes.map((p) => p.clubId).sort()).toEqual(ties.map((t) => t.winnerClubId).sort());
    expect(prizes.every((p) => p.amount === 500_000 && p.kind === "performance")).toBe(true);

    // Şanslı kaybeden: penaltıyla elenen, sonra az farkla kaybeden, sonra çok gol atan.
    const losers = ties.map((t) => {
      const homeLost = t.winnerClubId === t.awayClubId;
      return {
        clubId: homeLost ? t.homeClubId : t.awayClubId,
        penalties: t.penalties !== null,
        margin: Math.abs(t.score!.home - t.score!.away),
        goals: homeLost ? t.score!.home : t.score!.away,
      };
    });
    const best = [...losers].sort(
      (a, b) =>
        Number(b.penalties) - Number(a.penalties) || a.margin - b.margin || b.goals - a.goals,
    );
    expect(c.rounds[0]!.luckyLoserClubIds).toHaveLength(1);
    const lucky = c.rounds[0]!.luckyLoserClubIds[0]!;
    const tiedWithBest = best.filter(
      (l) =>
        l.penalties === best[0]!.penalties &&
        l.margin === best[0]!.margin &&
        l.goals === best[0]!.goals,
    );
    expect(tiedWithBest.map((l) => l.clubId)).toContain(lucky);

    // Yarı final: 3 galip + şanslı kaybeden.
    expect(c.rounds[1]!.drawn).toBe(true);
    const semis = c.rounds[1]!.ties.flatMap((t) => [t.homeClubId, t.awayClubId]);
    expect(new Set(semis)).toEqual(new Set([...ties.map((t) => t.winnerClubId!), lucky]));
    expect(c.rounds[2]!.drawn).toBe(false);
  });

  it("kupa maçları lig tablosunu etkilemez", async () => {
    const res = await app.inject({ method: "GET", url: "/api/standings", headers: { cookie } });
    const table = res.json() as { rows: { played: number; points: number }[] };
    expect(table.rows.every((r) => r.played === 0 && r.points === 0)).toBe(true);
  });

  it("kupa maçı yeniden oynatılamaz", async () => {
    const tie = (await cup()).rounds[0]!.ties[0]!;
    const res = await app.inject({
      method: "POST",
      url: `/api/admin/fixtures/${tie.fixtureId}/replay`,
      headers: { cookie: adminCookie },
      payload: {
        scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
        reason: "Kupa maçını yeniden oynatmayı deniyoruz",
      },
    });
    expect(res.statusCode).toBe(409);
  });

  it("yarı final ve final: final tarafsız sahada; şampiyon ve finalist ödülleri", async () => {
    await playCupRound(2);
    let c = await cup();
    expect(c.rounds[1]!.ties.every((t) => t.winnerClubId !== null)).toBe(true);
    expect(c.rounds[2]!.drawn).toBe(true);
    const final = c.rounds[2]!.ties[0]!;
    expect(final.neutral).toBe(true);
    expect(new Set([final.homeClubId, final.awayClubId])).toEqual(
      new Set(c.rounds[1]!.ties.map((t) => t.winnerClubId)),
    );

    await playCupRound(3);
    c = await cup();
    const played = c.rounds[2]!.ties[0]!;
    expect(c.championClubId).toBe(played.winnerClubId);
    const [input] = await db
      .select()
      .from(matchInputs)
      .where(eq(matchInputs.fixtureId, played.fixtureId));
    expect(input!.input.config.homeAdvantage).toBe(0);
    // Kupa finali büyük maçtır: hırslı oyuncunun artısı girdiye yazılır.
    expect(input!.input.config.personality!.ambitiousBonus).toBe(0.25);
    const runnerUp =
      played.winnerClubId === played.homeClubId ? played.awayClubId : played.homeClubId;
    const finalPrizes = await db
      .select()
      .from(budgetTransactions)
      .where(eq(budgetTransactions.reference, played.fixtureId));
    expect(finalPrizes.map((p) => [p.clubId, p.amount, p.description]).sort()).toEqual(
      [
        [played.winnerClubId, 2_000_000, "Kupa şampiyonluğu ödülü"],
        [runnerUp, 1_000_000, "Kupa finali ödülü"],
      ].sort(),
    );
    // Kupa maçlarında bilet, maaş, PAF maçı yok.
    expect(finalPrizes.some((p) => p.kind === "tickets" || p.kind === "playerWages")).toBe(false);
  });

  it("kupası olmayan sezon 404", async () => {
    const res = await app.inject({ method: "GET", url: "/api/cup?season=9", headers: { cookie } });
    expect(res.statusCode).toBe(404);
  });
});

describe("kupa ateşi: kimin alacağı (cupUnderdog)", () => {
  const table = (rows: [string, number, number][]) =>
    new Map(rows.map(([id, position, played]) => [id, { position, played }]));

  it("ligde en az `gap` sıra aşağıdaki takım alır; ev sahibi ya da deplasman fark etmez", () => {
    const s = table([
      ["a", 1, 3],
      ["b", 5, 3],
      ["c", 4, 3],
    ]);
    expect(cupUnderdog(s, "a", "b", 4)).toBe("b");
    expect(cupUnderdog(s, "b", "a", 4)).toBe("b");
    // 3 sıra fark yetmez.
    expect(cupUnderdog(s, "a", "c", 4)).toBeNull();
  });

  it("iki takımdan biri ligde maç oynamadıysa ya da tabloda yoksa kimse almaz", () => {
    const s = table([
      ["a", 1, 0],
      ["b", 6, 0],
      ["c", 2, 1],
      ["d", 6, 1],
    ]);
    expect(cupUnderdog(s, "a", "b", 4)).toBeNull();
    expect(cupUnderdog(s, "a", "d", 4)).toBeNull();
    expect(cupUnderdog(s, "c", "d", 4)).toBe("d");
    expect(cupUnderdog(s, "c", "yok", 4)).toBeNull();
  });
});

describe.runIf(HAS_TEST_DB)("kupa ateşi maç kilitlenirken belli olur (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let cookie: string;

  const cup = async (): Promise<Cup> => {
    const res = await app.inject({ method: "GET", url: "/api/cup", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    return CupSchema.parse(res.json());
  };
  const positions = async () => {
    const res = await app.inject({ method: "GET", url: "/api/standings", headers: { cookie } });
    const rows = (res.json() as { rows: { clubId: string; position: number; played: number }[] })
      .rows;
    return new Map(rows.map((r) => [r.clubId, r]));
  };

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    const clubsOf = await seedTestLeague(db, 6);
    await db.insert(settings).values([
      { key: "league.teams", value: 6 },
      { key: "auction.enabled", value: false },
      // 6 takımda her eşleşmede sıra farkı çıksın diye eşik küçük.
      { key: "cup.underdogGap", value: 1 },
    ]);
    app = await buildApp({ db, config: testConfig });
    cookie = await login(app, clubsOf[0]!.email);
    await startSeason(db, { startsOn: STARTS_ON, actor: null });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("kurada kimse almaz; lig oynanınca güncel sıraya göre görünür, kilitte yazılır", async () => {
    // Sezon başı: herkes 0 maç. Eşik 1 olsa bile kupa ateşi yok.
    expect((await cup()).rounds[0]!.ties.every((t) => t.underdogClubId === null)).toBe(true);

    // Ligin ilk haftası oynanır: artık sıra gerçek.
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() - 60_000) })
      .where(and(eq(fixtures.competition, "league"), eq(fixtures.round, 1)));
    await runMatchday(db);
    const table = await positions();
    expect([...table.values()].every((r) => r.played === 1)).toBe(true);

    // Kilitlenmemiş maçta: o anki sıraya göre alttaki takım (ev sahibi olmak zorunda değil).
    const ties = (await cup()).rounds[0]!.ties;
    for (const t of ties) {
      const lower =
        table.get(t.homeClubId)!.position > table.get(t.awayClubId)!.position
          ? t.homeClubId
          : t.awayClubId;
      expect(t.status).toBe("scheduled");
      expect(t.underdogClubId).toBe(lower);
    }
    // Veritabanında henüz yazılı değil (kilitte yazılır).
    const before = await db.select().from(cupTies);
    expect(before.every((t) => t.underdogClubId === null)).toBe(true);

    // Kupa turu oynanır: girdide artı o takımda, eşleşmede kayıtlı.
    await db
      .update(fixtures)
      .set({ scheduledAt: new Date(Date.now() - 60_000) })
      .where(and(eq(fixtures.competition, "cup"), eq(fixtures.round, 1)));
    await runMatchday(db);
    const played = (await cup()).rounds[0]!.ties;
    for (const t of played) {
      const expected = ties.find((x) => x.fixtureId === t.fixtureId)!.underdogClubId;
      expect(t.status).toBe("played");
      expect(t.underdogClubId).toBe(expected);
      const [input] = await db
        .select()
        .from(matchInputs)
        .where(eq(matchInputs.fixtureId, t.fixtureId));
      expect(input!.input.home.underdogBonus).toBe(expected === t.homeClubId ? 0.5 : undefined);
      expect(input!.input.away.underdogBonus).toBe(expected === t.awayClubId ? 0.5 : undefined);
    }
  });
});
