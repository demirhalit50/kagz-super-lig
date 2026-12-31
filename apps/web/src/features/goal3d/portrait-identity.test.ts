import { expect, it } from "vitest";
import { playerLook } from "./appearance";

it("kart, maç ve oyuncu değişikliğinde yüz ölçüleri kimliği izler", () => {
  const jaws: number[] = [];
  for (let i = 0; i < 128; i++) {
    const id = "portrait-" + i;
    const { head, skinMap } = playerLook(id, "GK");
    const match = playerLook(id, "ST");
    expect(match.head).toEqual(head);
    expect(match.skinMap).toEqual(skinMap);
    expect(head.every(([, w]) => Math.abs(w) <= 1)).toBe(true);
    jaws.push(new Map(head).get("jawWide")!);
  }
  expect(Math.min(...jaws)).toBeLessThan(-0.5);
  expect(Math.max(...jaws)).toBeGreaterThan(0.65);
});
