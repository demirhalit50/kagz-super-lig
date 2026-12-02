import type { AgingProfile, Attributes, Position } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { computeCurrentAbility } from "./ability";
import {
  DEFAULT_AGING_RULES as RULES,
  agePlayer,
  agingAge,
  agingBand,
  retirementChance,
  seasonAging,
  type AgingPlayer,
} from "./aging";
import { generatePlayer, playerOfAbility } from "./generator";
import { Rng } from "./rng";

const sum = (g: Record<string, number>) => Object.values(g).reduce((s, v) => s + v, 0);

function veteran(
  seed: string,
  age: number,
  position: Position = "CM",
  agingProfile: AgingProfile = "normal",
): AgingPlayer {
  const p = generatePlayer(new Rng(seed), { position, age: 27 });
  return {
    age,
    position,
    attributes: p.attributes,
    progress: {},
    agingProfile,
    potential: Math.max(p.potential, p.currentAbility),
  };
}

/** `seasons` sezon yaşlandırır (her sezon sonunda bir yaş büyür). */
function ageSeasons(start: AgingPlayer, seasons: number, seed = "yas") {
  let p = start;
  const byAge: number[] = [];
  for (let s = 0; s < seasons; s++) {
    const r = agePlayer(p, RULES, new Rng(`${seed}:${s}`));
    p = { ...p, attributes: r.attributes, progress: r.progress, age: p.age + 1 };
    byAge.push(r.currentAbility);
  }
  return { player: p, byAge };
}

describe("yaşlanma tablosu", () => {
  it("etkin yaş: erken profil 2 yaş büyük, geç profil 2 yaş küçük, kaleci 3 yaş küçük sayılır", () => {
    expect(agingAge(31, "CM", "normal", RULES)).toBe(31);
    expect(agingAge(31, "CM", "early", RULES)).toBe(33);
    expect(agingAge(31, "CM", "late", RULES)).toBe(29);
    expect(agingAge(31, "GK", "normal", RULES)).toBe(28);
    expect(agingAge(36, "GK", "late", RULES)).toBe(31);
  });

  it("satırlar: 29'a kadar yok, 30–32, 33–35, 36 ve üstü", () => {
    expect([29, 30, 32, 33, 35, 36, 41].map(agingBand)).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(seasonAging(0, "CM", RULES)).toEqual({});
  });

  it("30–32: hız ve kondisyon yavaş düşer, teknik sabit, zihinsel yavaş artar", () => {
    const d = seasonAging(1, "CM", RULES);
    expect(d.pace).toBe(-RULES.slow);
    expect(d.stamina).toBe(-RULES.slow);
    expect(d.strength).toBeUndefined();
    expect(d.agility).toBeUndefined();
    expect(d.passing).toBeUndefined();
    expect(d.vision).toBe(RULES.mentalGain);
  });

  it("33–35: hız, kondisyon ve çeviklik hızlı düşer, teknik yavaş düşer, zihinsel sabit", () => {
    const d = seasonAging(2, "CM", RULES);
    expect([d.pace, d.stamina, d.agility]).toEqual([-RULES.fast, -RULES.fast, -RULES.fast]);
    expect(d.strength).toBeUndefined();
    expect(d.passing).toBe(-RULES.slow);
    expect(d.vision).toBeUndefined();
    // Saha oyuncusunun kalecilik özellikleri değişmez; kalecinin kaleciliği teknik gibi yaşlanır.
    expect(d.reflexes).toBeUndefined();
    expect(seasonAging(2, "GK", RULES).reflexes).toBe(-RULES.slow);
  });

  it("36 ve üstü: fizik hızlı düşer, teknik düşer, zihinsel yavaş düşer", () => {
    const d = seasonAging(3, "CM", RULES);
    expect([d.pace, d.stamina, d.strength, d.agility]).toEqual(Array(4).fill(-RULES.fast));
    expect(d.passing).toBe(-RULES.medium);
    expect(d.vision).toBe(-RULES.slow);
    expect(RULES.fast).toBeGreaterThan(RULES.medium);
    expect(RULES.medium).toBeGreaterThan(RULES.slow);
  });
});

describe("yaşlanmanın uygulanması", () => {
  it("29 yaşına kadar hiçbir özellik değişmez; deterministiktir", () => {
    const young = veteran("genc", 29);
    expect(agePlayer(young, RULES, new Rng("s")).attributes).toEqual(young.attributes);
    const old = veteran("yasli", 34);
    expect(agePlayer(old, RULES, new Rng("s"))).toEqual(agePlayer(old, RULES, new Rng("s")));
  });

  it("33–35 yaşında bir sezonda hız, kondisyon ve çeviklik en az birer puan düşer", () => {
    for (let i = 0; i < 20; i++) {
      const p = veteran(`fizik:${i}`, 34);
      const after = agePlayer(p, RULES, new Rng(`s:${i}`)).attributes;
      for (const key of ["pace", "stamina", "agility"] as const) {
        const before = p.attributes.physical[key];
        const now = after.physical[key];
        // Hızlı düşüş sezonda 1,2 puan: 1 ya da 2 puan (1'in altına inmez).
        expect(now).toBeLessThanOrEqual(Math.max(1, before - 1));
        expect(now).toBeGreaterThanOrEqual(Math.max(1, before - 2));
      }
      expect(after.physical.strength).toBe(p.attributes.physical.strength);
      expect(after.mental).toEqual(p.attributes.mental);
    }
  });

  it("30–32 yaşında zihinsel özellikler azalmaz, MY potansiyeli geçmez", () => {
    for (let i = 0; i < 20; i++) {
      const p = veteran(`zihin:${i}`, 30);
      const { player, byAge } = ageSeasons(p, 3, `zihin:${i}`);
      expect(sum(player.attributes.mental)).toBeGreaterThanOrEqual(sum(p.attributes.mental));
      expect(sum(player.attributes.technical)).toBe(sum(p.attributes.technical));
      expect(Math.max(...byAge)).toBeLessThanOrEqual(p.potential);
    }
  });

  it("kariyer sonu: MY 30'dan sonra yavaş, 33'ten sonra hızla düşer; özellikler 1'in altına inmez", () => {
    const start = veteran("kariyer", 30);
    const before = computeCurrentAbility(start.attributes, start.position);
    const { player, byAge } = ageSeasons(start, 10);
    // 30–32 (3 sezon) toplam kayıp, 33–35 (3 sezon) toplam kayıptan küçük.
    const early = before - byAge[2]!;
    const late = byAge[2]! - byAge[5]!;
    expect(late).toBeGreaterThan(early);
    expect(byAge[9]!).toBeLessThan(before - 10);
    for (const group of Object.values(player.attributes) as Record<string, number>[]) {
      for (const value of Object.values(group)) expect(value).toBeGreaterThanOrEqual(1);
    }
    for (const value of Object.values(player.progress)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    console.info(`Yaşlanma (30 yaş, MY ${before}): 31→ ${byAge.join(" ")}`);
  });

  it("kaleci 3 yaş geç, geç profil 2 yaş geç yaşlanır", () => {
    const keeper = veteran("kaleci", 32, "GK");
    expect(agePlayer(keeper, RULES, new Rng("s")).attributes).toEqual(keeper.attributes);
    const late = veteran("gec", 31, "CM", "late");
    expect(agePlayer(late, RULES, new Rng("s")).attributes).toEqual(late.attributes);
    const early = veteran("erken", 28, "CM", "early");
    const aged = agePlayer(early, RULES, new Rng("s")).attributes as Attributes;
    expect(aged.physical.pace + aged.physical.stamina).toBeLessThanOrEqual(
      early.attributes.physical.pace + early.attributes.physical.stamina,
    );
  });
});

describe("emeklilik", () => {
  it("36'dan önce yok; sonra her yıl artar; hiçbir zaman kesin değil", () => {
    expect(retirementChance(35, RULES)).toBe(0);
    expect(retirementChance(36, RULES)).toBeCloseTo(0.25, 10);
    expect(retirementChance(37, RULES)).toBeCloseTo(0.45, 10);
    expect(retirementChance(38, RULES)).toBeCloseTo(0.65, 10);
    expect(retirementChance(39, RULES)).toBeCloseTo(0.85, 10);
    expect(retirementChance(40, RULES)).toBe(0.95);
    expect(retirementChance(47, RULES)).toBe(0.95);
  });
});

describe("belirli güçte oyuncu", () => {
  it("MY hedefe yakın, potansiyel MY'nin en çok birkaç puan üstünde; deterministik", () => {
    for (let i = 0; i < 40; i++) {
      const position = (["GK", "CB", "CM", "ST", "LW"] as const)[i % 5]!;
      const ability = 40 + (i % 8) * 5;
      const p = playerOfAbility(new Rng(`yedek:${i}`), { position, age: 20, ability });
      expect(p.position).toBe(position);
      expect(p.age).toBe(20);
      expect(Math.abs(p.currentAbility - ability)).toBeLessThanOrEqual(3);
      expect(p.potential).toBeGreaterThanOrEqual(p.currentAbility);
      expect(p.potential).toBeLessThanOrEqual(p.currentAbility + 3);
    }
    const a = playerOfAbility(new Rng("ayni"), { position: "ST", age: 21, ability: 60 });
    const b = playerOfAbility(new Rng("ayni"), { position: "ST", age: 21, ability: 60 });
    expect(a).toEqual(b);
    const roomy = playerOfAbility(new Rng("genc"), {
      position: "CB",
      age: 18,
      ability: 45,
      growthRoom: 8,
    });
    expect(roomy.potential).toBeLessThanOrEqual(roomy.currentAbility + 8);
  });
});
