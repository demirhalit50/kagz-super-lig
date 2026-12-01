import { describe, expect, it } from "vitest";
import { DEFAULT_TACTIC_OPTIONS, TacticSchema, TacticOptionsSchema, type Tactic } from "./tactic";

const base: Tactic = {
  formation: "4-4-2",
  lineup: Array.from({ length: 11 }, (_, slot) => ({
    slot,
    playerId: `p${slot}`,
    role: slot === 0 ? ("goalkeeper" as const) : ("boxToBox" as const),
  })),
  bench: [],
  instructions: {
    mentality: 3,
    pressing: 3,
    defensiveLine: 3,
    tempo: 3,
    width: 3,
    passingStyle: 3,
  },
};

describe("ayrıntılı taktik talimatları", () => {
  it("isteğe bağlıdır: ayrıntısız eski taktik geçerli kalır", () => {
    expect(TacticSchema.parse(base)).toEqual(base);
  });

  it("asıl taktikte, senaryoda ve yakın markajda kabul edilir", () => {
    const t = {
      ...base,
      instructions: {
        ...base.instructions,
        transition: "direct",
        marking: "man",
        offsideTrap: true,
      },
      tightMarking: "opp-9",
      scenarios: { losing: { attackSide: "left", aggression: "hard" } },
    };
    expect(TacticSchema.safeParse(t).success).toBe(true);
  });

  it("bilinmeyen değer reddedilir", () => {
    const bad = { ...base, instructions: { ...base.instructions, buildUp: "sideways" } };
    expect(TacticSchema.safeParse(bad).success).toBe(false);
  });

  it("varsayılanlar şemaya uyar", () => {
    expect(TacticOptionsSchema.parse(DEFAULT_TACTIC_OPTIONS)).toEqual(DEFAULT_TACTIC_OPTIONS);
  });
});
