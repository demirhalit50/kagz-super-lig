import { describe, expect, it } from "vitest";
import {
  ageOutDecision,
  dropFromLineup,
  intakePlan,
  intakeQuality,
  isLockedFiller,
  readyChance,
  repairLineup,
  weekIndex,
  weeklyProspectCount,
} from "./youth";

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

describe("hafta numarası (pazartesi 00:00, lig saat dilimi)", () => {
  const tz = "Europe/Istanbul";
  it("pazar gecesi ile pazartesi sabahı farklı haftadır", () => {
    // 2027-03-07 pazar, 2027-03-08 pazartesi (İstanbul UTC+3).
    const sunday = new Date("2027-03-07T20:59:00Z"); // İstanbul 23:59 pazar
    const monday = new Date("2027-03-07T21:00:00Z"); // İstanbul 00:00 pazartesi
    expect(weekIndex(monday, tz)).toBe(weekIndex(sunday, tz) + 1);
    expect(weekIndex(new Date("2027-03-14T20:59:00Z"), tz)).toBe(weekIndex(monday, tz));
    expect(weekIndex(new Date("2027-03-14T21:00:00Z"), tz)).toBe(weekIndex(monday, tz) + 1);
  });
  it("saat dilimine göre değişir", () => {
    const at = new Date("2027-03-07T22:00:00Z");
    expect(weekIndex(at, "UTC")).toBe(weekIndex(at, tz) - 1);
  });
});

describe("PAF maç kadrosu", () => {
  const lineup = { starters: ids("s", 11), bench: ids("b", 3) };

  it("yedek çıkarılınca yalnızca yedekten düşer", () => {
    expect(dropFromLineup(lineup, "b2")).toEqual({
      starters: lineup.starters,
      bench: ["b1", "b3"],
    });
    expect(dropFromLineup(lineup, "yok")).toEqual(lineup);
    expect(dropFromLineup(null, "s1")).toBeNull();
  });

  it("ilk 11'den çıkanın yerine ilk yedek geçer; yedek yoksa kadro otomatiğe döner", () => {
    const next = dropFromLineup(lineup, "s3")!;
    expect(next.starters[2]).toBe("b1");
    expect(next.starters).toHaveLength(11);
    expect(next.bench).toEqual(["b2", "b3"]);
    expect(dropFromLineup({ starters: lineup.starters, bench: [] }, "s3")).toBeNull();
  });

  it("kadroda olmayan oyuncular kayıtlı kadrodan düşülür", () => {
    const squad = new Set([...lineup.starters, ...lineup.bench].filter((id) => id !== "s1"));
    const fixed = repairLineup(lineup, squad)!;
    expect(fixed.starters).not.toContain("s1");
    expect(fixed.starters[0]).toBe("b1");
    expect(repairLineup(lineup, new Set(lineup.starters.slice(0, 5)))).toBeNull();
    expect(repairLineup(null, squad)).toBeNull();
  });
});

describe("yeni gençlerin kalitesi (genç yetenek avcısı)", () => {
  const rules = {
    worst: { averagePotential: 52, wonderkidChance: 0.01 },
    best: { averagePotential: 65, wonderkidChance: 0.05 },
  };
  it("avcısız kulüp en zayıf, en iyi avcı en iyi seviyede; arası doğrusal", () => {
    expect(intakeQuality(null, rules)).toEqual(rules.worst);
    expect(intakeQuality(1, rules)).toEqual(rules.worst);
    expect(intakeQuality(20, rules)).toEqual(rules.best);
    const mid = intakeQuality(10.5, rules);
    expect(mid.averagePotential).toBeCloseTo(58.5, 10);
    expect(mid.wonderkidChance).toBeCloseTo(0.03, 10);
  });

  it("hazır genç ihtimali avcının yeteneğiyle doğrusal artar; avcısız kulüp en zayıfta", () => {
    const ready = { worst: 0.1, best: 0.25 };
    expect(readyChance(null, ready)).toBe(0.1);
    expect(readyChance(1, ready)).toBe(0.1);
    expect(readyChance(20, ready)).toBe(0.25);
    expect(readyChance(10.5, ready)).toBeCloseTo(0.175, 10);
    expect(readyChance(30, ready)).toBe(0.25);
  });
});

describe("21 yaş kuralı: uygulanacak karar", () => {
  it("seçilmediyse A takımda yer varsa oraya, yoksa havuza", () => {
    expect(ageOutDecision(null, true)).toBe("promote");
    expect(ageOutDecision(null, false)).toBe("pool");
  });
  it("menajerin seçimi uygulanır; A takım doluysa 'A takıma al' havuza döner", () => {
    expect(ageOutDecision("release", true)).toBe("release");
    expect(ageOutDecision("pool", true)).toBe("pool");
    expect(ageOutDecision("promote", true)).toBe("promote");
    expect(ageOutDecision("promote", false)).toBe("pool");
  });
});

describe("sezonluk genç alımı: avcının gençleri ve dolgu gençler", () => {
  const plan = (real: number, fillers: number, scoutCount = 3, fillSize = 15) =>
    intakePlan({ real, fillers, scoutCount, fillSize, max: 15 });

  it("avcının gençleri önce gelir, kalan boşluk dolguyla tamamlanır", () => {
    expect(plan(8, 0)).toEqual({ scouted: 3, dropped: 0, filled: 4 });
    expect(plan(0, 0, 6)).toEqual({ scouted: 6, dropped: 0, filled: 9 });
    expect(plan(12, 0)).toEqual({ scouted: 3, dropped: 0, filled: 0 });
  });
  it("dolgu genç avcının gencine yer kaplamaz: kadro dolarsa en zayıf dolgular ayrılır", () => {
    expect(plan(9, 6)).toEqual({ scouted: 3, dropped: 3, filled: 0 });
    expect(plan(10, 3)).toEqual({ scouted: 3, dropped: 1, filled: 0 });
    expect(plan(13, 2)).toEqual({ scouted: 2, dropped: 2, filled: 0 });
    // Yer varsa dolgular kalır, eksik yine tamamlanır.
    expect(plan(5, 4)).toEqual({ scouted: 3, dropped: 0, filled: 3 });
  });
  it("dolgu olmayan oyunculardan yer kalmadıysa kimse gelmez", () => {
    expect(plan(15, 0)).toEqual({ scouted: 0, dropped: 0, filled: 0 });
    expect(plan(14, 1)).toEqual({ scouted: 1, dropped: 1, filled: 0 });
  });
  it("dolgu büyüklüğü ayardan: 0 ise dolgu gelmez (eski kural), 12 ise 12'ye tamamlanır", () => {
    expect(plan(8, 0, 3, 0)).toEqual({ scouted: 3, dropped: 0, filled: 0 });
    expect(plan(8, 0, 3, 12)).toEqual({ scouted: 3, dropped: 0, filled: 1 });
    expect(plan(8, 0, 3, 99)).toEqual({ scouted: 3, dropped: 0, filled: 4 });
  });
  it("dolgu genç kilidi 21 yaşını geçince kalkar", () => {
    expect(isLockedFiller({ youthFiller: true, age: 16 })).toBe(true);
    expect(isLockedFiller({ youthFiller: true, age: 21 })).toBe(true);
    expect(isLockedFiller({ youthFiller: true, age: 22 })).toBe(false);
    expect(isLockedFiller({ youthFiller: false, age: 16 })).toBe(false);
  });
});

describe("haftalık öneri sayısı", () => {
  const steps = [
    { minAbility: 1, count: 2 },
    { minAbility: 8, count: 3 },
    { minAbility: 15, count: 4 },
  ];
  it("avcının yeteneğinin ulaştığı en yüksek basamak; avcı yoksa 0", () => {
    expect([null, 1, 7, 8, 14, 15, 20].map((a) => weeklyProspectCount(a, steps))).toEqual([
      0, 2, 2, 3, 3, 4, 4,
    ]);
  });
});
