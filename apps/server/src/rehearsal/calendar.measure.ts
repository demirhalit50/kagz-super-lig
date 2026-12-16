import type { ConditionSample, MatchLineups } from "@kagz/shared";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client";
import {
  attributeTrainingDays,
  fixtures,
  matches,
  playerHistory,
  players,
  settings,
  type MatchAftermathData,
} from "../db/schema";
import { runMatchday } from "../jobs/matchday";
import { official } from "../league/competition";
import { startSeason } from "../league/service";
import type { SettingKey } from "../settings/defaults";
import { getSetting } from "../settings/service";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { seedTestLeague } from "../test/league";

/**
 * Takvim ölçümü (GAME_DESIGN › Lig ve sezon yapısı › Oyun haftası; Halit isteği, 2026-12-14).
 * Aynı 12 kulüplük lig, her takvimle ayrı bir veritabanında bir sezon baştan sona oynatılır
 * (maç günü işi, sahte saat) ve sezonun kayıtlarından ölçülür:
 *
 * - Maça giriş kondisyonu (ilk 11, dakika 0 örneği): kulübün önceki maçından bu yana geçen süreye
 *   ve yarışmaya göre; önceki maçta oynayan ilk 11 oyuncusu ayrıca (rotasyonun değeri).
 * - Maçı bitirme kondisyonu, sakatlık sıklığı (önceki maçtan bu yana geçen süreye göre) ve
 *   sakatlığın kaçırttığı resmi maç sayısı (`injury.days` ve kulübün fikstürüyle).
 * - Sezonun toplam gelişimi (MY farkı, yaşlanmadan önce) ve özellik antrenmanı: sezon içindeki
 *   antrenman günü ve bütün puanlar tek oyuncudayken kaç tur (her tur ekranda +5).
 * - Lig ve kupa: maç başına gol, ev / beraberlik / deplasman oranı.
 *
 * Kulüplerin antrenörü yok (kondisyoner etkisi 1), taktikleri otomatik dizilim. Takvimler
 * `KAGZ_CALENDARS` ile seçilir (ör. `new,old`); `KAGZ_RECOVERY=15,20` yeni takvime o toparlanma
 * değerleriyle birer takvim ekler. Dakikalar sürer: `pnpm --filter @kagz/server measure`.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STEP_MS = 6 * HOUR;
/** Canlı maç varken adım (yayının bitişi kaçmasın). */
const LIVE_STEP_MS = 20 * 60_000;
const SEASON_LIMIT_MS = 400 * DAY;
/**
 * Motorun sakatlık ağırlığı (kaç "maç", `injury.days` sırası) ve olasılığı: motor › `MODEL.injury`
 * (`matches` [1, 2, 3, 4, 6], ağırlıklar [45, 25, 15, 10, 5]; dışa açık değil).
 */
const INJURY_WEIGHTS: readonly (readonly [number, number])[] = [
  [1, 0.45],
  [2, 0.25],
  [3, 0.15],
  [4, 0.1],
  [6, 0.05],
];

type Overrides = Partial<Record<SettingKey, unknown>>;

interface Calendar {
  id: string;
  label: string;
  settings: Overrides;
}

/** Haftada bir maç günündeki sayılar (Halit kararı 2026-12-13'ten önce). */
const OLD_VALUES: Overrides = {
  "condition.recoveryPerDay": 10,
  "injury.days": [2, 5, 9, 14, 17, 20],
  "attributeTraining.daysAtFullPoints": 7,
};

const CALENDARS: Calendar[] = [
  { id: "new", label: "Pzt/Çar/Cum, yeni sayılar", settings: {} },
  {
    id: "old",
    label: "Cuma, eski sayılar",
    settings: { "league.matchdayCron": "0 22 * * 5", ...OLD_VALUES },
  },
  { id: "unscaled", label: "Pzt/Çar/Cum, eski sayılar", settings: OLD_VALUES },
  ...(process.env.KAGZ_RECOVERY ?? "")
    .split(",")
    .filter(Boolean)
    .map((v) => ({
      id: `recovery${v}`,
      label: `Pzt/Çar/Cum, toparlanma ${v}/gün`,
      settings: { "condition.recoveryPerDay": Number(v) },
    })),
];

const chosen = (process.env.KAGZ_CALENDARS ?? "").split(",").filter(Boolean);
const calendars = chosen.length
  ? CALENDARS.filter((c) => chosen.includes(c.id) || c.id.startsWith("recovery"))
  : CALENDARS;

// --- istatistik ---

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
function quantile(xs: number[], q: number) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}
const share = (xs: number[], f: (x: number) => boolean) =>
  xs.length ? (100 * xs.filter(f).length) / xs.length : NaN;

/** Kondisyon dağılımının özeti (ekranda yazılan tam sayılar). */
function conditionSummary(xs: number[]) {
  return {
    n: xs.length,
    ort: round(mean(xs)),
    p10: round(quantile(xs, 0.1)),
    en_az: round(Math.min(...xs)),
    "tam_%": round(share(xs, (x) => x >= 99.5)),
    "<90_%": round(share(xs, (x) => x < 90)),
    "<85_%": round(share(xs, (x) => x < 85)),
  };
}

/** Önceki maçtan bu yana geçen süre (lig günleri 22:00, kupa 21:00: ±1 saat). */
function gapBucket(hours: number | null) {
  if (hours === null) return "ilk maç";
  if (hours <= 30) return "1 gün";
  if (hours <= 54) return "2 gün";
  if (hours <= 78) return "3 gün";
  return "4+ gün";
}

// --- sezon ---

const setNow = (t: number | Date) => vi.setSystemTime(t);

/**
 * Sıradaki an: altı saatlik adım ya da daha yakınsa maçın kilit / başlama anı; yayında maç varken
 * 20 dakika.
 */
async function nextMoment(db: Db, lockMinutes: number): Promise<number> {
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
    for (const t of [kickoff - lockMinutes * 60_000, kickoff]) if (t > now) candidates.push(t);
  }
  const [live] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(fixtures)
    .where(eq(fixtures.status, "live"));
  if ((live?.n ?? 0) > 0) candidates.push(now + LIVE_STEP_MS);
  return Math.min(...candidates);
}

async function measure(calendar: Calendar) {
  vi.useRealTimers();
  // Saat gerçek andan başlar ve yalnızca ileri gider (veritabanının kendi yazdığı zamanlar geride kalır).
  vi.useFakeTimers({ toFake: ["Date"] });
  const startedAt = performance.now();
  const { db, close } = await createTestDb();
  try {
    await seedTestLeague(db, 12);
    for (const [key, value] of Object.entries(calendar.settings)) {
      await db.insert(settings).values({ key, value });
    }
    const lockMinutes = await getSetting(db, "league.tacticLockMinutes");
    const injuryDays = await getSetting(db, "injury.days");
    const daysAtFullPoints = await getSetting(db, "attributeTraining.daysAtFullPoints");
    const startsOn = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
    await startSeason(db, { startsOn, actor: null });

    const start = await db
      .select({ id: players.id, ca: players.currentAbility, age: players.age })
      .from(players);

    const limit = Date.now() + SEASON_LIMIT_MS;
    for (;;) {
      setNow(await nextMoment(db, lockMinutes));
      // Yayındaki akış: maç sonucu ve oyunculara etkisi (`aftermath`) yayın bitince işlenir.
      const summary = await runMatchday(db, { broadcast: true });
      expect(summary.failed, JSON.stringify(summary.failed)).toEqual([]);
      if (summary.seasonEnded !== null) break;
      if (Date.now() > limit) throw new Error(`Sezon bitmedi: ${calendar.id}`);
    }

    return {
      calendar,
      minutes: round((performance.now() - startedAt) / 60_000),
      ...(await seasonReport(db, { injuryDays, daysAtFullPoints }, start)),
    };
  } finally {
    vi.useRealTimers();
    await close();
  }
}

async function seasonReport(
  db: Db,
  { injuryDays, daysAtFullPoints }: { injuryDays: readonly number[]; daysAtFullPoints: number },
  start: { id: string; ca: number; age: number }[],
) {
  const rows = await db
    .select({
      id: fixtures.id,
      competition: fixtures.competition,
      at: fixtures.scheduledAt,
      home: fixtures.homeClubId,
      away: fixtures.awayClubId,
      forfeit: fixtures.forfeit,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      condition: matches.condition,
      lineups: matches.lineups,
      aftermath: matches.aftermath,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(and(eq(fixtures.season, 1), official()))
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id));

  // Kulübün resmi maçları sırayla (önceki maçtan geçen süre ve önceki maçta oynayanlar için).
  const timeline = new Map<string, typeof rows>();
  for (const r of rows) {
    for (const club of [r.home, r.away]) timeline.set(club, [...(timeline.get(club) ?? []), r]);
  }
  const previousOf = (club: string, id: string) => {
    const list = timeline.get(club)!;
    const i = list.findIndex((r) => r.id === id);
    return i > 0 ? list[i - 1]! : null;
  };
  const playedIn = (r: (typeof rows)[number] | null, club: string) => {
    const final = r?.aftermath as MatchAftermathData | null | undefined;
    if (!r || !final) return new Map<string, number>();
    return new Map(
      Object.entries(r.home === club ? final.finalCondition.home : final.finalCondition.away),
    );
  };

  const entry = new Map<string, number[]>();
  /** Önceki maçta oynamış ilk 11 oyuncusu: o maçı bitirdiği ve bu maça girdiği kondisyon. */
  const rested = new Map<string, { before: number[]; after: number[] }>();
  const injuries = new Map<string, { teamMatches: number; injuries: number }>();
  const finals: number[] = [];
  const missed: number[] = [];
  const weights: number[] = [];
  const expectedMissed = new Map<string, number[]>();
  const add = <T>(m: Map<string, T>, key: string, init: () => T) => {
    if (!m.has(key)) m.set(key, init());
    return m.get(key)!;
  };

  for (const r of rows) {
    if (r.forfeit) continue;
    const samples = (r.condition ?? []) as ConditionSample[];
    const first = [...samples].sort((a, b) => a.minute - b.minute)[0];
    const lineups = r.lineups as MatchLineups;
    const aftermath = r.aftermath as MatchAftermathData | null;
    for (const side of ["home", "away"] as const) {
      const club = side === "home" ? r.home : r.away;
      const prev = previousOf(club, r.id);
      const gap = prev ? (r.at.getTime() - prev.at.getTime()) / HOUR : null;
      const key = `${r.competition === "league" ? "lig" : "kupa"} · ${gapBucket(gap)}`;
      const all = `hepsi · ${gapBucket(gap)}`;
      if (first) {
        for (const k of [key, all]) add(entry, k, () => []).push(...first[side]);
        const before = playedIn(prev, club);
        lineups[side].forEach((l, slot) => {
          const was = before.get(l.playerId);
          if (was === undefined) return;
          for (const k of [key, all]) {
            const bucket = add(rested, k, () => ({ before: [], after: [] }));
            bucket.before.push(was);
            bucket.after.push(first[side][slot]!);
          }
        });
      }
      const hurt = (aftermath?.injuries ?? []).filter((i) =>
        side === "home"
          ? i.playerId in (aftermath?.finalCondition.home ?? {})
          : i.playerId in (aftermath?.finalCondition.away ?? {}),
      );
      for (const k of [key, all]) {
        const bucket = add(injuries, k, () => ({ teamMatches: 0, injuries: 0 }));
        bucket.teamMatches++;
        bucket.injuries += hurt.length;
      }
      if (aftermath) finals.push(...Object.values(aftermath.finalCondition[side]));
      // Sakatlığın kaçırttığı resmi maç: bitişi (maç saati + gün) maç saatinden sonra olanlar.
      const missedAfter = (weight: number) => {
        const days = injuryDays[Math.min(Math.max(weight, 1), injuryDays.length) - 1] ?? 0;
        const until = r.at.getTime() + days * DAY;
        return timeline
          .get(club)!
          .filter((f) => f.at.getTime() > r.at.getTime() && until > f.at.getTime()).length;
      };
      for (const i of hurt) {
        weights.push(i.matches);
        missed.push(missedAfter(i.matches));
      }
      // Beklenen: bu maçta sakatlanan bir oyuncu, motorun ağırlık dağılımıyla kaç maç kaçırırdı
      // (sakatlık az olduğu için gerçekleşenden daha az gürültülü).
      const expected = INJURY_WEIGHTS.reduce((a, [w, p]) => a + p * missedAfter(w), 0);
      add(expectedMissed, r.competition === "league" ? "lig" : "kupa", () => []).push(expected);
    }
  }

  const results = (competition: "league" | "cup") => {
    const list = rows.filter((r) => (competition === "league") === (r.competition === "league"));
    const goals = list.map((r) => r.homeScore + r.awayScore);
    return {
      maç: list.length,
      gol: round(mean(goals), 2),
      "ev_%": round(
        share(
          list.map((r) => r.homeScore - r.awayScore),
          (d) => d > 0,
        ),
      ),
      "beraberlik_%": round(
        share(
          list.map((r) => r.homeScore - r.awayScore),
          (d) => d === 0,
        ),
      ),
      "deplasman_%": round(
        share(
          list.map((r) => r.homeScore - r.awayScore),
          (d) => d < 0,
        ),
      ),
    };
  };

  // Gelişim: sezonun son gelişim kaydı ile sezon başı arasındaki MY farkı (yaşlanmadan önce).
  const history = await db
    .select({ playerId: playerHistory.playerId, ca: playerHistory.currentAbility })
    .from(playerHistory)
    .where(eq(playerHistory.season, 1))
    .orderBy(asc(playerHistory.id));
  const lastCa = new Map(history.map((h) => [h.playerId, h.ca]));
  const deltas = start
    .filter((p) => lastCa.has(p.id))
    .map((p) => ({ age: p.age, delta: lastCa.get(p.id)! - p.ca }));

  const first = rows[0]!.at;
  const last = rows[rows.length - 1]!.at;
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const trainingDays = (
    await db.select({ day: attributeTrainingDays.day }).from(attributeTrainingDays)
  )
    .map((d) => d.day)
    .filter((d) => d > day(first) && d <= day(last)).length;

  return {
    sezon_gün: round((last.getTime() - first.getTime()) / DAY),
    lig: results("league"),
    kupa: results("cup"),
    giriş: Object.fromEntries([...entry].sort().map(([k, xs]) => [k, conditionSummary(xs)])),
    önceki_maçta_oynayan: Object.fromEntries(
      [...rested].sort().map(([k, v]) => [
        k,
        {
          n: v.before.length,
          bitirdiği: round(mean(v.before)),
          girdiği: round(mean(v.after)),
          "tam_%": round(share(v.after, (x) => x >= 99.5)),
          "<90_%": round(share(v.after, (x) => x < 90)),
        },
      ]),
    ),
    bitiş: conditionSummary(finals),
    sakatlık: {
      toplam: weights.length,
      ağırlık_ort: round(mean(weights), 2),
      kaçırılan_maç_ort: round(mean(missed), 2),
      beklenen_kaçırılan: Object.fromEntries(
        [...expectedMissed].map(([k, xs]) => [k, round(mean(xs), 3)]),
      ),
      "hiç_kaçırmayan_%": round(share(missed, (m) => m === 0)),
      takım_maçı_başına: Object.fromEntries(
        [...injuries]
          .sort()
          .map(([k, v]) => [
            k,
            `${round(v.injuries / v.teamMatches, 3)} (${v.injuries}/${v.teamMatches})`,
          ]),
      ),
    },
    gelişim: {
      oyuncu: deltas.length,
      toplam_my: deltas.reduce((a, d) => a + d.delta, 0),
      ort_my: round(mean(deltas.map((d) => d.delta)), 2),
      "21_ve_altı_ort": round(mean(deltas.filter((d) => d.age <= 21).map((d) => d.delta)), 2),
      "28_ve_üstü_ort": round(mean(deltas.filter((d) => d.age >= 28).map((d) => d.delta)), 2),
    },
    antrenman: {
      sezonda_gün: trainingDays,
      // Bütün puanlar tek oyuncudayken sezonda kaç tur (her tur özelliğe +1, ekranda +5).
      tam_puanla_tur: round(trainingDays / daysAtFullPoints, 1),
    },
  };
}

describe.runIf(HAS_TEST_DB)("takvim ölçümü (Oyun haftası)", () => {
  it.each(calendars)("$label: bir sezon", async (calendar) => {
    const report = await measure(calendar);
    expect(report.lig.maç).toBe(132);
    console.info(
      `\n=== ${calendar.label} (${calendar.id}) ===\n${JSON.stringify(report, null, 2)}`,
    );
  });
});
