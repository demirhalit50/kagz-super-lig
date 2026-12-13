import {
  divisionMapProblem,
  FORFEIT_SCORE,
  type CancelFixtureBody,
  type Division,
  type DivisionMap,
  type MatchStats,
  type User,
} from "@kagz/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  aiNews,
  auctions,
  clubs,
  fixtures,
  matchInputs,
  matches,
  news,
  seasonDivisions,
  seasons,
  pointDeductions,
} from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { settleBetting } from "../social/betting";
import { discardMatchFeed } from "../ai/feed";
import { recordCupResult } from "./cup";
import { recordTournamentResult } from "./tournament";
import { divisionMapOf } from "./divisions";
import { recordMatchFinance } from "./finance";
import { settleLoansAfterFixture } from "./loans";
import { fixtureManagers } from "./managers";
import { type LateJoinPreview, applyLateJoin, prepareLateJoin } from "./late-join";
import { redrawSeason, setUpJoiningClubs } from "./season-redraw";
import { SEASON_LOCK, currentSeason, seasonClubIds } from "./service";
import { official } from "./competition";

/**
 * Admin maç ve lig kontrolleri (GAME_DESIGN › Maç iptali, Ligi iptal et, Ligi yeniden başlat;
 * sözleşme shared `admin.ts`). Her işlem tek transaction'dır ve işlem kaydı orada yazılır.
 *
 * Oynanmayan maçın oyunculara etkisi yoktur: ceza ve sakatlık sayacı düşmez, kondisyon ve gelişim
 * değişmez (Hamıbıra kararı, 2026-12-03). Lig maçında haftalık maaşlar ve tesis bakımı yine
 * ödenir, bilet geliri ve prim yazılmaz (`recordMatchFinance`).
 */

type Actor = Pick<User, "id" | "email"> | null;
type FixtureRow = typeof fixtures.$inferSelect;

/** İptal edilebilen (oynanmamış) maç durumları. */
const CANCELLABLE = ["scheduled", "locked", "postponed"] as const;

const ZERO_STATS: MatchStats = {
  possession: { home: 0, away: 0 },
  shots: { home: 0, away: 0 },
  shotsOnTarget: { home: 0, away: 0 },
  xg: { home: 0, away: 0 },
  fouls: { home: 0, away: 0 },
  corners: { home: 0, away: 0 },
  offsides: { home: 0, away: 0 },
};

async function lockFixture(tx: Db, id: string): Promise<FixtureRow> {
  await tx.execute(sql`select id from fixtures where id = ${id} for update`);
  const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, id));
  if (!fixture) throw notFound("Maç");
  return fixture;
}

export interface CancelledFixture {
  fixture: FixtureRow;
  score: { homeScore: number; awayScore: number } | null;
}

/**
 * Oynanmamış maçı iptal eder. `void`: maç `cancelled` olur, kimse puan almaz. `forfeit`: seçilen
 * taraf 3-0 kazanmış sayılır; maç `played` + `forfeit` olur, `matches` satırına yalnızca skor yazılır
 * (motor çalışmaz: olay, istatistik, kadro, puan, konum yok). Kupa ve play-off maçı yalnızca hükmen
 * iptal edilir: eşleşmenin bir kazananı olmalı (Hamıbıra kararı, 2026-12-03). Kupa maçında hükmen
 * kazanan turu geçer (`recordCupResult`). Dondurulan maç girdisi silinir.
 */
export async function cancelFixture(
  db: Db,
  fixtureId: string,
  body: CancelFixtureBody,
  actor: Actor,
  now: Date,
): Promise<CancelledFixture> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const fixture = await lockFixture(tx, fixtureId);
    if (!(CANCELLABLE as readonly string[]).includes(fixture.status)) {
      throw new HttpError(409, "fixture_not_cancellable", "Yalnızca oynanmamış maç iptal edilir");
    }
    if (body.mode === "void" && fixture.competition !== "league") {
      throw new HttpError(
        409,
        "fixture_not_cancellable",
        "Kupa ve play-off maçı yalnızca hükmen iptal edilir",
      );
    }
    await tx.delete(matchInputs).where(eq(matchInputs.fixtureId, fixture.id));

    let score: CancelledFixture["score"] = null;
    if (body.mode === "forfeit") {
      score =
        body.winner === "home"
          ? { homeScore: FORFEIT_SCORE, awayScore: 0 }
          : { homeScore: 0, awayScore: FORFEIT_SCORE };
      await tx.insert(matches).values({
        fixtureId: fixture.id,
        ...score,
        stats: ZERO_STATS,
        lineups: { home: [], away: [] },
        engineInput: {},
        positions: [],
        playedAt: now,
        finishedAt: now,
        ...(await fixtureManagers(tx, fixture)),
      });
    }
    const [updated] = await tx
      .update(fixtures)
      .set(
        body.mode === "forfeit"
          ? { status: "played", forfeit: true, inputHash: null }
          : { status: "cancelled", inputHash: null },
      )
      .where(eq(fixtures.id, fixture.id))
      .returning();

    if (fixture.competition === "league") {
      // Haftanın giderleri yine işler; maç oynanmadığı için gelir ve prim yok.
      await recordMatchFinance(tx, updated!, null, now);
    } else if (fixture.competition === "cup") {
      await recordCupResult(tx, updated!, now);
    } else if (fixture.competition === "tournament" && body.mode === "forfeit") {
      // Salı Turnuvası: hükmen kazanan turu geçer.
      await recordTournamentResult(tx, updated!, now);
    }
    // Hükmen ya da iptal edilen resmî maç da kredi vadesinden sayılır (GAME_DESIGN › Kredi).
    await settleLoansAfterFixture(tx, updated!, now);

    await writeAudit(tx, {
      actor,
      action: "fixture.cancel",
      target: fixture.id,
      before: { status: fixture.status },
      after: {
        mode: body.mode,
        ...(score ? { score: `${score.homeScore}–${score.awayScore}` } : {}),
        reason: body.reason,
      },
    });
    return { fixture: updated!, score };
  });
}

/**
 * Güncel sezonu kilitler ve denetler: `season` güncel sezon olmalı, sezon bitmemiş ve iptal
 * edilmemiş olmalı (409 `season_mismatch`); canlı maç varken 409 `match_live`. Sezonun bütün maç
 * satırları işlem boyunca kilitlenir (maç günü işi araya giremez).
 */
export async function lockRunningSeason(tx: Db, season: number, what: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${SEASON_LOCK})`);
  const current = await currentSeason(tx);
  const [row] = await tx
    .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, current));
  if (season !== current || !row) {
    throw new HttpError(409, "season_mismatch", "Sezon değişmiş; sayfayı yenileyip yeniden dene");
  }
  if (row.endedAt || row.cancelledAt) {
    throw new HttpError(409, "season_mismatch", "Bu sezon bitti; yeni sezon başlatılabilir");
  }
  await tx.execute(sql`select id from fixtures where season = ${season} for update`);
  const [live] = await tx
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), eq(fixtures.status, "live")))
    .limit(1);
  if (live) throw new HttpError(409, "match_live", `Canlı maç bitmeden lig ${what}`);
}

/**
 * Ligi iptal eder: kalan bütün maçlar (lig, kupa, play-off) `cancelled` olur, sezon şampiyonsuz
 * kapanır (`seasons.cancelled_at`): play-off kurulmaz, ödül töreni açılmaz, sonraki sezonun lig
 * dağılımı aynen kalır. Oynanmış maçlar kayıtta kalır. Sezon sonu işi (yaşlanma, emeklilik,
 * sözleşmeler) yeni sezon başlatılırken çalışır.
 *
 * Yeni sezon başlatılana kadar ara dönem: açılmamış transfer dönemleri silinir (o dönemlere konan
 * oyuncular kulübünde kalır; yeni sezon kendi dönemlerini kurar), açık dönem süresini doldurur.
 * Kulüp kimliği, arma ve maskot ara dönemde sınırsız değişir (`seasonState` › `paused`).
 */
export async function cancelSeason(
  db: Db,
  season: number,
  reason: string,
  actor: Actor,
  now: Date,
): Promise<{ season: number; cancelledCount: number }> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockRunningSeason(tx, season, "iptal edilemez");
    const open = await tx
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(and(eq(fixtures.season, season), inArray(fixtures.status, [...CANCELLABLE])));
    const ids = open.map((f) => f.id);
    if (ids.length > 0) {
      await tx.delete(matchInputs).where(inArray(matchInputs.fixtureId, ids));
      await tx
        .update(fixtures)
        .set({ status: "cancelled", inputHash: null })
        .where(inArray(fixtures.id, ids));
    }
    await tx.update(seasons).set({ cancelledAt: now }).where(eq(seasons.season, season));
    const windows = await tx
      .delete(auctions)
      .where(and(eq(auctions.season, season), eq(auctions.status, "scheduled")))
      .returning({ kind: auctions.kind });
    await writeAudit(tx, {
      actor,
      action: "season.cancel",
      target: String(season),
      after: {
        cancelledCount: ids.length,
        ...(windows.length > 0 ? { windowsCancelled: windows.map((w) => w.kind) } : {}),
        reason,
      },
    });
    return { season, cancelledCount: ids.length };
  });
}

/**
 * Ligi aynı sezon numarasıyla baştan başlatır: sezonun bütün maçları (lig, kupa, play-off) ve
 * sonuçları silinir, sırada bekleyenler dahil bütün kulüplerle `startsOn`dan doğrulanabilir yeni
 * kura çekilir (yeni maç tohumları, özetleri hemen yayımlanır). Kadro, bütçe, transfer ve gelişim
 * olduğu gibi kalır: yapılmış gelişim yeni maçlarla tekrarlanmaz (kalan günlere bölünmeye devam eder), kesilen maaşlar ve
 * kazanılan gelir geri alınmaz. Sonuçlanmış iddialar kalır, açık iddialar iade edilir.
 *
 * Lig dağılımı: `divisions` verilirse o; verilmezse sezonun dağılımı korunur ve sırada bekleyen
 * kulüpler 1. Lig'e girer.
 */
export async function restartSeason(
  db: Db,
  opts: {
    season: number;
    startsOn: string;
    reason: string;
    divisions?: DivisionMap;
  },
  actor: Actor,
  now: Date,
): Promise<{ season: number; fixtureCount: number }> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const { season } = opts;
    await lockRunningSeason(tx, season, "yeniden başlatılamaz");
    const clubIds = (await tx.select({ id: clubs.id }).from(clubs).where(activeClub())).map(
      (c) => c.id,
    );
    if (opts.divisions) {
      const problem = divisionMapProblem(opts.divisions, clubIds);
      if (problem) throw new HttpError(400, "invalid_divisions", problem);
    }
    const [old] = await tx
      .select({ startsOn: seasons.startsOn })
      .from(seasons)
      .where(eq(seasons.season, season));
    const before = new Set(await seasonClubIds(tx, season));
    const joining = clubIds.filter((id) => !before.has(id));

    // Bitmiş maçların iddiaları (canlı bahisler dahil) önce sonuçlanır: sonuçlanan iddia kalır,
    // maçı silinen açık seçim iade edilir (`social/betting.ts`).
    await settleBetting(tx, now);

    // Silinen maçların yapay zeka raporları da gider (yeniden oynatmadaki gibi).
    const oldIds = (
      await tx.select({ id: fixtures.id }).from(fixtures).where(eq(fixtures.season, season))
    ).map((f) => f.id);
    if (oldIds.length > 0) {
      await tx
        .delete(news)
        .where(
          and(inArray(news.fixtureId, oldIds), eq(news.source, "ai"), eq(news.kind, "matchReport")),
        );
      await tx.delete(aiNews).where(
        inArray(
          aiNews.key,
          oldIds.map((id) => `matchReport:${id}`),
        ),
      );
      await discardMatchFeed(tx, oldIds);
    }
    // Sezonun puan cezaları gider; kredi ve kesilen taksitler kalır (GAME_DESIGN › Kredi).
    await tx.delete(pointDeductions).where(eq(pointDeductions.season, season));

    let divisions: Map<string, Division> | null;
    if (opts.divisions) {
      divisions = new Map(Object.entries(opts.divisions));
      await tx.delete(seasonDivisions).where(eq(seasonDivisions.season, season));
      await tx
        .insert(seasonDivisions)
        .values(clubIds.map((clubId) => ({ season, clubId, division: divisions!.get(clubId)! })));
    } else {
      divisions = await divisionMapOf(tx, season);
      const missing = divisions ? joining.filter((id) => !divisions!.has(id)) : [];
      if (divisions && missing.length > 0) {
        for (const id of missing) divisions.set(id, "first");
        await tx
          .insert(seasonDivisions)
          .values(missing.map((clubId) => ({ season, clubId, division: "first" as const })));
      }
    }

    const fixtureCount = await redrawSeason(tx, season, clubIds, divisions, now, opts.startsOn);
    await setUpJoiningClubs(tx, season, joining, divisions, now);
    // Maçı silinen açık iddialar hemen iade edilir.
    await settleBetting(tx, now);

    await writeAudit(tx, {
      actor,
      action: "season.restart",
      target: String(season),
      before: { startsOn: old?.startsOn ?? null },
      after: {
        startsOn: opts.startsOn,
        fixtureCount,
        reason: opts.reason,
        ...(joining.length ? { joined: joining.length } : {}),
        ...(opts.divisions ? { divisions: opts.divisions } : {}),
      },
    });
    return { season, fixtureCount };
  });
}

/** Sezonun bir lig ya da kupa maçı kilitlendi, oynandı ya da iptal edildi mi (sezon başladı mı). */
async function seasonBegun(tx: Db, season: number): Promise<boolean> {
  const [begun] = await tx
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(
      and(
        eq(fixtures.season, season),
        inArray(fixtures.status, ["locked", "live", "played", "cancelled"]),
        official(),
      ),
    )
    .limit(1);
  return !!begun;
}

/** Sezona sonradan katılıp sırada bekleyen (bu sezonun fikstüründe olmayan) etkin kulüpler. */
async function joiningClubs(tx: Db, season: number): Promise<{ id: string; name: string }[]> {
  const playing = new Set(await seasonClubIds(tx, season));
  const rows = await tx
    .select({ id: clubs.id, name: clubs.name })
    .from(clubs)
    .where(activeClub())
    .orderBy(clubs.name);
  return rows.filter((c) => !playing.has(c.id));
}

/**
 * Bekleyen kulüpleri lige al ekranının durumu: güncel sezon (yoksa, bittiyse ya da iptal
 * edildiyse null), sezon başladı mı, sırada bekleyen kulüpler ve sezon başladıysa lige almanın
 * önizlemesi (ligin kalan maçı yoksa null).
 */
export async function joiningClubsStatus(
  db: Db,
  now: Date,
): Promise<{
  season: number | null;
  started: boolean;
  clubs: { id: string; name: string }[];
  midSeason: SerializedPreview | null;
}> {
  const season = await currentSeason(db);
  const [row] = await db
    .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, season));
  const [any] = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .where(eq(fixtures.season, season))
    .limit(1);
  if (!any || row?.endedAt || row?.cancelledAt) {
    return { season: null, started: false, clubs: [], midSeason: null };
  }
  const started = await seasonBegun(db, season);
  const waiting = await joiningClubs(db, season);
  let midSeason: SerializedPreview | null = null;
  if (started && waiting.length > 0) {
    const divisions = await divisionMapOf(db, season);
    try {
      const joining = waiting.map((c) => c.id);
      midSeason = serializePreview(
        (await prepareLateJoin(db, season, joining, divisions, now)).preview,
      );
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
    }
  }
  return { season, started, clubs: waiting, midSeason };
}

type SerializedPreview = Omit<LateJoinPreview, "previousEndsAt" | "endsAt"> & {
  previousEndsAt: string;
  endsAt: string;
};

function serializePreview(p: LateJoinPreview): SerializedPreview {
  return { ...p, previousEndsAt: p.previousEndsAt.toISOString(), endsAt: p.endsAt.toISOString() };
}

/**
 * Bekleyen kulüpleri lige al (GAME_DESIGN › Admin paneli › Bekleyen kulüpleri lige al): sırada
 * bekleyen kulüpler bu sezona alınır. Sezonun hiçbir lig ya da kupa maçı kilitlenmemişse fikstür
 * sezonun kayıtlı başlangıç gününden, aynı kura tuzuyla yeniden çekilir (ligi yeniden başlatmanın
 * maçsız hâli). Sezon başladıysa oynanmış maçlar kalır ve eksik maçlar takvime eklenir
 * (`late-join.ts`: normal maç günleri yerinde, ek maç günleri, gerekirse sezon uzar; kupa 1. turu
 * kilitlenmediyse yeniden çekilir). İki lig oynanıyorsa bekleyenler 1. Lig'e girer. Bütçe, puan
 * cezası, kadro ve transferler olduğu gibi kalır; yeni kulüplere sezon başı işleri (kadro, PAF,
 * sözleşme, açılış bakiyesi, lig geliri) yapılır. Silinen maçlara oynanmış açık iddialar iade
 * edilir. Hatalar: 409 `season_mismatch`, `match_live`, `season_started` (ligin kalan maçı yok),
 * `no_joining_clubs`. İşlem kaydı `season.admitJoining`.
 */
export async function admitJoiningClubs(
  db: Db,
  opts: { season: number; reason: string },
  actor: Actor,
  now: Date,
): Promise<{
  season: number;
  fixtureCount: number;
  joined: number;
  midSeason: SerializedPreview | null;
}> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    const { season } = opts;
    await lockRunningSeason(tx, season, "lige kulüp alınamaz");
    const begun = await seasonBegun(tx, season);
    const waiting = await joiningClubs(tx, season);
    if (waiting.length === 0) {
      throw new HttpError(409, "no_joining_clubs", "Sırada bekleyen kulüp yok");
    }
    const joining = waiting.map((c) => c.id);
    const clubIds = [...(await seasonClubIds(tx, season)), ...joining];

    const divisions = await divisionMapOf(tx, season);
    // Sezon ortasında plan, kulüpler lige yazılmadan önce hesaplanır (kalan maç yoksa 409).
    const prepared = begun ? await prepareLateJoin(tx, season, joining, divisions, now) : null;
    if (divisions) {
      for (const id of joining) divisions.set(id, "first");
      await tx
        .insert(seasonDivisions)
        .values(joining.map((clubId) => ({ season, clubId, division: "first" as const })))
        .onConflictDoNothing();
    }

    let fixtureCount: number;
    if (prepared) {
      await applyLateJoin(tx, season, joining, prepared, now);
      fixtureCount = prepared.preview.added;
    } else {
      fixtureCount = await redrawSeason(tx, season, clubIds, divisions, now);
    }
    await setUpJoiningClubs(tx, season, joining, divisions, now);
    const midSeason = prepared ? serializePreview(prepared.preview) : null;
    // Maçı silinen açık iddialar hemen iade edilir.
    await settleBetting(tx, now);

    await writeAudit(tx, {
      actor,
      action: "season.admitJoining",
      target: String(season),
      after: {
        clubs: waiting.map((c) => c.name),
        joined: joining.length,
        fixtureCount,
        ...(midSeason ? { midSeason } : {}),
        reason: opts.reason,
      },
    });
    return { season, fixtureCount, joined: joining.length, midSeason };
  });
}
