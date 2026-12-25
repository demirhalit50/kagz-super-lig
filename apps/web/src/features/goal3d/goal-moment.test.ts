import type { MatchEvent } from "@kagz/shared";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { frameGoal, goalMoment } from "./goal-moment";
import { stride } from "./stride";

const event = (t: number, type: string) => ({ t, type, side: "home" }) as unknown as MatchEvent;

describe("şut anında kaleye yaklaşma", () => {
  it("şutla başlar, golde fileyi gösterecek kadar kalır, sonra açılır", () => {
    const events = [event(90, "pass"), event(100, "shot"), event(101, "goal"), event(150, "pass")];
    expect(goalMoment(events, 99.9)).toBe(0);
    expect(goalMoment(events, 101)).toBe(1);
    expect(goalMoment(events, 104)).toBe(1);
    expect(goalMoment(events, 107)).toBe(0);
  });

  it("bloklanan şutta kamera yerinden oynamaz", () => {
    expect(goalMoment([event(100, "shot"), event(100.6, "block"), event(104, "pass")], 101)).toBe(
      0,
    );
  });

  it("top ve iki direk kadrajın içinde kalır", () => {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 500);
    for (const x of [-1, 1])
      for (const ball of [
        new THREE.Vector3(34 * x, 0.2, 9),
        new THREE.Vector3(48 * x, 2.1, -6),
        new THREE.Vector3(54 * x, 1, 2),
      ]) {
        camera.position.set(30 * x, 22, 52);
        const view = frameGoal(camera.position, ball, camera.aspect, 40);
        camera.fov = view.fov;
        camera.updateProjectionMatrix();
        camera.lookAt(view.look);
        camera.updateMatrixWorld();
        for (const p of [
          ball,
          new THREE.Vector3(52.5 * x, 0, 3.66),
          new THREE.Vector3(52.5 * x, 2.44, -3.66),
        ]) {
          const at = p.clone().project(camera);
          expect(Math.abs(at.x)).toBeLessThan(1);
          expect(Math.abs(at.y)).toBeLessThan(1);
        }
      }
  });
});

describe("oyuncunun hız sınırı", () => {
  const far = { x: 40, z: 0 };
  it("olağan koşuya dokunmaz, sıçramayı koşuya çevirir", () => {
    expect(stride({ x: 0, z: 0 }, 0.4, 0, 0.05, far)).toEqual([0.4, 0]);
    expect(stride({ x: 0, z: 0 }, 1, 0, 0.05, far)[0]).toBeCloseTo(0.45);
  });
  it("topun dibinde sınır daha geniştir; yeniden dizilişte uygulanmaz", () => {
    expect(stride({ x: 0, z: 0 }, 1, 0, 0.05, { x: 1, z: 0 })[0]).toBeCloseTo(0.65);
    expect(stride({ x: 0, z: 0 }, 9, 0, 0.05, far)).toEqual([9, 0]);
  });
});
