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
    it("Çıkış yüksekliği ve yana uzaklık uzanışı belirler " + s, () => {
      const high = tryShot(0, 3);
      expect(high?.missMove).toBe("jump");
      expect(high?.reach?.lateral).toBeCloseTo(0);
      for (const z of [-1, 1]) {
        expect(tryShot(z * 2, 3)?.missMove).toBe("reach");
        expect(tryShot(z * 4.3, 1)?.missMove).toBe("stretch");
        expect(tryShot(z * 4.3, 0.15)?.missMove).toBe("low");
      }
      expect(tryShot(0, 5)).toBeUndefined();
    });
    it("Üst direğe yükselir, uzak ve geçmiş topa atlamaz " + s, () => {
      expect(tryShot(0, 3)?.reach?.height).toBeGreaterThan(2.44);
      expect(tryShot(6, 1)).toBeUndefined();
      expect(tryShot(0, 1)).toBeUndefined();
      expect(tryShot(4.2, 1, 30)).toBeUndefined();
    });
  }
});
