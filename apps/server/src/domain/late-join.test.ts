import { generateDoubleRoundRobin } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  type Leg,
  type LateJoinInput,
  missingLegs,
  packRounds,
  pickDates,
  planLateJoin,
} from "./late-join";

const DAY = 86_400_000;
// 2027-01-01 Cuma 19:00 UTC (İstanbul 22:00).
const START = Date.parse("2027-01-01T19:00:00Z");
const friday = (round: number) => new Date(START + (round - 1) * 7 * DAY);

/** n kulüplü çift devreli sezon; ilk `played` hafta oynanmış, `newcomers` kulüp sonradan gelir. */
function season(n: number, played: number, newcomers: string[], seed = "tohum"): LateJoinInput {
  const old = Array.from({ length: n }, (_, i) => `k${String(i + 1).padStart(2, "0")}`);
  const pairings = generateDoubleRoundRobin(old);
  const rounds = Math.max(...pairings.map((p) => p.round));
  const leg = (p: (typeof pairings)[number]): Leg => ({
    home: p.home,
    away: p.away,
    id: `${p.round}:${p.home}`,
  });
  const upcoming = [];
  for (let round = played + 1; round <= rounds; round++) {
    upcoming.push({ at: friday(round), legs: pairings.filter((p) => p.round === round).map(leg) });
  }
  // Ek gün adayları: önümüzdeki iki maç günü arasındaki Çarşambalar.
  const catchUpDates = upcoming.slice(0, -1).map((u) => new Date(u.at.getTime() + 5 * DAY));
  const last = upcoming.at(-1)?.at.getTime() ?? friday(rounds).getTime();
  const extensionDates = Array.from(
    { length: 60 },
    (_, i) => new Date(last + (i % 2 === 0 ? 5 : 7) * DAY + Math.floor(i / 2) * 7 * DAY),
  );
  return {
    clubs: [...old, ...newcomers],
    played: pairings.filter((p) => p.round <= played).map(leg),
    upcoming,
    catchUpDates,
    extensionDates,
    seed,
  };
}

/** Planın değişmez kuralları: çift devre tam, günde bir maç, normal günler yerinde. */
function checkPlan(input: LateJoinInput, newcomers: string[]) {
  const plan = planLateJoin(input);
  const all = [...input.played, ...plan.rounds.flatMap((r) => r.legs)];
  expect(missingLegs(input.clubs, all)).toEqual([]);
  expect(all.length).toBe(input.clubs.length * (input.clubs.length - 1));
  for (const round of plan.rounds) {
    const seen = round.legs.flatMap((l) => [l.home, l.away]);
    expect(new Set(seen).size).toBe(seen.length);
  }
  const regular = plan.rounds.filter((r) => !r.catchUp);
  expect(regular.map((r) => r.at)).toEqual(input.upcoming.map((u) => u.at));
  for (const [i, round] of regular.entries()) {
    const kept = round.legs.filter((l) => input.upcoming[i]!.legs.includes(l));
    // Yeni kulüp başına en çok bir maç yer değiştirir.
    expect(kept.length).toBeGreaterThanOrEqual(input.upcoming[i]!.legs.length - newcomers.length);
    // Yeni kulüpler her normal maç gününde oynar.
    for (const c of newcomers) {
      expect(round.legs.some((l) => l.home === c || l.away === c)).toBe(true);
    }
  }
  const candidates = new Set(
    [...input.catchUpDates, ...input.extensionDates].map((d) => d.getTime()),
  );
  for (const round of plan.rounds.filter((r) => r.catchUp)) {
    expect(candidates.has(round.at.getTime())).toBe(true);
  }
  const times = plan.rounds.map((r) => r.at.getTime());
  expect(new Set(times).size).toBe(times.length);
  expect([...times].sort((a, b) => a - b)).toEqual(times);
  return plan;
}

describe("sezon ortasında lige katılım", () => {
  it("eksik maçlar: oynanmış ve planlanmış olanlar düşülür, yeni kulübün iki maçı da eksik", () => {
    const missing = missingLegs(
      ["a", "b", "c"],
      [
        { home: "a", away: "b" },
        { home: "b", away: "a" },
        { home: "x", away: "a" },
      ],
    );
    expect(missing).toEqual([
      { home: "a", away: "c" },
      { home: "b", away: "c" },
      { home: "c", away: "a" },
      { home: "c", away: "b" },
    ]);
  });

  it("12 kulüp, hiç maç yokken bile: herkes herkesle iki kez, cumalar yerinde", () => {
    const plan = checkPlan(season(12, 0, ["yeni"]), ["yeni"]);
    // 24 maçlık yeni kulüp 22 cumaya sığmaz; kayan 22 maçla birlikte birkaç ek güne dağılır.
    expect(plan.added).toBe(24);
    expect(plan.moved).toBe(22);
    expect(plan.extraMatchdays).toBeGreaterThanOrEqual(4);
    expect(plan.extraMatchdays).toBeLessThanOrEqual(5);
    expect(plan.extendedMatchdays).toBe(0);
  });

  it.each([1, 3, 6, 9])("12 kulüp, %i hafta oynanmış: sezon sonu kaymaz", (played) => {
    const plan = checkPlan(season(12, played, ["yeni"]), ["yeni"]);
    // Yeni kulübün cumalara sığmayan maçları kadar ek gün (alt sınır k+2).
    expect(plan.extraMatchdays).toBeGreaterThanOrEqual(Math.max(played + 2, 4));
    expect(plan.extraMatchdays).toBeLessThanOrEqual(Math.max(played + 2, 4) + 1);
    expect(plan.extendedMatchdays).toBe(0);
  });

  it("ikinci yarıda katılınca sezon uzar", () => {
    const plan = checkPlan(season(12, 14, ["yeni"]), ["yeni"]);
    // Kalan 8 cuma + aradaki 7 Çarşamba; yeni kulübün 24 maçı 24 güne ister.
    expect(plan.extraMatchdays).toBe(16);
    expect(plan.extendedMatchdays).toBe(9);
  });

  it("iki yeni kulüp ve tek sayıda eski kulüp de çalışır", () => {
    checkPlan(season(12, 2, ["y1", "y2"]), ["y1", "y2"]);
    checkPlan(season(11, 4, ["y1"]), ["y1"]);
    checkPlan(season(11, 0, ["y1", "y2"]), ["y1", "y2"]);
  });

  it("aynı girdi aynı planı verir; tohum değişince plan değişebilir", () => {
    const a = planLateJoin(season(12, 3, ["yeni"]));
    const b = planLateJoin(season(12, 3, ["yeni"]));
    expect(b).toEqual(a);
    const c = planLateJoin(season(12, 3, ["yeni"], "baska"));
    expect(c.extraMatchdays).toBeGreaterThan(0);
  });

  it("yerinden oynamayan maç (iptal edilmiş) gününde kalır ve kulüplerini meşgul tutar", () => {
    const input = season(12, 2, ["yeni"]);
    const fixed = input.upcoming.map((round) => {
      const leg = { ...round.legs[0]!, fixed: true };
      (round.legs as Leg[])[0] = leg;
      return { leg, at: round.at };
    });
    const plan = checkPlan(input, ["yeni"]);
    for (const { leg, at } of fixed) {
      expect(plan.rounds.find((r) => r.legs.includes(leg))?.at).toEqual(at);
    }
  });

  it("eksik maç yoksa hiçbir şey değişmez", () => {
    const input = season(12, 5, []);
    const plan = planLateJoin(input);
    expect(plan).toMatchObject({ extraMatchdays: 0, added: 0, moved: 0 });
    expect(plan.rounds.map((r) => r.legs)).toEqual(input.upcoming.map((u) => u.legs));
  });

  it("yeni kulübün iç saha ve deplasman maçları dengeli dağılır", () => {
    const plan = planLateJoin(season(12, 0, ["yeni"]));
    const venues = plan.rounds
      .filter((r) => !r.catchUp)
      .map((r) => r.legs.find((l) => l.home === "yeni" || l.away === "yeni")!)
      .map((l) => (l.home === "yeni" ? "H" : "A"))
      .join("");
    expect(venues).not.toMatch(/HHH|AAA/);
  });

  it("ek günleri paketleme: alt sınıra iner, günde bir maç", () => {
    const pool = [
      { home: "a", away: "b" },
      { home: "c", away: "d" },
      { home: "a", away: "c" },
      { home: "b", away: "d" },
    ].map((leg, origin) => ({ leg, origin }));
    const days = packRounds(["a", "b", "c", "d"], pool, "t");
    expect(days).toHaveLength(2);
  });

  it("ek gün seçimi: eşit aralık, yetmezse uzatma", () => {
    const d = (i: number) => new Date(START + i * DAY);
    const inSeason = [d(1), d(2), d(3), d(4), d(5), d(6)];
    expect(pickDates(2, inSeason, [])).toEqual([d(2), d(5)]);
    expect(pickDates(8, inSeason, [d(10), d(11), d(12)])).toEqual([...inSeason, d(10), d(11)]);
    expect(() => pickDates(10, inSeason, [d(10)])).toThrow();
  });
});
