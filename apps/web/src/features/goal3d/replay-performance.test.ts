import { expect, it } from "vitest";
import { Vector3, InstancedMesh } from "three";
import { replayStepper } from "./replay-step";
import { buildStands } from "./stands";

it("normal ve ağır çekim için ekran hızından bağımsız süre", () => {
  for (const fps of [10, 15, 30, 60, 120]) {
    const tick = replayStepper();
    let seconds = 0;
    for (let i = 0; i <= fps * 10; i++) seconds += tick((i * 1000) / fps, true);
    expect(seconds).toBeGreaterThanOrEqual(9.89);
    expect(seconds).toBeLessThan(10.01);
  }
});

it("tek takılmayı yayar, duraklamayı ve gizli sekmeyi biriktirmez", () => {
  const tick = replayStepper();
  tick(0, true);
  expect(tick(130, true)).toBe(0.05);
  expect(tick(146, true)).toBeLessThan(0.019);
  tick(160, false);
  expect(tick(50000, true, true)).toBe(0);
  expect(tick(50016, true)).toBe(0.016);
});

it("geniş planda aynı koltukları ve taraftar hareketlerini daha az üçgenle çizer", () => {
  const kit = { primary: "#1166ff", secondary: "#ffffff" };
  const stands = buildStands(kit, kit);
  const seat = stands.group.children.find((m): m is InstancedMesh => m instanceof InstancedMesh)!;
  const eye = new Vector3(0, 20, 0);
  stands.setView(eye, 5);
  const medium = seat.geometry;
  stands.setView(eye, 5, 12);
  expect(seat.geometry.index!.count).toBeLessThan(medium.index!.count);
  expect(seat.geometry.getAttribute("aWho")).toBe(medium.getAttribute("aWho"));
  stands.setView(eye, 5, 200);
  expect(seat.geometry).toBe(medium);
  stands.disposeInactive();
});
