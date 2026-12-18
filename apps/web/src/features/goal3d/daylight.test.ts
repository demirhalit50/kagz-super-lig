import { expect, it } from "vitest";
import * as THREE from "three";
import { daylight, projectedShadows, turfBlades } from "./daylight";
import { standRows } from "./stands";

it("ortak krampon malzemesini bir kez aydınlatır, standart doku ve forma kodunu korur", () => {
  const material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (s) => {
    s.fragmentShader = "// forma\n" + s.fragmentShader;
  };
  daylight(material);
  daylight(material);
  const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(
    shader as Parameters<typeof material.onBeforeCompile>[0],
    {} as THREE.WebGLRenderer,
  );
  expect(shader.fragmentShader.match(/float roofShade/g)).toHaveLength(1);
  expect(shader.fragmentShader).toContain("// forma");
  expect(shader.fragmentShader).toContain("float shelter=");
  expect(shader.fragmentShader).toContain("#include <map_fragment>");
});
it("kamera dışında kalan oyuncunun uzuvları gölge bırakmaz", () => {
  const g = new THREE.Group();
  for (const name of ["pelvis", "spine_03", "Head"]) {
    const bone = new THREE.Bone();
    bone.name = name;
    g.add(bone);
  }
  const projection = projectedShadows([g]);
  projection.update();
  expect(projection.mesh.count).toBe(3);
  g.visible = false;
  projection.update();
  expect(projection.mesh.count).toBe(0);
});
it("çim kökleri her üçgen boyunca sabit, tünel ve kale arkası tekrarında tribün payı korunur", () => {
  const geo = turfBlades().geometry;
  expect(geo.getAttribute("anchor").count).toBe(geo.getAttribute("position").count);
  const first = (gap?: number) => standRows(gap).find((r) => r.side === "east")!.center[0];
  expect(first(10.5)).toBeGreaterThan(59);
  expect(first(10.5)).toBeLessThan(65);
  expect(first()).toBeGreaterThan(52.5 + 22);
});
