import { dayFormFromDigest, dayFormPreimage } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { entryCondition, restedCondition, type RecoveryRules } from "./condition";
import { dayForm } from "./day-form";

const rules: RecoveryRules = { rate: 0.23, ageFrom: 28, agePenalty: 0.04, staminaSpread: 0.2 };
const at = (days: number) => new Date(Date.parse("2027-03-01T18:00:00Z") + days * 86_400_000);
const tired = (over: Partial<Parameters<typeof entryCondition>[0]> = {}) => ({
  condition: 68,
  conditionAt: at(0),
  age: 26,
  stamina: 10.5,
  ...over,
});

describe("maça giriş kondisyonu", () => {
  it("hiç oynamamış oyuncu tam kondisyonda", () => {
    expect(entryCondition(tired({ conditionAt: null, condition: 40 }), at(1), rules)).toBe(100);
  });

  it("eksikle orantılı toparlanır (önce hızlı, sonra yavaş); 100'ü aşmaz, geriye gitmez", () => {
    expect(entryCondition(tired(), at(0), rules)).toBe(68);
    expect(entryCondition(tired(), at(1), rules)).toBe(75);
    expect(entryCondition(tired(), at(3), rules)).toBe(84);
    expect(entryCondition(tired(), at(10), rules)).toBe(97);
    expect(entryCondition(tired(), at(30), rules)).toBe(100);
    // Çok yorgun oyuncu bir günde daha çok puan toparlar.
    expect(entryCondition(tired({ condition: 40 }), at(1), rules) - 40).toBeGreaterThan(75 - 68);
    // Saat geriye gitse (ertelenen maç öne alınsa) bile kondisyon düşmez.
    expect(entryCondition(tired(), at(-2), rules)).toBe(68);
  });

  it("yaşlı oyuncu daha yavaş toparlanır (en fazla yarı hızda)", () => {
    const young = entryCondition(tired({ age: 22 }), at(2), rules);
    const old = entryCondition(tired({ age: 33 }), at(2), rules);
    const veteran = entryCondition(tired({ age: 45 }), at(2), rules);
    expect(young).toBe(80);
    expect(old).toBe(78); // 5 yıl × %4 = %20 yavaş
    expect(veteran).toBe(75); // alt sınır: yarı hız
  });

  it("kondisyon özelliği yüksek oyuncu daha hızlı toparlanır", () => {
    const low = entryCondition(tired({ stamina: 1 }), at(2), rules);
    const high = entryCondition(tired({ stamina: 20 }), at(2), rules);
    expect(low).toBe(78);
    expect(high).toBe(82);
  });
});

describe("günün formu", () => {
  const seed = "a".repeat(64);
  const ids = Array.from({ length: 4000 }, (_, i) => `oyuncu-${i}`);

  it("aynı maç ve oyuncu için sabit; maç ya da oyuncu değişince bağımsız", () => {
    expect(dayForm(seed, "p1")).toBe(dayForm(seed, "p1"));
    const other = "b".repeat(64);
    const same = ids.filter((id) => dayForm(seed, id) === dayForm(other, id)).length;
    // Bağımsız iki çekilişte aynı seviyenin gelme olasılığı ~%33,5.
    expect(same / ids.length).toBeGreaterThan(0.28);
    expect(same / ids.length).toBeLessThan(0.39);
  });

  it("GAME_DESIGN olasılıkları: %5 / %20 / %50 / %20 / %5", () => {
    const count = new Map<number, number>();
    for (const id of ids) count.set(dayForm(seed, id), (count.get(dayForm(seed, id)) ?? 0) + 1);
    const share = (level: number) => (count.get(level) ?? 0) / ids.length;
    expect(share(2)).toBeGreaterThan(0.035);
    expect(share(2)).toBeLessThan(0.065);
    expect(share(1)).toBeGreaterThan(0.17);
    expect(share(1)).toBeLessThan(0.23);
    expect(share(0)).toBeGreaterThan(0.46);
    expect(share(0)).toBeLessThan(0.54);
    expect(share(-1)).toBeGreaterThan(0.17);
    expect(share(-1)).toBeLessThan(0.23);
    expect(share(-2)).toBeGreaterThan(0.035);
    expect(share(-2)).toBeLessThan(0.065);
  });

  it("özetin ilk 32 bitinden türetilir (herkes yeniden hesaplayabilir)", () => {
    expect(dayFormPreimage("s", "p")).toBe("kagz-day-form:v1\ns\np");
    expect(dayFormFromDigest("00000000ff")).toBe(2);
    expect(dayFormFromDigest("0ccccccc")).toBe(2); // < 0,05
    expect(dayFormFromDigest("0ccccccd")).toBe(1);
    expect(dayFormFromDigest("3fffffff")).toBe(1); // < 0,25
    expect(dayFormFromDigest("40000000")).toBe(0);
    expect(dayFormFromDigest("bfffffff")).toBe(0); // < 0,75
    expect(dayFormFromDigest("c0000000")).toBe(-1);
    expect(dayFormFromDigest("f3333332")).toBe(-1); // < 0,95
    expect(dayFormFromDigest("f3333334")).toBe(-2);
    expect(dayFormFromDigest("ffffffff")).toBe(-2);
  });
});

describe("dinlenme bonusu", () => {
  const withBonus: RecoveryRules = { ...rules, restBonus: 30 };
  it("maçta oynamayan oyuncu o ana kadar toparlandığının üstüne +30 alır (en çok 100)", () => {
    // 1 günde 68 → 75, bonusla 100'e kadar 105 değil 100.
    expect(restedCondition(tired(), at(1), withBonus)).toBe(100);
    expect(restedCondition(tired({ condition: 40 }), at(0), withBonus)).toBe(70);
    expect(restedCondition(tired({ condition: 40 }), at(1), withBonus)).toBe(
      entryCondition(tired({ condition: 40 }), at(1), withBonus) + 30,
    );
  });
  it("hiç oynamamış oyuncunun kaydı değişmez; bonus 0 ise yalnızca toparlanma", () => {
    expect(restedCondition(tired({ conditionAt: null }), at(1), withBonus)).toBeNull();
    expect(restedCondition(tired(), at(1), rules)).toBe(75);
  });
});
