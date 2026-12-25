import { expect, it } from "vitest";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { alignActions, ballHeight, clipActions, shotPosition, shotFlights, toWorld } from "./clip";
import { playFrame } from "./play-track";
import { contactClock, driveHeight, drivePath, drivePosition, driveProgress } from "./strike";
import { motionWindow } from "./motion";

it("sert şut yatay hızla çıkar, mesafe aldıkça yavaşlar ve hedefe zamanında ulaşır", () => {
  const shot = drivePath(2, 3.5, 0, 1, 24, 0, 1.18, 1, 0.02);
  expect((shot.angle * 180) / Math.PI).toBeLessThan(8);
  expect(driveHeight(shot, 2)).toBe(0);
  expect(driveHeight(shot, 2.05)).toBeLessThan(0.17);
  expect(driveProgress(shot, 2.1)).toBeGreaterThan(1 - driveProgress(shot, 3.4));
  expect(drivePosition(shot, 2, 1)).toEqual([0, 1]);
  expect(drivePosition(shot, 3.5, 1)[0]).toBeCloseTo(24);
  expect(drivePosition(shot, 3.5, 1)[1]).toBeCloseTo(1);
  expect(driveHeight(shot, 3.5)).toBeCloseTo(1.18);
  const soft = drivePath(2, 3.5, 0, 1, 24, 0, 1.18, 0.55, 0.02);
  expect(soft.angle).toBeGreaterThan(shot.angle);
  for (let i = 1; i <= 150; i++) {
    const t = 2 + i / 100;
    expect(driveHeight(shot, t)).toBeLessThan(1.4);
    expect(drivePosition(shot, t, -1)).toEqual(drivePosition(shot, t, 1).map((v) => -v));
  }
});

it("yakından vuruşta bekleme ilk dokunuşu yavaşlatmaz, top geriye gitmez", () => {
  const p = drivePath(0, 1, 0, 0, 3, 0, 0.68, 0.74, 0);
  expect(driveProgress(p, 0.1)).toBeGreaterThan(0.2);
  expect(driveProgress(p, 0.01)).toBe(0);
  for (let i = 2; i <= 100; i++)
    expect(driveProgress(p, i / 100)).toBeGreaterThan(driveProgress(p, (i - 1) / 100));
  expect(driveProgress(p, 1)).toBeCloseTo(1);
});

const initial = { home: [{ slot: 1, playerId: "h" }], away: [] } as unknown as MatchLineups;
const frames: PositionFrame[] = Array.from({ length: 11 }, (_, i) => ({
  t: i * 0.5,
  home: [0, 0, 500, 340],
  away: [0, 0, 100, 340],
  ball: [505 + Math.min(3, Math.max(0, i - 4)) * 80, 340],
}));
const events = [
  { type: "shot", shotKind: "foot", side: "home", seq: 1, t: 2, playerId: "h" },
  { type: "miss", side: "home", seq: 2, t: 3.5 },
] as MatchEvent[];
it("canlı akış ve tekrar aynı vuruşu kullanır, devre değişince sadece saha döner", () => {
  const raw = clipActions(events, initial, { start: 0, end: 5 });
  const before = structuredClone(raw);
  const actions = alignActions(raw, frames, 0.5);
  expect(raw).toEqual(before);
  const path = actions[0]!.drive!;
  expect(path).toBeDefined();
  const t = path.release + 0.33;
  const m = motionWindow(events, initial, frames, 0.5, 2, true);
  const stance = m.actions[0]!.stance!;
  expect(stance.x).toBeCloseTo(-path.x);
  expect(stance.yaw).toBeCloseTo(actions[0]!.stance!.yaw + Math.PI);
  shotPosition(m.actions, t, 0, 0, true).forEach((v, k) =>
    expect(v).toBeCloseTo(drivePosition(path, t, -1)[k]!, 9),
  );
  expect(m.height(t, frames[5]!)).toBeCloseTo(driveHeight(path, t));
  expect(ballHeight(events, t, 0, shotFlights(events, actions))).toBeCloseTo(
    m.height(t, frames[5]!),
  );
});
it("direk, kafa ve volede kayıtlı uçuşu değiştirmez", () => {
  for (const pair of [
    [events[0]!, { ...events[1]!, woodwork: "bar" }],
    [{ ...events[0]!, shotKind: "header" }, events[1]!],
    [{ ...events[0]!, shotKind: "volley" }, events[1]!],
  ]) {
    const a = alignActions(
      clipActions(pair as MatchEvent[], initial, { start: 0, end: 5 }),
      frames,
    );
    if (!pair[1]?.woodwork) expect(a[0]?.target).toBeUndefined();
    expect(a[0]?.drive).toBeUndefined();
  }
});

it("yarım saniyelik örnekte çıkışı görse de son 150 ms topu ayağından önce oynatmaz", () => {
  const data = frames.map((f) => ({
    ...f,
    ball: [f.ball[0], 340 + (f.t === 1.5 ? 4 : 0)] as [number, number],
  }));
  const m = motionWindow(events, initial, data, 0.5, 2, false);
  const shot = m.actions[0]!;
  const plan = shot.preparation!;
  expect(plan.ready).toBeLessThanOrEqual(plan.release - 0.15);
  for (const sign of [1, -1]) {
    // Önceki taşıyıcıdan gelen hatalı konum dahil.
    for (let k = -18; k <= 2; k++) {
      const t = plan.release + k / 120;
      const [x, z] = shotPosition(m.actions, t, -5 + 10 * k, 2, sign < 0);
      expect(x).toBeCloseTo(plan.x * sign);
      expect(z).toBeCloseTo(plan.z * sign);
    }
    const [x] = shotPosition(m.actions, plan.release + 0.05, 0, 0, sign < 0);
    expect(sign * x).toBeGreaterThan(plan.x + 0.25);
  }
});

it("kısa pasta top krampon temasını bekler, ilk 400 ms sonunda kayıtla birleşir", () => {
  const pass = [{ ...events[0]!, type: "pass" as const }];
  const m = motionWindow(pass, initial, frames, 0.5, 2, false);
  const a = m.actions[0]!;
  expect(a.kind).toBe("kick");
  expect(a.stance).toBeDefined();
  const path = a.drive!;
  // Sürülen top kayıttaki yolundan gelir, temasta tam kramponun önündedir.
  const at = (t: number) => {
    const [x, y] = playFrame(frames, t, 0.5)!.ball;
    return shotPosition(m.actions, t, ...toWorld(x, y))[0];
  };
  expect(at(path.release - 0.04)).toBeLessThanOrEqual(a.stance!.x + 1e-6);
  expect(a.stance!.x - at(path.release - 0.04)).toBeLessThan(0.35);
  expect(at(path.release)).toBeCloseTo(a.stance!.x);
  expect(shotPosition(m.actions, path.end, 0, 0)[0]).toBeCloseTo(path.x + path.dx);
  expect(shotPosition(m.actions, path.end + 0.01, 4, 6)).toEqual([4, 6]);
});

it("blokta ilk teması izler ve sekmeyi kayıtlı yüksekliğe bırakır", () => {
  const list = [events[0]!, { ...events[1]!, type: "block" as const }];
  const data = frames.map((f) => ({ ...f, ballHeight: f.t === 2.5 ? 4 : 0 }));
  const m = motionWindow(list, initial, data, 0.5, 2, false);
  const a = m.actions[0]!;
  expect(a.drive!.end).toBe(2.5);
  expect(m.height(2.5, data[5]!)).toBeCloseTo(0.4);
  expect(m.height(2.67, { ...data[5]!, ballHeight: 2 })).toBeCloseTo(0.2);
});

it.each([15, 24, 30, 60])(
  "1× canlı maçta %i FPS ile temas atlanmaz, akış varıştan önce ortak saate döner",
  (fps) => {
    const actions = motionWindow(events, initial, frames, 0.5, 2, false).actions;
    const p = actions[0]!.drive!;
    const dt = 3 / fps;
    for (let offset = 0; offset < 16; offset++) {
      const sample = contactClock();
      let previous = -Infinity,
        nearest = Infinity;
      for (let frame = -5; frame <= Math.ceil(1 / dt); frame++) {
        const now = p.release + (frame + offset / 16) * dt;
        const view = sample(actions, now, false);
        const t = view?.t ?? now;
        expect(t).toBeGreaterThan(previous);
        expect(t).toBeLessThanOrEqual(now + 1e-9);
        if (view) expect(view.height).toBeCloseTo(driveHeight(p, t));
        expect(sample(actions, now, false)).toEqual(view);
        nearest = Math.min(nearest, Math.abs(t - p.release));
        if (now > p.release + 0.46) expect(t).toBe(now);
        previous = t;
      }
      expect(nearest).toBeLessThanOrEqual(0.01201);
    }
  },
);

it("geri sarma, uzun atlama ve aramada hayalet vuruş çizmez", () => {
  const m = motionWindow(events, initial, frames, 0.5, 2, false);
  const p = m.actions[0]!.drive!;
  const sample = contactClock();
  sample(m.actions, p.release - 0.05, false);
  expect(sample(m.actions, p.release + 0.05, false)?.t).toBe(p.release);
  expect(sample(m.actions, p.release - 0.05, false)).toBeUndefined();
  expect(sample(m.actions, p.release + 0.05, true)).toBeUndefined();
  sample(m.actions, p.release - 1, false);
  expect(sample(m.actions, p.release + 0.1, false)).toBeUndefined();
});

it("şut planı maç kadrosundan gelir ve devre değişiminde aynı teknik korunur", () => {
  const lineup = {
    home: [{ slot: 1, playerId: "h", shirtNumber: 8, position: "AM", name: "Orta saha" }],
    away: [],
  } as MatchLineups;
  const action = alignActions(clipActions(events, lineup, { start: 0, end: 5 }), frames)[0]!;
  expect(action.position).toBe("AM");
  expect(action.technique?.kind).toBe("instep");
  expect(action.drive?.kind).toBe(action.technique?.kind);
  const reverse = motionWindow(events, lineup, frames, 0.5, 2, true).actions[0]!;
  expect(reverse.technique).toEqual(action.technique);
  expect(action.approachPlan).toBeDefined();
  expect(reverse.approachPlan).toEqual(action.approachPlan);
  expect(reverse.drive).toEqual(action.drive);
});

it("direkten dönen şutta atlanan teması gösterir, kayıtlı sekmeyi geciktirmez", () => {
  const original = motionWindow(events, initial, frames, 0.5, 2, false).actions[0]!;
  const action = { ...original, drive: undefined, target: { ...original.target!, woodwork: true } };
  const p = action.preparation!;
  const clock = contactClock();
  expect(clock([action], p.release - 0.08, false)).toBeUndefined();
  const view = clock([action], p.release + 0.043, false);
  expect(view).toEqual({ t: p.release, height: 0 });
  expect(clock([action], p.release + 0.043, false)).toEqual(view);
  expect(shotPosition([action], view!.t, 120, 12)).toEqual([p.x, p.z]);
  expect(clock([action], p.release + 0.16, false)).toBeUndefined();
  expect(clock([action], p.release - 0.08, true)).toBeUndefined();
  expect(clock([action], p.release + 0.043, true)).toBeUndefined();
});
