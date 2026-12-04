import type { Attributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { attributeChanges } from "./players";

const attrs = (over: Partial<Record<string, number>> = {}): Attributes => {
  const g = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, over[k] ?? 10]));
  return {
    technical: g([
      "passing",
      "shooting",
      "dribbling",
      "crossing",
      "firstTouch",
      "heading",
      "tackling",
    ]),
    mental: g(["vision", "positioning", "decisions", "composure", "workRate"]),
    physical: g(["pace", "stamina", "strength", "agility"]),
    goalkeeping: g(["reflexes", "gkPositioning", "handling", "rushingOut"]),
  } as Attributes;
};

describe("gelişim okları", () => {
  it("güncel özellik eksi 4 hafta önceki kayıt; yalnızca değişenler", () => {
    const now = attrs({ pace: 13, stamina: 9 });
    const recent = [now, attrs({ pace: 12 }), attrs({ pace: 12 }), attrs({ pace: 11 }), attrs()];
    expect(
      attributeChanges(
        now,
        recent.map((attributes) => ({ attributes })),
      ),
    ).toEqual({
      weeks: 4,
      changes: { pace: 3, stamina: -1 },
    });
  });

  it("kayıt azsa en eski kayıtla; tek kayıtta karşılaştırma yok", () => {
    const now = attrs({ shooting: 11 });
    expect(attributeChanges(now, [{ attributes: now }, { attributes: attrs() }])).toEqual({
      weeks: 1,
      changes: { shooting: 1 },
    });
    expect(attributeChanges(now, [{ attributes: now }])).toBeNull();
    expect(attributeChanges(now, [])).toBeNull();
  });
});
