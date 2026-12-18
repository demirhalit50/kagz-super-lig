import { expect, it } from "vitest";
import { entranceStep, EXIT_SECONDS } from "./entrance-motion";

it("tünelde iki ayrı sıra korunur, çizgiyi geçenler kendi yarılarına açılır", () => {
  for (const side of ["home", "away"] as const) {
    const sign = side === "home" ? -1 : 1;
    for (let i = 0; i <= EXIT_SECONDS * 24; i++) {
      const t = i / 24;
      let previous = Infinity;
      for (let rank = 0; rank < 11; rank++) {
        const p = entranceStep(side, rank, t);
        if (p.x * sign < 0.7 || previous - p.z < 0.85 || p.cycle < 0 || p.cycle >= 1)
          throw Error(side + " " + rank + " " + t);
        previous = p.z;
      }
    }
    expect(entranceStep(side, 0, 0).jog).toBe(0);
    expect(entranceStep(side, 0, EXIT_SECONDS).x * sign).toBeGreaterThan(4);
    expect(entranceStep(side, 0, EXIT_SECONDS).jog).toBeGreaterThan(0.3);
    expect(entranceStep(side, 0, 1).cycle).not.toEqual(entranceStep(side, 1, 1).cycle);
  }
});
