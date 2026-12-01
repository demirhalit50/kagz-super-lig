import { describe, expect, it } from "vitest";
import { MatchLineupsSchema } from "./match";
import { MAX_SUBSTITUTIONS, TacticSchema, type Tactic } from "./tactic";

const lineup = Array.from({ length: 11 }, (_, slot) => ({
  slot,
  playerId: `p${slot}`,
  role: slot === 0 ? ("goalkeeper" as const) : ("boxToBox" as const),
}));
const base: Tactic = {
  formation: "4-4-2",
  lineup,
  bench: ["b1", "b2", "b3"],
  instructions: {
    mentality: 3,
    pressing: 3,
    defensiveLine: 3,
    tempo: 3,
    width: 3,
    passingStyle: 3,
  },
};

describe("Tactic.substitutions (senaryo oyuncu değişiklikleri)", () => {
  it("isteğe bağlıdır: değişikliksiz eski taktikler geçerli kalır", () => {
    expect(TacticSchema.safeParse(base).success).toBe(true);
  });

  it("çıkan ilk 11'den, giren yedeklerden olmalı", () => {
    const ok = {
      ...base,
      substitutions: { losing: [{ outPlayerId: "p9", inPlayerId: "b1", minute: 55 }] },
    };
    expect(TacticSchema.safeParse(ok).success).toBe(true);
    const badOut = {
      ...base,
      substitutions: { losing: [{ outPlayerId: "b2", inPlayerId: "b1" }] },
    };
    const badIn = {
      ...base,
      substitutions: { winning: [{ outPlayerId: "p9", inPlayerId: "p8" }] },
    };
    expect(TacticSchema.safeParse(badOut).success).toBe(false);
    expect(TacticSchema.safeParse(badIn).success).toBe(false);
  });

  it(`senaryo başına en fazla ${MAX_SUBSTITUTIONS} değişiklik, dakika 1–90`, () => {
    const many = Array.from({ length: MAX_SUBSTITUTIONS + 1 }, () => ({
      outPlayerId: "p9",
      inPlayerId: "b1",
    }));
    expect(TacticSchema.safeParse({ ...base, substitutions: { losing: many } }).success).toBe(
      false,
    );
    const late = {
      ...base,
      substitutions: { losing: [{ outPlayerId: "p9", inPlayerId: "b1", minute: 95 }] },
    };
    expect(TacticSchema.safeParse(late).success).toBe(false);
  });
});

describe("MatchLineups.bench", () => {
  const entry = (slot: number) => ({
    slot,
    playerId: `p${slot}`,
    shirtNumber: slot + 1,
    name: `Oyuncu ${slot}`,
    position: "CM",
  });
  const eleven = Array.from({ length: 11 }, (_, i) => entry(i));

  it("isteğe bağlıdır; yedeklerin yuvası yoktur", () => {
    expect(MatchLineupsSchema.safeParse({ home: eleven, away: eleven }).success).toBe(true);
    const bench = [{ playerId: "b1", shirtNumber: 14, name: "Yedek", position: "ST" }];
    expect(
      MatchLineupsSchema.safeParse({ home: eleven, away: eleven, bench: { home: bench, away: [] } })
        .success,
    ).toBe(true);
    expect(
      MatchLineupsSchema.safeParse({
        home: eleven,
        away: eleven,
        bench: { home: [{ ...bench[0], slot: 3 }], away: [] },
      }).success,
    ).toBe(false);
  });
});
