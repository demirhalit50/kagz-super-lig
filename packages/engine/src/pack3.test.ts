import {
  CROSS_DEFENSES,
  CROSS_TYPES,
  DEFAULT_PLAY_STYLE_OPTIONS,
  DEFENSIVE_WIDTHS,
  DRIBBLING,
  FULL_BACK_RUNS,
  KEEPER_DISTRIBUTIONS,
  PRESS_DIRECTIONS,
  SHOOTING,
  type PlayStyleOptions,
  type Tactic,
  type TeamInstructions,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { computeCurrentAbility } from "./ability";
import { FORMATION_SLOTS } from "./formations";
import { autoPickTactic } from "./lineup";
import { MODEL, ROLE_BIAS } from "./model";
import { aerialSkill } from "./modifiers";
import * as style from "./play-style";
import { simulateMatch } from "./simulate";
import {
  buildTeam,
  personalAt,
  resolveMarking,
  sendOff,
  setInstructions,
  substitute,
  targetMarkerAerial,
  targetSlot,
  teamFullBackRuns,
} from "./team";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";
import type { Band, Lane } from "./zones";

/**
 * Ek taktik seçenekleri, paket 3 (GAME_DESIGN › Paket 3 ayrıntıları): oyun tarzı talimatları,
 * hedef forvet, çift markaj, oyuncu ve rakip talimatları. Kazanma oranına etkileri CLI ile ölçülür
 * (`pnpm --filter @kagz/engine tactics --only "oyun tarzı|talimatı"`).
 */

const [A, B] = makeBalancedTeams("pack3", 2) as [EngineTeam, EngineTeam];
const OFF = { recordFrames: false } as const;
const pivot = MODEL.pivot.outfield;

const withIns = (team: EngineTeam, patch: Partial<TeamInstructions>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: { ...team.tactic.instructions, ...patch } },
});
const withTactic = (team: EngineTeam, patch: Partial<Tactic>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, ...patch },
});
const play = (
  home: EngineTeam,
  away: EngineTeam,
  label: string,
  n: number,
  cfg: Parameters<typeof simulateMatch>[3] = OFF,
): MatchResult[] =>
  Array.from({ length: n }, (_, i) => simulateMatch(home, away, `p3:${label}:${i}`, cfg));
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  events: r.events.map((e) => [e.type, e.t, e.side, e.playerId, e.targetPlayerId, e.zone, e.xg]),
});
type Ev = MatchResult["events"][number];
const count = (rs: MatchResult[], pick: (e: Ev) => boolean) =>
  rs.reduce((s, r) => s + r.events.filter(pick).length, 0);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);

/** Takımın ilk 11'inde verilen mevkideki oyuncuların kimlikleri (yuva sırasıyla). */
const idsAt = (team: EngineTeam, position: string) =>
  team.tactic.lineup
    .filter((s) => FORMATION_SLOTS[team.tactic.formation][s.slot]!.position === position)
    .map((s) => s.playerId);
/** En ilerideki saha oyuncusu (yıldız forvet). */
const mostAdvanced = (team: EngineTeam) => {
  const slots = FORMATION_SLOTS[team.tactic.formation];
  return [...team.tactic.lineup].sort((a, b) => slots[b.slot]!.x - slots[a.slot]!.x)[0]!.playerId;
};
const slotOf = (team: EngineTeam, id: string) =>
  team.tactic.lineup.find((s) => s.playerId === id)!.slot;

const BANDS: Band[] = [0, 1, 2, 3, 4];
const LANES: Lane[] = [0, 1, 2];
const STRENGTHS = [0.5, 1, 2];

describe("oyun tarzı: kurallar", () => {
  it("motorun varsayılanları shared ile aynı; verilmeyen alan varsayılandır", () => {
    expect(style.NO_PLAY_STYLE).toEqual(DEFAULT_PLAY_STYLE_OPTIONS);
    expect(style.playStyleOf({})).toEqual(DEFAULT_PLAY_STYLE_OPTIONS);
    expect(style.playStyleOf({ shooting: "early", timeWasting: true })).toEqual({
      ...DEFAULT_PLAY_STYLE_OPTIONS,
      shooting: "early",
      timeWasting: true,
    });
  });

  it("varsayılan seçenekte etkiler tam olarak 1 (ya da 0)", () => {
    const d = style.NO_PLAY_STYLE;
    const slots = FORMATION_SLOTS["4-4-2"];
    for (const s of STRENGTHS) {
      for (const band of BANDS) {
        for (const lane of LANES) {
          expect(style.crossWeight(d.crossType, band, s)).toBe(1);
          expect(style.bylineDribble(d.crossType, band, lane !== 1, s)).toBe(1);
          expect(style.crossTypeOdds(d.crossType, band, 3, -3, 1, s)).toBe(1);
          expect(style.bylineCutback(d.crossType, band, 14, 0, s)).toBe(0);
          expect(style.fullBackOdds(d.fullBackRuns, band, lane, 1, s)).toBe(1);
          expect(style.targetLongWeight(d.targetForward, band, s)).toBe(1);
          expect(style.forceLaneWeight(d.pressDirection, lane, s)).toBe(1);
          expect(style.forceOdds(d.pressDirection, band, lane, 4, s)).toBe(1);
          expect(style.crossDefenseOpenPlay(d.crossDefense, band, lane, true, s)).toBe(1);
          expect(style.involvement(undefined, band, s)).toBe(1);
        }
      }
      for (const inBox of [true, false]) {
        for (const q of [0, 1, 2]) expect(style.shotWeight(d.shooting, inBox, q, s)).toBe(1);
        expect(style.earlyShotXg(d.shooting, inBox, 18, 1, s)).toBe(1);
      }
      expect(style.patientOdds(d.shooting, 1, s)).toBe(1);
      expect(style.patientChance(d.shooting, s)).toBe(0);
      expect(style.fullBackCounter(d.fullBackRuns, s)).toBe(1);
      expect(style.targetOdds(d.targetForward, 4, s)).toBe(1);
      expect(style.dribbleWeight(d.dribbling, s)).toBe(1);
      expect(style.dribbleStyleOdds(d.dribbling, 18, 4, true, s)).toBe(1);
      expect(style.dribbleLossCounter(d.dribbling, s)).toBe(1);
      expect(style.defensiveWidth(MODEL_INS, d.defensiveWidth, s)).toBe(MODEL_INS.width);
      expect(style.narrowOdds(d.defensiveWidth, true, s)).toBe(1);
      expect(style.narrowOdds(d.defensiveWidth, false, s)).toBe(1);
      expect(style.crossDefenseWeight(d.crossDefense, s)).toBe(1);
      expect(style.crossDefenseOdds(d.crossDefense, 4, s)).toBe(1);
      expect(style.fastKeeperChance(d.keeperDistribution, 5, 5, s)).toBe(0);
      expect(style.keeperPassOdds(d.keeperDistribution, s)).toBe(1);
      expect(style.keeperHold(d.keeperDistribution, s)).toBe(0);
      expect(style.wasting(d, 2)).toBe(false);
      expect(style.coverage(undefined, s)).toBe(1);
      expect(style.exposeOdds(0, s)).toBe(1);
      for (const slot of slots) {
        expect(style.styleDrain(d, slot, { presser: false, pressed: false }, s)).toBe(1);
        const base = ROLE_BIAS[slot.role];
        expect(style.styledBias(base, slot, d.fullBackRuns, undefined, s)).toBe(base);
      }
    }
  });

  it("güç 0'da her seçeneğin etkisi tam olarak 1 (ya da 0)", () => {
    const slots = FORMATION_SLOTS["4-4-2"];
    for (const band of BANDS) {
      for (const lane of LANES) {
        for (const o of SHOOTING) {
          for (const q of [0, 1, 2]) expect(style.shotWeight(o, band === 4, q, 0)).toBe(1);
          expect(style.earlyShotXg(o, false, 18, 1, 0)).toBe(1);
          expect(style.patientOdds(o, 1, 0)).toBe(1);
          expect(style.patientChance(o, 0)).toBe(0);
        }
        for (const o of CROSS_TYPES) {
          expect(style.crossWeight(o, band, 0)).toBe(1);
          expect(style.bylineDribble(o, band, lane !== 1, 0)).toBe(1);
          expect(style.crossTypeOdds(o, band, 3, -3, 1, 0)).toBe(1);
          expect(style.bylineCutback(o, band, 14, 0, 0)).toBe(0);
        }
        for (const o of FULL_BACK_RUNS) {
          expect(style.fullBackOdds(o, band, lane, 1, 0)).toBe(1);
          expect(style.fullBackCounter(o, 0)).toBe(1);
        }
        for (const o of DRIBBLING) {
          expect(style.dribbleWeight(o, 0)).toBe(1);
          expect(style.dribbleStyleOdds(o, 18, 4, lane !== 1, 0)).toBe(1);
          expect(style.dribbleLossCounter(o, 0)).toBe(1);
        }
        for (const o of PRESS_DIRECTIONS) {
          expect(style.forceLaneWeight(o, lane, 0)).toBe(1);
          expect(style.forceOdds(o, band, lane, 4, 0)).toBe(1);
        }
        for (const o of CROSS_DEFENSES) {
          expect(style.crossDefenseWeight(o, 0)).toBe(1);
          expect(style.crossDefenseOdds(o, 4, 0)).toBe(1);
          expect(style.crossDefenseOpenPlay(o, band, lane, true, 0)).toBe(1);
        }
        expect(style.targetLongWeight(true, band, 0)).toBe(1);
        expect(style.involvement({ freeRole: true }, band, 0)).toBe(1);
      }
    }
    for (const o of DEFENSIVE_WIDTHS) {
      expect(style.defensiveWidth(MODEL_INS, o, 0)).toBe(MODEL_INS.width);
      expect(style.narrowOdds(o, true, 0)).toBe(1);
      expect(style.narrowOdds(o, false, 0)).toBe(1);
    }
    for (const o of KEEPER_DISTRIBUTIONS) {
      expect(style.fastKeeperChance(o, 5, 5, 0)).toBe(0);
      expect(style.keeperPassOdds(o, 0)).toBe(1);
      expect(style.keeperHold(o, 0)).toBe(0);
    }
    expect(style.targetOdds(true, 4, 0)).toBe(1);
    expect(style.targetShare(0)).toBe(0);
    expect(style.targetPickWeight(0)).toBe(1);
    expect(style.wasteSeconds(0)).toBe(0);
    expect(style.wasteCard(0)).toBe(0);
    expect(style.wasteShot(0)).toBe(1);
    expect(style.wasteForward(0)).toBe(0);
    expect(style.doubleReceive(0)).toBe(1);
    expect(style.doubleSuccess(0)).toBe(1);
    expect(style.hardTackleOdds(4, 0)).toBe(1);
    expect(style.hardFoul(0)).toBe(1);
    expect(style.hardCard(0)).toBe(1);
    expect(style.hardInjury(0)).toBe(1);
    expect(style.pressOnOdds(4, 0)).toBe(1);
    expect(style.freeRolePassOdds(18, 0)).toBe(1);
    expect(style.passMorePassOdds(18, 0)).toBe(1);
    expect(style.passMoreCreate(18, 0)).toBe(0);
    expect(style.exposeOdds(0.8, 0)).toBe(1);
    const busy = { freeRole: true, positioning: "getForward", focus: "shootMore" } as const;
    expect(style.coverage(busy, 0)).toBe(1);
    const all: PlayStyleOptions = {
      ...DEFAULT_PLAY_STYLE_OPTIONS,
      keeperDistribution: "fast",
      crossDefense: "block",
    };
    for (const slot of slots) {
      expect(style.styleDrain(all, slot, { presser: true, pressed: true }, 0)).toBe(1);
      const base = ROLE_BIAS[slot.role];
      for (const runs of FULL_BACK_RUNS) {
        expect(style.styledBias(base, slot, runs, busy, 0)).toEqual(base);
      }
    }
  });

  it("şut tercihi: gördüğün yerde vur iyi şutçuya ve kalabalık savunmaya karşı kazandırır", () => {
    expect(style.shotWeight("early", false, 0, 1)).toBeGreaterThan(1);
    expect(style.shotWeight("patient", false, 0, 1)).toBeLessThan(1);
    // Ceza sahasında net pozisyonda ikisi de vurur.
    expect(style.shotWeight("early", true, 2, 1)).toBe(1);
    expect(style.shotWeight("patient", true, 2, 1)).toBe(1);
    expect(style.earlyShotXg("early", false, pivot + 4, 3, 1)).toBeGreaterThan(1);
    expect(style.earlyShotXg("early", false, pivot - 4, 3, 1)).toBeLessThan(1);
    expect(style.earlyShotXg("early", false, pivot, 1, 1)).toBeGreaterThan(1);
    expect(style.earlyShotXg("early", true, pivot - 4, 3, 1)).toBe(1);
    // Sabırlı: hücumcu (açık) rakipte pas kolaylaşır, defansif (kalabalık) rakipte zorlaşır.
    expect(style.patientOdds("patient", 5, 1)).toBeGreaterThan(1);
    expect(style.patientOdds("patient", 1, 1)).toBeLessThan(1);
    expect(style.patientChance("patient", 1)).toBeGreaterThan(0);
  });

  it("orta tipi ve bekler: güçlü oldukları durumda kazandırır", () => {
    // Erken orta hızlı forvetle, yerden orta havada zayıfken iyidir.
    expect(style.crossTypeOdds("early", 3, 4, 0, 0, 1)).toBeGreaterThan(
      style.crossTypeOdds("early", 3, 0, 0, 0, 1),
    );
    expect(style.crossTypeOdds("lowCross", 4, 0, -4, 0, 1)).toBeGreaterThan(1);
    expect(style.crossTypeOdds("lowCross", 4, 0, 4, 0, 1)).toBeLessThan(1);
    expect(style.crossTypeOdds("byline", 4, 0, 0, 0, 1)).toBeGreaterThan(1);
    // Derinde bekleyen savunmaya karşı çizgiden orta zorlaşır.
    expect(style.crossTypeOdds("byline", 4, 0, 0, 1, 1)).toBeLessThan(1);
    expect(style.crossWeight("early", 3, 1)).toBeGreaterThan(1);
    expect(style.crossWeight("byline", 3, 1)).toBeLessThan(1);
    expect(style.bylineDribble("byline", 3, true, 1)).toBeGreaterThan(1);
    // Çizgiye in: çizgiden (son bant) yapılan orta geri çevrim olabilir; hücum bandında olmaz.
    expect(style.bylineCutback("byline", 4, 10, 0, 1)).toBeGreaterThan(0);
    expect(style.bylineCutback("byline", 3, 10, 0, 1)).toBe(0);
    expect(style.bylineCutback("early", 4, 10, 0, 1)).toBe(0);
    // Adamını geçebilen (çalımı iyi) kanat daha çok geri çevirir.
    expect(style.bylineCutback("byline", 4, 15, 0, 1)).toBeGreaterThan(
      style.bylineCutback("byline", 4, 10, 0, 1),
    );
    expect(style.bylineCutback("byline", 4, 5, 0, 1)).toBeLessThan(
      style.bylineCutback("byline", 4, 10, 0, 1),
    );
    // Çizgiye inmek zaman alır: derinde bekleyen savunma geri çevrimi keser.
    expect(style.bylineCutback("byline", 4, 10, 1, 1)).toBeLessThan(
      style.bylineCutback("byline", 4, 10, 0, 1),
    );
    // Bindirme dar, içe kat etme geniş savunana karşı; ikisi de kontraya açık; yerinde kalan kapatır.
    expect(style.fullBackOdds("overlap", 3, 0, 1, 1)).toBeGreaterThan(1);
    expect(style.fullBackOdds("overlap", 3, 0, 5, 1)).toBeLessThan(1);
    expect(style.fullBackOdds("underlap", 4, 1, 5, 1)).toBeGreaterThan(1);
    expect(style.fullBackOdds("underlap", 4, 1, 1, 1)).toBeLessThan(1);
    expect(style.fullBackOdds("overlap", 2, 0, 1, 1)).toBe(1);
    expect(style.fullBackCounter("overlap", 1)).toBeGreaterThan(
      style.fullBackCounter("underlap", 1),
    );
    expect(style.fullBackCounter("underlap", 1)).toBeGreaterThan(1);
    expect(style.fullBackCounter("stay", 1)).toBeLessThan(1);
    const lb = FORMATION_SLOTS["4-4-2"].find((s) => s.position === "LB")!;
    const base = ROLE_BIAS[lb.role];
    const overlap = style.styledBias(base, lb, "overlap", undefined, 1);
    const stay = style.styledBias(base, lb, "stay", undefined, 1);
    expect(overlap.advance).toBeGreaterThan(base.advance);
    expect(overlap.cross).toBeGreaterThan(base.cross);
    expect(stay.advance).toBeLessThan(base.advance);
    // Bek olmayan yuvada bek bindirmesi etkisiz.
    const st = FORMATION_SLOTS["4-4-2"].find((s) => s.position === "ST")!;
    expect(style.styledBias(ROLE_BIAS[st.role], st, "overlap", undefined, 1)).toBe(
      ROLE_BIAS[st.role],
    );
  });

  it("hedef forvet, çalım, pres yönü, savunma genişliği, ortaya karşı, kaleci", () => {
    expect(style.targetLongWeight(true, 1, 1)).toBeGreaterThan(1);
    expect(style.targetOdds(true, 4, 1)).toBeGreaterThan(1);
    expect(style.targetOdds(true, -4, 1)).toBeLessThan(1);
    // Tahmin edilebilir: kafa gücü eşitken hafif kaybettirir.
    expect(style.targetOdds(true, 0, 1)).toBeLessThan(1);

    expect(style.dribbleWeight("free", 1)).toBeGreaterThan(1);
    expect(style.dribbleWeight("less", 1)).toBeLessThan(1);
    // Az çalımın karşılığı: top pasla taşınır (0.60.0; önce yalnızca zarardı).
    expect(style.dribbleStylePass("less", 1)).toBeGreaterThan(1);
    expect(style.dribbleStylePass("less", 0)).toBe(1);
    expect(style.dribbleStylePass("free", 1)).toBe(1);
    // Sabırlı oyunda savunma yerleşir: ceza sahasına pas nötr rakibe karşı da biraz zorlaşır.
    expect(style.patientOdds("patient", 3, 1)).toBeLessThan(1);
    expect(style.patientOdds("patient", 5, 1)).toBeGreaterThan(1);
    expect(style.dribbleStyleOdds("free", pivot + 4, 2, true, 1)).toBeGreaterThan(1);
    expect(style.dribbleStyleOdds("free", pivot - 4, 0, false, 1)).toBeLessThan(1);
    expect(style.dribbleLossCounter("free", 1)).toBeGreaterThan(1);

    expect(style.forceLaneWeight("inside", 1, 1)).toBeGreaterThan(1);
    expect(style.forceLaneWeight("inside", 0, 1)).toBe(1);
    expect(style.forceLaneWeight("outside", 2, 1)).toBeGreaterThan(1);
    // Fark takımın kendi çıkış tekniğine göredir: zayıf koridoruna zorlanan rakip top kaybeder.
    expect(style.forceOdds("inside", 2, 1, -2, 1)).toBeLessThan(1);
    expect(style.forceOdds("inside", 2, 1, -2, 1)).toBeLessThan(
      style.forceOdds("inside", 2, 1, 2, 1),
    );
    // İçe zorlamada merkez kalabalıktır (tuzak); kanada zorlamada kanat rakibe bırakılır (alan).
    expect(style.forceOdds("inside", 2, 1, 0, 1)).toBeLessThan(1);
    expect(style.forceOdds("outside", 2, 0, 0, 1)).toBeGreaterThan(1);
    expect(style.forceOdds("outside", 2, 0, -2, 1)).toBeLessThan(
      style.forceOdds("outside", 2, 0, 0, 1),
    );
    expect(style.forceOdds("inside", 4, 1, -2, 1)).toBe(1);
    expect(style.forceOdds("outside", 2, 1, -2, 1)).toBe(1);
    // Koridor farkı: iki takımın bant 1–3'teki ortalamasına göre.
    const tech = Array.from({ length: 15 }, (_, z) => (z % 3 === 1 ? 9 : 12));
    const even = Array.from({ length: 15 }, () => 11);
    expect(style.buildTechniqueEdge(tech, tech, 2, 1)).toBeCloseTo(-2);
    expect(style.buildTechniqueEdge(tech, tech, 2, 0)).toBeCloseTo(1);
    expect(style.buildTechniqueEdge(even, even, 2, 1)).toBeCloseTo(0);
    expect(style.buildTechniqueEdge(tech, even, 2, 1)).toBeCloseTo(-2);

    expect(style.defensiveWidth(MODEL_INS, "narrow", 1)).toBeLessThan(MODEL_INS.width);
    expect(style.defensiveWidth(MODEL_INS, "wide", 1)).toBeGreaterThan(MODEL_INS.width);
    // Dar savunma merkezi ayrıca kapatır, kanadı açar; geniş savunmanın böyle bir etkisi yok.
    expect(style.narrowOdds("narrow", false, 1)).toBeLessThan(1);
    expect(style.narrowOdds("narrow", true, 1)).toBeGreaterThan(1);
    expect(style.narrowOdds("wide", false, 1)).toBe(1);
    expect(style.narrowOdds("wide", true, 1)).toBe(1);

    expect(style.crossDefenseOdds("block", 0, 1)).toBeLessThan(1);
    expect(style.crossDefenseWeight("invite", 1)).toBeGreaterThan(1);
    // İçeri davet eden takımın kafa gücü üstünse (rakip lehine fark negatif) orta daha az başarılı.
    expect(style.crossDefenseOdds("invite", -4, 1)).toBeLessThan(1);
    expect(style.crossDefenseOpenPlay("block", 3, 0, true, 1)).toBeGreaterThan(1);
    expect(style.crossDefenseOpenPlay("invite", 3, 1, false, 1)).toBeLessThan(1);

    expect(style.fastKeeperChance("fast", 5, 5, 1)).toBeGreaterThan(
      style.fastKeeperChance("fast", 3, 3, 1),
    );
    expect(style.fastKeeperChance("fast", 3, 3, 1)).toBeGreaterThan(
      style.fastKeeperChance("fast", 1, 1, 1),
    );
    expect(style.keeperPassOdds("fast", 1)).toBeLessThan(1);
    expect(style.keeperPassOdds("slow", 1)).toBeGreaterThan(1);
    expect(style.keeperHold("slow", 1)).toBeGreaterThan(0);
  });

  it("zaman geçirme yalnızca öndeyken; rakip talimatları ve görevler", () => {
    const on = { ...DEFAULT_PLAY_STYLE_OPTIONS, timeWasting: true };
    expect(style.wasting(on, 1)).toBe(true);
    expect(style.wasting(on, 0)).toBe(false);
    expect(style.wasting(on, -1)).toBe(false);
    expect(style.wasteSeconds(1)).toBeGreaterThan(0);
    expect(style.wasteShot(1)).toBeLessThan(1);

    expect(style.hardTackleOdds(pivot, 1)).toBeLessThan(1);
    expect(style.hardTackleOdds(pivot - 4, 1)).toBeLessThan(style.hardTackleOdds(pivot + 4, 1));
    expect(style.hardFoul(1)).toBeGreaterThan(1);
    expect(style.hardCard(1)).toBeGreaterThan(1);
    expect(style.hardInjury(1)).toBeGreaterThan(1);
    expect(style.pressOnOdds(pivot, 1)).toBeLessThan(1);
    expect(style.pressOnOdds(pivot - 4, 1)).toBeLessThan(style.pressOnOdds(pivot + 4, 1));

    expect(style.doubleReceive(1)).toBeLessThan(1);
    expect(style.doubleSuccess(1)).toBeLessThan(1);

    const slots = FORMATION_SLOTS["4-4-2"];
    const lb = slots.find((s) => s.position === "LB")!;
    const st = slots.find((s) => s.position === "ST")!;
    const block = { ...DEFAULT_PLAY_STYLE_OPTIONS, crossDefense: "block" as const };
    const idle = { presser: false, pressed: false };
    expect(style.styleDrain(block, lb, idle, 1)).toBeGreaterThan(1);
    expect(style.styleDrain(block, st, idle, 1)).toBe(1);
    expect(style.styleDrain(style.NO_PLAY_STYLE, st, { presser: true, pressed: false }, 1)).toBe(
      1 + MODEL.playStyle.pressDrain,
    );
    expect(
      style.styleDrain(style.NO_PLAY_STYLE, st, { presser: false, pressed: true }, 1),
    ).toBeGreaterThan(1);
  });

  it("oyuncu talimatları: ileri çıkan ve serbest dolaşan savunmada bölgesinden çekilir", () => {
    const cm = FORMATION_SLOTS["4-4-2"].find((s) => s.position === "CM")!;
    const base = ROLE_BIAS[cm.role];
    const forward = style.styledBias(base, cm, "balanced", { positioning: "getForward" }, 1);
    const hold = style.styledBias(base, cm, "balanced", { positioning: "holdPosition" }, 1);
    expect(forward.advance).toBeGreaterThan(base.advance);
    expect(forward.shot).toBeGreaterThan(base.shot);
    expect(forward.cross).toBeGreaterThan(base.cross);
    expect(hold.advance).toBeLessThan(base.advance);
    expect(hold.forward).toBeLessThan(base.forward);
    expect(style.styledBias(base, cm, "balanced", { focus: "shootMore" }, 1).shot).toBeGreaterThan(
      base.shot,
    );
    expect(style.styledBias(base, cm, "balanced", { focus: "passMore" }, 1).shot).toBeLessThan(
      base.shot,
    );
    // Daha çok pas: güçlü yanı pas (vizyon) olan oyuncunun pası isabetlenir, zayıf olanınki düşer.
    expect(style.passMorePassOdds(16, 1)).toBeGreaterThan(1);
    expect(style.passMorePassOdds(6, 1)).toBeLessThan(1);
    expect(style.passMoreCreate(16, 1)).toBeGreaterThan(0);
    expect(style.passMoreCreate(MODEL.pivot.outfield, 1)).toBe(0);
    expect(style.passMoreCreate(6, 1)).toBe(0);
    expect(style.coverage({ positioning: "getForward" }, 1)).toBeLessThan(1);
    expect(style.coverage({ positioning: "holdPosition" }, 1)).toBeGreaterThan(1);
    expect(style.coverage({ freeRole: true }, 1)).toBeLessThan(1);
    expect(style.involvement({ freeRole: true }, 3, 1)).toBeGreaterThan(1);
    expect(style.involvement({ freeRole: true }, 1, 1)).toBe(1);
    // İleri çıkan son üçte birde topla daha çok buluşur; gerisinde ve güç 0 iken değişmez.
    expect(style.involvement({ positioning: "getForward" }, 3, 1)).toBeGreaterThan(1);
    expect(style.involvement({ positioning: "getForward" }, 2, 1)).toBe(1);
    expect(style.involvement({ positioning: "getForward" }, 4, 0)).toBe(1);
    expect(style.involvement({ positioning: "holdPosition" }, 4, 1)).toBe(1);
    expect(style.exposeOdds(0.5, 1)).toBeGreaterThan(1);
    // Yerinde kalanın koruması: negatif boşluk rakibin başarısını düşürür.
    expect(style.exposeOdds(-0.2, 1)).toBeLessThan(1);
  });
});

/** Varsayılan takım talimatları (genişlik karşılaştırmaları için). */
const MODEL_INS = A.tactic.instructions;

describe("takım kurulumu: hedef forvet, oyuncu talimatları, çift markaj", () => {
  it("oyuncu talimatı yalnızca ilk 11'deki saha oyuncusuna; oyuna giren talimatsız oynar", () => {
    const [st] = idsAt(A, "ST") as [string];
    const keeper = A.tactic.lineup.find((s) => s.slot === 0)!.playerId;
    const team = withTactic(A, {
      playerInstructions: [
        { playerId: st, positioning: "getForward", focus: "shootMore" },
        { playerId: keeper, freeRole: true },
        { playerId: "boyle-biri-yok", freeRole: true },
      ],
    });
    const state = buildTeam(team, "home");
    const slot = slotOf(A, st);
    expect(personalAt(state, slot)).toEqual({ positioning: "getForward", focus: "shootMore" });
    expect(personalAt(state, 0)).toBeUndefined();
    const others = state.players.filter((_, i) => i !== slot && personalAt(state, i));
    expect(others).toHaveLength(0);
    expect(state.bias[slot]!.shot).toBeGreaterThan(state.shapeBias[slot]!.shot);

    substitute(state, slot, 0);
    expect(personalAt(state, slot)).toBeUndefined();
    expect(state.bias[slot]).toEqual(state.shapeBias[slot]);
  });

  it("senaryoda oyun tarzı değişir: bek bindirmesi rolü günceller, oyuncu talimatı kalır", () => {
    const [st] = idsAt(A, "ST") as [string];
    const state = buildTeam(
      withTactic(A, { playerInstructions: [{ playerId: st, focus: "shootMore" }] }),
      "home",
    );
    const lb = slotOf(A, idsAt(A, "LB")[0]!);
    const before = state.bias[lb]!;
    setInstructions(state, { ...state.ins, fullBackRuns: "overlap", shooting: "early" });
    expect(state.ps.fullBackRuns).toBe("overlap");
    expect(state.ps.shooting).toBe("early");
    expect(state.bias[lb]!.advance).toBeGreaterThan(before.advance);
    expect(personalAt(state, slotOf(A, st))).toEqual({ focus: "shootMore" });
    setInstructions(state, A.tactic.instructions);
    expect(state.ps).toEqual(style.NO_PLAY_STYLE);
    expect(state.bias[lb]).toEqual(before);
  });

  it("hedef forvet: seçilen oyuncu sahadaysa o; değilse forvetlerden kafası en iyi olan", () => {
    const [cm] = idsAt(A, "CM") as [string];
    expect(targetSlot(buildTeam(withTactic(A, { targetForwardId: cm }), "home"))).toBe(
      slotOf(A, cm),
    );
    const auto = buildTeam(A, "home");
    const forwards = idsAt(A, "ST").map((id) => slotOf(A, id));
    const best = [...forwards].sort(
      (a, b) => aerialSkill(auto.attrs[b]!) - aerialSkill(auto.attrs[a]!) || a - b,
    )[0];
    expect(targetSlot(auto)).toBe(best);
    // Seçilen oyuncu oyundan çıkınca motor seçer.
    const chosen = buildTeam(withTactic(A, { targetForwardId: cm }), "home");
    substitute(chosen, slotOf(A, cm), 0);
    expect(forwards).toContain(targetSlot(chosen));
  });

  it("hedef forveti rakibin havada en güçlü stoperi karşılar; stoper kalmazsa yok", () => {
    const state = buildTeam(B, "away");
    const backs = idsAt(B, "CB").map((id) => slotOf(B, id));
    const best = Math.max(...backs.map((i) => aerialSkill(state.attrs[i]!)));
    expect(targetMarkerAerial(state)).toBe(best);
    for (const i of backs) sendOff(state, i, 600);
    expect(targetMarkerAerial(state)).toBeNull();
  });

  it("çift markaj iki en yakın oyuncuyla (yakın markajı yapan hariç); rakip talimatları işaretlenir", () => {
    const star = mostAdvanced(B);
    const [other, third] = idsAt(B, "CM") as [string, string];
    const team = withTactic(A, {
      tightMarking: other,
      doubleMarking: star,
      opponentInstructions: [
        { playerId: third, action: "press" },
        { playerId: star, action: "hardTackle" },
      ],
    });
    const home = buildTeam(team, "home");
    const away = buildTeam(B, "away");
    resolveMarking(home, away);
    expect(away.doubleMarkedSlot).toBe(slotOf(B, star));
    expect(home.doubleMarkers).toHaveLength(2);
    expect(new Set(home.doubleMarkers).size).toBe(2);
    expect(home.doubleMarkers).not.toContain(0);
    expect(home.doubleMarkers).not.toContain(home.markerSlot);
    expect(away.markedSlot).toBe(slotOf(B, other));
    expect(away.pressedOn[slotOf(B, third)]).toBe(true);
    expect(away.hardOn[slotOf(B, star)]).toBe(true);
    expect(away.hardOn.filter(Boolean)).toHaveLength(1);
    expect(home.pressers).toHaveLength(1);
    // Pres yapan ve pres yenen daha çok yorulur.
    const plain = buildTeam(A, "home");
    const plainAway = buildTeam(B, "away");
    resolveMarking(plain, plainAway);
    const presser = home.pressers[0]!;
    expect(home.drain[presser]).toBeGreaterThan(plain.drain[presser]!);
    expect(away.drain[slotOf(B, third)]).toBeGreaterThan(plainAway.drain[slotOf(B, third)]!);

    // Oynamayan (yedekteki) oyuncu seçilirse etkisiz.
    const benched = B.tactic.bench[0]!;
    const idle = buildTeam(
      withTactic(A, {
        doubleMarking: benched,
        opponentInstructions: [{ playerId: benched, action: "press" }],
      }),
      "home",
    );
    const idleAway = buildTeam(B, "away");
    resolveMarking(idle, idleAway);
    expect(idleAway.doubleMarkedSlot).toBe(-1);
    expect(idle.doubleMarkers).toEqual([]);
    expect(idle.pressers).toEqual([]);
  });
});

describe("oyun tarzı: maçta", () => {
  it("varsayılanı açıkça vermek ve geçersiz kimlikler maçı birebir aynı bırakır", () => {
    const benched = B.tactic.bench[0]!;
    const explicit = withTactic(withIns(A, DEFAULT_PLAY_STYLE_OPTIONS), {
      // Hedef forvet kapalıyken seçilen oyuncu etkisiz.
      targetForwardId: idsAt(A, "ST")[0]!,
      doubleMarking: benched,
      playerInstructions: [{ playerId: "boyle-biri-yok", freeRole: true }],
      opponentInstructions: [
        { playerId: benched, action: "press" },
        { playerId: "boyle-biri-yok", action: "hardTackle" },
      ],
    });
    for (let i = 0; i < 3; i++) {
      const seed = `p3:varsayilan:${i}`;
      expect(outcome(simulateMatch(explicit, B, seed, OFF))).toEqual(
        outcome(simulateMatch(A, B, seed, OFF)),
      );
    }
  });

  it("bek bindirmesi beksiz dizilişte etkisizdir; iki bek de atılınca etkisi biter", () => {
    // 3-5-2'de bek (LB/RB yuvası) yok: seçenek ne fayda ne bedel getirir, maç birebir aynı.
    const reshape = (team: EngineTeam, formation: "3-5-2" | "5-3-2"): EngineTeam => ({
      ...team,
      tactic: autoPickTactic(
        team.players.map((p) => ({
          id: p.id,
          position: p.position,
          currentAbility: computeCurrentAbility(p.attributes, p.position),
          attributes: p.attributes,
        })),
        formation,
      ),
    });
    const three = reshape(A, "3-5-2");
    for (const runs of ["overlap", "underlap", "stay"] as const) {
      for (let i = 0; i < 3; i++) {
        const seed = `p3:beksiz:${i}`;
        expect(
          outcome(simulateMatch(withIns(three, { fullBackRuns: runs }), B, seed, OFF)),
        ).toEqual(outcome(simulateMatch(three, B, seed, OFF)));
      }
    }
    // Bekli dizilişte aynı seçenek maçı değiştirir.
    const five = reshape(A, "5-3-2");
    const changed = [0, 1, 2].some((i) => {
      const seed = `p3:bekli:${i}`;
      const a = outcome(simulateMatch(withIns(five, { fullBackRuns: "overlap" }), B, seed, OFF));
      return JSON.stringify(a) !== JSON.stringify(outcome(simulateMatch(five, B, seed, OFF)));
    });
    expect(changed).toBe(true);

    // Takım düzeyindeki etki sahadaki beke bağlıdır.
    const state = buildTeam(withIns(A, { fullBackRuns: "overlap" }), "home");
    expect(teamFullBackRuns(state)).toBe("overlap");
    const [lb] = idsAt(A, "LB") as [string];
    const [rb] = idsAt(A, "RB") as [string];
    sendOff(state, slotOf(A, lb), 600);
    expect(teamFullBackRuns(state)).toBe("overlap");
    sendOff(state, slotOf(A, rb), 900);
    expect(teamFullBackRuns(state)).toBe("balanced");
    expect(teamFullBackRuns(buildTeam(withIns(three, { fullBackRuns: "stay" }), "home"))).toBe(
      "balanced",
    );
  });

  it("kırmızı kartta markaj boşluğu kalan on kişiye göre yeniden hesaplanır", () => {
    const star = mostAdvanced(B);
    const home = buildTeam(withTactic(A, { tightMarking: star }), "home");
    const away = buildTeam(B, "away");
    resolveMarking(home, away);
    const marker = home.markerSlot;
    expect(marker).toBeGreaterThan(0);
    const before = [...home.gaps];
    expect(Math.max(...before)).toBeGreaterThan(0);
    // Markajcı olmayan bir savunmacı atılır: markajcının bölgedeki payı (boşluk) büyür.
    const other = home.slots.findIndex((s, i) => i !== marker && s.position === "CB");
    sendOff(home, other, 600);
    resolveMarking(home, away);
    expect(home.markerSlot).toBe(marker);
    expect(home.gaps.some((g, k) => g > before[k]!)).toBe(true);
    expect(home.gaps.every((g, k) => g >= before[k]! - 1e-12)).toBe(true);
    for (const weights of [...home.attackWeights, ...home.defendWeights]) {
      expect(weights[other]).toBe(0);
    }
  });

  it("taktik gücü 0 iken güce bağlı paket 3 talimatları maçı değiştirmez", () => {
    const zero = { ...OFF, tacticStrength: 0 };
    const star = mostAdvanced(B);
    const [cm] = idsAt(A, "CM") as [string];
    const tuned = withTactic(
      withIns(A, {
        shooting: "early",
        crossType: "early",
        fullBackRuns: "overlap",
        dribbling: "free",
        pressDirection: "inside",
        defensiveWidth: "narrow",
        crossDefense: "invite",
        keeperDistribution: "fast",
        timeWasting: true,
      }),
      {
        doubleMarking: star,
        playerInstructions: [{ playerId: cm, positioning: "getForward", freeRole: true }],
        opponentInstructions: [
          { playerId: star, action: "hardTackle" },
          { playerId: idsAt(B, "CM")[0]!, action: "press" },
        ],
      },
    );
    for (let i = 0; i < 3; i++) {
      const seed = `p3:sifir:${i}`;
      expect(outcome(simulateMatch(tuned, B, seed, zero))).toEqual(
        outcome(simulateMatch(A, B, seed, zero)),
      );
    }
  });

  it("gördüğün yerde vur daha çok ama daha düşük xG'li şut; sabırlı daha az ama daha net", () => {
    // 400 maçta oranlar 1,07 ve 0,91; 60 ve 150 maçlık örneklem %5 eşiğini gürültüyle
    // kaçırabiliyordu (motor 0.39.0'da 150 maçta 1,04).
    const n = 300;
    const shots = (rs: MatchResult[]) =>
      rs.flatMap((r) => r.events.filter((e) => e.type === "shot" && e.side === "home"));
    const base = shots(play(A, B, "sut", n));
    const early = shots(play(withIns(A, { shooting: "early" }), B, "sut", n));
    const patient = shots(play(withIns(A, { shooting: "patient" }), B, "sut", n));
    expect(early.length).toBeGreaterThan(base.length * 1.05);
    expect(patient.length).toBeLessThan(base.length * 0.95);
    const xg = (es: Ev[]) => mean(es.map((e) => e.xg ?? 0));
    expect(xg(early)).toBeLessThan(xg(base));
    expect(xg(patient)).toBeGreaterThan(xg(base));
  });

  it("hedef forvet uzun topları ve ortaları üstüne çeker", () => {
    const n = 30;
    const target = idsAt(A, "ST")[1]!;
    const toTarget = (rs: MatchResult[]) =>
      count(
        rs,
        (e) =>
          e.side === "home" &&
          (e.type === "longBall" || e.type === "cross") &&
          e.targetPlayerId === target,
      );
    const longBalls = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "home" && e.type === "longBall");
    const base = play(A, B, "hedef", n);
    const on = play(
      withTactic(withIns(A, { targetForward: true }), { targetForwardId: target }),
      B,
      "hedef",
      n,
    );
    expect(longBalls(on)).toBeGreaterThan(longBalls(base));
    expect(toTarget(on)).toBeGreaterThan(toTarget(base) * 1.5);
  });

  it("çift markajda iki oyuncu işi paylaşır: her biri bölgesini yakın markajcıdan az bırakır, ikisi birlikte çok", () => {
    expect(style.doubleVacate(0)).toBe(1);
    expect(style.doubleVacate(1)).toBeGreaterThan(1 - MODEL.options.tightVacate);
    // İki markajcının toplam bıraktığı, tek yakın markajcınınkinden büyük: bedel budur.
    expect(2 * MODEL.playStyle.doubleVacate).toBeGreaterThan(MODEL.options.tightVacate);

    const star = mostAdvanced(B);
    const sum = (rows: number[][], slot: number) => rows.reduce((t, w) => t + w[slot]!, 0);
    const build = (patch: Partial<Tactic>) => {
      const home = buildTeam(withTactic(A, patch), "home");
      resolveMarking(home, buildTeam(B, "away"));
      return home;
    };
    const plain = build({});
    const tight = build({ tightMarking: star });
    const double = build({ doubleMarking: star });
    const marker = tight.markerSlot;
    expect(sum(tight.defendWeights, marker) / sum(plain.defendWeights, marker)).toBeCloseTo(
      1 - MODEL.options.tightVacate,
      6,
    );
    for (const m of double.doubleMarkers) {
      expect(sum(double.defendWeights, m) / sum(plain.defendWeights, m)).toBeCloseTo(
        1 - MODEL.playStyle.doubleVacate,
        6,
      );
      expect(sum(double.attackWeights, m)).toBeLessThan(sum(plain.attackWeights, m));
    }
    // Bırakılan boşluk (rakibin o bölgedeki başarısını artırır): çift markajda toplamı daha büyük.
    const gaps = (t: typeof plain) => t.gaps.reduce((a, b) => a + b, 0);
    expect(gaps(plain)).toBe(0);
    expect(gaps(double)).toBeGreaterThan(gaps(tight));
    expect(gaps(double)).toBeLessThan(2.2 * gaps(tight));
  });

  it("çift markaj: hedef yakın markajdan da az topla buluşur", () => {
    const n = 40;
    const star = mostAdvanced(B);
    const received = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "away" && e.type === "pass" && e.targetPlayerId === star);
    const free = received(play(A, B, "cift", n));
    const tight = received(play(withTactic(A, { tightMarking: star }), B, "cift", n));
    const double = received(play(withTactic(A, { doubleMarking: star }), B, "cift", n));
    expect(tight).toBeLessThan(free);
    expect(double).toBeLessThan(tight);
  });

  it("serbest çalım daha çok, az çalım daha az çalım denemesi", () => {
    const n = 30;
    const dribbles = (rs: MatchResult[]) =>
      count(rs, (e) => e.side === "home" && e.type === "dribble");
    const base = dribbles(play(A, B, "calim", n));
    expect(dribbles(play(withIns(A, { dribbling: "free" }), B, "calim", n))).toBeGreaterThan(
      base * 1.1,
    );
    expect(dribbles(play(withIns(A, { dribbling: "less" }), B, "calim", n))).toBeLessThan(
      base * 0.9,
    );
  });

  it("zaman geçirme: takım öne geçene kadar maç birebir aynı; sonra süre ve kart", () => {
    const n = 40;
    const wasting = withIns(A, { timeWasting: true });
    let led = 0;
    let changed = 0;
    for (let i = 0; i < n; i++) {
      const seed = `p3:zaman:${i}`;
      const base = simulateMatch(A, B, seed, OFF);
      const r = simulateMatch(wasting, B, seed, OFF);
      // Ev sahibinin ilk kez öne geçtiği gol.
      const score = { home: 0, away: 0 };
      let lead = base.events.length;
      for (const [j, e] of base.events.entries()) {
        if (e.type === "goal" && e.side) score[e.side]++;
        if (score.home > score.away) {
          lead = j;
          break;
        }
      }
      const prefix = (x: MatchResult) =>
        x.events.slice(0, lead + 1).map((e) => [e.type, e.t, e.side, e.playerId]);
      expect(prefix(r)).toEqual(prefix(base));
      if (lead < base.events.length) {
        // Maçın sonunda öne geçen takımın ölü topu olmayabilir (ör. 90. dakika golü): etkisi
        // yalnızca 80. dakikadan önce öne geçilen maçlarda beklenir.
        if (base.events[lead]!.minute < 80) {
          led++;
          if (JSON.stringify(outcome(r)) !== JSON.stringify(outcome(base))) changed++;
        }
      } else {
        expect(outcome(r)).toEqual(outcome(base));
      }
    }
    expect(led).toBeGreaterThan(5);
    // Öne geçip ilk ölü toptan önce gol yiyen takımın maçı değişmeyebilir (en çok iki maç; 0.48.0'da
    // 26 maçın 2'si).
    expect(changed).toBeGreaterThanOrEqual(led - 2);
  });

  it("rakibe sert gir: hedefe daha çok faul; pres yap: hedef daha çok yorulur", () => {
    // 400 maçta faul oranı 1,29; 40 maçta hedefe ~45 faul var, %20 eşiği gürültüye takılabiliyordu.
    const n = 100;
    const star = mostAdvanced(B);
    const fouled = (rs: MatchResult[]) =>
      count(rs, (e) => e.type === "foul" && e.side === "home" && e.targetPlayerId === star);
    const base = play(A, B, "sert", n);
    const hard = play(
      withTactic(A, { opponentInstructions: [{ playerId: star, action: "hardTackle" }] }),
      B,
      "sert",
      n,
    );
    expect(fouled(hard)).toBeGreaterThan(fouled(base) * 1.2);

    const tired = (rs: MatchResult[]) => mean(rs.map((r) => r.finalCondition.away[star] ?? 100));
    const pressed = play(
      withTactic(A, { opponentInstructions: [{ playerId: star, action: "press" }] }),
      B,
      "sert",
      n,
    );
    expect(tired(pressed)).toBeLessThan(tired(base));
  });
});
