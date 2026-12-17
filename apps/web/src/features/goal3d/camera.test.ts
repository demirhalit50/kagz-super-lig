import { describe, expect, it } from "vitest";
import { broadcastFov } from "./scene";

const horizontal = (fov: number, aspect: number) =>
  2 * Math.atan(Math.tan((fov / 2) * (Math.PI / 180)) * aspect) * (180 / Math.PI);

describe("3D yayın kamerası", () => {
  it("16:9 ve daha dar tuvalde açı değişmez", () => {
    expect(broadcastFov(16 / 9)).toBe(40);
    expect(broadcastFov(4 / 3)).toBe(40);
    expect(broadcastFov(9 / 16)).toBe(40);
  });

  it("geniş tuvalde (telefonda yatay sahne) yatay görüş 16:9'daki kadar kalır, oyuncular büyür", () => {
    const phone = 774 / 236;
    const fov = broadcastFov(phone);
    expect(horizontal(fov, phone)).toBeCloseTo(horizontal(40, 16 / 9), 5);
    // Oyuncunun ekrandaki boyu tan(açı/2) ile ters orantılı: en az 1,7 kat büyür.
    const grow = Math.tan((40 / 2) * (Math.PI / 180)) / Math.tan((fov / 2) * (Math.PI / 180));
    expect(grow).toBeGreaterThan(1.7);
  });

  it("çok geniş tuvalde açı alt sınırın altına inmez", () => {
    expect(broadcastFov(6)).toBe(20);
    expect(broadcastFov(Number.NaN)).toBe(40);
  });
});
