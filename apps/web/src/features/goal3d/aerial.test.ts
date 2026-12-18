import { expect, it } from "vitest";
import type { MatchLineups, MatchEvent, PositionFrame } from "@kagz/shared";
import { airStep } from "./aerial";
import { alignActions, clipActions, shotPosition } from "./clip";
import { motionWindow } from "./motion";
import { contactClock, driveHeight, drivePosition } from "./strike";

function play({
  kind = "header",
  position = "ST",
  gap = 5,
  cross = true,
  high = 34,
  off = false,
  swapped = false,
  marker = "CB",
  closing = false,
  earlyMiss = false,
  post = false,
  error = false,
  fast = false,
} = {}) {
  const lineups = {
    home: [{ slot: 1, playerId: "h", position }],
    away: [
      { slot: 0, playerId: "g", position: "GK" },
      { slot: 1, playerId: "d", position: marker },
    ],
  } as MatchLineups;
  const events = [
    ...(off ? [{ type: "redCard", side: "away", t: 0, seq: 0, playerId: "d" }] : []),
    { type: cross ? "cross" : "longBall", side: "home", t: 1.5, seq: 1, playerId: "c" },
    { type: "shot", shotKind: kind, side: "home", t: 1.5, seq: 2, playerId: "h" },
    {
      type: error ? "keeperError" : "miss",
      side: "home",
      t: earlyMiss ? 2.7 : 3.5,
      seq: 3,
      ...(post ? { woodwork: "bar" } : {}),
    },
  ] as MatchEvent[];
  const frames: PositionFrame[] = Array.from({ length: 11 }, (_, i) => ({
    t: i / 2,
    home: [0, 0, 960, 340],
    away: [960, 340, 960, 340 + 10 * gap + (closing && i < 5 ? 20 : 0)],
    ball: i <= 3 ? [900, 150] : i === 4 ? [935, 260] : [960 + Math.min(i - 5, 2) * 45, 340],
    ballHeight: i === 3 ? high : i === 4 ? Math.round(high / 2) : 0,
  }));
  if (fast) {
    frames[5]!.ball = [960, 390];
    frames[6]!.ball = [1020, 390];
  }
  if (earlyMiss) frames[6]!.ball = [1062, 390];
  const raw = clipActions(events, lineups, { start: 0, end: 5 });
  const before = structuredClone(raw);
  const replay = alignActions(raw, frames, 0.5);
  expect(raw).toEqual(before);
  const m = motionWindow(events, lineups, frames, 0.5, 2, swapped);
  return {
    a: m.actions.find((a) => a.variant === 2)!,
    r: replay.find((a) => a.variant === 2)!,
    m,
    frames,
  };
}

it("orta ve şut aynı anda kaydedilse de alınla temas topun gelişinde, canlı ve tekrarda aynıdır", () => {
  const { a, r, m, frames } = play();
  const p = a.drive!;
  expect(a.air).toEqual(r.air);
  expect(a.air?.kind).toBe("header");
  expect(a.air?.release).toBe(2.5);
  expect(p.cross?.start).toBe(1.5);
  expect(driveHeight(p, 1.5)).toBeCloseTo(3.4);
  expect(drivePosition(p, 1.5, 1)).toEqual([37.5, -19]);
  expect(drivePosition(p, 3.5, 1)).toEqual([52.5, 0]);
  expect(driveHeight(p, 3.5)).toBeCloseTo(p.height);
  for (const t of [2.49999, 2.5, 2.50001]) {
    const [x, z] = shotPosition(m.actions, t, 0, 0, false);
    expect(x).toBeCloseTo(a.air!.x, 3);
    expect(z).toBeCloseTo(a.air!.z, 3);
    expect(m.height(t, frames[5]!)).toBeCloseTo(a.air!.height, 3);
  }
  const clock = contactClock();
  clock(m.actions, 2.43, true);
  expect(clock(m.actions, 2.58, false)?.t).toBe(2.5);
  expect(clock(m.actions, 2, true)).toBeUndefined();
});

it("devre değişimi sıçramayı, topu, markaj koşusunu ve dönüşü birlikte çevirir", () => {
  const { a, m } = play({ gap: 12, swapped: true });
  const { r } = play({ gap: 12 });
  expect(a.air?.marker?.jump).toBeGreaterThan(0);
  for (const t of [1.7, 2.47, 2.5, 2.91]) {
    const [x, z] = drivePosition(r.drive!, t, 1);
    const [u, v] = shotPosition(m.actions, t, 0, 0, true);
    expect(u).toBeCloseTo(-x);
    expect(v).toBeCloseTo(-z);
    const normal = airStep([r], "away", 1, t, 43.5, 12)!;
    const flipped = airStep([a], "away", 1, t, -43.5, -12)!;
    expect(flipped.cx).toBeCloseTo(-normal.cx);
    expect(flipped.cz).toBeCloseTo(-normal.cz);
  }
  expect(airStep([a], "away", 0, 2.5, 0, 0)).toBeUndefined();
  expect(airStep([a], "away", 1, 5.5, 0, 0)).toBeUndefined();
});

it("stoper ve öne çıkan orta saha daha sıkı savunur, kaleci ve kırmızı kartlı oyuncu markaja alınmaz", () => {
  const close = play({ marker: "DM", closing: true }).a.air!.marker!;
  const guard = play({ marker: "DM" }).a.air!.marker!;
  expect(close.jump).toBeGreaterThan(guard.jump);
  expect(play({ off: true }).a.air!.marker).toBeUndefined();
  const far = play({ gap: 28 }).a.air!.marker!;
  expect(far.jump).toBe(0);
  expect(Math.hypot(far.x - far.from.x, far.z - far.from.z)).toBeLessThanOrEqual(
    6.5 * (2.5 - far.start) + 0.001,
  );
});

it("yalnızca motorun seçtiği vole uygun mevkide boş ve yüksek bir ortada makasa dönüşür", () => {
  const volley = { kind: "volley" };
  expect(play(volley).a.air?.kind).toBe("scissor");
  for (const option of [
    { gap: 1 },
    { high: 21 },
    { cross: false },
    { position: "CB" },
    { gap: 4, position: "RW" },
    { off: true },
  ]) {
    expect(play({ ...volley, ...option }).a.air?.kind).toBe("volley");
  }
  expect(play({ kind: "foot" }).a.air).toBeUndefined();
  expect(play({ kind: "bicycle" }).a.air).toBeUndefined();
  expect(play({ high: 0 }).a.air?.striker).toBeUndefined();
});

it("erken yazılmış auta giden kafada 15 kare/sn yayında temas atlanmaz", () => {
  const { a, m } = play({ earlyMiss: true });
  const p = a.drive!;
  expect(p.end).toBe(3);
  expect(drivePosition(p, p.end, 1)[0]).toBeCloseTo(53.7);
  for (let i = 0; i < 100; i++) {
    const clock = contactClock();
    const now = p.release - (0.2 * i) / 100;
    clock(m.actions, now, true);
    const shown = clock(m.actions, now + 0.2, false)?.t ?? now + 0.2;
    expect(Math.min(Math.abs(now - p.release), Math.abs(shown - p.release))).toBeLessThan(0.01201);
  }
});

it("direkte ve yükseklik kaydı eksikken eski top yolunu koruyup karşı sıçramayı oynatır", () => {
  for (const option of [{ post: true }, { high: 0 }, { error: true }]) {
    const { a } = play(option);
    expect(a.drive).toBeUndefined();
    expect(a.air?.striker).toBeUndefined();
    const t = a.air!.release;
    expect(airStep([a], "home", 1, t, 0, 0)).toBeUndefined();
    expect(airStep([a], "away", 1, t, 0, 0)?.jump).toBeGreaterThan(0);
  }
});

it("iki örnek arasında alıcının yanından geçen hızlı ortayı baş hizasında yakalar", () => {
  const { a } = play({ fast: true });
  expect(a.air?.release).toBeGreaterThan(2);
  expect(a.air?.release).toBeLessThan(2.5);
  expect(a.air?.marker?.jump).toBeGreaterThan(0);
  expect(a.drive?.cross?.height).toBeGreaterThan(1.8);
});
