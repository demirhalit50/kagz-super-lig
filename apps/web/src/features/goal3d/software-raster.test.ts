import { it, expect } from "vitest";
import { Matrix4, Mesh, PerspectiveCamera, PlaneGeometry } from "three";
import { rasterizer } from "./software-raster";

it("kamera arkasını çizmez, çakışan üçgenlerde en yakın yüzü korur", () => {
  const raster = rasterizer(),
    pixels = new Uint32Array(32 * 32);
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  const view = new Matrix4().copy(camera.projectionMatrix);
  const kit = { primary: "#123456", secondary: "#fff000" };
  function plane(z: number) {
    const mesh = new Mesh(new PlaneGeometry());
    mesh.position.z = z;
    mesh.updateMatrixWorld();
    raster.draw(mesh, kit, 0x884422, view);
  }
  raster.start(32, 32, pixels);
  plane(1);
  expect(pixels.some(Boolean)).toBe(false);
  plane(-2);
  expect(pixels[16 * 32 + 16]).not.toBe(0);
  expect(raster.depthAt(16, 16)).toBeCloseTo(0.5);
  plane(-4);
  expect(raster.depthAt(16, 16)).toBeCloseTo(0.5);
  raster.start(32, 32, pixels);
  expect(raster.depthAt(16, 16)).toBe(0);
});
