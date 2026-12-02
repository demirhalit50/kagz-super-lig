import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAY_STYLE_OPTIONS,
  PlayStyleOptionsSchema,
  TacticSchema,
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

const ok = (t: unknown) => TacticSchema.safeParse(t).success;

describe("ek taktik seçenekleri, paket 3", () => {
  it("oyun tarzı talimatları asıl taktikte ve senaryoda kabul edilir; varsayılanlar şemaya uyar", () => {
    expect(
      ok({
        ...base,
        instructions: { ...base.instructions, shooting: "early", targetForward: true },
        targetForwardId: "p10",
        scenarios: { winning: { timeWasting: true, crossDefense: "block" } },
      }),
    ).toBe(true);
    expect(ok({ ...base, instructions: { ...base.instructions, dribbling: "always" } })).toBe(
      false,
    );
    expect(PlayStyleOptionsSchema.parse(DEFAULT_PLAY_STYLE_OPTIONS)).toEqual(
      DEFAULT_PLAY_STYLE_OPTIONS,
    );
  });

  it("hedef forvet ilk 11'den; çift markaj yakın markajla aynı olamaz", () => {
    expect(ok({ ...base, targetForwardId: "b1" })).toBe(false);
    expect(ok({ ...base, tightMarking: "o1", doubleMarking: "o2" })).toBe(true);
    expect(ok({ ...base, tightMarking: "o1", doubleMarking: "o1" })).toBe(false);
  });

  it("oyuncu talimatları: ilk 11'den, kaleci hariç, tek kez; serbest dolaş en fazla 1", () => {
    expect(
      ok({
        ...base,
        playerInstructions: [
          { playerId: "p2", positioning: "getForward" },
          { playerId: "p9", focus: "shootMore", freeRole: true },
        ],
      }),
    ).toBe(true);
    expect(ok({ ...base, playerInstructions: [{ playerId: "p0", focus: "passMore" }] })).toBe(
      false,
    );
    expect(ok({ ...base, playerInstructions: [{ playerId: "b1", focus: "passMore" }] })).toBe(
      false,
    );
    expect(
      ok({
        ...base,
        playerInstructions: [
          { playerId: "p3", focus: "passMore" },
          { playerId: "p3", positioning: "holdPosition" },
        ],
      }),
    ).toBe(false);
    expect(
      ok({
        ...base,
        playerInstructions: [
          { playerId: "p8", freeRole: true },
          { playerId: "p9", freeRole: true },
        ],
      }),
    ).toBe(false);
  });

  it("rakip talimatları en fazla 2, oyuncu başına bir", () => {
    const o = (playerId: string, action: "hardTackle" | "press") => ({ playerId, action });
    expect(ok({ ...base, opponentInstructions: [o("o1", "press"), o("o2", "hardTackle")] })).toBe(
      true,
    );
    expect(
      ok({ ...base, opponentInstructions: [o("o1", "press"), o("o2", "press"), o("o3", "press")] }),
    ).toBe(false);
    expect(ok({ ...base, opponentInstructions: [o("o1", "press"), o("o1", "hardTackle")] })).toBe(
      false,
    );
  });

  it("paket 3 alanları olmayan eski taktik geçerli kalır", () => {
    expect(ok(base)).toBe(true);
  });
});
