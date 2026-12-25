import { expect, it } from "vitest";
import { turfMarks } from "./turf-marks";

it("kayan oyuncu iz bırakır; geri sarınca silinir, devre arasında sahayla döner", () => {
  const marks = turfMarks();
  for (let k = 0; k < 8; k++)
    marks.drag("home4@100", 100 + 0.1 * k, 5 + 0.3 * k, 2, Math.PI / 2, 0.5, false);
  marks.update(101, false);
  expect(marks.mesh.count).toBe(1);
  const x = () => marks.mesh.instanceMatrix.array[12]!;
  const before = x();
  expect(before).toBeGreaterThan(5);
  marks.update(3000, true);
  expect(x()).toBeCloseTo(-before);
  marks.update(50, false);
  expect(marks.mesh.count).toBe(0);
});
