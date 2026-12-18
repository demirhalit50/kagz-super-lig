import type { AttributeKey, Attributes, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { FORMATION_SLOTS } from "./formations";
import { MODEL, ROLE_BIAS } from "./model";
import {
  actionWeights,
  applyOdds,
  attackSupport,
  compactness,
  crossDelivery,
  crossSuccess,
  defendSkill,
  dribbleSuccess,
  foulChance,
  keeperErrorChance,
  keeperSweep,
  longBallBehindChance,
  longBallLine,
  longBallSuccess,
  passDirection,
  ownGoalChance,
  passSuccess,
  pressSkill,
  scale,
  shotOutcome,
  shotXg,
  touchLoss,
  type ActionInput,
} from "./modifiers";
import { buildTeam, setMatchLevel } from "./team";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam } from "./types";
import { BANDS, LANES, zoneKey, type Zone } from "./zones";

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

/** Ortalama kaleci: kalecilik 13, çeviklik / karar verme / soğukkanlılık kaleci ortalamasında. */
function keeperAttrs(over: Partial<Record<AttributeKey, number>> = {}): Attributes {
  const m = MODEL.pivot.keeperMind;
  return attrs({ agility: m, decisions: m, composure: m, ...over });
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

  it("uzun top: yüksek hattın açıklığı derin hattın korumasının yarısı; geride bekleyen rakibe karşı daha çok (motor 0.37.0)", () => {
    const { highLineShare: share, highLineDeep: deep } = MODEL.longBall;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(1);
    expect(deep).toBeGreaterThan(0);
    // Derin hat tam, dengeli hat 0, yüksek hat `highLineShare` kadar.
    expect(longBallLine(1)).toBe(-2);
    expect(longBallLine(2)).toBe(-1);
    expect(longBallLine(3)).toBe(0);
    expect(longBallLine(4)).toBeCloseTo(share, 12);
    expect(longBallLine(5)).toBeCloseTo(2 * share, 12);
    // Uzun topu atan takım geride bekliyorsa yüksek hat daha açık: kademe başına `highLineDeep`,
    // en çok tam. Kendi hattı dengeli ya da yüksek olan takım için değişmez; derin hatta etkisi yok.
    expect(longBallLine(5, 2)).toBeCloseTo(2 * (share + deep), 12);
    expect(longBallLine(5, 1)).toBeCloseTo(2 * (share + 2 * deep), 12);
    expect(longBallLine(5, 1)).toBeLessThanOrEqual(2);
    expect(longBallLine(5, 4)).toBe(longBallLine(5));
    expect(longBallLine(5, 5)).toBe(longBallLine(5));
    expect(longBallLine(1, 1)).toBe(-2);
    expect(longBallLine(3, 1)).toBe(0);
    // Arkaya gitme olasılığı: yüksek hatta artar ama derin hattaki azalmadan daha az.
    const base = longBallBehindChance(3);
    expect(base).toBeCloseTo(MODEL.longBall.behindBase, 12);
    expect(longBallBehindChance(5)).toBeGreaterThan(base);
    expect(longBallBehindChance(5) - base).toBeCloseTo(
      share * (base - longBallBehindChance(1)),
      12,
    );
    expect(longBallBehindChance(5, 3, 1)).toBeGreaterThan(longBallBehindChance(5, 3, 3));
    // Doğrudan oynayan takım hatta iki kat duyarlı; kısa paslı takım hiç.
    expect(longBallBehindChance(5, 5) - base).toBeCloseTo(2 * (longBallBehindChance(5) - base), 12);
    expect(longBallBehindChance(5, 1)).toBe(base);
    // Arkaya atılan topun başarısı da aynı ölçüyle.
    const lb = (defensiveLine: number, ownLine?: number) =>
      longBallSuccess({
        to: 4,
        passer: attrs(),
        receiverAerial: 10,
        defenderAerial: 10,
        defensiveLine,
        ownLine,
        homeOdds: 1,
      });
    expect(lb(5)).toBeGreaterThan(lb(4));
    expect(lb(4)).toBeGreaterThan(lb(3));
    expect(lb(5)).toBeCloseTo(
      applyOdds(MODEL.longBall.base[4], scale(2 * share, MODEL.longBall.highLine)),
      12,
    );
    expect(lb(5, 1)).toBeGreaterThan(lb(5, 2));
    expect(lb(5, 2)).toBeGreaterThan(lb(5));
    expect(lb(1)).toBeCloseTo(
      applyOdds(MODEL.longBall.base[4], scale(-2, MODEL.longBall.highLine)),
      12,
    );
    expect(lb(1, 1)).toBe(lb(1));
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

  it("orta: iyi ortacı ve hava üstünlüğü ↑, çıkışları ve kararı iyi kaleci ↓", () => {
    const keeper = keeperAttrs();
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
    expect(cr({ keeper: keeperAttrs({ rushingOut: 20, handling: 20 }) })).toBeLessThan(cr());
    // Karar verme çıkışa eklenir; refleks ve çeviklik ortaya çıkışı değiştirmez.
    expect(cr({ keeper: keeperAttrs({ decisions: 18 }) })).toBeLessThan(cr());
    expect(cr({ keeper: keeperAttrs({ decisions: 8 }) })).toBeGreaterThan(cr());
    expect(cr({ keeper: keeperAttrs({ reflexes: 20, agility: 20 }) })).toBe(cr());
    // Ortanın kalitesi: isabetli ortadan gelen vuruşun xG'si de ortacıya bağlı (ortalamada 1).
    expect(crossDelivery(attrs())).toBe(1);
    expect(crossDelivery(attrs({ crossing: 14 }))).toBeCloseTo(1 + 3 * MODEL.cross.delivery, 9);
    expect(crossDelivery(attrs({ crossing: 6 }))).toBeCloseTo(
      1 / (1 + 3 * MODEL.cross.delivery),
      9,
    );
    expect(crossDelivery(attrs({ passing: 14 }))).toBeCloseTo(1 + MODEL.cross.delivery, 9);
    expect(crossDelivery(attrs({ dribbling: 20, shooting: 20 }))).toBe(1);
  });

  const PASS = {
    passer: attrs(),
    pressing: 3,
    defPositioning: 10,
    tempo: 3,
    homeOdds: 1,
  } as const;

  it("çalışkanlık: boşa çıkan takımın pası kolaylaşır, kapatan takım pası ve top kontrolünü zorlaştırır", () => {
    const base = passSuccess({ ...PASS, from: 1, to: 2 });
    expect(passSuccess({ ...PASS, from: 1, to: 2, workRateEdge: 4 })).toBeGreaterThan(base);
    expect(passSuccess({ ...PASS, from: 1, to: 2, workRateEdge: -4 })).toBeLessThan(base);
    expect(passSuccess({ ...PASS, from: 1, to: 2, workRateEdge: 0 })).toBe(base);
    // Kapatan savunmacıların çalışkanlığı: verilmezse ortalama (etkisiz).
    expect(touchLoss(3, attrs(), 3, false, 14)).toBeGreaterThan(touchLoss(3, attrs(), 3));
    expect(touchLoss(3, attrs(), 3, false, 6)).toBeLessThan(touchLoss(3, attrs(), 3));
    expect(touchLoss(3, attrs(), 3, false, 10)).toBe(touchLoss(3, attrs(), 3));
  });

  it("hız: kanada ileri pasta ve çalımda hızlı olan kazanır; kanatta fark daha belirleyici", () => {
    const base = passSuccess({ ...PASS, from: 2, to: 3 });
    expect(passSuccess({ ...PASS, from: 2, to: 3, paceEdge: 5 })).toBeGreaterThan(base);
    expect(passSuccess({ ...PASS, from: 2, to: 3, paceEdge: -5 })).toBeLessThan(base);
    const duel = (pace: number, wide: boolean) =>
      dribbleSuccess({
        band: 3,
        attacker: attrs({ pace }),
        defender: attrs(),
        defenderRole: ROLE_BIAS.fullBack,
        pressing: 3,
        wide,
        homeOdds: 1,
      });
    expect(duel(15, false)).toBeGreaterThan(duel(10, false));
    expect(duel(5, true)).toBeLessThan(duel(10, true));
    expect(duel(10, true)).toBe(duel(10, false));
    // Aynı hız farkı kanatta daha çok kazandırır.
    expect(duel(15, true) - duel(10, true)).toBeGreaterThan(duel(15, false) - duel(10, false));
  });

  it("çeviklik: çalımda ve baskı altında top kontrolünde işe yarar", () => {
    const duel = (agility: number) =>
      dribbleSuccess({
        band: 3,
        attacker: attrs({ agility }),
        defender: attrs(),
        defenderRole: ROLE_BIAS.fullBack,
        pressing: 3,
        homeOdds: 1,
      });
    expect(duel(16)).toBeGreaterThan(duel(10));
    expect(touchLoss(3, attrs({ agility: 16 }), 3)).toBeLessThan(touchLoss(3, attrs(), 3));
  });

  it("oyun anlayışı: hücumcu takım son üçte bire daha çok adamla gelir, defansif takım kalabalık savunur (motor 0.43.0)", () => {
    // Hücum tarafı: yalnızca hücumcu yönde ve yalnızca son üçte birde (bant 3–4).
    expect(attackSupport(4, 5)).toBeGreaterThan(attackSupport(4, 4));
    expect(attackSupport(3, 4)).toBeGreaterThan(1);
    expect(attackSupport(2, 5)).toBe(1);
    expect(attackSupport(4, 3)).toBe(1);
    expect(attackSupport(4, 1)).toBe(1);
    // Savunma tarafı: defansif takıma karşı zor, hücumcu takıma karşı kolay.
    expect(compactness(4, 1)).toBeLessThan(1);
    expect(compactness(4, 5)).toBeGreaterThan(1);
    expect(compactness(2, 1)).toBe(1);
    // Hücumcu takımın kendi artısı savunmada bıraktığı boşluktan küçüktür.
    expect(attackSupport(4, 5)).toBeLessThan(compactness(4, 5));
  });
});

describe("savunma okuması (GAME_DESIGN › Özellikler maçta)", () => {
  it("pozisyon alma ve müdahale eşit, karar verme yarısı kadar sayılır", () => {
    expect(defendSkill(attrs())).toBe(10);
    const gain = (key: AttributeKey) => defendSkill(attrs({ [key]: 15 })) - 10;
    expect(gain("positioning")).toBeCloseTo(2, 9);
    expect(gain("tackling")).toBeCloseTo(2, 9);
    expect(gain("decisions")).toBeCloseTo(1, 9);
    for (const key of ["passing", "heading", "pace", "strength", "workRate"] as const) {
      expect(gain(key)).toBe(0);
    }
  });

  it("önde baskı okuması çalışkanlık ağırlıklıdır; müdahale sayılmaz", () => {
    expect(pressSkill(attrs())).toBe(10);
    const gain = (key: AttributeKey) => pressSkill(attrs({ [key]: 15 })) - 10;
    expect(gain("workRate")).toBeCloseTo(2, 9);
    expect(gain("positioning")).toBeCloseTo(1, 9);
    expect(gain("decisions")).toBeCloseTo(1, 9);
    expect(gain("pace")).toBeCloseTo(1, 9);
    for (const key of ["tackling", "heading", "strength", "passing"] as const) {
      expect(gain(key)).toBe(0);
    }
  });

  const [A, B] = makeBalancedTeams("defend-skill", 2) as [EngineTeam, EngineTeam];
  const slotPosition = (team: EngineTeam, playerId: string) => {
    const entry = team.tactic.lineup.find((l) => l.playerId === playerId);
    return entry ? FORMATION_SLOTS[team.tactic.formation][entry.slot]!.position : null;
  };
  /** Verilen mevkilerdeki (boşsa bütün) ilk 11 oyuncularının bir özelliği +d. */
  const bumped = (
    key: "tackling" | "decisions" | "heading" | "workRate",
    d: number,
    positions: readonly string[] = [],
  ): EngineTeam => ({
    ...A,
    players: A.players.map((p) => {
      const position = slotPosition(A, p.id);
      if (!position || (positions.length > 0 && !positions.includes(position))) return p;
      const a = structuredClone(p.attributes);
      if (key === "decisions" || key === "workRate")
        a.mental[key] = Math.min(20, a.mental[key] + d);
      else a.technical[key] = Math.min(20, a.technical[key] + d);
      return { ...p, attributes: a };
    }),
  });
  const OWN = zoneKey({ band: 1, lane: 1 });
  const MIDDLE = zoneKey({ band: 2, lane: 1 });
  const HIGH = zoneKey({ band: 3, lane: 1 });
  /**
   * Takımın rakibine (B) göre okuma üstünlüğü. Maç başında iki takıma aynı düzey kayması uygulanır
   * (maç seviyesi ve okuma düzeyi): tek takımın değeri değil, iki takımın farkı anlamlıdır.
   */
  const lead = (team: EngineTeam, zone: number) => {
    const home = buildTeam(team, "home");
    const away = buildTeam(B, "away");
    setMatchLevel(home, away);
    return home.defPositioning[zone]! - away.defPositioning[zone]!;
  };

  it("kendi yarı sahasında müdahale ve karar, rakip yarı sahada çalışkanlık bölge savunmasını güçlendirir", () => {
    const own = lead(A, OWN);
    const high = lead(A, HIGH);
    // 10 saha oyuncusunun +3'ü: müdahale 2/5, karar 1/5 payla okumaya girer.
    expect(lead(bumped("tackling", 3), OWN)).toBeGreaterThan(own + 0.9);
    expect(lead(bumped("decisions", 3), OWN)).toBeGreaterThan(own + 0.4);
    expect(lead(bumped("heading", 3), OWN)).toBeLessThan(own + 0.05);
    // Önde baskı: müdahale sayılmaz, çalışkanlık sayılır; kendi yarı sahasında tersi.
    expect(lead(bumped("tackling", 3), HIGH)).toBeLessThan(high + 0.05);
    expect(lead(bumped("workRate", 3), HIGH)).toBeGreaterThan(high + 0.9);
    expect(lead(bumped("workRate", 3), OWN)).toBeLessThan(own + 0.05);
    expect(pass({ defPositioning: 12 })).toBeLessThan(pass({ defPositioning: 10 }));
  });

  it("savunma görevi: orta sahada forvetin müdahalesi orta saha oyuncusununki kadar sayılmaz", () => {
    expect(A.tactic.formation).toBe("4-4-2");
    const duty = MODEL.defence.duty;
    expect(duty.CB).toBe(1);
    expect(duty.ST).toBeLessThan(duty.AM);
    expect(duty.AM).toBeLessThan(duty.CM);
    const base = lead(A, MIDDLE);
    const forwards = lead(bumped("tackling", 6, ["ST"]), MIDDLE) - base;
    const midfield = lead(bumped("tackling", 6, ["CM"]), MIDDLE) - base;
    // Top orta yuvarlaktayken forvetler topa orta sahadan daha yakındır; görev payı bunu tersine çevirir.
    expect(forwards).toBeGreaterThan(0);
    expect(midfield).toBeGreaterThan(forwards * 1.2);
  });

  it("düzey: maç başında iki takımın banda göre ortalaması referansa çekilir, fark kalır", () => {
    const home = buildTeam(bumped("tackling", 4), "home");
    const away = buildTeam(B, "away");
    // Maç seviyesi uygulanmadan önce kayma yok.
    expect(home.readShift).toEqual([0, 0, 0, 0, 0]);
    setMatchLevel(home, away);
    for (const band of BANDS) {
      let sum = 0;
      for (const lane of LANES) {
        for (const s of [home, away]) sum += s.defPositioning[zoneKey({ band, lane })]!;
      }
      expect(sum / (2 * LANES.length)).toBeCloseTo(MODEL.defence.level[band]!, 9);
    }
    expect(home.readShift).toEqual(away.readShift);
    // Müdahalesi yüksek takım kendi yarı sahasında rakibinden iyi okur: fark düzeyden etkilenmez.
    expect(home.defPositioning[OWN]!).toBeGreaterThan(away.defPositioning[OWN]! + 1);
  });
});

describe("nadir olaylar (GAME_DESIGN › Nadir olaylar)", () => {
  it("kendi kalesine gol soğukkanlılığa, kaleci hatası top tutmaya bağlı; ikisi de seyrek", () => {
    expect(ownGoalChance(attrs({ composure: 18 }))).toBeLessThan(ownGoalChance(attrs()));
    expect(ownGoalChance(attrs({ composure: 4 }))).toBeGreaterThan(ownGoalChance(attrs()));
    expect(ownGoalChance(attrs({ composure: 1 }))).toBeLessThan(0.01);
    const keeper = keeperAttrs();
    const error = keeperErrorChance(keeper);
    expect(keeperErrorChance(keeperAttrs({ handling: 19 }))).toBeLessThan(error);
    expect(keeperErrorChance(keeperAttrs({ handling: 5 }))).toBeGreaterThan(error);
    expect(keeperErrorChance(keeperAttrs({ handling: 1 }))).toBeLessThan(0.03);
    // Soğukkanlı kaleci daha az hata yapar.
    expect(keeperErrorChance(keeperAttrs({ composure: 18 }))).toBeLessThan(error);
    expect(keeperErrorChance(keeperAttrs({ composure: 6 }))).toBeGreaterThan(error);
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
    const outcome = (keeper = keeperAttrs()) =>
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
    expect(outcome().goal).toBeCloseTo(xg, 9);
    const great = keeperAttrs({ reflexes: 20, gkPositioning: 20, handling: 20, rushingOut: 20 });
    expect(outcome(great).goal).toBeLessThan(outcome().goal);
    // Penaltıda kalecinin soğukkanlılığı da sayılır.
    expect(outcome(keeperAttrs({ composure: 18 })).goal).toBeLessThan(outcome().goal);
    expect(outcome(keeperAttrs({ composure: 6 })).goal).toBeGreaterThan(outcome().goal);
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
    const average = keeperAttrs();
    const outcome = (keeper = average, value = 0.2, oneOnOne = false) =>
      shotOutcome({
        xg: value,
        kind: "foot",
        zone: BOX,
        shooter: attrs(),
        defPositioning: 10,
        keeper,
        oneOnOne,
        homeOdds: 1,
      });
    for (const value of [0.03, 0.1, 0.3]) {
      for (const oneOnOne of [false, true]) {
        const o = outcome(average, value, oneOnOne);
        expect((1 - o.block) * o.goal).toBeCloseTo(value, 9);
      }
    }
    const great = keeperAttrs({ reflexes: 20, gkPositioning: 20, handling: 20, rushingOut: 20 });
    expect(outcome(great).goal).toBeLessThan(outcome().goal);
  });

  it("kalecinin saha özellikleri: çeviklik her şutta; çıkış, karar ve soğukkanlılık karşı karşıya pozisyonda", () => {
    const goal = (keeper: Attributes, oneOnOne = false) =>
      shotOutcome({
        xg: 0.3,
        kind: "foot",
        zone: BOX,
        shooter: attrs(),
        defPositioning: 10,
        keeper,
        oneOnOne,
        homeOdds: 1,
      }).goal;
    const average = keeperAttrs();
    // Çeviklik: şut kurtarma (her şutta).
    expect(goal(keeperAttrs({ agility: 18 }))).toBeLessThan(goal(average));
    expect(goal(keeperAttrs({ agility: 7 }))).toBeGreaterThan(goal(average));
    // Sıradan şutta çıkış, karar ve soğukkanlılık sayılmaz.
    for (const over of [{ rushingOut: 20 }, { decisions: 20 }, { composure: 20 }]) {
      expect(goal(keeperAttrs(over))).toBe(goal(average));
    }
    // Karşı karşıya pozisyonda üçü de golü azaltır.
    for (const over of [{ rushingOut: 20 }, { decisions: 20 }, { composure: 20 }]) {
      expect(goal(keeperAttrs(over), true)).toBeLessThan(goal(average, true));
    }
    // Arkaya atılan top: çıkışı ve kararı iyi kaleci süpürür.
    expect(keeperSweep(average)).toBe(1);
    expect(keeperSweep(keeperAttrs({ rushingOut: 18 }))).toBeLessThan(1);
    expect(keeperSweep(keeperAttrs({ decisions: 18 }))).toBeLessThan(1);
    expect(keeperSweep(keeperAttrs({ rushingOut: 8 }))).toBeGreaterThan(1);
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

  it("rol dengesi (motor 0.55.0): hücumda öne çıkan rolün savunmada ya da havada bedeli var", () => {
    const R = ROLE_BIAS;
    // Derin oyun kurucu ve oyun kurucu stoper ileri oynar ama ikili mücadelede zayıftır.
    expect(R.deepPlaymaker.forward).toBeGreaterThan(R.anchor.forward);
    expect(R.deepPlaymaker.tackle).toBeLessThan(1);
    expect(R.anchor.tackle).toBeGreaterThan(R.deepPlaymaker.tackle);
    expect(R.ballWinner.tackle).toBeGreaterThanOrEqual(R.anchor.tackle);
    expect(R.ballPlayingDefender.forward).toBeGreaterThan(R.centralDefender.forward);
    expect(R.ballPlayingDefender.tackle).toBeLessThan(R.centralDefender.tackle);
    // Fırsatçı golcü çok şut çeker ama havada zayıftır; hedef santrfor havada güçlüdür.
    expect(R.poacher.shot).toBeGreaterThan(R.targetMan.shot);
    expect(R.poacher.aerial).toBeLessThan(1);
    expect(R.targetMan.aerial).toBeGreaterThan(1);
    // Kanat bek ileri çıkar; bek geride kalır ama ikili mücadelede güçlüdür.
    expect(R.wingBack.advance).toBeGreaterThan(R.fullBack.advance);
    expect(R.fullBack.tackle).toBeGreaterThan(R.wingBack.tackle);
    // Oyun kurucu ileri oynar; box-to-box ileri çıkar ve mücadeleye girer.
    expect(R.playmaker.forward).toBeGreaterThan(R.boxToBox.forward);
    expect(R.boxToBox.tackle).toBeGreaterThan(R.playmaker.tackle);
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
