import { Rng } from "@kagz/engine";
import { SeasonAwardsSchema, type SeasonAwards } from "@kagz/shared";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  awardCandidates,
  awardSeasons,
  bids,
  fixtures,
  matches,
  news,
  players,
  settings,
} from "../db/schema";
import { goalOfWeekResults } from "../db/schema-social";
import { secretSeed } from "../domain/secret-seed";
import { runMatchday } from "../jobs/matchday";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import { runNews } from "../ai/news";
import { COMMENTATOR_DEFAULTS } from "../settings/defaults";
import { fakeAiClient } from "../test/ai";
import { runDueAwards } from "./awards";
import { startSeason } from "./service";

describe.runIf(HAS_TEST_DB)("sezon sonu ödülleri (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let C: TestClub;
  let cookieA: string;
  /** Oyu veren menajer (aşağıda seçilir): adaylar arasında en az oyuncusu olan kulüp. */
  let voterCookie: string;
  let flopPlayer: string;
  let puskasPlayer: string;

  const awards = async (cookie = cookieA): Promise<SeasonAwards> => {
    const res = await app.inject({ method: "GET", url: "/api/awards", headers: { cookie } });
    expect(res.statusCode).toBe(200);
    return SeasonAwardsSchema.parse(res.json());
  };
  const vote = (kind: string, candidateId: string, cookie = cookieA) =>
    app.inject({
      method: "POST",
      url: "/api/awards/votes",
      headers: { cookie },
      payload: { season: 1, kind, candidateId },
    });
  const errorCode = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B, C] = (await seedTestLeague(db, 4)) as [TestClub, TestClub, TestClub, TestClub];
    await db.insert(settings).values([
      { key: "league.teams", value: 4 },
      { key: "auction.enabled", value: false },
      { key: "cup.enabled", value: false },
    ]);
    app = await buildApp({ db, config: testConfig });
    cookieA = await login(app, A.email);
    await startSeason(db, { startsOn: "2027-03-01", actor: null });

    // Yılın Çöpü adayı: bu sezon açık artırmada pahalıya alınan oyuncu (B'nin).
    const [bought] = await db.select().from(players).where(eq(players.clubId, B.id)).limit(1);
    flopPlayer = bought!.id;
    const [auction] = await db
      .insert(auctions)
      .values({
        season: 1,
        kind: "summer",
        startsAt: new Date("2027-02-20T10:00:00Z"),
        endsAt: new Date("2027-02-22T10:00:00Z"),
        status: "closed",
      })
      .returning();
    const [lot] = await db
      .insert(auctionLots)
      .values({
        auctionId: auction!.id,
        playerId: flopPlayer,
        basePrice: 5_000_000,
        salary: 500_000,
        contractSeasons: 2,
        endsAt: new Date("2027-02-22T10:00:00Z"),
        status: "sold",
        winnerClubId: B.id,
      })
      .returning();
    await db.insert(bids).values({ lotId: lot!.id, clubId: B.id, amount: 9_000_000 });
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("lig sürerken başlamadı: aday yok, oy verilemez", async () => {
    const a = await awards();
    expect(a).toMatchObject({ season: 1, status: "notStarted", closesAt: null, awards: [] });
    expect(a.rules).toMatchObject({ votingDays: 3, candidates: 5, youngMaxAge: 21 });
    const res = await vote("kurdondor", "00000000-0000-4000-8000-000000000000");
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe("voting_closed");
  });

  it("ligin son maçı bitince oylama açılır; adaylar istatistikten", async () => {
    // Puskás adayı: haftanın golü kazananı (ilk maçın bir golcüsü).
    await runMatchday(db, { upToRound: 1 });
    const [first] = await db
      .select({ id: fixtures.id, home: fixtures.homeClubId, away: fixtures.awayClubId })
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), eq(fixtures.round, 1)))
      .limit(1);
    const [scorer] = await db
      .select()
      .from(players)
      .where(eq(players.clubId, first!.home))
      .limit(1);
    puskasPlayer = scorer!.id;
    await db.insert(goalOfWeekResults).values({
      season: 1,
      week: 1,
      weekFrom: "2027-03-01",
      candidates: [
        {
          id: `${first!.id}-10`,
          fixtureId: first!.id,
          competition: "league",
          // Eklenen sürede atılan gol (45+2').
          t: 2770,
          minute: 45,
          added: 2,
          clubId: first!.home,
          opponentClubId: first!.away,
          playerId: puskasPlayer,
          playerName: `${scorer!.firstName} ${scorer!.lastName}`,
          assistName: null,
          difficulty: 88,
          votes: 3,
        },
      ],
      winnerId: `${first!.id}-10`,
      totalVotes: 3,
    });

    const summary = await runMatchday(db, { upToRound: 6 });
    expect(summary.awards.opened).toEqual([1]);

    const a = await awards();
    expect(a.status).toBe("voting");
    const [last] = await db
      .select({ at: fixtures.scheduledAt })
      .from(fixtures)
      .where(eq(fixtures.round, 6))
      .limit(1);
    expect(a.closesAt).toBe(new Date(last!.at.getTime() + 3 * 86_400_000).toISOString());
    expect(a.awards.map((x) => x.kind)).toEqual(["kurdondor", "puskas", "youngPlayer", "flop"]);
    for (const award of a.awards) {
      expect(award.winnerId).toBeNull();
      expect(award.totalVotes).toBeNull();
      expect(award.candidates.every((c) => c.votes === null)).toBe(true);
      expect(award.candidates.length).toBeLessThanOrEqual(5);
    }
    const kurdondor = a.awards[0]!.candidates;
    expect(kurdondor).toHaveLength(5);
    const ratings = kurdondor.map((c) => c.averageRating!);
    expect([...ratings].sort((x, y) => y - x)).toEqual(ratings);
    // Kulübünün 6 lig maçının en az yarısında oynamış.
    expect(kurdondor.every((c) => c.matches >= 3)).toBe(true);
    expect(a.awards[2]!.candidates.every((c) => c.age <= 21)).toBe(true);
    // Haftanın golü kazananları (maç günü işi diğer haftaları da kapatmış olabilir), en zor golden.
    const puskas = a.awards[1]!.candidates;
    expect(puskas).toContainEqual(
      expect.objectContaining({
        playerId: puskasPlayer,
        goal: { fixtureId: first!.id, week: 1, t: 2770, minute: 45, added: 2, difficulty: 88 },
      }),
    );
    const difficulty = puskas.map((c) => c.goal!.difficulty);
    expect([...difficulty].sort((x, y) => y - x)).toEqual(difficulty);
    expect(new Set(puskas.map((c) => c.playerId)).size).toBe(puskas.length);
    expect(a.awards[3]!.candidates[0]).toMatchObject({
      playerId: flopPlayer,
      clubId: B.id,
      transferFee: 9_000_000,
    });
    // Lig bitti: şampiyon belli; kupa kapalı.
    expect(a.championClubId).not.toBeNull();
    expect(a.cupWinnerClubId).toBeNull();
  });

  it("oy: kendi oyuncuna verilemez, değiştirilebilir, yanlış ödülde aday yok", async () => {
    const kurdondor = (await awards()).awards[0]!.candidates;
    // Adaylar maç sonuçlarına bağlıdır; hepsi tek kulüpten de çıkabilir. Oyu, adaylar arasında en az
    // oyuncusu olan menajer verir: başkasının oyuncusu her zaman vardır.
    const ownCount = (club: TestClub) => kurdondor.filter((c) => c.clubId === club.id).length;
    const voter = [A, B, C].sort((x, y) => ownCount(x) - ownCount(y))[0]!;
    voterCookie = await login(app, voter.email);
    const own = kurdondor.find((c) => c.clubId === voter.id);
    if (own) {
      const res = await vote("kurdondor", own.id, voterCookie);
      expect(res.statusCode).toBe(409);
      expect(errorCode(res)).toBe("own_club_player");
    }
    const others = kurdondor.filter((c) => c.clubId !== voter.id);
    expect(others.length).toBeGreaterThan(0);
    let res = await vote("kurdondor", others[0]!.id, voterCookie);
    expect(res.statusCode).toBe(200);
    expect(SeasonAwardsSchema.parse(res.json()).awards[0]!.myVoteId).toBe(others[0]!.id);
    res = await vote("kurdondor", others.at(-1)!.id, voterCookie);
    expect(SeasonAwardsSchema.parse(res.json()).awards[0]!.myVoteId).toBe(others.at(-1)!.id);
    // Oylar açıklanana kadar gizli.
    expect(SeasonAwardsSchema.parse(res.json()).awards[0]!.candidates[0]!.votes).toBeNull();
    const wrong = await vote("puskas", others[0]!.id, voterCookie);
    expect(wrong.statusCode).toBe(404);
    // Bir menajer daha aynı adaya oy verir (kendi oyuncusu değilse): o aday iki oyla kazanır.
    const second = [A, B, C].find((c) => c.id !== voter.id && c.id !== others.at(-1)!.clubId)!;
    const secondCookie = await login(app, second.email);
    expect((await vote("kurdondor", others.at(-1)!.id, secondCookie)).statusCode).toBe(200);
  });

  it("süre dolunca açıklanır: oylar, kazananlar, gizli artış, haber", async () => {
    const before = await awards(voterCookie);
    const voted = before.awards[0]!.myVoteId!;
    const [row] = await db.select().from(awardSeasons).where(eq(awardSeasons.season, 1));
    const boosted = await db.select().from(players);
    const potentialBefore = new Map(boosted.map((p) => [p.id, p]));

    const result = await runDueAwards(db, new Date(row!.closesAt.getTime() + 60_000));
    expect(result.revealed).toEqual([1]);
    expect((await runDueAwards(db, new Date(row!.closesAt.getTime() + 120_000))).revealed).toEqual(
      [],
    );

    const a = await awards();
    expect(a.status).toBe("revealed");
    const k = a.awards[0]!;
    expect(k.winnerId).toBe(voted);
    expect(k.totalVotes).toBeGreaterThanOrEqual(1);
    expect(k.candidates.find((c) => c.id === voted)!.votes).toBeGreaterThanOrEqual(1);
    // Oy almayan ödüllerde istatistikte en iyi aday kazanır.
    expect(a.awards[1]!.winnerId).toBe(a.awards[1]!.candidates[0]!.id);
    expect(a.awards[3]!.winnerId).toBe(a.awards[3]!.candidates[0]!.id);

    // Gizli artış: tohumlu zar, kayıtlı; yanıtta yok.
    const winners = await db
      .select()
      .from(awardCandidates)
      .where(and(eq(awardCandidates.season, 1), eq(awardCandidates.winner, true)));
    expect(winners).toHaveLength(4);
    // Aynı oyuncu iki ödül kazanabilir (ör. Kürdon'dor ve genç oyuncu): her ödül ayrı şans, artışlar
    // toplanır.
    const gained = new Map<string, number>();
    for (const w of winners) {
      if (w.kind === "flop") {
        expect(w.potentialGain).toBeNull();
        expect(w.growthGain).toBeNull();
        continue;
      }
      const rng = new Rng(secretSeed(`kagz-award:1:${w.kind}:${w.playerId}`));
      const potentialUp = rng.chance(0.25);
      const growthUp = rng.chance(0.25);
      expect([0, 1, 2, 3]).toContain(w.potentialGain);
      if (!potentialUp) expect(w.potentialGain).toBe(0);
      if (!growthUp) expect(w.growthGain).toBe(0);
      gained.set(w.playerId, (gained.get(w.playerId) ?? 0) + w.potentialGain!);
    }
    for (const [playerId, gain] of gained) {
      const [now] = await db.select().from(players).where(eq(players.id, playerId));
      expect(now!.potential).toBe(potentialBefore.get(playerId)!.potential + gain);
    }
    const flop = winners.find((w) => w.kind === "flop")!;
    if (!gained.has(flop.playerId)) {
      const [now] = await db.select().from(players).where(eq(players.id, flop.playerId));
      expect(now!.potential).toBe(potentialBefore.get(flop.playerId)!.potential);
    }
    const res = await app.inject({
      method: "GET",
      url: "/api/awards",
      headers: { cookie: cookieA },
    });
    expect(res.body).not.toMatch(/potentialGain|growthGain|growthRate/);

    const [item] = await db
      .select()
      .from(news)
      .where(eq(news.title, "1. sezonun ödülleri açıklandı"));
    expect(item!.body).toContain("Kürdon'dor:");
    expect(item!.body).toContain("Yılın Çöpü:");

    const late = await vote("kurdondor", voted, voterCookie);
    expect(late.statusCode).toBe(409);
    expect(errorCode(late)).toBe("voting_closed");
  });

  it("spiker açıksa tören haberini yazar (kaliteli model)", async () => {
    const ai = fakeAiClient(() => ({
      text: JSON.stringify({ title: "Gecenin yıldızları", body: "Tören." }),
    }));
    await db.insert(settings).values([
      { key: "commentator", value: { ...COMMENTATOR_DEFAULTS, enabled: true } },
      // Sezonun maç raporları da sırada; hepsi tek çalışmada yazılsın.
      {
        key: "commentator.generation",
        value: { matchLines: 30, maxAgeHours: 48, attempts: 3, perRun: 50 },
      },
    ]);
    const summary = await runNews(db, { openrouter: ai }, new Date());
    expect(summary.written).toContain("awards:1");
    const request = ai.requests.find((r) => r.prompt.startsWith("1. sezon ödülleri:"))!;
    expect(request.model).toBe(COMMENTATOR_DEFAULTS.featuredModel);
    for (const label of ["Kürdon'dor", "Puskás", "Yılın genç oyuncusu", "Yılın Çöpü"]) {
      expect(request.prompt).toContain(`- ${label}: `);
    }
    expect(request.prompt).toMatch(/Lig şampiyonu: .+\./);
    expect(request.prompt).not.toMatch(/potansiyel|gelişim katsayısı/i);
  });

  it("lig bitmeden açılmaz (yeni sezon)", async () => {
    const [m] = await db.select().from(matches).limit(1);
    expect(m).toBeDefined();
    const summary = await runDueAwards(db, new Date());
    expect(summary.opened).toEqual([]);
  });
});
