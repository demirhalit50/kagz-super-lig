import { describe, expect, it } from "vitest";
import { FORMATION_LAYOUTS, POSITION_ROLES, UPCOMING_FORMATION_LAYOUTS } from "./formation";
import {
  DEFAULT_SET_PIECE_OPTIONS,
  FORMATIONS,
  SetPieceOptionsSchema,
  TacticSchema,
  UPCOMING_FORMATIONS,
  type Tactic,
} from "./tactic";

const base: Tactic = {
  formation: "4-4-2",
  lineup: Array.from({ length: 11 }, (_, slot) => ({
    slot,
    playerId: `p${slot}`,
    role: slot === 0 ? ("goalkeeper" as const) : ("boxToBox" as const),
  })),
  bench: ["b1", "b2"],
  instructions: {
    mentality: 3,
    pressing: 3,
    defensiveLine: 3,
    tempo: 3,
    width: 3,
    passingStyle: 3,
  },
};

describe("ek taktik seçenekleri, paket 2", () => {
  it("duran top talimatları asıl taktikte ve senaryoda kabul edilir; varsayılanlar şemaya uyar", () => {
    const t = {
      ...base,
      instructions: { ...base.instructions, corners: "farPost", leaveForward: true },
      scenarios: { drawingLate: { freeKicks: "shoot", cornerDefense: "man" } },
    };
    expect(TacticSchema.safeParse(t).success).toBe(true);
    const bad = { ...base, instructions: { ...base.instructions, corners: "sideways" } };
    expect(TacticSchema.safeParse(bad).success).toBe(false);
    expect(SetPieceOptionsSchema.parse(DEFAULT_SET_PIECE_OPTIONS)).toEqual(
      DEFAULT_SET_PIECE_OPTIONS,
    );
  });

  it("yeni senaryolar: talimat ve değişiklik; değişiklikte çıkan ilk 11'den olmalı", () => {
    const ok = {
      ...base,
      scenarios: { downToTen: { mentality: 1 }, concededEarly: { pressing: 5 } },
      substitutions: { downToTen: [{ outPlayerId: "p10", inPlayerId: "b1", minute: 30 }] },
    };
    expect(TacticSchema.safeParse(ok).success).toBe(true);
    const bad = {
      ...base,
      substitutions: { drawingLate: [{ outPlayerId: "b2", inPlayerId: "b1" }] },
    };
    expect(TacticSchema.safeParse(bad).success).toBe(false);
    expect(TacticSchema.safeParse({ ...base, scenarios: { extraTime: {} } }).success).toBe(false);
  });

  it("senaryo formasyonu aynı 11 oyuncuyla kurulur", () => {
    const lineup = base.lineup.map((s) => ({ ...s, slot: 10 - s.slot }));
    const ok = { ...base, scenarioShapes: { losing: { formation: "4-3-3", lineup } } };
    expect(TacticSchema.safeParse(ok).success).toBe(true);
    const stranger = lineup.map((s, i) => (i === 3 ? { ...s, playerId: "b1" } : s));
    const bad = { ...base, scenarioShapes: { losing: { formation: "4-3-3", lineup: stranger } } };
    expect(TacticSchema.safeParse(bad).success).toBe(false);
  });

  it("vurucular ve kaptan ilk 11'den", () => {
    const ok = { ...base, setPieceTakers: { penalty: "p9", captain: "p4" } };
    expect(TacticSchema.safeParse(ok).success).toBe(true);
    const bad = { ...base, setPieceTakers: { corner: "b1" } };
    expect(TacticSchema.safeParse(bad).success).toBe(false);
  });

  it.each(UPCOMING_FORMATIONS)(
    "yeni formasyon %s: 11 yuva, ilki kaleci, rol mevkiye uygun",
    (f) => {
      expect(FORMATIONS as readonly string[]).not.toContain(f);
      expect(Object.keys(FORMATION_LAYOUTS)).not.toContain(f);
      const slots = UPCOMING_FORMATION_LAYOUTS[f];
      expect(slots).toHaveLength(11);
      expect(slots[0]!.position).toBe("GK");
      expect(slots.filter((s) => s.position === "GK")).toHaveLength(1);
      for (const s of slots) expect(POSITION_ROLES[s.position]).toContain(s.role);
    },
  );
});
