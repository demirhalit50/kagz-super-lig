import { describe, expect, it } from "vitest";
import { computeCurrentAbility } from "./ability";
import {
  DEFAULT_DEVELOPMENT_RULES as RULES,
  ageBase,
  developPlayer,
  weeklyGain,
  type DevelopmentContext,
  type DevelopmentPlayer,
} from "./development";
import { generatePlayer } from "./generator";
import { Rng } from "./rng";

const REGULAR: DevelopmentContext = { focus: "balanced", playingTime: "regular" };
const WEEKS = 22;

/** Üretilmiş oyuncudan gelişim girdisi (GK ve kişilik sabitlenebilir). */
function youngster(seed: string, over: Partial<DevelopmentPlayer> = {}): DevelopmentPlayer {
  const p = generatePlayer(new Rng(seed), { position: "CM", age: 17 });
  return {
    age: p.age,
    position: p.position,
    attributes: p.attributes,
    progress: {},
    potential: 85,
    growthRate: 1,
    personality: "professional",
    ...over,
  };
}

/** `seasons` sezon boyunca haftalık gelişim; her sezon sonunda yaş bir artar. */
function grow(start: DevelopmentPlayer, seasons: number, ctx = REGULAR, seed = "kariyer") {
  let p = start;
  const byAge: number[] = [];
  for (let s = 0; s < seasons; s++) {
    for (let w = 0; w < WEEKS; w++) {
      const r = developPlayer(p, ctx, RULES, new Rng(`${seed}:${s}:${w}`));
      p = { ...p, attributes: r.attributes, progress: r.progress };
    }
    p = { ...p, age: p.age + 1 };
    byAge.push(computeCurrentAbility(p.attributes, p.position));
  }
  return { player: p, byAge };
}

describe("haftalık gelişim formülü", () => {
  it("yaş tabanı: 16–20 yüksek, 21–24 orta, 25–28 düşük, 29 ve üstü sıfır", () => {
    expect(ageBase(16, RULES)).toBe(RULES.ageBase.young);
    expect(ageBase(20, RULES)).toBe(RULES.ageBase.young);
    expect(ageBase(21, RULES)).toBe(RULES.ageBase.mid);
    expect(ageBase(24, RULES)).toBe(RULES.ageBase.mid);
    expect(ageBase(25, RULES)).toBe(RULES.ageBase.late);
    expect(ageBase(28, RULES)).toBe(RULES.ageBase.late);
    expect(ageBase(29, RULES)).toBe(0);
    expect(RULES.ageBase.young).toBeGreaterThan(RULES.ageBase.mid);
    expect(RULES.ageBase.mid).toBeGreaterThan(RULES.ageBase.late);
  });

  it("ΔMY = B × GK × S × T × (PO − MY) / PO + ε", () => {
    const base = {
      age: 18,
      potential: 80,
      currentAbility: 60,
      personality: "professional",
    } as const;
    const gain = (over: object = {}, ctx: object = {}, noise = 0) =>
      weeklyGain(
        { ...base, growthRate: 1, ...over },
        { playingTime: "regular", ...ctx },
        { ...RULES, personality: { ...RULES.personality, professional: 1 } },
        noise,
      );
    // 0,85 × 1 × 1 × 1 × (80 − 60) / 80
    expect(gain()).toBeCloseTo(0.85 * 0.25, 10);
    expect(gain({ growthRate: 1.4 })).toBeCloseTo(0.85 * 1.4 * 0.25, 10);
    expect(gain({}, { playingTime: "partial" })).toBeCloseTo(0.85 * 0.8 * 0.25, 10);
    expect(gain({}, { playingTime: "none" })).toBeCloseTo(0.85 * 0.5 * 0.25, 10);
    expect(gain({}, { coach: 1.15 })).toBeCloseTo(0.85 * 1.15 * 0.25, 10);
    expect(gain({}, {}, 1)).toBeCloseTo(0.85 * 0.25 + RULES.noise, 10);
    // Potansiyeline varan oyuncu gelişmez; sapma gelişimi eksiye düşürmez.
    expect(gain({ currentAbility: 80 }, {}, 0)).toBe(0);
    expect(gain({ currentAbility: 80 }, {}, -1)).toBe(0);
    // 29 yaş ve üstü: sapma dahil sıfır.
    expect(gain({ age: 29 }, {}, 1)).toBe(0);
  });

  it("maç puanı çarpanı ve günlük pay: kazanım ve sapma birlikte ölçeklenir", () => {
    const gain = (ctx: object = {}, noise = 0) =>
      weeklyGain(
        { age: 18, potential: 80, currentAbility: 60, growthRate: 1, personality: "professional" },
        { playingTime: "regular", ...ctx },
        { ...RULES, personality: { ...RULES.personality, professional: 1 } },
        noise,
      );
    expect(gain({ form: 1.15 })).toBeCloseTo(0.85 * 1.15 * 0.25, 10);
    expect(gain({ form: 0.85 })).toBeCloseTo(0.85 * 0.85 * 0.25, 10);
    // Günlük: haftanın 0,35'i; sapma da aynı payla.
    expect(gain({ scale: 0.35 }, 1)).toBeCloseTo((0.85 * 0.25 + RULES.noise) * 0.35, 10);
    expect(gain({ scale: 0 }, 1)).toBe(0);
    expect(gain({ scale: -1 })).toBe(0);
  });

  it("günlük adımlarla toplam gelişim haftalıkla aynı yerde biter", () => {
    const p = youngster("daily", { potential: 85 });
    const weekly = grow(p, 2, REGULAR, "daily").player;
    // Bir sezonda 22 hafta yerine ~62 gün: her gün haftanın 22/62'si.
    let daily = p;
    for (let season = 0; season < 2; season++) {
      for (let d = 0; d < 62; d++) {
        const r = developPlayer(
          daily,
          { ...REGULAR, scale: 22 / 62 },
          RULES,
          new Rng(`daily:${season}:${d}`),
        );
        daily = { ...daily, attributes: r.attributes, progress: r.progress };
      }
      daily = { ...daily, age: daily.age + 1 };
    }
    const my = (x: typeof p) => computeCurrentAbility(x.attributes, x.position);
    expect(Math.abs(my(daily) - my(weekly))).toBeLessThanOrEqual(1);
  });

  it("kişilik hızı biraz etkiler: hırslı > profesyonel > medya düşkünü > tembel", () => {
    const of = (personality: DevelopmentPlayer["personality"]) =>
      weeklyGain(
        { age: 18, potential: 80, currentAbility: 60, growthRate: 1, personality },
        { playingTime: "regular" },
        RULES,
      );
    expect(of("ambitious")).toBeGreaterThan(of("professional"));
    expect(of("professional")).toBeGreaterThan(of("mediaDarling"));
    expect(of("mediaDarling")).toBeGreaterThan(of("lazy"));
    // "Biraz": en hızlı ile en yavaş arasında %25'ten az fark.
    expect(of("ambitious") / of("lazy")).toBeLessThan(1.25);
  });
});

describe("gelişimin özelliklere dağıtımı", () => {
  it("deterministik: aynı girdi ve RNG aynı sonucu verir; girdi değişmez", () => {
    const p = youngster("det");
    const snapshot = structuredClone(p);
    const a = developPlayer(p, REGULAR, RULES, new Rng("w1"));
    const b = developPlayer(p, REGULAR, RULES, new Rng("w1"));
    expect(a).toEqual(b);
    expect(p).toEqual(snapshot);
  });

  it("MY hiçbir zaman potansiyeli geçmez; özellikler 20'yi, ilerleme 1'i aşmaz", () => {
    for (let i = 0; i < 12; i++) {
      const start = youngster(`cap:${i}`, { potential: 55 + i * 4, growthRate: 1.4 });
      const potential = Math.max(
        start.potential,
        computeCurrentAbility(start.attributes, start.position),
      );
      const { player, byAge } = grow({ ...start, potential }, 12, REGULAR, `cap:${i}`);
      expect(Math.max(...byAge)).toBeLessThanOrEqual(potential);
      for (const group of Object.values(player.attributes) as Record<string, number>[]) {
        for (const value of Object.values(group)) expect(value).toBeLessThanOrEqual(20);
      }
      for (const value of Object.values(player.progress)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }
    }
  });

  it("kariyer eğrisi: genç hızlı gelişir, yavaşlar, 29'da durur; GK tavana yaklaşma hızını belirler", () => {
    const run = (growthRate: number) => grow(youngster("egri", { growthRate }), 14).byAge;
    const slow = run(0.6);
    const normal = run(1);
    const fast = run(1.4);
    // Hiç gerilemez ve kazanım azalarak sürer: ilk 4 sezon > sonraki 4 sezon > son 4 sezon.
    const start = computeCurrentAbility(youngster("egri").attributes, "CM");
    const yearly = normal.map((v, i) => v - (i === 0 ? start : normal[i - 1]!));
    expect(yearly.every((d) => d >= 0)).toBe(true);
    const block = (from: number) => normal[from + 3]! - (from === 0 ? start : normal[from - 1]!);
    expect(block(0)).toBeGreaterThan(block(4));
    expect(block(4)).toBeGreaterThan(block(8));
    // 17 yaşında başlayan oyuncu 12 sezon sonra 29'dur: sonrası değişmez.
    expect(normal[13]).toBe(normal[11]);
    // Ortalama GK potansiyelin %88'ini geçer; hızlı gelişen daha yakına, yavaş gelişen uzağa.
    expect(normal[11]!).toBeGreaterThanOrEqual(85 * 0.88);
    expect(fast[11]!).toBeGreaterThan(normal[11]!);
    expect(normal[11]!).toBeGreaterThan(slow[11]! + 3);
    console.info(
      `Gelişim (17 yaş, MY ${start}, PO 85): GK 0,6 → ${slow.join(" ")} | GK 1,0 → ${normal.join(" ")} | GK 1,4 → ${fast.join(" ")}`,
    );
  });

  it("az oynayan daha yavaş gelişir", () => {
    const of = (playingTime: DevelopmentContext["playingTime"]) =>
      grow(youngster("sure"), 3, { focus: "balanced", playingTime }).byAge[2]!;
    expect(of("regular")).toBeGreaterThan(of("partial"));
    expect(of("partial")).toBeGreaterThan(of("none"));
  });

  it("antrenman odağı yön seçimidir: seçilen grup hızlanır, toplam gelişim yaklaşık aynı kalır", () => {
    const sum = (g: Record<string, number>) => Object.values(g).reduce((s, v) => s + v, 0);
    const start = youngster("odak");
    const balanced = grow(start, 3, { focus: "balanced", playingTime: "regular" });
    const technical = grow(start, 3, { focus: "technical", playingTime: "regular" });
    const physical = grow(start, 3, { focus: "physical", playingTime: "regular" });
    expect(sum(technical.player.attributes.technical)).toBeGreaterThan(
      sum(balanced.player.attributes.technical),
    );
    expect(sum(technical.player.attributes.physical)).toBeLessThanOrEqual(
      sum(balanced.player.attributes.physical),
    );
    expect(sum(physical.player.attributes.physical)).toBeGreaterThan(
      sum(balanced.player.attributes.physical),
    );
    for (const focused of [technical, physical]) {
      expect(Math.abs(focused.byAge[2]! - balanced.byAge[2]!)).toBeLessThanOrEqual(2);
    }
  });

  it("antrenör çarpanı özellik bazında verilebilir: yalnızca o özellikler hızlanır ya da yavaşlar", () => {
    const sum = (g: Record<string, number>) => Object.values(g).reduce((s, v) => s + v, 0);
    const start = youngster("antrenor");
    const plain = grow(start, 3);
    // Boş çarpan tablosu antrenörsüzle birebir aynıdır.
    expect(grow(start, 3, { ...REGULAR, coach: {} })).toEqual(plain);
    const physical = Object.fromEntries(
      (["pace", "stamina", "strength", "agility"] as const).map((k) => [k, 1.15]),
    );
    const fit = grow(start, 3, { ...REGULAR, coach: physical });
    expect(sum(fit.player.attributes.physical)).toBeGreaterThan(
      sum(plain.player.attributes.physical),
    );
    const slow = grow(start, 3, {
      ...REGULAR,
      coach: Object.fromEntries(Object.keys(physical).map((k) => [k, 0.85])),
    });
    expect(sum(slow.player.attributes.physical)).toBeLessThan(
      sum(plain.player.attributes.physical),
    );
    // MY yine potansiyeli geçmez.
    expect(fit.byAge.every((ca) => ca <= start.potential)).toBe(true);
  });

  it("saha oyuncusu kalecilikte gelişmez; kaleci kalecilikte gelişir", () => {
    const outfield = youngster("kaleci-degil");
    const grown = grow(outfield, 4).player;
    expect(grown.attributes.goalkeeping).toEqual(outfield.attributes.goalkeeping);

    const gk = generatePlayer(new Rng("kaleci"), { position: "GK", age: 17 });
    const keeper: DevelopmentPlayer = {
      age: 17,
      position: "GK",
      attributes: gk.attributes,
      progress: {},
      potential: 85,
      growthRate: 1,
      personality: "professional",
    };
    const after = grow(keeper, 4).player.attributes.goalkeeping;
    const total = (g: Record<string, number>) => Object.values(g).reduce((s, v) => s + v, 0);
    expect(total(after)).toBeGreaterThan(total(gk.attributes.goalkeeping));
  });
});
