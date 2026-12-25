import type { AttributeKey, Attributes, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  aerialEffect,
  counterChance,
  effectivePressing,
  footraceChance,
  footraceEffect,
  lineEffect,
  lineExposure,
  longBallLineEffect,
  pressFreshness,
  widthEffect,
} from "./counters";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams, relabel } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

const attrs = (over: Partial<Record<AttributeKey, number>> = {}): Attributes => {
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
    goalkeeping: { reflexes: 13, gkPositioning: 13, handling: 13, rushingOut: 13 },
  };
  for (const [key, v] of Object.entries(over) as [AttributeKey, number][]) {
    for (const group of Object.values(a) as Record<string, number>[])
      if (key in group) group[key] = v;
  }
  return a;
};

const B3: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};
const ins = (over: Partial<TeamInstructions> = {}) => ({ ...B3, ...over });

describe("taktiklerin birbirini kesmesi: saf fonksiyonlar", () => {
  it("yoğun pres: teknikçe zayıf ve kısa pasla çıkan rakibe karşı güçlü, yorulunca zayıflar", () => {
    const base = effectivePressing(5, attrs(), B3, 100, 1);
    expect(base).toBe(5);
    expect(effectivePressing(5, attrs({ passing: 5 }), B3, 100, 1)).toBeGreaterThan(base);
    expect(effectivePressing(5, attrs({ passing: 17 }), B3, 100, 1)).toBeLessThan(base);
    expect(effectivePressing(5, attrs(), ins({ passingStyle: 1 }), 100, 1)).toBeGreaterThan(base);
    expect(effectivePressing(5, attrs(), ins({ passingStyle: 5 }), 100, 1)).toBeLessThan(base);
    expect(effectivePressing(5, attrs(), B3, 60, 1)).toBeLessThan(base);
    expect(effectivePressing(5, attrs(), B3, 40, 1)).toBe(3);
    // Düşük pres ve güç 0 etkilenmez.
    expect(effectivePressing(2, attrs({ passing: 5 }), B3, 40, 1)).toBe(2);
    expect(effectivePressing(5, attrs({ passing: 5 }), ins({ passingStyle: 1 }), 40, 0)).toBe(5);
    // Yoğun pres koşu ister: çalışkan takımda daha etkili; dengeli ve düşük preste fark etmez.
    expect(effectivePressing(5, attrs(), B3, 100, 1, 14)).toBeGreaterThan(base);
    expect(effectivePressing(5, attrs(), B3, 100, 1, 6)).toBeLessThan(base);
    expect(effectivePressing(5, attrs(), B3, 100, 1, 10)).toBe(base);
    expect(effectivePressing(3, attrs(), B3, 100, 1, 18)).toBe(3);
    // Düşük pres (alçak blok): rakibin kendi yarısında gevşek, kendi ceza sahamızın önünde
    // (bant 3–4) blok yerini korur; güç 0 iken eskisi gibi.
    expect(effectivePressing(1, attrs(), B3, 100, 1, 10, 1)).toBe(1);
    expect(effectivePressing(1, attrs(), B3, 100, 1, 10, 2)).toBe(1);
    expect(effectivePressing(1, attrs(), B3, 100, 1, 10, 3)).toBe(3);
    expect(effectivePressing(2, attrs(), B3, 100, 1, 10, 4)).toBe(3);
    expect(effectivePressing(1, attrs(), B3, 100, 0, 10, 4)).toBe(1);
    expect(pressFreshness(100)).toBe(1);
    expect(pressFreshness(MODEL.counters.pressSpentAt)).toBe(0);
  });

  it("savunma hattı: yüksek hat hapseder ama ceza sahasına boşluk bırakır; derin hattın önü boş", () => {
    expect(lineEffect(1, 2, 5, 1)).toBeLessThan(1);
    expect(lineEffect(1, 2, 1, 1)).toBeGreaterThan(1);
    expect(lineEffect(3, 4, 5, 1)).toBeGreaterThan(1);
    expect(lineEffect(3, 4, 1, 1)).toBeLessThan(1);
    expect(lineEffect(2, 3, 1, 1)).toBeGreaterThan(1);
    expect(lineEffect(3, 4, 5, 0)).toBe(1);
    expect(longBallLineEffect(5, 3, 1)).toBeGreaterThan(1);
    expect(longBallLineEffect(1, 3, 1)).toBeLessThan(1);
    // Doğrudan oynayan takım hatta daha duyarlı; kısa paslı takım hiç.
    expect(longBallLineEffect(5, 5, 1)).toBeGreaterThan(longBallLineEffect(5, 3, 1));
    expect(longBallLineEffect(1, 5, 1)).toBeLessThan(longBallLineEffect(1, 3, 1));
    expect(longBallLineEffect(5, 1, 1)).toBe(1);
    // Yüksek hattın uzun topa açıklığı `longBall.highLineShare` kadar sayılır; derin hat tam.
    const share = MODEL.longBall.highLineShare;
    expect(longBallLineEffect(5, 3, 1)).toBeCloseTo(
      1 + 2 * share * MODEL.counters.longBallLine,
      12,
    );
    expect(longBallLineEffect(1, 3, 1)).toBeCloseTo(1 / (1 + 2 * MODEL.counters.longBallLine), 12);
    // Geride bekleyen takımın uzun topuna karşı yüksek hat daha açık; derin hatta fark yok.
    expect(longBallLineEffect(5, 3, 1, 1)).toBeGreaterThan(longBallLineEffect(5, 3, 1, 2));
    expect(longBallLineEffect(5, 3, 1, 2)).toBeGreaterThan(longBallLineEffect(5, 3, 1));
    expect(longBallLineEffect(1, 3, 1, 1)).toBe(longBallLineEffect(1, 3, 1));
  });

  it("hız yarışı: hızlı forvet kazanır, hat yükseldikçe daha çok; gömülü hatta arkada boşluk yok", () => {
    expect(footraceEffect(16, 10, 5, 1)).toBeGreaterThan(1);
    expect(footraceEffect(6, 12, 5, 1)).toBeLessThan(1);
    // Dengeli hatta da hız yarışı var (taban açıklık); hat 2'de yarısı, hat 1'de yok.
    expect(lineExposure(1)).toBe(0);
    expect(lineExposure(2)).toBeCloseTo(MODEL.speed.footraceBase / 2, 9);
    expect(lineExposure(3)).toBe(MODEL.speed.footraceBase);
    expect(lineExposure(4)).toBeCloseTo(MODEL.speed.footraceBase + 0.5, 9);
    expect(lineExposure(5)).toBeCloseTo(MODEL.speed.footraceBase + 1, 9);
    expect(footraceEffect(16, 10, 1, 1)).toBe(1);
    expect(footraceEffect(16, 10, 3, 1)).toBeGreaterThan(footraceEffect(16, 10, 2, 1));
    expect(footraceEffect(16, 10, 2, 1)).toBeGreaterThan(1);
    expect(footraceEffect(16, 10, 5, 1)).toBeGreaterThan(footraceEffect(16, 10, 3, 1));
    expect(footraceEffect(10, 10, 3, 1)).toBe(1);
    expect(footraceChance(16, 10, 5, 1)).toBeGreaterThan(footraceChance(10, 10, 5, 1));
    expect(footraceChance(16, 10, 3, 1)).toBe(0);
    expect(footraceChance(16, 10, 5, 0)).toBe(0);
  });

  it("genişlik: dar savunmaya karşı orta ve kanat kolay, merkez zor; hava hakimiyeti ortayı etkiler", () => {
    expect(widthEffect("cross", 1, 1)).toBeGreaterThan(1);
    expect(widthEffect("wing", 1, 1)).toBeGreaterThan(1);
    expect(widthEffect("center", 1, 1)).toBeLessThan(1);
    expect(widthEffect("cross", 5, 1)).toBeLessThan(1);
    expect(aerialEffect(14, 10, 1)).toBeGreaterThan(1);
    expect(aerialEffect(10, 14, 1)).toBeLessThan(1);
    expect(aerialEffect(14, 10, 0)).toBe(1);
  });

  it("kontra: derin ve defansif takım hücumcu, yüksek hatlı rakibe karşı daha çok kontraya çıkar", () => {
    const pace = { forwardPace: 10, defencePace: 10 };
    const base = counterChance({ regain: B3, lost: B3, ...pace }, 1);
    expect(base).toBeCloseTo(MODEL.counters.counterBase, 6);
    const deep = ins({ mentality: 1, defensiveLine: 1, transition: "direct", tempo: 5 });
    const exposed = ins({ mentality: 5, defensiveLine: 5 });
    expect(counterChance({ regain: deep, lost: exposed, ...pace }, 1)).toBeGreaterThan(3 * base);
    expect(counterChance({ regain: deep, lost: deep, ...pace }, 1)).toBeLessThan(
      counterChance({ regain: deep, lost: exposed, ...pace }, 1) / 2,
    );
    expect(
      counterChance({ regain: B3, lost: B3, forwardPace: 15, defencePace: 10 }, 1),
    ).toBeGreaterThan(base);
    expect(counterChance({ regain: deep, lost: exposed, ...pace }, 0)).toBeCloseTo(base, 6);
    // Geri koşu: topu kaybeden takım çalışkansa kontra zorlaşır, tembelse kolaylaşır.
    expect(counterChance({ regain: B3, lost: B3, ...pace, lostWorkRate: 15 }, 1)).toBeLessThan(
      base,
    );
    expect(counterChance({ regain: B3, lost: B3, ...pace, lostWorkRate: 5 }, 1)).toBeGreaterThan(
      base,
    );
    expect(counterChance({ regain: B3, lost: B3, ...pace, lostWorkRate: 10 }, 1)).toBe(base);
  });

  it("kontra: derin hat kontra kurulumuna anlayıştan az katar; hücumcu anlayış yüksek hattan çok açık verir (motor 0.43.0)", () => {
    const pace = { forwardPace: 10, defencePace: 10 };
    const regain = (i: Partial<TeamInstructions>) =>
      counterChance({ regain: ins(i), lost: B3, ...pace }, 1);
    const lost = (i: Partial<TeamInstructions>) =>
      counterChance({ regain: B3, lost: ins(i), ...pace }, 1);
    expect(regain({ defensiveLine: 1 })).toBeGreaterThan(regain({}));
    expect(regain({ defensiveLine: 1 })).toBeLessThan(regain({ mentality: 1 }));
    expect(lost({ mentality: 5 })).toBeGreaterThan(lost({ defensiveLine: 5 }));
    expect(lost({ defensiveLine: 5 })).toBeGreaterThan(lost({}));
  });
});

describe("taktiklerin birbirini kesmesi: maç düzeyinde (GAME_DESIGN tablosu)", () => {
  const base = makeBalancedTeams("counters", 12)[5]!;
  const team = (id: string, over: Partial<TeamInstructions>): EngineTeam => {
    const t = relabel(base, id, id);
    return { ...t, tactic: { ...t.tactic, instructions: { ...B3, ...over } } };
  };
  const withPace = (t: EngineTeam, pace: number): EngineTeam => ({
    ...t,
    players: t.players.map((p) => ({
      ...p,
      attributes: { ...p.attributes, physical: { ...p.attributes.physical, pace } },
    })),
  });
  const play = (a: EngineTeam, b: EngineTeam, label: string, n: number, s = 1): MatchResult[] =>
    Array.from({ length: n }, (_, i) =>
      i % 2 === 0
        ? simulateMatch(a, b, `ct:${label}:${i}`, { recordFrames: false, tacticStrength: s })
        : simulateMatch(b, a, `ct:${label}:${i}`, { recordFrames: false, tacticStrength: s }),
    );
  /** `a`nın bakışından maç başı xG farkı (ev/deplasman dönüşümlü). */
  const xgDiffOf = (rs: MatchResult[]) =>
    rs.reduce((sum, r, i) => {
      const [f, g] =
        i % 2 === 0 ? [r.stats.xg.home, r.stats.xg.away] : [r.stats.xg.away, r.stats.xg.home];
      return sum + f - g;
    }, 0) / rs.length;
  /** `a`nın maç başına yediği xG (rakibin şutlarının toplamı). */
  const xgConcededBy = (rs: MatchResult[]) =>
    rs.reduce((sum, r, i) => {
      const opponent = i % 2 === 0 ? "away" : "home";
      return (
        sum +
        r.events
          .filter((e) => e.type === "shot" && e.side === opponent)
          .reduce((s, e) => s + (e.xg ?? 0), 0)
      );
    }, 0) / rs.length;

  it("derin blok + kontra, hücumcu ve yüksek hat oynayan rakibe karşı etkili (güç 1 > güç 0)", () => {
    const deep = team("deep", { mentality: 1, defensiveLine: 1, pressing: 2, tempo: 4 });
    const high = team("high", { pressing: 5, defensiveLine: 5, mentality: 4, tempo: 4 });
    // Puan yerine xG farkı: 600 maçta puan farkı ±0,07 oynar (0.33.0'da −0,03, 3000 maçta +0,08)
    // ve motorun rastgele akışını kaydıran her değişiklikte eşiğin altına düşebiliyordu. xG farkı
    // aynı etkiyi kararlı ölçer: 600 maçta +0,12, 3000 maçta +0,12.
    const on = xgDiffOf(play(deep, high, "deep-high", 600, 1));
    const off = xgDiffOf(play(deep, high, "deep-high", 600, 0));
    expect(on).toBeGreaterThan(off + 0.06);
    // Eşleşme açıkken derin blok bu rakibe karşı en az başa baş pozisyon üretir.
    expect(on).toBeGreaterThan(-0.05);
  });

  it("yüksek hat hızlı forvete karşı derin hattan daha çok gol yer", () => {
    // Gol yerine yenen xG: gol sayısı bu maç sayısında çok gürültülü (altı seed'de fark 0,08 ile
    // 0,54 arası), xG aynı etkiyi kararlı ölçer (0,28 ile 0,46 arası, ortalama 0,37).
    const fast = withPace(team("fast", {}), 18);
    const slow = withPace(team("slow", {}), 6);
    const gap = (line: number) => {
      const t = team(`line${line}`, { defensiveLine: line });
      return (
        xgConcededBy(play(t, fast, `pace-${line}`, 200)) -
        xgConcededBy(play(t, slow, `pace-${line}`, 200))
      );
    };
    expect(gap(5)).toBeGreaterThan(gap(1) + 0.1);
  });

  it("yüksek hat direkt oynayan rakibe dengeli hattan daha çok pozisyon verir", () => {
    // Yenen xG farkı (hat 5 − hat 3, aynı rakip ve aynı tohumlar). Motor 0.37.0'da yüksek hattın
    // uzun topa açıklığı azaldı (nötr rakibe karşı yarı, geride bekleyen rakibe karşı daha çok) ama
    // bedel sürüyor: başlangıç kadrolarında 8000 maçta +0,22 (önce +0,31). Nötr rakibe karşı fark
    // (+0,09 → +0,04) bu maç sayısında gürültüden ayrışmaz; katsayıları birim testleri sınar.
    const direct = team("direct", { passingStyle: 5, tempo: 5, defensiveLine: 2 });
    const conceded = (line: number) =>
      xgConcededBy(play(team(`line${line}`, { defensiveLine: line }), direct, "line-direct", 400));
    expect(conceded(5)).toBeGreaterThan(conceded(3) + 0.05);
  });
});
