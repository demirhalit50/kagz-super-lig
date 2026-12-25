import type { Tactic } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  counterSuggestion,
  isCounterTactic,
  flankOf,
  mostCommonFlank,
  reportLevel,
  revealTactic,
  tacticReview,
} from "./analyst-report";

const mid = { mentality: 3, pressing: 3, defensiveLine: 3, tempo: 3, width: 3, passingStyle: 3 };

describe("analist raporu hesapları", () => {
  it("seviye eşikleri", () => {
    expect([1, 7, 8, 14, 15, 20].map((r) => reportLevel(r, [1, 8, 15]))).toEqual([
      1, 1, 2, 2, 3, 3,
    ]);
  });

  it("kanat kulübün kendi hücum yönüne göre (deplasmanda ayna)", () => {
    expect(flankOf(0, "home")).toBe("left");
    expect(flankOf(4, "home")).toBe("center");
    expect(flankOf(8, "home")).toBe("right");
    expect(flankOf(0, "away")).toBe("right");
    expect(flankOf(8, "away")).toBe("left");
    expect(mostCommonFlank(["right", "left", "right"])).toBe("right");
    expect(mostCommonFlank([])).toBeNull();
  });

  const base = {
    pressedHard: false,
    xgFor: 1,
    xgAgainst: 1,
    goalsFor: 1,
    goalsAgainst: 1,
    tired: 0,
    concededFlank: null,
    heavyLossGoals: 3,
  };
  const press = { key: "pressing", title: "Pres", text: "Önde 14 top kaptın." } as const;

  it("lehe ve aleyhe yazılanlar maçta sayılan satırlardan gelir", () => {
    const r = tacticReview({
      ...base,
      rows: [
        { ...press, tone: "plus" },
        { key: "width", title: "Genişlik", text: "9 ortan boşa gitti.", tone: "minus" },
      ],
    });
    expect(r.worked).toEqual(["Pres: Önde 14 top kaptın."]);
    expect(r.didntWork).toEqual(["Genişlik: 9 ortan boşa gitti."]);
    expect(r.suggestion).toMatch(/Genişlik/);
  });

  it("4-0 yenilgide övgü yok; sayılar iyi olsa da", () => {
    const r = tacticReview({
      ...base,
      rows: [{ ...press, tone: "plus" }],
      xgFor: 2,
      goalsFor: 0,
      goalsAgainst: 4,
    });
    expect(r.worked).toEqual([]);
    expect(r.didntWork.join(" ")).toMatch(/skora dönmedi/);
    expect(r.suggestion).not.toMatch(/devam/);
  });

  it("yoğun preste yorulanlar; eski kayıtta (satır yok) yalnızca xG", () => {
    const r = tacticReview({ ...base, rows: [], pressedHard: true, tired: 3, xgFor: 2 });
    expect(r.didntWork.join(" ")).toMatch(/3 oyuncu/);
    expect(r.worked.join(" ")).toMatch(/xG 2.0/);
    expect(r.suggestion).toMatch(/dinlendir/);
  });

  it("karşı taktik önerileri", () => {
    expect(counterSuggestion({ ...mid, pressing: 5 }, null)).toMatch(/presi atla/);
    expect(counterSuggestion(null, "left")).toMatch(/sol kanat/);
  });

  it("Gözlem: her 4 puanda bir talimat, 12+ üç, 17+ altı rol", () => {
    const tactic = {
      formation: "4-3-3",
      lineup: Array.from({ length: 11 }, (_, slot) => ({ slot, playerId: `p${slot}`, role: "x" })),
      bench: [],
      instructions: mid,
    } as unknown as Tactic;
    const rules = {
      perInstruction: 4,
      roles: [
        { from: 12, count: 3 },
        { from: 17, count: 6 },
      ],
    };
    expect(revealTactic(tactic, 3, rules)).toMatchObject({ roles: [], hiddenLeft: 16 });
    const r12 = revealTactic(tactic, 12, rules);
    expect(Object.keys(r12.instructions)).toEqual(["mentality", "pressing", "defensiveLine"]);
    expect(r12.roles.map((x) => x.playerId)).toEqual(["p1", "p2", "p3"]);
    expect(revealTactic(tactic, 20, rules).hiddenLeft).toBe(16 - 5 - 6);
    expect(revealTactic(null, 20, rules)).toEqual({ instructions: {}, roles: [], hiddenLeft: 0 });
  });

  it("doğru karşı taktik: uzun top yüksek hatta, derin blok hücumcuya, geniş oyun dar savunana", () => {
    expect(isCounterTactic({ ...mid, passingStyle: 5 }, { ...mid, defensiveLine: 5 })).toBe(true);
    expect(isCounterTactic({ ...mid, passingStyle: 5 }, { ...mid, pressing: 4 })).toBe(true);
    expect(
      isCounterTactic({ ...mid, defensiveLine: 1, mentality: 2 }, { ...mid, mentality: 5 }),
    ).toBe(true);
    expect(isCounterTactic({ ...mid, width: 5 }, { ...mid, width: 1 })).toBe(true);
    expect(isCounterTactic(mid, mid)).toBe(false);
    expect(isCounterTactic({ ...mid, width: 5 }, mid)).toBe(false);
  });
});
