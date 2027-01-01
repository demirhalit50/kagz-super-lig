import { createBall } from "./ball";
import type { DrivenShot } from "./strike";
import { expect, it } from "vitest";
import { clipMatchTime, clipRealDuration } from "./clip";
import { replayClock, replayDuration } from "./goal-tempo";
import { cheerAmount } from "./crowd-mood";
import { planReplays, replayAt } from "./replays";
import { catchBall, createNet } from "./goal-net";
import type { BufferAttribute } from "three";
import type { MatchEvent } from "@kagz/shared";
const clip = { start: 20, end: 32, slowFrom: 24, slowTo: 29 };
it("golde yavaşlama kısa, kesintisiz ve geri sarılabilir", () => {
  const dt = 1 / 240;
  const duration = replayDuration(clip, 27);
  expect(duration).toBeCloseTo(12.068, 6);
  let prev = clip.start,
    frames = 0;
  for (let i = 1; i <= Math.floor(duration / dt); i++) {
    const { t, slow } = replayClock(clip, i * dt, 27);
    expect((t - prev) / dt).toBeGreaterThan(0.84);
    expect((t - prev) / dt).toBeLessThan(1.000001);
    if (slow) frames++;
    prev = t;
  }
  expect(frames * dt).toBeCloseTo(0.65, 2);
  expect(replayClock(clip, duration, 27).t).toBeCloseTo(clip.end, 6);
  expect(replayClock(clip, -0.1, 27).t).toBe(clip.start);
  expect(replayClock(clip, 7, 27).slow).toBe(true);
});
it("fırsatlarda eski saat korunur", () => {
  expect(replayDuration(clip, null)).toBe(clipRealDuration(clip));
  for (const n of [0, 4, 8, 11, 20])
    expect(replayClock(clip, n, null).t).toBe(clipMatchTime(clip, n));
});
it("tribün ayağa kademeli kalkar", () => {
  expect(cheerAmount(-0.1)).toBe(0);
  expect(cheerAmount(0.1)).toBeLessThan(cheerAmount(0.3));
  expect(cheerAmount(0.55)).toBe(1);
  expect(cheerAmount(15)).toBe(0);
});
it("iki açıda da kaleciye süre kalır ve görüntü maç saatine döner", () => {
  const e = { t: 87, type: "goal", side: "home" } as MatchEvent;
  const list = planReplays([e], [], 0.5);
  expect(list).toHaveLength(2);
  for (const r of list) {
    expect(((r.end - r.start) * 2.6) / (r.until - r.from)).toBeCloseTo(0.845, 2);
    expect(replayAt(list, r.from)!.t).toBeLessThan(e.t);
    expect(r.end - e.t).toBeGreaterThan(1.4);
  }
  expect(replayAt(list, list[1]!.until)).toBeUndefined();
});
it("ağ duraklayınca yeniden yüklenmez, geri sarılınca aynı konuma gelir", () => {
  const net = createNet(1, false);
  const run = catchBall({ at: [0.11, 1.5, 0.15], speed: [27, 1, 1], force: 0.9 });
  const attr = net.mesh.geometry.getAttribute("position");
  const age = run.impact + 0.2;
  net.pose({ run, age });
  const pos = attr.array.slice(),
    version = (attr as BufferAttribute).version;
  net.pose({ run, age });
  expect((attr as BufferAttribute).version).toBe(version);
  net.pose();
  net.pose({ run, age });
  expect(attr.array).toEqual(pos);
});
it("falsonun yönü ve genişliği yalnız dönüş eksenine etki eder", () => {
  const ball = createBall();
  const spin = (bend: number) => {
    ball.move(0, 0, 1, true);
    ball.move(0.2, 0, 1, false, { kind: "finesse", bend, dx: 22, dz: 0 } as DrivenShot);
    expect(ball.mesh.position.x).toBe(0.2);
    expect(ball.mesh.position.z).toBe(0);
    return ball.mesh.quaternion.y;
  };
  expect(spin(0.09)).toBeGreaterThan(spin(0.005));
  expect(spin(0.09)).toBeCloseTo(-spin(-0.09));
});
