import { POSITIONS, PlayerInternalSchema, type Position } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { computeCurrentAbility } from "./ability";
import {
  POOL_POSITION_ORDER,
  SQUAD_TEMPLATE,
  WONDERKID_POTENTIAL,
  YOUTH_POSITION_ORDER,
  balancedSquadsOfAverage,
  generateAuctionPool,
  generateBalancedSquads,
  generatePlayer,
  generateSquad,
  generateYouthIntake,
  squadOfStrength,
  startingElevenStrength,
} from "./generator";
import { autoPickTactic } from "./lineup";
import { Rng } from "./rng";

describe("generatePlayer", () => {
  const rng = new Rng("gen");
  const players = Array.from({ length: 20_000 }, () =>
    generatePlayer(rng, { position: rng.pick(SQUAD_TEMPLATE) }),
  );

  it("PO çan eğrisi: ortalama ~60, ~%2'si 85 üstü", () => {
    const mean = players.reduce((s, p) => s + p.potential, 0) / players.length;
    const wonderkids = players.filter((p) => p.potential > 85).length / players.length;
    expect(mean).toBeGreaterThan(58.5);
    expect(mean).toBeLessThan(61.5);
    expect(wonderkids).toBeGreaterThan(0.01);
    expect(wonderkids).toBeLessThan(0.035);
  });

  it("GK 0,6–1,4 aralığında, ortalama ~1,0", () => {
    const gks = players.map((p) => p.growthRate);
    expect(Math.min(...gks)).toBeGreaterThanOrEqual(0.6);
    expect(Math.max(...gks)).toBeLessThanOrEqual(1.4);
    const mean = gks.reduce((a, b) => a + b, 0) / gks.length;
    expect(mean).toBeCloseTo(1, 1);
  });

  it("yaşlanma profili ~%20 erken, ~%60 normal, ~%20 geç", () => {
    const share = (v: string) =>
      players.filter((p) => p.agingProfile === v).length / players.length;
    expect(share("early")).toBeCloseTo(0.2, 1);
    expect(share("normal")).toBeCloseTo(0.6, 1);
    expect(share("late")).toBeCloseTo(0.2, 1);
  });

  it("kişilik: çoğunluk standart (~%60), tembel az (~%7)", () => {
    const share = (k: string) => players.filter((p) => p.personality === k).length / players.length;
    expect(share("standard")).toBeGreaterThan(0.57);
    expect(share("standard")).toBeLessThan(0.63);
    expect(share("professional")).toBeCloseTo(0.15, 1);
    expect(share("ambitious")).toBeCloseTo(0.1, 1);
    expect(share("mediaDarling")).toBeCloseTo(0.08, 1);
    expect(share("lazy")).toBeGreaterThan(0.05);
    expect(share("lazy")).toBeLessThan(0.09);
  });

  it("MY hiçbir zaman PO'yu geçmez ve özelliklerle tutarlı", () => {
    for (const p of players.slice(0, 2000)) {
      expect(p.currentAbility).toBeLessThanOrEqual(p.potential);
      expect(p.currentAbility).toBe(computeCurrentAbility(p.attributes, p.position));
    }
  });

  it("şemaya uyar (tüm özellikler 1–20)", () => {
    for (const p of players.slice(0, 500)) {
      PlayerInternalSchema.parse({ ...p, id: "x", clubId: null, shirtNumber: null });
    }
  });

  it("kaleciler kalecilik özelliklerinde, saha oyuncuları sahada güçlü", () => {
    const gk = generatePlayer(new Rng("k"), { position: "GK", age: 27, potential: 75 });
    const st = generatePlayer(new Rng("k"), { position: "ST", age: 27, potential: 75 });
    expect(gk.attributes.goalkeeping.reflexes).toBeGreaterThan(st.attributes.goalkeeping.reflexes);
    expect(st.attributes.technical.shooting).toBeGreaterThan(gk.attributes.technical.shooting);
  });

  it("deterministik", () => {
    expect(generateSquad(new Rng("a"))).toEqual(generateSquad(new Rng("a")));
  });
});

describe("generateBalancedSquads", () => {
  it("12 kulüp × 20 oyuncu, toplam güçler yakın", () => {
    const squads = generateBalancedSquads(new Rng("league"), 12);
    expect(squads).toHaveLength(12);
    const totals = squads.map((s) => {
      expect(s).toHaveLength(20);
      return s.reduce((sum, p) => sum + p.currentAbility, 0);
    });
    const avg = totals.reduce((a, b) => a + b, 0) / totals.length;
    for (const t of totals) expect(Math.abs(t - avg) / avg).toBeLessThan(0.04);
  });

  it("ilk 11 güçleri de eşit (maçı ilk 11 oynar): en güçlü ile en zayıf arasında en fazla 1 MY", () => {
    for (const seed of ["league", "eleven-2", "eleven-3"]) {
      const strengths = generateBalancedSquads(new Rng(seed), 12).map(startingElevenStrength);
      expect(Math.max(...strengths) - Math.min(...strengths)).toBeLessThanOrEqual(1);
    }
  });

  it("kalecisi olmayan kadronun ilk 11 gücü 1–100 arasında kalır (kaleye geçen saha oyuncusu 1 sayılır)", () => {
    const squad = generateBalancedSquads(new Rng("no-keeper"), 1)[0]!;
    const outfield = squad.filter((p) => p.position !== "GK");
    expect(outfield.length).toBeGreaterThanOrEqual(11);
    const strength = startingElevenStrength(outfield);
    expect(strength).toBeGreaterThanOrEqual(1);
    expect(strength).toBeLessThanOrEqual(100);
    // Kaleci yerine saha oyuncusu: ilk 11'in biri 1 sayılır, ortalama kalecili kadrodan düşük.
    expect(strength).toBeLessThan(startingElevenStrength(squad));
  });

  it("aynı seed aynı kadroları verir", () => {
    expect(generateBalancedSquads(new Rng("same"), 4)).toEqual(
      generateBalancedSquads(new Rng("same"), 4),
    );
  });

  it("kura: en iyi oyuncular hep aynı kulübe gitmez (eski yılan dağıtımı ilk kulübe veriyordu)", () => {
    const owners = { GK: [] as number[], CB: [] as number[] };
    for (let i = 0; i < 24; i++) {
      const squads = generateBalancedSquads(new Rng(`draw-${i}`), 4);
      for (const position of ["GK", "CB"] as const) {
        const best = Math.max(
          ...squads
            .flat()
            .filter((p) => p.position === position)
            .map((p) => p.currentAbility),
        );
        owners[position].push(
          squads.findIndex((s) =>
            s.some((p) => p.position === position && p.currentAbility === best),
          ),
        );
      }
    }
    for (const list of Object.values(owners)) {
      // 24 ligde 4 kulübün her biri en az bir kez en iyi oyuncuyu almalı, hiçbiri yarıdan fazlasını değil.
      for (let club = 0; club < 4; club++) {
        const n = list.filter((c) => c === club).length;
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(12);
      }
    }
  });

  it("her kadrodan geçerli bir otomatik taktik çıkar", () => {
    const [squad] = generateBalancedSquads(new Rng("t"), 1);
    const tactic = autoPickTactic(
      squad!.map((p, i) => ({
        id: `p${i}`,
        position: p.position,
        currentAbility: p.currentAbility,
      })),
    );
    expect(tactic.lineup).toHaveLength(11);
    expect(new Set(tactic.lineup.map((s) => s.playerId)).size).toBe(11);
    expect(squad![Number(tactic.lineup[0]!.playerId.slice(1))]!.position).toBe("GK");
  });
});

describe("squadOfStrength", () => {
  it("ilk 11 ortalaması her seed'de hedefe en çok 1 MY uzak; aynı seed aynı kadro", () => {
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      const target = 45 + (i % 6) * 5;
      const squad = squadOfStrength(`strength:${i}`, target);
      expect(squad).toHaveLength(20);
      worst = Math.max(worst, Math.abs(startingElevenStrength(squad) - target));
    }
    expect(worst).toBeLessThanOrEqual(1);
    expect(squadOfStrength("strength:same", 58)).toEqual(squadOfStrength("strength:same", 58));
  });
});

describe("başlangıç A takımı (GAME_DESIGN › Başlangıç A takımı)", () => {
  const CONFIG = { potentialMean: 70, potentialSd: 7 };
  const avg = (squad: readonly { currentAbility: number }[]) =>
    squad.reduce((s, p) => s + p.currentAbility, 0) / squad.length;
  const leagues = Array.from({ length: 6 }, (_, k) =>
    balancedSquadsOfAverage(`start:${k}`, 12, 68, CONFIG, { minAbility: 60 }),
  );
  const all = leagues.flat(2);

  it("kadro MY ortalaması 65–72 (hedef 68), kimse 60'ın altında değil, PO hep MY'nin üstünde", () => {
    expect(avg(all)).toBeCloseTo(68, 0);
    for (const squads of leagues) {
      expect(squads).toHaveLength(12);
      for (const squad of squads) {
        expect(squad).toHaveLength(20);
        expect(squad.map((p) => p.position)).toEqual(SQUAD_TEMPLATE);
        expect(avg(squad)).toBeGreaterThanOrEqual(65);
        expect(avg(squad)).toBeLessThanOrEqual(72);
      }
    }
    for (const p of all) {
      expect(p.currentAbility).toBeGreaterThanOrEqual(60);
      expect(p.potential).toBeGreaterThan(p.currentAbility);
      PlayerInternalSchema.parse({ ...p, id: "x", clubId: null, shirtNumber: null });
    }
    // Gençler de tabana uyar.
    expect(all.filter((p) => p.age <= 20).length).toBeGreaterThan(50);
  });

  it("ilk 11 güçleri eşit; PO ortalaması ayardaki değerde, wonderkid (85+) payı ~%2", () => {
    for (const squads of leagues) {
      expect(spreadOf(squads.map(startingElevenStrength))).toBeLessThanOrEqual(1.5);
    }
    const potential = all.reduce((s, p) => s + p.potential, 0) / all.length;
    expect(potential).toBeGreaterThan(69);
    expect(potential).toBeLessThan(72.5);
    const wonderkids = all.filter((p) => p.potential >= WONDERKID_POTENTIAL).length / all.length;
    expect(wonderkids).toBeGreaterThan(0.01);
    expect(wonderkids).toBeLessThan(0.04);
  });

  it("aynı seed aynı kadroları verir; kulüp yoksa boş", () => {
    expect(balancedSquadsOfAverage("start:same", 3, 68, CONFIG, { minAbility: 60 })).toEqual(
      balancedSquadsOfAverage("start:same", 3, 68, CONFIG, { minAbility: 60 }),
    );
    expect(balancedSquadsOfAverage("start:none", 0, 68, CONFIG)).toEqual([]);
  });

  it("tek kadro (lig yokken kurulan kulüp): kadro ortalaması hedefte, taban korunur", () => {
    for (let i = 0; i < 40; i++) {
      const squad = squadOfStrength(`single:${i}`, 68, CONFIG, {
        measure: "squad",
        tune: "maturity",
        minAbility: 60,
      });
      expect(Math.abs(avg(squad) - 68)).toBeLessThanOrEqual(1);
      expect(Math.min(...squad.map((p) => p.currentAbility))).toBeGreaterThanOrEqual(60);
    }
  });

  it("bot: ilk 11 hedefte, taban uygulanır (çok zayıf botta güce göre aşağıda)", () => {
    for (const [target, floor] of [
      [55, 53],
      [68, 60],
      [80, 60],
    ] as const) {
      for (let i = 0; i < 20; i++) {
        const squad = squadOfStrength(`bot:${target}:${i}`, target, CONFIG, { minAbility: floor });
        expect(Math.abs(startingElevenStrength(squad) - target)).toBeLessThanOrEqual(1);
        expect(Math.min(...squad.map((p) => p.currentAbility))).toBeGreaterThanOrEqual(floor);
      }
    }
  });

  it("olgunluk ile hedefe ulaşılamazsa PO ortalaması kayar (lig çok güçlendiyse)", () => {
    const squad = squadOfStrength("strong-league", 84, CONFIG, {
      tune: "maturity",
      minAbility: 60,
    });
    expect(Math.abs(startingElevenStrength(squad) - 84)).toBeLessThanOrEqual(1);
  });

  it("seçenek verilmezse eski üretim: taban ve olgunluk yokken oyuncular aynı", () => {
    const old = generateSquad(new Rng("compat"));
    expect(generateSquad(new Rng("compat"), undefined, {})).toEqual(old);
    expect(generateSquad(new Rng("compat"), undefined, { maturity: 0 })).toEqual(old);
    expect(Math.min(...old.map((p) => p.currentAbility))).toBeLessThan(45);
  });
});

const spreadOf = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

describe("generateAuctionPool", () => {
  const pool = (size: number, seed = "havuz") =>
    generateAuctionPool(new Rng(seed), { size, leagueAbility: 58 });

  it("mevki sırası kadro şablonunun bir dizilişidir; ilk 10 oyuncuda kaleci ve her hat var", () => {
    expect([...POOL_POSITION_ORDER].sort()).toEqual([...SQUAD_TEMPLATE].sort());
    const first = POOL_POSITION_ORDER.slice(0, 10);
    for (const position of ["GK", "CB", "CM", "ST", "LB", "RB"]) expect(first).toContain(position);
  });

  it("yaz (30) ve kış (12) havuzu: sayı tam, mevkiler dengeli, oyuncular geçerli", () => {
    for (const size of [30, 12]) {
      const players = pool(size);
      expect(players).toHaveLength(size);
      const count = (position: string) => players.filter((p) => p.position === position).length;
      expect(count("GK")).toBeGreaterThanOrEqual(1);
      expect(count("GK")).toBeLessThanOrEqual(Math.ceil(size / 10));
      expect(count("CB")).toBeGreaterThanOrEqual(2);
      expect(count("ST")).toBeGreaterThanOrEqual(size >= 20 ? 2 : 1);
      for (const [i, p] of players.entries()) {
        PlayerInternalSchema.parse({
          ...p,
          id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          clubId: null,
          shirtNumber: null,
        });
        expect(p.potential).toBeGreaterThanOrEqual(p.currentAbility);
        expect(p.currentAbility).toBe(computeCurrentAbility(p.attributes, p.position));
      }
    }
  });

  it("mevkiler verilirse her mevkiden tam o kadar oyuncu; yıldızlar tek mevkiye yığılmaz", () => {
    const positions = POSITIONS.flatMap((p) => Array<Position>(24).fill(p));
    const players = generateAuctionPool(new Rng("mevki"), {
      size: 0,
      leagueAbility: 58,
      positions,
    });
    expect(players).toHaveLength(288);
    for (const position of POSITIONS) {
      expect(players.filter((p) => p.position === position)).toHaveLength(24);
    }
    // Yıldızlar (yüksek potansiyelli 17–20 yaş gençler) birkaç farklı mevkide.
    const stars = players.filter((p) => p.age <= 20 && p.potential >= 82);
    expect(new Set(stars.map((p) => p.position)).size).toBeGreaterThan(3);
    expect(
      generateAuctionPool(new Rng("mevki"), { size: 0, leagueAbility: 58, positions }),
    ).toEqual(players);
  });

  it("yaşlar dengeli: genç, olgun ve tecrübeli oyuncular var", () => {
    const ages = Array.from({ length: 20 }, (_, i) => pool(30, `yas-${i}`)).flat();
    const share = (from: number, to: number) =>
      ages.filter((p) => p.age >= from && p.age <= to).length / ages.length;
    expect(Math.min(...ages.map((p) => p.age))).toBeGreaterThanOrEqual(17);
    expect(Math.max(...ages.map((p) => p.age))).toBeLessThanOrEqual(33);
    expect(share(17, 21)).toBeGreaterThan(0.28);
    expect(share(22, 28)).toBeGreaterThan(0.3);
    expect(share(29, 33)).toBeGreaterThan(0.15);
  });

  it("olgunların gücü lig ortalaması çevresinde, en çok 5 uzak; tecrübelilerin payı yok denecek kadar az", () => {
    const players = Array.from({ length: 100 }, (_, i) => pool(30, `guc-${i}`)).flat();
    const grown = players.filter((p) => p.age >= 22);
    const center = 58;
    const mean = grown.reduce((s, p) => s + p.currentAbility, 0) / grown.length;
    expect(Math.abs(mean - center)).toBeLessThan(0.5);
    for (const p of grown) {
      expect(Math.abs(p.currentAbility - center)).toBeLessThanOrEqual(5);
      if (p.age >= 29) expect(p.potential - p.currentAbility).toBeLessThanOrEqual(1);
    }
    // Dar dağılım: ortalamadan sapma küçük.
    const sd = Math.sqrt(
      grown.reduce((s, p) => s + (p.currentAbility - mean) ** 2, 0) / grown.length,
    );
    expect(sd).toBeLessThan(3.5);
  });

  it("abilitySpread ayarlanabilir; kesirli lig ortalamasında da sınır korunur", () => {
    const players = Array.from({ length: 40 }, (_, i) =>
      generateAuctionPool(new Rng(`ayar-${i}`), {
        size: 30,
        leagueAbility: 68.6,
        abilitySd: 2,
        abilitySpread: 3,
      }),
    ).flat();
    const grown = players.filter((p) => p.age >= 22);
    const mean = grown.reduce((s, p) => s + p.currentAbility, 0) / grown.length;
    expect(Math.abs(mean - 68.6)).toBeLessThan(0.6);
    for (const p of grown) expect(Math.abs(p.currentAbility - 68.6)).toBeLessThanOrEqual(3);
  });

  it("gençler yaşa göre zayıf: 17 yaşında ortalamanın ~12, 21'de ~4 altında; potansiyel payı açık", () => {
    const players = Array.from({ length: 60 }, (_, i) =>
      generateAuctionPool(new Rng(`genc-${i}`), { size: 30, leagueAbility: 68 }),
    ).flat();
    const meanAt = (age: number) => {
      const group = players.filter((p) => p.age === age && p.potential < 82);
      return group.reduce((s, p) => s + p.currentAbility, 0) / group.length;
    };
    expect(meanAt(17)).toBeGreaterThan(68 - 15);
    expect(meanAt(17)).toBeLessThan(68 - 9);
    expect(meanAt(21)).toBeGreaterThan(68 - 7);
    expect(meanAt(21)).toBeLessThan(68 - 1);
    // İstisnasız havuzda hiçbir genç (17–21) lig ortalamasını belirgin geçmez.
    for (const p of players.filter((x) => x.age <= 21)) {
      expect(p.currentAbility).toBeLessThanOrEqual(68);
    }
    const young = players.filter((p) => p.age <= 18 && p.potential < 82);
    const room = young.reduce((s, p) => s + p.potential - p.currentAbility, 0) / young.length;
    expect(room).toBeGreaterThan(8);
  });

  it("istisna yıldızlar: dönem başına 1–2 genç, MY ortalamanın üstünde, PO 88+; sayı değişmez", () => {
    const wonderkids = {
      count: [1, 2] as [number, number],
      age: [17, 19] as [number, number],
      abilityAbove: [2, 6] as [number, number],
      potential: [88, 95] as [number, number],
    };
    const positions = POSITIONS.flatMap((p) => Array<Position>(24).fill(p));
    const counts = new Set<number>();
    for (let i = 0; i < 30; i++) {
      const players = generateAuctionPool(new Rng(`istisna-${i}`), {
        size: 0,
        leagueAbility: 68,
        positions,
        wonderkids,
      });
      expect(players).toHaveLength(288);
      for (const position of POSITIONS) {
        expect(players.filter((p) => p.position === position)).toHaveLength(24);
      }
      const stars = players.filter((p) => p.age <= 21 && p.currentAbility >= 68 + 1);
      expect(stars.length).toBeGreaterThanOrEqual(1);
      expect(stars.length).toBeLessThanOrEqual(2);
      for (const p of stars) {
        expect(p.age).toBeLessThanOrEqual(19);
        expect(p.potential).toBeGreaterThanOrEqual(88);
        // Lig ortalamasının 2–6 üstü (özellik → MY dönüşümü için birkaç puan payla).
        expect(p.currentAbility).toBeLessThanOrEqual(68 + 6 + 3);
      }
      counts.add(stars.length);
    }
    expect([...counts].sort()).toEqual([1, 2]);
  });

  it("birkaç yüksek potansiyelli genç içerir (havuzun onda biri kadar, en az bir)", () => {
    for (const size of [30, 12, 4]) {
      for (let i = 0; i < 20; i++) {
        const stars = pool(size, `yildiz-${size}-${i}`).filter(
          (p) => p.age <= 20 && p.potential >= 82,
        );
        expect(stars.length).toBeGreaterThanOrEqual(Math.max(1, Math.round(size * 0.1)));
        // Yıldız adayı bugün ortalamanın altındadır: değeri potansiyelindedir.
        for (const p of stars) expect(p.currentAbility).toBeLessThanOrEqual(58);
      }
    }
  });

  it("aynı tohum aynı havuzu verir; boş havuz istenirse boş döner", () => {
    expect(pool(30, "ayni")).toEqual(pool(30, "ayni"));
    expect(pool(30, "ayni")).not.toEqual(pool(30, "baska"));
    expect(pool(0)).toEqual([]);
  });
});

describe("PAF'a gelen gençler", () => {
  const base = { averagePotential: 58, wonderkidChance: 0.03, ageMin: 16, ageMax: 17 };

  it("başlangıç kadrosu bir 11 çıkarır: kaleci ve her hat var; yaşlar aralıkta", () => {
    const squad = generateYouthIntake(new Rng("paf-kadro"), {
      ...base,
      count: 12,
      ageMin: 16,
      ageMax: 20,
    });
    expect(squad).toHaveLength(12);
    expect(squad.map((p) => p.position)).toEqual(YOUTH_POSITION_ORDER.slice(0, 12));
    for (const p of squad) {
      expect(p.age).toBeGreaterThanOrEqual(16);
      expect(p.age).toBeLessThanOrEqual(20);
      expect(p.currentAbility).toBeLessThanOrEqual(p.potential);
    }
  });

  it("yeni gençler kadroda eksik olan mevkilere öncelik verir", () => {
    const have = YOUTH_POSITION_ORDER.slice(0, 12).filter((p) => p !== "GK" && p !== "ST");
    const intake = generateYouthIntake(new Rng("paf-eksik"), { ...base, count: 3, have });
    expect(intake.map((p) => p.position)).toEqual(["GK", "ST", "ST"]);
  });

  it("ortalama potansiyel ve wonderkid ihtimali ayarlanır", () => {
    const stats = (averagePotential: number, wonderkidChance: number) => {
      const players = generateYouthIntake(new Rng(`paf:${averagePotential}`), {
        ...base,
        count: 3000,
        averagePotential,
        wonderkidChance,
      });
      const regular = players.filter((p) => p.potential < WONDERKID_POTENTIAL);
      return {
        wonderkids: (players.length - regular.length) / players.length,
        average: regular.reduce((s, p) => s + p.potential, 0) / regular.length,
      };
    };
    const weak = stats(52, 0.01);
    const strong = stats(65, 0.05);
    expect(weak.average).toBeGreaterThan(50.5);
    expect(weak.average).toBeLessThan(53.5);
    expect(strong.average).toBeGreaterThan(63.5);
    expect(strong.average).toBeLessThan(66.5);
    expect(weak.wonderkids).toBeGreaterThan(0.004);
    expect(weak.wonderkids).toBeLessThan(0.02);
    expect(strong.wonderkids).toBeGreaterThan(0.035);
    expect(strong.wonderkids).toBeLessThan(0.065);
  });

  it("hazır genç: ihtimal kadar genç potansiyeline daha yakın MY ile gelir; MY PO'yu geçmez", () => {
    const opts = { ...base, averagePotential: 70, count: 2000 };
    const ratio = (players: { currentAbility: number; potential: number }[]) =>
      players.reduce((s, p) => s + p.currentAbility / p.potential, 0) / players.length;
    const plain = generateYouthIntake(new Rng("hazir"), opts);
    const all = generateYouthIntake(new Rng("hazir"), { ...opts, readyChance: 1 });
    const some = generateYouthIntake(new Rng("hazir"), { ...opts, readyChance: 0.2 });
    // 16–17 yaşta MY ≈ PO × 0,57; hazır genç ≈ PO × 0,80.
    expect(ratio(plain)).toBeGreaterThan(0.52);
    expect(ratio(plain)).toBeLessThan(0.62);
    expect(ratio(all)).toBeGreaterThan(0.74);
    expect(ratio(all)).toBeLessThan(0.86);
    const ready = some.filter((p) => p.currentAbility / p.potential > 0.7).length / some.length;
    expect(ready).toBeGreaterThan(0.15);
    expect(ready).toBeLessThan(0.26);
    for (const p of [...all, ...some]) expect(p.currentAbility).toBeLessThanOrEqual(p.potential);
    // İhtimal verilmezse zar atılmaz: eski üretimle aynı.
    expect(generateYouthIntake(new Rng("hazir"), { ...opts, readyChance: 0 })).toEqual(plain);
  });
});

it("transferlerde adları ve soyadları çeşitlendirirken oyun değerlerini korur", () => {
  const options = { size: 144, leagueAbility: 65 };
  const first = generateAuctionPool(new Rng("market"), options);
  const second = generateAuctionPool(new Rng("market"), { ...options, existingNames: first });
  const both = [...first, ...second];
  expect(new Set(both.map((p) => p.firstName)).size).toBe(288);
  expect(new Set(both.map((p) => p.lastName)).size).toBe(288);
  const stats = (p: (typeof first)[number]) => ({ ...p, firstName: "", lastName: "" });
  expect(second.map(stats)).toEqual(first.map(stats));
});
