import { Rng, generatePlayer, type GeneratedPlayer } from "@kagz/engine";
import {
  ALL_ATTRIBUTES,
  SECRET_PLAYER_FIELDS,
  type AttributeProgress,
  type PlayerInternal,
} from "@kagz/shared";
import { describe, expect, it, vi } from "vitest";
import { generateMatchSeed, hashSeed, verifySeed } from "./commit-reveal";
import { initialAttributeProgress, toEnginePlayer, toPublicPlayer } from "./players";
import {
  potentialRange,
  potentialView,
  rangeHalfWidth,
  type RangeInput,
  type RangeRules,
} from "./potential";

// Bu dosya tohum üretiminin gerçeğini sınar (testlerde sabit tohum: src/test/setup.ts).
vi.unmock("./commit-reveal");

const makePlayer = (i: number): PlayerInternal => ({
  ...generatePlayer(new Rng(`p${i}`), { position: "CM" }),
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  clubId: null,
  shirtNumber: 8,
});

describe("gizli değer kuralı", () => {
  it("toPublicPlayer gizli alanları içermez", () => {
    for (let i = 0; i < 50; i++) {
      const pub = toPublicPlayer(makePlayer(i), { min: 50, max: 74 });
      const json = JSON.stringify(pub);
      for (const secret of SECRET_PLAYER_FIELDS) {
        expect(json).not.toContain(`"${secret}"`);
      }
    }
  });

  it("motor girdisi gizli alanları içermez", () => {
    const json = JSON.stringify(toEnginePlayer(makePlayer(1)));
    for (const secret of SECRET_PLAYER_FIELDS) expect(json).not.toContain(`"${secret}"`);
  });
});

const RULES: RangeRules = { best: 4, worst: 12 };
const WIDE = potentialView(null, RULES);
const NARROW = potentialView(20, RULES);
const player = (i: number, potential = 60, currentAbility = 30): RangeInput => ({
  potential,
  currentAbility,
  seed: `seed-${i}`,
  epoch: 0,
});

describe("ara puanlar (GAME_DESIGN › Oyuncu modeli › Ara puanlar)", () => {
  const withProgress = (progress: AttributeProgress): PlayerInternal => {
    const p = makePlayer(7);
    p.attributes.technical.passing = 14;
    p.attributes.physical.pace = 20;
    return { ...p, attributeProgress: progress };
  };

  it("ekrana ve maça aynı değer gider: tam puan + ilerlemenin beşte birlik adımı", () => {
    const p = withProgress({ passing: 0.45, shooting: 0.999, pace: 0.7, vision: 0.19 });
    const pub = toPublicPlayer(p, { min: 50, max: 74 });
    expect(pub.attributes.technical.passing).toBe(14.4);
    expect(pub.attributes.technical.shooting).toBe(p.attributes.technical.shooting + 0.8);
    // 20'deki özelliğin ara puanı yoktur; adımı dolmamış ve ilerlemesi olmayan özellik tam puandır.
    expect(pub.attributes.physical.pace).toBe(20);
    expect(pub.attributes.mental.vision).toBe(p.attributes.mental.vision);
    expect(pub.attributes.mental.decisions).toBe(p.attributes.mental.decisions);
    expect(toEnginePlayer(p).attributes).toEqual(pub.attributes);
    // MY tam puanla hesaplanır: ara puan MY'yi değiştirmez.
    expect(pub.currentAbility).toBe(p.currentAbility);
    expect(JSON.stringify(pub)).not.toContain("0.45");
  });

  it("ilerlemesi olmayan oyuncu (eski kayıt) tam puanla görünür", () => {
    const p = makePlayer(8);
    expect(toPublicPlayer(p, { min: 50, max: 74 }).attributes).toEqual(p.attributes);
    expect(toEnginePlayer(p).attributes).toEqual(p.attributes);
  });

  it("başlangıç ilerlemesi: her özellik için 0–0,999, aynı oyuncuda aynı; gizli değerlere bağlı değil", () => {
    const g = generatePlayer(new Rng("ara-puan"), { position: "ST" });
    const progress = initialAttributeProgress(g);
    expect(Object.keys(progress).sort()).toEqual([...ALL_ATTRIBUTES].sort());
    for (const v of Object.values(progress)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0.999);
    }
    expect(new Set(Object.values(progress)).size).toBeGreaterThan(10);
    expect(initialAttributeProgress(g)).toEqual(progress);
    // Ara puan görünür: gizli PO / GK / yaşlanma profili tohuma girmez (geri hesaplanamaz).
    const otherSecrets: GeneratedPlayer = { ...g, potential: 99, growthRate: 1.9 };
    expect(initialAttributeProgress(otherSecrets)).toEqual(progress);
    // Sunucu anahtarı olmadan hesaplanamaz: anahtar değişince ilerleme de değişir.
    const before = process.env.GAME_SEED_SECRET;
    process.env.GAME_SEED_SECRET = "baska-bir-anahtar";
    try {
      expect(initialAttributeProgress(g)).not.toEqual(progress);
    } finally {
      if (before === undefined) delete process.env.GAME_SEED_SECRET;
      else process.env.GAME_SEED_SECRET = before;
    }
    expect(initialAttributeProgress({ ...g, age: g.age + 1 })).not.toEqual(progress);
  });
});

describe("potansiyel aralığı", () => {
  it("genişlik hocanın oyuncu tanımasına göre: 20'de ±4, 1'de ve hocasız ±12, arası doğrusal", () => {
    expect(rangeHalfWidth(20, RULES)).toBe(4);
    expect(rangeHalfWidth(1, RULES)).toBe(12);
    expect(rangeHalfWidth(null, RULES)).toBe(12);
    expect(rangeHalfWidth(10, RULES)).toBe(8);
    const widths = Array.from({ length: 20 }, (_, i) => rangeHalfWidth(i + 1, RULES));
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
    expect(potentialView(15, RULES)).toEqual({ halfWidth: 6, base: 4 });
    // Sınır dışı ve ters girilmiş ayar bozmaz.
    expect(rangeHalfWidth(99, RULES)).toBe(4);
    expect(rangeHalfWidth(20, { best: 12, worst: 4 })).toBe(4);
  });

  it("gerçek değeri her zaman içerir, sınırlar içinde kalır", () => {
    for (let i = 0; i < 4000; i++) {
      const potential = 30 + (i % 71);
      const currentAbility = Math.max(1, potential - (i % 25));
      for (const view of [NARROW, WIDE, potentialView(1 + (i % 20), RULES)]) {
        const r = potentialRange(player(i, potential, currentAbility), view);
        expect(r.min).toBeLessThanOrEqual(potential);
        expect(r.max).toBeGreaterThanOrEqual(potential);
        expect(r.min).toBeGreaterThanOrEqual(currentAbility);
        expect(r.max).toBeLessThanOrEqual(100);
        expect(r.max - r.min).toBeLessThanOrEqual(2 * view.halfWidth);
      }
    }
  });

  it("sınıra dayanmadıkça genişlik tam 2 × yarı genişliktir", () => {
    for (let i = 0; i < 200; i++) {
      const narrow = potentialRange(player(i), NARROW);
      expect(narrow.max - narrow.min).toBe(8);
      const wide = potentialRange(player(i), WIDE);
      expect(wide.max - wide.min).toBe(24);
    }
  });

  it("ortalanmaz: en dar aralıkta gerçek değer her konuma düşebilir", () => {
    const offsets = new Map<number, number>();
    for (let i = 0; i < 1800; i++) {
      const below = 60 - potentialRange(player(i), NARROW).min;
      offsets.set(below, (offsets.get(below) ?? 0) + 1);
    }
    // 0 … 8 arası dokuz konum, hepsi yaklaşık eşit sıklıkta (beklenen 200).
    expect([...offsets.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    for (const count of offsets.values()) {
      expect(count).toBeGreaterThan(140);
      expect(count).toBeLessThan(260);
    }
  });

  it("aynı oyuncu her istekte ve aynı genişlikte herkese aynı aralığı görür; tohum değişirse değişir", () => {
    expect(potentialRange(player(7), WIDE)).toEqual(potentialRange(player(7), WIDE));
    const distinct = new Set(
      Array.from({ length: 50 }, (_, i) => JSON.stringify(potentialRange(player(i), WIDE))),
    );
    expect(distinct.size).toBeGreaterThan(8);
  });

  it("iç içedir: dar aralık her zaman daha geniş aralığın içindedir", () => {
    for (let i = 0; i < 500; i++) {
      const potential = 40 + (i % 60);
      const p = player(i, potential, Math.max(1, potential - (i % 30)));
      let inner = potentialRange(p, potentialView(20, RULES));
      for (let judging = 19; judging >= 1; judging--) {
        const outer = potentialRange(p, potentialView(judging, RULES));
        expect(outer.min).toBeLessThanOrEqual(inner.min);
        expect(outer.max).toBeGreaterThanOrEqual(inner.max);
        inner = outer;
      }
    }
  });

  it("geniş aralık, gerçek değerin dar aralıktaki yerini ele vermez", () => {
    // Genişleme adımları taban konumundan bağımsızdır: aynı "sola genişleme" miktarı için gerçek
    // değer dar aralığın her yerinde olabilir. İki aralıktan gerçek değer geri hesaplanamaz.
    const byExtension = new Map<number, Set<number>>();
    for (let i = 0; i < 4000; i++) {
      const narrow = potentialRange(player(i), NARROW);
      const wide = potentialRange(player(i), WIDE);
      const extension = narrow.min - wide.min;
      const below = 60 - narrow.min;
      if (!byExtension.has(extension)) byExtension.set(extension, new Set());
      byExtension.get(extension)!.add(below);
    }
    const common = [...byExtension.entries()].filter(([, set]) => set.size > 0);
    expect(common.length).toBeGreaterThan(4);
    // Sık görülen genişlemelerde (ortadaki değerler) dokuz konumun hepsi görülür.
    for (const extension of [6, 8, 10]) {
      expect(byExtension.get(extension)?.size).toBe(9);
    }
  });

  it("potansiyel sıçrayınca (büyük an) kaydırma yeniden çekilir: aralık artış kadar kaymaz", () => {
    let sameShift = 0;
    const N = 600;
    for (let i = 0; i < N; i++) {
      const before = potentialRange(player(i, 70, 40), NARROW);
      const after = potentialRange({ ...player(i, 73, 40), epoch: 1 }, NARROW);
      expect(after.min).toBeLessThanOrEqual(73);
      expect(after.max).toBeGreaterThanOrEqual(73);
      if (after.min - before.min === 3) sameShift++;
    }
    // Kaydırma aynı kalsaydı her seferinde tam 3 kayardı; yeniden çekilince dokuzda bir kadar.
    expect(sameShift / N).toBeLessThan(0.25);
  });
});

describe("commit-reveal", () => {
  it("seed hash'i doğrulanır, başka seed doğrulanmaz", () => {
    const seed = generateMatchSeed();
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    const h = hashSeed(seed);
    expect(verifySeed(seed, h)).toBe(true);
    expect(verifySeed(generateMatchSeed(), h)).toBe(false);
  });
});
