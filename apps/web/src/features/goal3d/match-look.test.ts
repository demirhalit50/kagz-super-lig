import { expect, it } from "vitest";
import { bootFinish } from "./boots";
import { broadcastPan, contactSpread } from "./match-look";
import { contactShadows } from "./pitch-details";
import { turfWear } from "./turf";

it("yayın hızlı topa yetişir, sabit hızda takip kare hızından bağımsızdır", () => {
  expect(broadcastPan(0, 20)).toBe(0);
  expect(broadcastPan(0.1, 19)).toBeGreaterThan(broadcastPan(0.1, 4));
  expect(broadcastPan(0.1, 90)).toBe(broadcastPan(0.1, 19));
  for (const fps of [30, 60, 120]) {
    const remaining = (1 - broadcastPan(1 / fps, 12)) ** fps;
    expect(remaining).toBeCloseTo(1 - broadcastPan(1, 12), 10);
  }
});

it("gölgeler toplu güncellenir, ayak kalkarken iz genişler", () => {
  expect(contactSpread(1)).toBe(1);
  expect(contactSpread(0.4)).toBeGreaterThan(contactSpread(1));
  const batch = contactShadows();
  const strength = batch.mesh.geometry.getAttribute("strength");
  batch.put(0, 0, 0, 1, 1);
  batch.put(1, 1, 2, 1, 1, 0, 0.25);
  batch.commit(2);
  expect(batch.mesh.count).toBe(2);
  expect(strength.getX(1)).toBe(0.25);
  expect(batch.mesh.instanceMatrix.version).toBe(1);
});

it("kaleci ayak izleri her iki kale önünde simetriktir", () => {
  const worn = turfWear(51.7, 1.2);
  expect(worn).toBeGreaterThan(turfWear(51.7, 0));
  expect(worn).toBe(turfWear(-51.7, -1.2));
  expect(worn).toBeLessThanOrEqual(1);
});

it("krampon oyuncuyu izler ve takım elbise ayakkabısını boyamaz", () => {
  const a = bootFinish(2);
  const b = bootFinish(9);
  const plain = bootFinish(2, 0x0d0c0c);
  a.setPlayer(13.25);
  a.setPlayer(26.75);
  b.setPlayer(26.75);
  plain.setPlayer(26.75);
  expect(a.primary.getHex()).toBe(b.primary.getHex());
  expect(a.pattern.value).toBe(b.pattern.value);
  expect(plain.primary.getHex()).toBe(0x0d0c0c);
});
