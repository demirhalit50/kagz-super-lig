import { describe, expect, it } from "vitest";
import type { PositionFrame } from "@kagz/shared";
import { Group, Object3D, Vector3 } from "three";
import { clearBoots, recordedCrossing, passLane, passSteps, passSpot } from "./ground-pass";
import { drivePath } from "./strike";
import { shotPosition, type ClipAction } from "./clip";

const reception: [number, number] = [7, 0];
function fixture() {
  const frames: PositionFrame[] = Array.from({ length: 6 }, (_, i) => ({
    t: i * 0.5,
    home: [1, 2, 450, 340, 600, 340],
    away: [0, 0, 495, 340],
    ball: [455 + Math.max(0, Math.min(2, i - 1)) * 70, 340],
  }));
  const a: ClipAction = {
    kind: "kick",
    t: 0.25,
    slot: 1,
    passTarget: 2,
    side: "home",
    stance: { x: -7, z: 0, yaw: Math.PI / 2, approach: 0 },
    kick: { foot: 1, height: 0, power: 0.65 },
    drive: drivePath(0.5, 0.9, -7, 0, 5.6, 0, 0, 0.6, 0),
  };
  return { a, frames };
}
describe("Krampondan krampona pas", () => {
  it("kayıtlar arasında oyuncuyla kesişen pasın yolunu açar, saati geri almak sonucu değiştirmez", () => {
    const { a, frames } = fixture();
    const original = JSON.stringify(frames);
    const p = passLane(a, frames, 0.5, 1.5, reception)!;
    expect(p.steps.map((s) => [s.side, s.slot])).toEqual([["away", 1]]);
    a.passLane = p;
    expect(shotPosition([a], 0.5, 99, 99)).toEqual([-7, 0]);
    expect(shotPosition([a], 1.5, 99, 99)).toEqual(reception);
    for (const fps of [15, 24, 30, 60]) {
      let x = -7,
        gap = Infinity;
      for (let i = 0; i <= fps; i++) {
        const t = 0.5 + i / fps;
        const stepped = passSteps([a], frames[1]!, t, false);
        const [bx, bz] = shotPosition([a], t, 99, 99);
        expect(bx).toBeGreaterThanOrEqual(x);
        x = bx;
        gap = Math.min(
          gap,
          Math.hypot(bx - (stepped.away[2]! - 525) / 10, bz - (stepped.away[3]! - 340) / 10),
        );
        expect(passSpot(p, t, -1)).toEqual([-bx, -bz]);
      }
      expect(gap).toBeGreaterThan(0.5);
    }
    const at = p.steps[0]!.at;
    expect(
      passSteps([a], frames[1]!, at, false).away[3]! +
        passSteps([a], frames[1]!, at, true).away[3]!,
    ).toBeCloseTo(680);
    expect(JSON.stringify(frames)).toBe(original);
  });
  it("kayıtlı pasın arasındaki engeli de bulur, kaleci elini ayak saymaz", () => {
    const { a, frames } = fixture();
    const crossing = recordedCrossing(a, frames, 0.5, 0.5, 1.5);
    expect(crossing?.steps.map((s) => s.side)).toEqual(["away"]);
    const group = new Group();
    const joint = new Object3D();
    group.add(joint);
    const rig = { group, shadowJoints: [joint] };
    const ball = new Vector3(0, 0.11, 0);
    joint.position.copy(ball);
    joint.name = "hand_l";
    clearBoots(rig, ball, new Vector3());
    expect(group.position.length()).toBe(0);
    joint.name = "ball_r";
    clearBoots(rig, ball, new Vector3());
    expect(joint.getWorldPosition(new Vector3()).distanceTo(ball)).toBeCloseTo(0.23);
    expect(ball.toArray()).toEqual([0, 0.11, 0]);
  });
  it("topu iki topuğun arasından geçirirken diğer kramponu topa itmez", () => {
    const group = new Group();
    const ball = new Vector3(0, 0.11, 0);
    const shadowJoints = ["l", "r"].map((side, i) => {
      const heel = new Object3D();
      heel.name = "foot_" + side;
      heel.position.set(i === 0 ? -0.18 : 0.18, 0.09, 0);
      const toe = new Object3D();
      toe.name = "ball_" + side;
      toe.position.set(0, -0.06, 0.16);
      heel.add(toe);
      group.add(heel);
      return toe;
    });
    const before = group.position.clone();
    clearBoots({ group, shadowJoints }, ball, new Vector3(), 0.15);
    for (const joint of shadowJoints) {
      for (const bone of [joint, joint.parent!])
        expect(bone.getWorldPosition(new Vector3()).distanceTo(ball)).toBeGreaterThanOrEqual(0.27);
    }
    expect(group.position.distanceTo(before)).toBeLessThan(0.21);
    const first = group.position.clone();
    clearBoots({ group, shadowJoints }, ball, new Vector3(), 0.15);
    expect(group.position.distanceTo(first)).toBeCloseTo(0);
    expect(ball.toArray()).toEqual([0, 0.11, 0]);
  });
  it("havadan gelen, geri dönen ve yetişilemeyen topun rotasını değiştirmez", () => {
    const { a, frames } = fixture();
    expect(passLane(a, frames, 0.5, 0.6, reception)).toBeUndefined();
    expect(passLane(a, frames, 0.5, 1.5, [-15, 0])).toBeUndefined();
    expect(passLane({ ...a, kind: "strike" }, frames, 0.5, 1.5, reception)).toBeUndefined();
    frames[2]!.ballHeight = 6;
    expect(passLane(a, frames, 0.5, 1.5, reception)).toBeUndefined();
  });
});
it("kontrollü pasın başında önceki temas kaybolunca top sıçramaz", () => {
  const { a, frames } = fixture();
  a.passLane = passLane(a, frames, 0.5, 1.5, reception)!;
  a.preparation = {
    runUp: false,
    start: 0.26,
    ready: 0.46,
    release: 0.5,
    fromX: -7.2,
    fromZ: 0,
    x: -7,
    z: 0,
  };
  const at = (t: number) => shotPosition([a], t, -6.4, 0);
  expect(at(0.26)).toEqual([-6.4, 0]);
  expect(Math.abs(at(0.26 + 1 / 60)[0] - at(0.26)[0])).toBeLessThan(0.08);
  expect(at(0.46)).toEqual([-7, 0]);
  expect(at(0.5)).toEqual([-7, 0]);
});
