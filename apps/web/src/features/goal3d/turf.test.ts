import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { bladeTexels, nearGround, turfBlades, tuftTexels, turfWear } from "./turf";

describe("çim", () => {
  it("yaprak dokusu her açılışta aynı; ortalaması doğru, uzakta renk kaymaz", () => {
    const a = bladeTexels(128);
    expect(bladeTexels(128).data).toEqual(a.data);
    let sum = 0;
    for (let i = 0; i < a.data.length; i += 4) sum += a.data[i]!;
    expect(a.mean).toBeCloseTo(sum / (128 * 128) / 255, 5);
    // Telefondaki küçük doku da bilgisayardakiyle aynı aydınlıkta.
    expect(Math.abs(bladeTexels(512).mean - bladeTexels(1024).mean)).toBeLessThan(0.05);
  });

  it("öbek dokusunun parlaklığı ve eğimi dengeli: yayın kamerasından renk ve ışık kaymaz", () => {
    const tuft = tuftTexels(128);
    expect(tuftTexels(128)).toEqual(tuft);
    const mean = (channel: number) => {
      let sum = 0;
      for (let i = channel; i < tuft.length; i += 4) sum += tuft[i]!;
      return sum / (tuft.length / 4);
    };
    for (const channel of [0, 1, 2]) expect(Math.abs(mean(channel) - 127.5)).toBeLessThan(3);
    // Krampon söküğü seyrektir.
    expect(mean(3) / 255).toBeGreaterThan(0.001);
    expect(mean(3) / 255).toBeLessThan(0.06);
  });

  it("en çok kale ağzı yıpranır, sahanın kanatları gür kalır", () => {
    expect(turfWear(51, 0)).toBeGreaterThan(turfWear(41.5, 0));
    expect(turfWear(41.5, 0)).toBeGreaterThan(turfWear(36, 0) + 0.3);
    expect(turfWear(25, 22)).toBeLessThan(0.05);
    // Yan hakem üst çizgide sağ, alt çizgide sol yarıda koşar.
    expect(turfWear(30, -35.25)).toBeGreaterThan(turfWear(-30, -35.25) + 0.3);
    expect(turfWear(-30, 35.25)).toBeGreaterThan(turfWear(30, 35.25) + 0.3);
  });

  it("gerçek yapraklar yalnızca yakın planda çizilir", () => {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9);
    camera.position.set(0, 1.8, 6);
    camera.lookAt(0, 0.95, 0);
    camera.updateMatrixWorld();
    const near = nearGround(camera, 1080);
    expect(near?.grow).toBe(1);
    expect(near!.from).toBeGreaterThan(1);
    expect(near!.from).toBeLessThan(6);
    // Yayın kamerası ve gökyüzüne bakan kamera.
    camera.position.set(0, 18, 42);
    camera.lookAt(0, 0.5, 0);
    camera.updateMatrixWorld();
    expect(nearGround(camera, 1080)).toBeNull();
    camera.position.set(0, 1.8, 6);
    camera.lookAt(0, 9, 0);
    camera.updateMatrixWorld();
    expect(nearGround(camera, 1080)).toBeNull();
  });

  it("bir yaprağın üç köşesi aynı kökten ve aynı kümeden çıkar", () => {
    const position = turfBlades(300, {}).mesh.geometry.getAttribute("position");
    expect(position.count).toBe(900);
    const groups = new Set<number>();
    for (let i = 0; i < position.count; i += 3) {
      for (const k of [1, 2]) {
        expect(position.getX(i + k)).toBe(position.getX(i));
        expect(position.getZ(i + k)).toBe(position.getZ(i));
        expect(position.getY(i + k)).toBe(position.getY(i) + k);
      }
      groups.add(position.getY(i) / 4);
    }
    expect([...groups]).toEqual([0, 1, 2]);
  });
});
