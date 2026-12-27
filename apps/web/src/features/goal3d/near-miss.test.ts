import { describe, it, expect } from "vitest";
import { nearMissDive } from "./clip";
import { drivePath } from "./strike";
describe("Auta uzanma", () => {
  for (const s of [-1, 1]) {
    const tryShot = (z: number, h: number, depth = 51) =>
      nearMissDive(
        drivePath(1, 2, s * 32, 0, s * 20.5, z, h, 0.7, 0),
        s > 0 ? "away" : "home",
        () => [s * depth, 0],
      );
    it("İki yönde de yakın direğe uçar ve topu tutmaz " + s, () => {
      for (const z of [-4.2, 4.2]) {
        const a = tryShot(z, 1);
        expect(a?.nearMiss).toBe(true);
        expect(a?.reach?.side).toBe(s * Math.sign(z));
        expect(a?.reactAt).toBeGreaterThan(1);
        expect(a?.lineAt).toBeUndefined();
        expect(a?.parry).toBe(true);
      }
    });
    it("Üst direğe yükselir, uzak ve geçmiş topa atlamaz " + s, () => {
      expect(tryShot(0, 3)?.reach?.height).toBeGreaterThan(2.44);
      expect(tryShot(6, 1)).toBeUndefined();
      expect(tryShot(0, 1)).toBeUndefined();
      expect(tryShot(4.2, 1, 30)).toBeUndefined();
    });
  }
});
