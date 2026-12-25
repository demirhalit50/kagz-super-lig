import { describe, expect, it } from "vitest";
import { apart, lyingFoul, ROOM } from "./apart";
import type { FoulScene } from "./staging";

const foul = { t: 100, resume: 130 } as FoulScene;

describe("yerdeki oyuncunun çevresi", () => {
  it("oyuncu yatarken açılır, kalkınca kapanır", () => {
    expect(lyingFoul([foul], 100.2)).toBeUndefined();
    expect(lyingFoul([foul], 103)?.weight).toBe(1);
    expect(lyingFoul([foul], 107)).toBeUndefined();
  });

  it("üstündeki top yana çekilir, uzaktakine dokunulmaz", () => {
    const [x, z] = apart(0.2, 0.1, { x: 0, z: 0 }, ROOM.ball, 1);
    expect(Math.hypot(x, z)).toBeCloseTo(ROOM.ball);
    expect(apart(0, 0, { x: 0, z: 0 }, ROOM.ball, 1)).toEqual([0, ROOM.ball]);
    expect(apart(3, 0, { x: 0, z: 0 }, ROOM.ball, 1)).toEqual([3, 0]);
  });
});
