import type { AttributeKey, Attributes, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { MODEL, ROLE_BIAS } from "./model";
import {
  actionWeights,
  applyOdds,
  crossSuccess,
  dribbleSuccess,
  foulChance,
  keeperErrorChance,
  longBallSuccess,
  passDirection,
  ownGoalChance,
  passSuccess,
  scale,
  shotOutcome,
  shotXg,
  touchLoss,
  type ActionInput,
} from "./modifiers";
import type { Zone } from "./zones";

/** Bütün saha özellikleri 10, kaleci özellikleri lig ortalamasında (13); istenenler değişir. */
function attrs(over: Partial<Record<AttributeKey, number>> = {}): Attributes {
  const k = MODEL.pivot.keeper;
  const a: Attributes = {
    technical: {
      passing: 10,
      shooting: 10,
      dribbling: 10,
      crossing: 10,
      firstTouch: 10,
      heading: 10,
      tackling: 10,
    },
    mental: { vision: 10, positioning: 10, decisions: 10, composure: 10, workRate: 10 },
    physical: { pace: 10, stamina: 10, strength: 10, agility: 10 },
    goalkeeping: { reflexes: k, gkPositioning: k, handling: k, rushingOut: k },
  };
  for (const [key, v] of Object.entries(over) as [AttributeKey, number][]) {
    for (const group of Object.values(a) as Record<string, number>[]) {
      if (key in group) group[key] = v;
    }
  }
  return a;
}

const INS: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};
const ins = (over: Partial<TeamInstructions> = {}): TeamInstructions => ({ ...INS, ...over });

const BOX: Zone = { band: 4, lane: 1 };
const EDGE: Zone = { band: 3, lane: 1 };
const WIDE_FINAL: Zone = { band: 4, lane: 0 };

const pass = (over: Partial<Parameters<typeof passSuccess>[0]> = {}) =>
  passSuccess({
    from: 2,
    to: 2,
    passer: attrs(),
    pressing: 3,
    defPositioning: 10,
    tempo: 3,
    homeOdds: 1,
    ...over,
  });

const weights = (over: Partial<ActionInput> = {}) =>
  actionWeights({
    zone: EDGE,
    quality: 0,
    player: attrs(),
    role: ROLE_BIAS.boxToBox,
    ins: INS,
    ...over,
  });

describe("oran çarpanı", () => {
  it("m = 1 etkisizdir, sonuç her zaman 0–1 içindedir ve m ile monoton artar", () => {
    for (const p of [0.01, 0.3, 0.5, 0.9, 0.99]) {
      expect(applyOdds(p, 1)).toBeCloseTo(p, 12);
      let prev = 0;
      for (const m of [0.01, 0.5, 1, 2, 100]) {
        const q = applyOdds(p, m);
        expect(q).toBeGreaterThan(0);
        expect(q).toBeLessThan(1);
        expect(q).toBeGreaterThan(prev);
        prev = q;
      }
    }
    expect(applyOdds(0, 5)).toBe(0);
    expect(applyOdds(1, 0.2)).toBe(1);
  });

  it("scale simetrik ve her zaman pozitif", () => {
    expect(scale(0, 0.3)).toBe(1);
    expect(scale(5, 0.1)).toBeCloseTo(1.5, 12);
    expect(scale(-5, 0.1)).toBeCloseTo(1 / 1.5, 12);
    expect(scale(-1000, 0.5)).toBeGreaterThan(0);
  });
});

describe("başarı olasılıkları özelliklere ve talimatlara doğru yönde tepki verir", () => {
  it("pas: iyi pasör ↑, rakip presi ↑ → isabet ↓, ceza sahasına ileri pas yan pastan zor", () => {
    expect(pass({ passer: attrs({ passing: 18, vision: 16 }) })).toBeGreaterThan(pass());
    expect(pass({ pressing: 5 })).toBeLessThan(pass());
    expect(pass({ pressing: 1 })).toBeGreaterThan(pass());
    expect(pass({ tempo: 5 })).toBeLessThan(pass());
    expect(pass({ defPositioning: 16 })).toBeLessThan(pass());
    expect(pass({ from: 3, to: 4 })).toBeLessThan(pass({ from: 3, to: 3 }));
    expect(pass({ homeOdds: 1.06 })).toBeGreaterThan(pass());
  });

  it("uzun top: yüksek savunma hattının arkası daha kolay, iyi pasör ↑", () => {
    const lb = (over: Partial<Parameters<typeof longBallSuccess>[0]> = {}) =>
      longBallSuccess({
        to: 4,
        passer: attrs(),
        receiverAerial: 10,
        defenderAerial: 10,
        defensiveLine: 3,
        homeOdds: 1,
        ...over,
      });
    expect(lb({ defensiveLine: 5 })).toBeGreaterThan(lb({ defensiveLine: 1 }));
    expect(lb({ passer: attrs({ passing: 18 }) })).toBeGreaterThan(lb());
    expect(lb({ receiverAerial: 15 })).toBeGreaterThan(lb());
  });

  it("çalım: iyi dribler ↑, iyi savunmacı ve top kazanan rolü ↓", () => {
    const dr = (over: Partial<Parameters<typeof dribbleSuccess>[0]> = {}) =>
      dribbleSuccess({
        band: 3,
        attacker: attrs(),
        defender: attrs(),
        defenderRole: ROLE_BIAS.fullBack,
        pressing: 3,
        homeOdds: 1,
        ...over,
      });
    expect(dr({ attacker: attrs({ dribbling: 18, agility: 16 }) })).toBeGreaterThan(dr());
    expect(dr({ defender: attrs({ tackling: 18, positioning: 16 }) })).toBeLessThan(dr());
    expect(dr({ defenderRole: ROLE_BIAS.ballWinner })).toBeLessThan(dr());
  });

  it("faul: pres ve top kazanan rolü ↑, iyi müdahale ↓, ceza sahasında daha seyrek (penaltı)", () => {
    const fc = (over: Partial<Parameters<typeof foulChance>[0]> = {}) =>
      foulChance({
        zone: EDGE,
        defender: attrs(),
        defenderRole: ROLE_BIAS.centralDefender,
        pressing: 3,
        ...over,
      });
    expect(fc({ pressing: 5 })).toBeGreaterThan(fc());
    expect(fc({ defender: attrs({ tackling: 18 }) })).toBeLessThan(fc());
    expect(fc({ defenderRole: ROLE_BIAS.ballWinner })).toBeGreaterThan(fc());
    expect(fc({ zone: BOX })).toBeGreaterThan(0);
    expect(fc({ zone: BOX })).toBeLessThan(fc({ zone: WIDE_FINAL }));
    expect(fc({ zone: WIDE_FINAL })).toBeGreaterThan(0);
  });

  it("baskı altında top kaybı: iyi top kontrolü ↓, pres ↑", () => {
    expect(touchLoss(3, attrs({ firstTouch: 18 }), 3)).toBeLessThan(touchLoss(3, attrs(), 3));
    expect(touchLoss(3, attrs(), 5)).toBeGreaterThan(touchLoss(3, attrs(), 3));
  });

  it("orta: iyi ortacı ve hava üstünlüğü ↑, çıkışları iyi kaleci ↓", () => {
    const keeper = attrs().goalkeeping;
    const cr = (over: Partial<Parameters<typeof crossSuccess>[0]> = {}) =>
      crossSuccess({
        band: 4,
        crosser: attrs(),
        attackAerial: 10,
        defenceAerial: 10,
        keeper,
        homeOdds: 1,
        ...over,
      });
    expect(cr({ crosser: attrs({ crossing: 18 }) })).toBeGreaterThan(cr());
    expect(cr({ attackAerial: 15 })).toBeGreaterThan(cr());
    expect(cr({ keeper: { ...keeper, rushingOut: 20, handling: 20 } })).toBeLessThan(cr());
  });
});

describe("nadir olaylar (GAME_DESIGN › Nadir olaylar)", () => {
  it("kendi kalesine gol soğukkanlılığa, kaleci hatası top tutmaya bağlı; ikisi de seyrek", () => {
    expect(ownGoalChance(attrs({ composure: 18 }))).toBeLessThan(ownGoalChance(attrs()));
    expect(ownGoalChance(attrs({ composure: 4 }))).toBeGreaterThan(ownGoalChance(attrs()));
    expect(ownGoalChance(attrs({ composure: 1 }))).toBeLessThan(0.01);
    const keeper = attrs().goalkeeping;
    expect(keeperErrorChance({ ...keeper, handling: 19 })).toBeLessThan(keeperErrorChance(keeper));
    expect(keeperErrorChance({ ...keeper, handling: 5 })).toBeGreaterThan(
      keeperErrorChance(keeper),
    );
    expect(keeperErrorChance({ ...keeper, handling: 1 })).toBeLessThan(0.03);
  });

  it("penaltı: xG ~0,76, bloke edilmez, kaleci etkiler", () => {
    const xg = shotXg({
      kind: "penalty",
      zone: BOX,
      quality: 0,
      shooter: attrs(),
      defPositioning: 18,
      xgMultiplier: 1,
    });
    expect(xg).toBeCloseTo(0.76, 2);
    const outcome = (keeper = attrs().goalkeeping) =>
      shotOutcome({
        xg,
        kind: "penalty",
        zone: BOX,
        shooter: attrs(),
        defPositioning: 18,
        keeper,
        homeOdds: 1,
      });
    expect(outcome().block).toBe(0);
    const great = { reflexes: 20, gkPositioning: 20, handling: 20, rushingOut: 20 };
    expect(outcome(great).goal).toBeLessThan(outcome().goal);
  });
});

describe("şut", () => {
  const xg = (over: Partial<Parameters<typeof shotXg>[0]> = {}) =>
    shotXg({
      kind: "foot",
      zone: BOX,
      quality: 0,
      shooter: attrs(),
      defPositioning: 10,
      xgMultiplier: 1,
      ...over,
    });

  it("xG: ceza sahası > dar açı > ceza sahası dışı; pozisyon kalitesi ve şut becerisi ↑", () => {
    expect(xg()).toBeGreaterThan(xg({ zone: WIDE_FINAL }));
    expect(xg({ zone: WIDE_FINAL })).toBeGreaterThan(xg({ zone: EDGE }));
    expect(xg({ quality: 2 })).toBeGreaterThan(xg({ quality: 1 }));
    expect(xg({ quality: 1 })).toBeGreaterThan(xg());
    expect(xg({ shooter: attrs({ shooting: 18, composure: 16 }) })).toBeGreaterThan(xg());
    expect(xg({ xgMultiplier: 1.2 })).toBeGreaterThan(xg());
    for (const v of [xg(), xg({ quality: 2 }), xg({ zone: { band: 1, lane: 1 } })]) {
      expect(v).toBeGreaterThanOrEqual(0.01);
      expect(v).toBeLessThanOrEqual(0.95);
    }
  });

  it("ortalama kaleciye karşı bloke ve gol olasılıkları toplamda xG'ye eşit; iyi kaleci golü azaltır", () => {
    const average = attrs().goalkeeping;
    const outcome = (keeper = average, value = 0.2) =>
      shotOutcome({
        xg: value,
        kind: "foot",
        zone: BOX,
        shooter: attrs(),
        defPositioning: 10,
        keeper,
        homeOdds: 1,
      });
    for (const value of [0.03, 0.1, 0.3]) {
      const o = outcome(average, value);
      expect((1 - o.block) * o.goal).toBeCloseTo(value, 9);
    }
    const great = { reflexes: 20, gkPositioning: 20, handling: 20, rushingOut: 20 };
    expect(outcome(great).goal).toBeLessThan(outcome().goal);
  });
});

describe("aksiyon seçimi", () => {
  it("geniş oyun daha çok orta, uzun pas stili daha çok uzun top", () => {
    const wide = { zone: WIDE_FINAL } as const;
    expect(weights({ ...wide, ins: ins({ width: 5 }) }).cross).toBeGreaterThan(
      weights({ ...wide, ins: ins({ width: 1 }) }).cross,
    );
    const back: Partial<ActionInput> = { zone: { band: 1, lane: 1 } };
    expect(weights({ ...back, ins: ins({ passingStyle: 5 }) }).longBall).toBeGreaterThan(
      weights({ ...back, ins: ins({ passingStyle: 1 }) }).longBall,
    );
  });

  it("hücumcu anlayış daha çok şut ve çalım, iyi şutçu daha çok şut", () => {
    const attacking = weights({ ins: ins({ mentality: 5 }) });
    const defensive = weights({ ins: ins({ mentality: 1 }) });
    expect(attacking.shot).toBeGreaterThan(defensive.shot);
    expect(attacking.dribble).toBeGreaterThan(defensive.dribble);
    expect(weights({ player: attrs({ shooting: 18 }) }).shot).toBeGreaterThan(weights().shot);
  });

  it("iyi karar veren oyuncu uzaktan daha az şut çeker; ceza sahasında bu etki yok", () => {
    const smart = attrs({ decisions: 18 });
    expect(weights({ player: smart }).shot).toBeLessThan(weights().shot);
    expect(weights({ zone: BOX, player: smart }).shot).toBe(weights({ zone: BOX }).shot);
  });

  it("pozisyon kalitesi ceza sahasında şut eğilimini artırır", () => {
    const q0 = weights({ zone: BOX, quality: 0 }).shot;
    expect(weights({ zone: BOX, quality: 1 }).shot).toBeGreaterThan(q0);
    expect(weights({ zone: BOX, quality: 2 }).shot).toBeGreaterThan(
      weights({ zone: BOX, quality: 1 }).shot,
    );
  });

  it("klasik kanat daha çok orta, ters ayaklı kanat daha çok şut ister (GAME_DESIGN)", () => {
    const classic = weights({ zone: WIDE_FINAL, role: ROLE_BIAS.classicWinger });
    const inverted = weights({ zone: WIDE_FINAL, role: ROLE_BIAS.invertedWinger });
    expect(classic.cross).toBeGreaterThan(inverted.cross);
    expect(inverted.shot).toBeGreaterThan(classic.shot);
    expect(ROLE_BIAS.invertedWinger.inside).toBeGreaterThan(0);
    expect(ROLE_BIAS.classicWinger.inside).toBe(0);
  });

  it("kendi yarı sahasından şut ve orta yok; kaleci yalnızca pas ya da uzun top oynar", () => {
    for (const band of [0, 1] as const) {
      for (const lane of [0, 1, 2] as const) {
        const w = weights({ zone: { band, lane } });
        expect(w.shot).toBe(0);
        expect(w.cross).toBe(0);
      }
    }
    const keeper = weights({
      zone: { band: 0, lane: 1 },
      role: ROLE_BIAS.goalkeeper,
      isKeeper: true,
    });
    expect(keeper.dribble + keeper.cross + keeper.shot).toBe(0);
    expect(keeper.pass).toBeGreaterThan(0);
    const sweeper = weights({
      zone: { band: 0, lane: 1 },
      role: ROLE_BIAS.sweeperKeeper,
      isKeeper: true,
    });
    expect(sweeper.longBall).toBeLessThan(keeper.longBall);
  });

  it("pas yönü: hücumcu anlayış ve tempo ileri pası artırır; son bantta ileri pas yok", () => {
    const base = passDirection(2, INS, ROLE_BIAS.playmaker);
    expect(passDirection(2, ins({ mentality: 5 }), ROLE_BIAS.playmaker).forward).toBeGreaterThan(
      base.forward,
    );
    expect(passDirection(2, ins({ tempo: 5 }), ROLE_BIAS.playmaker).forward).toBeGreaterThan(
      base.forward,
    );
    expect(passDirection(2, INS, ROLE_BIAS.anchor).forward).toBeLessThan(base.forward);
    expect(passDirection(4, ins({ mentality: 5 }), ROLE_BIAS.poacher).forward).toBe(0);
    for (const band of [0, 1, 2, 3, 4] as const) {
      const d = passDirection(band, ins({ mentality: 5, tempo: 5 }), ROLE_BIAS.playmaker);
      expect(d.forward + d.back).toBeLessThanOrEqual(1);
    }
  });
});
