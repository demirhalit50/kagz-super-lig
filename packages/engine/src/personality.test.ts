import type { Personality } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { effectiveForm, matchAttributes } from "./condition";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { buildTeam, setMatchLevel } from "./team";
import { makeBalancedTeams, relabel } from "./test-helpers";
import {
  DEFAULT_ENGINE_CONFIG,
  type EngineConfig,
  type EngineTeam,
  type MatchResult,
} from "./types";

/**
 * Kişilik maçta (GAME_DESIGN › Kişilik maçta): küçük ve yalnızca o maç için geçerli etkiler.
 * Hırslı büyük maçta +0,25; profesyonelin formu "çok kötü" çıkmaz; medya düşkününde basın
 * toplantısı morali iki katı; tembelin çalışkanlığı 3 puan düşük sayılır ve 75. dakikadan sonra
 * %15 daha hızlı yorulur; standart etkilenmez. Etkiler kimliğe değil yalnızca kişiliğe bağlıdır.
 */
const OFF = { recordFrames: false } as const;
const ON = { recordFrames: false, substitutions: true } as const;
const teams = makeBalancedTeams("personality", 12);

/** Bütün oyuncuları aynı kişilikte (ya da kişiliksiz) takım. */
const all = (
  team: EngineTeam,
  personality: Personality | undefined,
  form?: number,
): EngineTeam => ({
  ...team,
  players: team.players.map(({ personality: _old, ...p }) => ({
    ...p,
    ...(personality ? { personality } : {}),
    ...(form !== undefined ? { form } : {}),
  })),
});
// Üretilen kadrolar kişilikli gelir; burada iki takım da kişiliksiz başlar, etki tek tek eklenir.
const A = all(teams[0]!, undefined);
const B = all(teams[1]!, undefined);
const outcome = (r: MatchResult) => ({
  score: r.score,
  stats: r.stats,
  events: r.events.length,
  condition: r.condition,
});
const big = (bonus: number): Partial<EngineConfig> => ({
  ...ON,
  personality: { ...DEFAULT_ENGINE_CONFIG.personality, ambitiousBonus: bonus },
});

describe("kişilik maçta", () => {
  it("kişiliği yazılmamış oyuncu standarttır; standart hiçbir durumda etkilenmez", () => {
    for (let i = 0; i < 8; i++) {
      const seed = `kisilik:standart:${i}`;
      const moody = { ...all(A, undefined, -2), moraleBonus: 0.25 };
      const standard = { ...all(A, "standard", -2), moraleBonus: 0.25 };
      expect(outcome(simulateMatch(standard, B, seed, big(0.25)))).toEqual(
        outcome(simulateMatch(moody, B, seed, big(0.25))),
      );
    }
  });

  it("profesyonel: form çok kötü çıkarsa kötü sayılır; diğer seviyeler ve kişilikler aynı", () => {
    expect(MODEL.personality.professionalMinForm).toBe(-1);
    expect(effectiveForm(-2, "professional")).toBe(-1);
    for (const form of [-1, 0, 1, 2]) expect(effectiveForm(form, "professional")).toBe(form);
    for (const p of ["standard", "ambitious", "mediaDarling", "lazy", undefined] as const) {
      expect(effectiveForm(-2, p)).toBe(-2);
    }
    // Maçta: formu çok kötü profesyoneller, formu kötü standart oyuncularla birebir aynı oynar.
    for (let i = 0; i < 8; i++) {
      const seed = `kisilik:profesyonel:${i}`;
      const pro = simulateMatch(all(A, "professional", -2), B, seed, ON);
      expect(outcome(pro)).toEqual(outcome(simulateMatch(all(A, "standard", -1), B, seed, ON)));
      // Yedek de aynı kuralla girer (değişiklikler açık); iyi form olduğu gibi kalır.
      expect(outcome(simulateMatch(all(A, "professional", 2), B, seed, ON))).toEqual(
        outcome(simulateMatch(all(A, "standard", 2), B, seed, ON)),
      );
    }
    const worse = simulateMatch(all(A, "standard", -2), B, "kisilik:profesyonel:fark", ON);
    const pro = simulateMatch(all(A, "professional", -2), B, "kisilik:profesyonel:fark", ON);
    expect(outcome(pro)).not.toEqual(outcome(worse));
  });

  it("medya düşkünü: basın toplantısı morali iki katı (±0,5); kupa ateşi katlanmaz", () => {
    expect(MODEL.personality.mediaMorale).toBe(2);
    for (let i = 0; i < 8; i++) {
      const seed = `kisilik:medya:${i}`;
      for (const morale of [0.25, -0.25]) {
        const media = simulateMatch(
          { ...all(A, "mediaDarling"), moraleBonus: morale },
          B,
          seed,
          ON,
        );
        const doubled = simulateMatch({ ...A, moraleBonus: 2 * morale }, B, seed, ON);
        expect(outcome(media)).toEqual(outcome(doubled));
      }
      // Moral normalse (alan yok) medya düşkünü standartla aynı; kupa ateşi iki katına çıkmaz.
      expect(outcome(simulateMatch(all(A, "mediaDarling"), B, seed, ON))).toEqual(
        outcome(simulateMatch(A, B, seed, ON)),
      );
      expect(
        outcome(simulateMatch({ ...all(A, "mediaDarling"), underdogBonus: 0.5 }, B, seed, ON)),
      ).toEqual(outcome(simulateMatch({ ...A, underdogBonus: 0.5 }, B, seed, ON)));
    }
  });

  it("hırslı: yalnızca büyük maçta (ayar > 0) bütün özelliklerde artı; normal maçta etkisiz", () => {
    expect(DEFAULT_ENGINE_CONFIG.personality.ambitiousBonus).toBe(0);
    for (let i = 0; i < 8; i++) {
      const seed = `kisilik:hirsli:${i}`;
      // Normal maç: hırslı standartla aynı.
      expect(outcome(simulateMatch(all(A, "ambitious"), B, seed, ON))).toEqual(
        outcome(simulateMatch(A, B, seed, ON)),
      );
      // Büyük maç: +0,25, kupa ateşinin +0,25'iyle aynı toplam (bütün özelliklere eklenir).
      expect(outcome(simulateMatch(all(A, "ambitious"), B, seed, big(0.25)))).toEqual(
        outcome(simulateMatch({ ...A, underdogBonus: 0.25 }, B, seed, ON)),
      );
      // Büyük maç standart oyuncuyu etkilemez.
      expect(outcome(simulateMatch(A, B, seed, big(0.25)))).toEqual(
        outcome(simulateMatch(A, B, seed, ON)),
      );
    }
  });

  it("tembel: çalışkanlığı maçta 3 puan düşük sayılır; görünen özellikleri değişmez", () => {
    expect(MODEL.personality.lazyWorkRate).toBe(3);
    const player = A.players[3]!;
    const lazy = { ...player, personality: "lazy" as const };
    const seen = matchAttributes(lazy);
    expect(seen.mental.workRate).toBe(Math.max(1, player.attributes.mental.workRate - 3));
    expect({ ...seen.mental, workRate: 0 }).toEqual({ ...player.attributes.mental, workRate: 0 });
    expect(seen.technical).toEqual(player.attributes.technical);
    expect(seen.physical).toEqual(player.attributes.physical);
    // Girdi (görünen özellikler) değişmez; alt sınır 1.
    expect(lazy.attributes).toEqual(player.attributes);
    const low = {
      ...lazy,
      attributes: { ...lazy.attributes, mental: { ...lazy.attributes.mental, workRate: 2 } },
    };
    expect(matchAttributes(low).mental.workRate).toBe(1);
    // Başka kişilikte ve kişiliksiz oyuncuda özellikler aynen kalır.
    for (const personality of ["standard", "ambitious", "professional", "mediaDarling"] as const) {
      expect(matchAttributes({ ...player, personality })).toBe(player.attributes);
    }
    expect(matchAttributes(player)).toBe(player.attributes);
    // Maçta: sahadaki tembel oyuncuların etkin çalışkanlığı düşer, takım ortalaması da.
    const standard = buildTeam(A, "home");
    const lazyTeam = buildTeam(all(A, "lazy"), "home");
    setMatchLevel(standard, buildTeam(B, "away"));
    setMatchLevel(lazyTeam, buildTeam(B, "away"));
    expect(lazyTeam.workRate).toBeCloseTo(standard.workRate - 3, 6);
    expect(lazyTeam.attrs[5]!.mental.workRate).toBeCloseTo(
      standard.attrs[5]!.mental.workRate - 3,
      6,
    );
    expect(lazyTeam.attrs[5]!.mental.positioning).toBe(standard.attrs[5]!.mental.positioning);
  });

  it("tembel: 75. dakikaya kadar aynı, sonra kondisyonu %15 daha hızlı düşer", () => {
    expect(MODEL.personality.lazyFromMinute).toBe(75);
    expect(DEFAULT_ENGINE_CONFIG.personality.lazyLateDrain).toBe(0.15);
    const noLate: Partial<EngineConfig> = {
      ...OFF,
      personality: { ...DEFAULT_ENGINE_CONFIG.personality, lazyLateDrain: 0 },
    };
    let differs = 0;
    for (let i = 0; i < 8; i++) {
      const seed = `kisilik:tembel:${i}`;
      // Geç kayıp kapalıyken de tembel takım: çalışkanlığı düşük olduğu için maç standarttan farklı.
      const early = simulateMatch(all(A, "lazy"), B, seed, noLate);
      const lazy = simulateMatch(all(A, "lazy"), B, seed, OFF);
      if (early.events.length !== simulateMatch(A, B, seed, OFF).events.length) differs++;

      // Maç saati 75:00'a kadar (ilk yarının eklenen süresi geçen süreyi kaydırır) her şey aynı.
      const added = early.events.find((e) => e.type === "addedTime")!.added!;
      const until = 75 + added;
      expect(lazy.condition.slice(0, until + 1)).toEqual(early.condition.slice(0, until + 1));
      expect(lazy.events.filter((e) => e.t <= until * 60)).toEqual(
        early.events.filter((e) => e.t <= until * 60),
      );
      // Sonra tembel takım daha çok yorulur.
      const sum = (r: MatchResult) => Object.values(r.finalCondition.home).reduce((s, v) => s + v);
      expect(sum(lazy)).toBeLessThan(sum(early));
    }
    expect(differs).toBeGreaterThan(0);
  });

  it("tembelin fazladan kaybı: 75'ten sonraki kaybın %15'i (duraklamasız dakikada)", () => {
    // Kaleci bütün maç sabit hızla yorulur (pres, yaş, rol etkilemez): hesap elle yapılabilir.
    const seed = "kisilik:tembel:kaleci:2";
    const noLate: Partial<EngineConfig> = {
      ...OFF,
      personality: { ...DEFAULT_ENGINE_CONFIG.personality, lazyLateDrain: 0 },
    };
    const standard = simulateMatch(all(A, "lazy"), B, seed, noLate);
    const lazy = simulateMatch(all(A, "lazy"), B, seed, OFF);
    const keeper = (r: MatchResult) => r.finalCondition.home[A.tactic.lineup[0]!.playerId]!;
    const lost = (r: MatchResult, from: number) =>
      r.condition[from]!.home[0]! - r.condition.at(-1)!.home[0]!;
    const added = standard.events.find((e) => e.type === "addedTime")!.added!;
    // Örnekler tamsayıya yuvarlanır; oran yaklaşık tutulur.
    expect(keeper(lazy)).toBeLessThan(keeper(standard));
    const extra = keeper(standard) - keeper(lazy);
    const late =
      MODEL.condition.keeperDrainPerMinute * (standard.condition.length - 1 - 75 - added);
    expect(extra).toBeGreaterThan(0.15 * late * 0.5);
    expect(extra).toBeLessThanOrEqual(0.15 * late + 0.1);
    expect(lost(lazy, 75 + added)).toBeGreaterThanOrEqual(lost(standard, 75 + added));
  });

  it("etkiler kimliğe değil kişiliğe bağlı: yeniden etiketlenen takımlar aynı maçı oynar", () => {
    const mixed = (team: EngineTeam): EngineTeam => ({
      ...team,
      moraleBonus: 0.25,
      players: team.players.map((p, i) => ({
        ...p,
        form: (i % 5) - 2,
        personality: (["standard", "ambitious", "professional", "mediaDarling", "lazy"] as const)[
          i % 5
        ]!,
      })),
    });
    for (let i = 0; i < 6; i++) {
      const seed = `kisilik:adalet:${i}`;
      const base = simulateMatch(mixed(A), mixed(B), seed, big(0.25));
      // `relabel` yalnızca kadro ve taktiği taşır; moral yeniden eklenir.
      const renamed = simulateMatch(
        mixed(relabel(A, "x", "X")),
        mixed(relabel(B, "y", "Y")),
        seed,
        big(0.25),
      );
      expect(outcome(renamed)).toEqual(outcome(base));
    }
  });
});
