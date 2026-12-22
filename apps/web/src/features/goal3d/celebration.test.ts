import { describe, expect, it } from "vitest";
import { celebrationSegments, shotWeights } from "./players";

describe("gol sevinci", () => {
  it("golün sırasına göre üç çeşit; dans döngüsünde aynı klip karışmadan yeniden başlar", () => {
    expect(celebrationSegments(0)[0]!.clip).toBe("celebrate");
    expect(celebrationSegments(1)[0]!.clip).toBe("jump");
    expect(celebrationSegments(2).every((s) => s.clip === "dance")).toBe(true);
    expect(shotWeights("celebrate", 3.5, undefined, undefined, 0)).toEqual([
      { clip: "dance", weight: 1, time: 3.5 - 3.4 },
    ]);
    expect(shotWeights("celebrate", 1.4, undefined, undefined, 1)[0]!.clip).toBe("jump");
  });
});
