import type { Attributes } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { attributeChanges, lastPerWeek } from "./players";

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

  it("günlük kayıtlarda her haftanın son kaydı alınır (en çok 5)", () => {
    const rows = [
      { season: 2, week: 3, id: 9 },
      { season: 2, week: 3, id: 8 },
      { season: 2, week: 2, id: 7 },
      { season: 2, week: 1, id: 6 },
      { season: 2, week: 1, id: 5 },
      { season: 2, week: 0, id: 4 },
      { season: 1, week: 22, id: 3 },
      { season: 1, week: 21, id: 2 },
    ];
    expect(lastPerWeek(rows).map((r) => r.id)).toEqual([9, 7, 6, 4, 3]);
  });
});
