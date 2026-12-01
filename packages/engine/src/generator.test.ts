import { PlayerInternalSchema } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { computeCurrentAbility } from "./ability";
import {
  generateBalancedSquads,
  generatePlayer,
  generateSquad,
  SQUAD_TEMPLATE,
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
