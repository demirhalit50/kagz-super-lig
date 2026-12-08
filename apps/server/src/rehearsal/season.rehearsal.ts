import { autoPickTactic } from "@kagz/engine";
import {
  SECRET_PLAYER_FIELDS,
  contract,
  type AuctionState,
  type ClubDetail,
  type Cup,
  type Endpoint,
  type Standings,
} from "@kagz/shared";
import { and, asc, desc, eq, gt, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import {
  auctionLots,
  auctions,
  auditLog,
  budgetTransactions,
  clubs,
  fixtures,
  matches,
  players,
  seasons,
} from "../db/schema";
import { runMatchday, type MatchdaySummary } from "../jobs/matchday";
import { official } from "../league/competition";
import { startSeason } from "../league/service";
import { getSetting } from "../settings/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

/**
 * Tam sezon provası: 4 menajerli + 8 bot kulüple bir sezon, yayındaki akışla (maç günü işi,
 * `broadcast: true`) baştan sona oynatılır; ardından 2. sezon başlatılıp ilk haftaları oynanır.
 * Tek tek özellik testlerinin göremediği şeyi arar: özellikler aylar süren bir sezonda birlikte
 * çalışınca bozulan bir şey var mı.
 *
 * Saat sahtedir (`Date`), veritabanı gerçektir. Saat altı saatlik adımlarla, maç günlerinde kilit,
 * yayın öncesi ve başlama anlarına uğrayarak ilerler; her adımda maç günü işi bir kez çalışır.
 * Menajerler az ama gerçek iş yapar: biri taktiğini bir kez kaydedip bırakır, ikisi transfer
 * döneminde birbirinin üstüne teklif verir, biri oyuncusunu satışa koyar.
 *
 * Her PR'da koşmaz (dakikalar sürer): `pnpm --filter @kagz/server rehearsal`.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Maç günleri dışında saatin ilerlediği adım. */
const STEP_MS = 6 * HOUR;
/** Canlı maç varken adım (yayının bitişi kaçmasın). */
const LIVE_STEP_MS = 20 * 60_000;
/** Bir dönemde bir menajerin vereceği en fazla teklif. */
const BIDS_PER_WINDOW = 10;
/** Sezonun bitmesi için tanınan en uzun süre (sonsuz döngüye karşı). */
const SEASON_LIMIT_MS = 300 * DAY;

type Failure = MatchdaySummary["failed"][number] & { at: string; seed?: string };

interface Sweep {
  phase: string;
  requests: number;
  ok: number;
  /** 4xx: yetki, bulunamadı, uygun değil (hata sayılmaz); `yol → durum`. */
  refused: string[];
  skipped: string[];
}

let db: Db;
let close: () => Promise<void>;
let app: FastifyInstance;
let humans: TestClub[];
let adminEmail: string;
let lockMinutes: number;

const failures: Failure[] = [];
const sweeps: Sweep[] = [];
const totals = {
  ticks: 0,
  locked: 0,
  started: 0,
  played: 0,
  developedDays: 0,
  auctionsOpened: 0,
  auctionsClosed: 0,
  sold: 0,
  unsold: 0,
  bidsAccepted: 0,
  bidsRefused: {} as Record<string, number>,
  constructionsCompleted: 0,
  botCoachesHired: 0,
  botAnalystsHired: 0,
  sponsorsAssigned: 0,
};
/** Olup bitenler (koşullar tek adımın özetine değil buna bakar: iki olay aynı adımda olabilir). */
const seen = {
  seasonsEnded: [] as number[],
  awardsRevealed: [] as number[],
  /** `sezon:tür` (ör. `1:winter`). */
  windowsClosed: [] as string[],
};
const bidsThisWindow = new Map<string, number>();
let sweptLive = false;
let startedAt = 0;

const iso = () => new Date().toISOString();
const setNow = (t: number | Date) => vi.setSystemTime(t);

async function call(
  method: "GET" | "POST" | "PUT",
  url: string,
  cookie?: string,
  payload?: unknown,
) {
  const res = await app.inject({
    method,
    url,
    ...(cookie ? { headers: { cookie } } : {}),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  // 5xx her zaman hatadır: sunucu çöktü ya da yanıt sözleşmeye uymadı (`response_contract`).
  if (res.statusCode >= 500) {
    throw new Error(`${method} ${url} → ${res.statusCode} ${res.body.slice(0, 400)} (${iso()})`);
  }
  return res;
}

/** Saatin uğrayacağı sıradaki an: altı saatlik adım ya da daha yakınsa maçın kilit / başlama anı. */
async function nextMoment(): Promise<number> {
  const now = Date.now();
  const candidates = [now + STEP_MS];
  const [pending] = await db
    .select({ at: fixtures.scheduledAt })
    .from(fixtures)
    .where(
      and(inArray(fixtures.status, ["scheduled", "locked"]), gt(fixtures.scheduledAt, new Date())),
    )
    .orderBy(asc(fixtures.scheduledAt))
    .limit(1);
  if (pending) {
    const kickoff = pending.at.getTime();
    // Kilit anı, yayından hemen önce (maç simüle edilir) ve başlama anı.
    for (const t of [kickoff - lockMinutes * 60_000, kickoff - 60_000, kickoff]) {
      if (t > now) candidates.push(t);
    }
  }
  const [live] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(fixtures)
    .where(eq(fixtures.status, "live"));
  if ((live?.n ?? 0) > 0) candidates.push(now + LIVE_STEP_MS);
  return Math.min(...candidates);
}

/** Saati ilerletir ve maç günü işini yayındaki gibi bir kez çalıştırır. */
async function tick(): Promise<MatchdaySummary> {
  setNow(await nextMoment());
  const summary = await runMatchday(db, { broadcast: true });
  totals.ticks++;
  totals.locked += summary.locked.length;
  totals.started += summary.started.length;
  totals.played += summary.played.length;
  totals.developedDays += summary.developed.length;
  totals.auctionsOpened += summary.auctionsOpened.length;
  totals.auctionsClosed += summary.auctionsClosed.length;
  for (const a of summary.auctionsClosed) {
    totals.sold += a.sold;
    totals.unsold += a.unsold;
  }
  totals.constructionsCompleted += summary.constructionsCompleted;
  totals.botCoachesHired += summary.botCoachesHired;
  totals.botAnalystsHired += summary.botAnalystsHired;
  totals.sponsorsAssigned += summary.sponsorsAssigned;
  if (summary.seasonEnded !== null) seen.seasonsEnded.push(summary.seasonEnded);
  seen.awardsRevealed.push(...summary.awards.revealed);
  seen.windowsClosed.push(...summary.auctionsClosed.map((a) => `${a.season}:${a.kind}`));
  for (const f of summary.failed) {
    const [row] = f.fixtureId
      ? await db.select({ seed: fixtures.seed }).from(fixtures).where(eq(fixtures.id, f.fixtureId))
      : [];
    failures.push({ ...f, at: iso(), ...(row ? { seed: row.seed } : {}) });
  }
  if (summary.auctionsOpened.length) bidsThisWindow.clear();
  for (const closed of summary.auctionsClosed)
    await expectSettledAuction(closed.season, closed.kind);
  if (summary.started.length && !sweptLive) {
    sweptLive = true;
    await sweep("canlı maç", summary.started[0]);
  }
  await bid();
  return summary;
}

/** Maç günü işinde hata veren adım olmamalı (hata veren maç sonraki çalışmada yeniden denenir). */
function expectNoFailures() {
  expect(failures, `maç günü işi hata verdi:\n${JSON.stringify(failures, null, 2)}`).toEqual([]);
}

/**
 * İki menajer açık dönemde aynı oyuncuya sırayla en düşük teklifi verir: teklifin geçilmesi,
 * blokenin çözülmesi ve kazananın oyuncuyu alması yaşanır. 409 (para yok, kadro dolu, zaten önde)
 * olağan yanıttır.
 */
async function bid() {
  const [open] = await db
    .select({ id: auctions.id })
    .from(auctions)
    .where(eq(auctions.status, "open"))
    .limit(1);
  if (!open) return;
  for (const bidder of humans.slice(0, 2)) {
    if ((bidsThisWindow.get(bidder.id) ?? 0) >= BIDS_PER_WINDOW) continue;
    const cookie = await login(app, bidder.email);
    const state = (await call("GET", "/api/auction", cookie)).json<AuctionState>();
    const lot = state.lots
      .filter((l) => l.status === "open" && !l.leading && l.sellerClubId !== bidder.id)
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (!lot) continue;
    const res = await call("POST", `/api/auction/lots/${lot.id}/bids`, cookie, {
      amount: lot.minNextBid,
    });
    if (res.statusCode === 200) {
      totals.bidsAccepted++;
      bidsThisWindow.set(bidder.id, (bidsThisWindow.get(bidder.id) ?? 0) + 1);
    } else {
      const code = res.json<{ error?: { code?: string } }>().error?.code ?? String(res.statusCode);
      totals.bidsRefused[code] = (totals.bidsRefused[code] ?? 0) + 1;
    }
  }
}

/**
 * Az önce kapanan dönemde açık oyuncu kalmaz; satılan oyuncu kazananın kadrosundadır. Yalnızca o
 * dönem denetlenir: eski dönemde alınan oyuncu sonradan satılmış, sözleşmesi bitmiş ya da emekli
 * olmuş olabilir.
 */
async function expectSettledAuction(season: number, kind: "summer" | "winter") {
  const lots = await db
    .select({
      id: auctionLots.id,
      status: auctionLots.status,
      winnerClubId: auctionLots.winnerClubId,
      playerClubId: players.clubId,
    })
    .from(auctionLots)
    .innerJoin(auctions, eq(auctions.id, auctionLots.auctionId))
    .innerJoin(players, eq(players.id, auctionLots.playerId))
    .where(and(eq(auctions.season, season), eq(auctions.kind, kind)));
  const label = `${season}. sezon ${kind}`;
  expect(
    lots.filter((l) => l.status === "open"),
    `kapanan dönemde açık oyuncu kaldı (${label})`,
  ).toEqual([]);
  const misplaced = lots.filter(
    (l) => l.status === "sold" && l.winnerClubId && l.playerClubId !== l.winnerClubId,
  );
  expect(misplaced, `satılan oyuncu kazananda değil (${label})`).toEqual([]);
  await expectBooks();
}

/** Bütçe her zaman hareketlerin toplamıdır; kadro numaraları kulüpte tekildir. */
async function expectBooks() {
  const sums = await db
    .select({
      clubId: budgetTransactions.clubId,
      total: sql<number>`sum(${budgetTransactions.amount})::float8`,
    })
    .from(budgetTransactions)
    .groupBy(budgetTransactions.clubId);
  const totalOf = new Map(sums.map((r) => [r.clubId, r.total]));
  const books = await db
    .select({ id: clubs.id, name: clubs.name, budget: clubs.budget })
    .from(clubs);
  const off = books
    .map((c) => ({ ...c, total: totalOf.get(c.id) ?? 0 }))
    .filter((c) => c.budget !== c.total);
  expect(off, "bütçe hareketlerin toplamına eşit değil").toEqual([]);

  const duplicates = await db
    .select({
      clubId: players.clubId,
      shirtNumber: players.shirtNumber,
      n: sql<number>`count(*)::int`,
    })
    .from(players)
    .where(and(isNotNull(players.clubId), isNotNull(players.shirtNumber)))
    .groupBy(players.clubId, players.squad, players.shirtNumber)
    .having(sql`count(*) > 1`);
  expect(duplicates, "aynı kulüpte aynı forma numarası iki oyuncuda").toEqual([]);
}

const CORE_PATHS = [
  "/auth/me",
  "/clubs",
  "/clubs/:clubId",
  "/clubs/:clubId/tactic",
  "/clubs/:clubId/training",
  "/clubs/:clubId/finance",
  "/clubs/:clubId/youth",
  "/fixtures",
  "/standings",
  "/leaders",
  "/league/structure",
  "/auction",
  "/cup",
  "/news",
  "/youth-league",
];

/**
 * Sözleşmedeki bütün GET uçları bir menajer ve bir admin olarak çağrılır. Sunucu her yanıtı kendi
 * şemasından geçirdiği için sezonun o anındaki gerçek veriyle sözleşmeye uymayan yanıt 500 verir.
 * Menajere dönen hiçbir yanıtta gizli oyuncu alanı (PO, GK, yaşlanma profili) geçmemelidir.
 * Ayrıca her kulübün sayfası açılır (oyuncu şemaları: değerler sınırların içinde mi).
 */
async function sweep(phase: string, liveFixtureId?: string) {
  const owner = humans[0]!;
  const cookies = {
    owner: await login(app, owner.email),
    admin: await login(app, adminEmail),
  };
  const [ownPlayer] = await db
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.clubId, owner.id), eq(players.squad, "first")))
    .orderBy(asc(players.shirtNumber))
    .limit(1);
  const [lastPlayed] = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.status, "played"),
        or(eq(fixtures.homeClubId, owner.id), eq(fixtures.awayClubId, owner.id)),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt))
    .limit(1);
  const [anyFixture] = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .orderBy(desc(fixtures.season), asc(fixtures.scheduledAt))
    .limit(1);
  const owners = new Map(
    (await db.select({ id: clubs.id, userId: clubs.ownerUserId }).from(clubs)).map((c) => [
      c.id,
      c.userId ?? undefined,
    ]),
  );
  const values: Record<string, string | undefined> = {
    clubId: owner.id,
    partnerClubId: humans[1]!.id,
    playerId: ownPlayer?.id,
    fixtureId: liveFixtureId ?? lastPlayed?.id ?? anyFixture?.id,
    userId: owners.get(owner.id),
    opponentUserId: owners.get(humans[1]!.id),
  };

  const result: Sweep = { phase, requests: 0, ok: 0, refused: [], skipped: [] };
  const statusOf = new Map<string, number>();
  for (const endpoint of Object.values(contract) as Endpoint[]) {
    if (endpoint.method !== "GET") continue;
    let missing = false;
    const path = endpoint.path.replace(/:([a-zA-Z]+)/g, (_, name: string) => {
      const value = values[name];
      if (!value) missing = true;
      return value ?? "";
    });
    if (missing) {
      result.skipped.push(endpoint.path);
      continue;
    }
    const admin = endpoint.access === "admin";
    const res = await call("GET", `/api${path}`, admin ? cookies.admin : cookies.owner);
    result.requests++;
    if (res.statusCode === 200) result.ok++;
    else result.refused.push(`${endpoint.path} → ${res.statusCode}`);
    statusOf.set(endpoint.path, res.statusCode);
    // Değişmez kural 1: gizli oyuncu değerleri menajere hiçbir uçtan gitmez.
    if (!admin) {
      const leaked = SECRET_PLAYER_FIELDS.filter((field) => res.body.includes(`"${field}"`));
      expect(leaked, `${endpoint.path} gizli alan döndü (${phase})`).toEqual([]);
    }
  }
  const allClubs = await db.select({ id: clubs.id }).from(clubs);
  for (const club of allClubs) {
    const res = await call("GET", `/api/clubs/${club.id}`, cookies.owner);
    result.requests++;
    expect(res.statusCode, `/clubs/${club.id} (${phase})`).toBe(200);
    result.ok++;
  }
  const broken = CORE_PATHS.filter((p) => statusOf.get(p) !== 200).map(
    (p) => `${p} → ${statusOf.get(p)}`,
  );
  expect(broken, `temel sayfalar açılmıyor (${phase})`).toEqual([]);
  sweeps.push(result);
}

/** Koşul sağlanana kadar saati ilerletir (koşul zaten sağlanıyorsa hiç ilerletmez). */
async function playUntil(done: () => boolean | Promise<boolean>) {
  const limit = Date.now() + SEASON_LIMIT_MS;
  while (!(await done())) {
    await tick();
    expectNoFailures();
    if (Date.now() > limit) throw new Error(`Süre doldu: koşul sağlanmadı (${iso()})`);
  }
}

const leaguePlayed = async (season: number) => {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.season, season),
        eq(fixtures.competition, "league"),
        eq(fixtures.status, "played"),
      ),
    );
  return row?.n ?? 0;
};

describe.runIf(HAS_TEST_DB)("tam sezon provası (gerçek veritabanı, sahte saat)", () => {
  beforeAll(async () => {
    startedAt = performance.now();
    ({ db, close } = await createTestDb());
    humans = await seedTestLeague(db, 4);
    adminEmail = await addAdmin(db);
    lockMinutes = await getSetting(db, "league.tacticLockMinutes");
    // Saat gerçek andan başlar ve yalnızca ileri gider: veritabanının kendi saatiyle yazdığı
    // zamanlar (kayıt anı varsayılanları) sahte saatin gerisinde kalır, önüne geçmez.
    vi.useFakeTimers({ toFake: ["Date"] });
    app = await buildApp({ db, config: testConfig, liveTickMs: 0, mailer: null, voice: null });
  });

  afterAll(async () => {
    vi.useRealTimers();
    await app?.close();
    await close?.();
  });

  it("1. sezon başlar: 12 kulüp, fikstür, kupa, yaz dönemi", async () => {
    const startsOn = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
    const started = await startSeason(db, { startsOn, actor: null });
    expect(started.season).toBe(1);
    expect(started.botsCreated).toHaveLength(8);
    expect(started.fixtureCount).toBe(132);

    // Menajer 1 taktiğini bir kez kaydeder ve sezon boyunca dokunmaz (sakatlık, ceza, satış ve
    // emeklilikte kayıtlı dizilimin onarılması yaşanır).
    const lazy = humans[0]!;
    const cookie = await login(app, lazy.email);
    const detail = (await call("GET", `/api/clubs/${lazy.id}`, cookie)).json<ClubDetail>();
    const tactic = autoPickTactic(
      detail.players.map((p) => ({
        id: p.id,
        position: p.position,
        currentAbility: p.currentAbility,
      })),
    );
    expect((await call("PUT", `/api/clubs/${lazy.id}/tactic`, cookie, tactic)).statusCode).toBe(
      200,
    );

    // Menajer 3 en zayıf oyuncusunu satışa koyar.
    const seller = humans[2]!;
    const sellerCookie = await login(app, seller.email);
    const squad = (await call("GET", `/api/clubs/${seller.id}`, sellerCookie)).json<ClubDetail>();
    const weakest = [...squad.players].sort((a, b) => a.currentAbility - b.currentAbility)[0]!;
    const listed = await call(
      "POST",
      `/api/clubs/${seller.id}/players/${weakest.id}/listing`,
      sellerCookie,
    );
    expect(listed.statusCode, listed.body).toBe(200);

    await sweep("sezon öncesi");
    await expectBooks();
  });

  it("ilk yarı oynanır, kış dönemi açılır ve kapanır", async () => {
    await playUntil(() => seen.windowsClosed.includes("1:winter"));
    expect(seen.windowsClosed).toEqual(["1:summer", "1:winter"]);
    expect(await leaguePlayed(1)).toBe(66);
    await sweep("devre arası");
  });

  it("sezon biter: bütün maçlar oynanır, sezon bir kez kapanır", async () => {
    await playUntil(() => seen.seasonsEnded.length > 0);
    expect(seen.seasonsEnded).toEqual([1]);
    expect(await leaguePlayed(1)).toBe(132);

    const open = await db
      .select({ id: fixtures.id, status: fixtures.status, competition: fixtures.competition })
      .from(fixtures)
      .where(and(eq(fixtures.season, 1), official(), ne(fixtures.status, "played")));
    expect(open, "oynanmamış resmi maç kaldı").toEqual([]);

    const [counts] = await db
      .select({
        fixtures: sql<number>`count(*)::int`,
        matches: sql<number>`count(${matches.fixtureId})::int`,
      })
      .from(fixtures)
      .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
      .where(eq(fixtures.season, 1));
    expect(counts!.matches, "oynanan her maçın kaydı olmalı").toBe(counts!.fixtures);

    const [season] = await db.select().from(seasons).where(eq(seasons.season, 1));
    expect(season?.endedAt).not.toBeNull();
    const ends = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(and(eq(auditLog.action, "season.end"), eq(auditLog.target, "1")));
    expect(ends, "sezon sonu bir kez işlenmeli").toHaveLength(1);

    await sweep("sezon kapandıktan sonra");
    await expectBooks();

    // Ödül oylaması son maçla açılır, süresi dolunca açıklanır; sezon ikinci kez kapanmaz.
    await playUntil(() => seen.awardsRevealed.includes(1));
    expect(seen.seasonsEnded).toEqual([1]);
    await sweep("ödüller açıklandıktan sonra");
  });

  it("puan tablosu ve kupa tutarlı", async () => {
    const cookie = await login(app, humans[0]!.email);
    const table = (await call("GET", "/api/standings?season=1", cookie)).json<Standings>();
    expect(table.rows).toHaveLength(12);
    const sum = (pick: (r: Standings["rows"][number]) => number) =>
      table.rows.reduce((s, r) => s + pick(r), 0);
    for (const row of table.rows) {
      expect(row.played).toBe(22);
      expect(row.won + row.drawn + row.lost).toBe(22);
      expect(row.points).toBe(row.won * 3 + row.drawn);
      expect(row.goalDifference).toBe(row.goalsFor - row.goalsAgainst);
    }
    expect(sum((r) => r.won)).toBe(sum((r) => r.lost));
    expect(sum((r) => r.drawn) % 2).toBe(0);
    expect(sum((r) => r.goalsFor)).toBe(sum((r) => r.goalsAgainst));
    expect(table.rows.map((r) => r.position)).toEqual(table.rows.map((_, i) => i + 1));

    const cup = (await call("GET", "/api/cup?season=1", cookie)).json<Cup>();
    expect(cup.championClubId, "kupanın şampiyonu olmalı").not.toBeNull();
  });

  it("2. sezon başlar ve ilk iki haftası oynanır", async () => {
    setNow(Date.now() + 2 * DAY);
    const startsOn = new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10);
    const started = await startSeason(db, { startsOn, actor: null });
    expect(started.season).toBe(2);
    expect(started.botsCreated).toHaveLength(0);
    expect(started.fixtureCount).toBe(132);

    const squadMin = await getSetting(db, "league.squadMin");
    const sizes = await db
      .select({ clubId: players.clubId, n: sql<number>`count(*)::int` })
      .from(players)
      .where(and(isNotNull(players.clubId), eq(players.squad, "first")))
      .groupBy(players.clubId);
    expect(sizes).toHaveLength(12);
    expect(
      sizes.filter((s) => s.n < squadMin),
      "sezon başında A takımı eksik kulüp",
    ).toEqual([]);

    await sweep("2. sezon öncesi");
    await playUntil(async () => (await leaguePlayed(2)) >= 12);
    await sweep("2. sezonun ikinci haftası");
    await expectBooks();
  });

  it("özet", async () => {
    const [stats] = await db
      .select({
        matches: sql<number>`count(*)::int`,
        goals: sql<number>`coalesce(sum(${matches.homeScore} + ${matches.awayScore}), 0)::int`,
        draws: sql<number>`count(*) filter (where ${matches.homeScore} = ${matches.awayScore})::int`,
      })
      .from(matches)
      .innerJoin(fixtures, eq(fixtures.id, matches.fixtureId))
      .where(and(eq(fixtures.season, 1), eq(fixtures.competition, "league")));
    const squads = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(players)
      .where(and(isNotNull(players.clubId), eq(players.squad, "first")))
      .groupBy(players.clubId);
    const budgets = await db.select({ budget: clubs.budget }).from(clubs);
    const [size] = await db.execute<{ mb: number }>(
      sql`select (pg_database_size(current_database()) / 1048576)::int as mb`,
    );
    const report = {
      sureSaniye: Math.round((performance.now() - startedAt) / 1000),
      adim: totals.ticks,
      mac: { ...totals, lig1: stats },
      golOrtalamasi: stats!.matches ? +(stats!.goals / stats!.matches).toFixed(2) : null,
      beraberlikYuzdesi: stats!.matches ? Math.round((stats!.draws / stats!.matches) * 100) : null,
      kadro: {
        enAz: Math.min(...squads.map((s) => s.n)),
        enCok: Math.max(...squads.map((s) => s.n)),
      },
      butce: {
        enAz: Math.min(...budgets.map((b) => b.budget)),
        enCok: Math.max(...budgets.map((b) => b.budget)),
      },
      veritabaniMb: size?.mb,
      uclar: sweeps.map((s) => ({
        an: s.phase,
        istek: s.requests,
        tamam: s.ok,
        reddedilen: s.refused,
        atlanan: s.skipped,
      })),
    };
    console.info(`\nTam sezon provası özeti\n${JSON.stringify(report, null, 2)}\n`);
    expectNoFailures();
    expect(totals.bidsAccepted, "menajerlerin teklifi kabul edilmeli").toBeGreaterThan(0);
    expect(totals.sold, "en az bir oyuncu satılmalı").toBeGreaterThan(0);
  });
});
