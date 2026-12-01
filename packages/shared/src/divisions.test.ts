import { describe, expect, it } from "vitest";
import {
  divisionMapProblem,
  divisionMoves,
  divisionZone,
  effectiveDivisionRules,
  nextSeasonDivisions,
} from "./divisions";

const rules = { directSpots: 2, playoff: true };
const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);

describe("iki lig", () => {
  it("2 direkt + play-off; lig büyüklüğü serbest", () => {
    const s = ids("s", 10);
    const f = ids("f", 7);
    const m = divisionMoves(s, f, rules);
    expect(m.relegated).toEqual(["s9", "s10"]);
    expect(m.promoted).toEqual(["f1", "f2"]);
    expect(m.playoff).toEqual({ superClubId: "s8", firstClubId: "f3" });
  });

  it("bölgeler", () => {
    const sizes = { super: 10, first: 7 };
    expect(divisionZone("super", 10, sizes, rules)).toBe("relegation");
    expect(divisionZone("super", 8, sizes, rules)).toBe("playoff");
    expect(divisionZone("super", 7, sizes, rules)).toBeNull();
    expect(divisionZone("first", 2, sizes, rules)).toBe("promotion");
    expect(divisionZone("first", 3, sizes, rules)).toBe("playoff");
    expect(divisionZone("first", 4, sizes, rules)).toBeNull();
  });

  it("küçük ligde düşme sayısı kısılır, play-off yer kalmazsa yok", () => {
    expect(effectiveDivisionRules(rules, 8, 3)).toEqual({ direct: 1, playoff: true });
    expect(effectiveDivisionRules(rules, 8, 2)).toEqual({ direct: 1, playoff: false });
    expect(effectiveDivisionRules({ directSpots: 2, playoff: false }, 8, 8)).toEqual({
      direct: 2,
      playoff: false,
    });
  });

  it("gelecek sezon: play-off'u 1. Lig takımı kazanırsa yer değiştirir", () => {
    const s = ids("s", 6);
    const f = ids("f", 6);
    const kept = nextSeasonDivisions(s, f, rules, "s4");
    expect(kept.s4).toBe("super");
    expect(kept.f3).toBe("first");
    expect(kept.s6).toBe("first");
    expect(kept.f1).toBe("super");
    const swapped = nextSeasonDivisions(s, f, rules, "f3");
    expect(swapped.s4).toBe("first");
    expect(swapped.f3).toBe("super");
    expect(Object.values(swapped).filter((d) => d === "super")).toHaveLength(6);
  });

  it("dağılım denetimi", () => {
    const all = ["a", "b", "c", "d"];
    expect(divisionMapProblem({ a: "super", b: "super", c: "first", d: "first" }, all)).toBeNull();
    expect(divisionMapProblem({ a: "super", b: "super", c: "first" }, all)).toMatch(/Her kulüb/);
    expect(divisionMapProblem({ a: "super", b: "first", c: "first", d: "first" }, all)).toMatch(
      /Süper Lig/,
    );
    expect(
      divisionMapProblem({ a: "super", b: "super", c: "first", d: "first", x: "first" }, all),
    ).toMatch(/Bilinmeyen/);
  });
});
