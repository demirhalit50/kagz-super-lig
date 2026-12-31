import {
  checkRange,
  insideArea,
  meetDelivery,
  runner,
  shotReady,
  restartRunner,
} from "./shot-control";
import type { MatchContext } from "./context";
import type { PositionFrame } from "@kagz/shared";
import { expect, it } from "vitest";
import { shotOpening } from "./pitch-reading";

it("merkezdeki blok uzak köşeyi açık bırakabilir", () => {
  expect(shotOpening([85, 34], [[100, 34]], 0)).toBe(true);
  expect(
    shotOpening(
      [85, 34],
      [
        [100, 34],
        [100, 32],
        [100, 36],
      ],
      0,
    ),
  ).toBe(false);
});

it("yakın baskı, dar açı, uzak mesafe ve altıpas şut teşviki almaz", () => {
  expect(shotOpening([88, 34], [], 0)).toBe(true);
  expect(shotOpening([88, 34], [[90, 35]], 0.95)).toBe(false);
  expect(shotOpening([96, 45], [], 0)).toBe(false);
  expect(shotOpening([79, 34], [], 0)).toBe(false);
  expect(shotOpening([101, 34], [], 0)).toBe(false);
});

it("orta saha şutu iki yönde de engellenir, top gelmeden vuruş seçilmez", () => {
  const f: PositionFrame = {
    t: 0,
    home: [40, 340, 546, 303],
    away: [986, 336, 504, 377],
    ball: [590, 308],
  };
  expect(shotReady(f, "home", 1, true)).toBe(false);
  expect(shotReady({ ...f, ball: [460, 372] }, "away", 1, false)).toBe(false);
  f.home[2] = 864;
  f.home[3] = 340;
  f.away[2] = 186;
  f.away[3] = 340;
  expect(shotReady({ ...f, ball: [807, 340] }, "home", 1, true)).toBe(false);
  expect(shotReady({ ...f, ball: [879, 340] }, "home", 1, true)).toBe(false);
  expect(shotReady({ ...f, ball: [878, 340] }, "home", 1, true)).toBe(true);
  expect(shotReady({ ...f, ball: [870, 340] }, "home", 1, true)).toBe(true);
  expect(shotReady({ ...f, ball: [180, 340] }, "away", 1, true)).toBe(true);
  expect(shotReady({ ...f, ball: [790, 340], home: [40, 340, 785, 340] }, "home", 1, true)).toBe(
    false,
  );
  expect(shotReady({ ...f, ball: [790, 340], home: [40, 340, 785, 340] }, "home", 1, false)).toBe(
    true,
  );
});

it("ortada pasör, ceza sahasına uzak oyuncu ve kırmızı kartlı oyuncu seçilmez", () => {
  const home = [40, 340, 945, 310, 465, 332, 940, 340, 880, 370, ...Array(12).fill(300)];
  const sentOffAt = Array(11).fill(Infinity);
  sentOffAt[3] = 5;
  const ctx = {
    pos: "home",
    holder: 1,
    subs: [],
    t: 20,
    lab: { frame: { home } },
    cfg: { trialShotControl: true },
    teams: { home: { sentOffAt, ps: { crossType: "early" } } },
  } as unknown as MatchContext;
  expect(runner(ctx, 2)).toBe(4);
  expect(runner(ctx, 3)).toBe(4);
  sentOffAt[4] = 5;
  expect(runner(ctx, -1)).toBe(-1);
  expect(restartRunner(ctx, 8)).toBe(2);
  ctx.cfg.trialShotControl = false;
  expect(runner(ctx, 2)).toBe(2);
});

it("yedek, sahaya girdiği anda önceki oyuncunun konumundan şut atamaz veya orta alamaz", () => {
  const frame = {
    t: 7,
    home: [32, 340, 890, 340, 920, 340, ...Array(16).fill(300)],
    ball: [890, 340],
  };
  const ctx = {
    pos: "home",
    holder: 1,
    t: 7,
    zone: { band: 4, lane: 1 },
    subs: [
      { slot: 1, side: "home", t: 7 },
      { slot: 2, side: "home", t: 7 },
    ],
    cfg: { trialShotControl: true },
    lab: { frame },
    teams: { home: { ps: { crossType: "early" }, sentOffAt: Array(11).fill(Infinity) } },
  } as unknown as MatchContext;
  const w = { shot: 2, pass: 1, cross: 1, dribble: 1 };
  checkRange(ctx, w);
  expect(w.shot).toBe(0);
  expect(w.cross).toBe(0);
  expect(w.pass).toBe(1);
  expect(w.dribble).toBe(1);
  ctx.t++;
  expect(runner(ctx, 2)).toBe(2);
});

it("yerden orta için dar açıdaki oyuncu yerine geriden gelen koşucuyu arar", () => {
  const home = [40, 340, 900, 80, 965, 345, 920, 340, ...Array(14).fill(300)];
  const ps = { crossType: "early" };
  const c = {
    holder: 1,
    pos: "home",
    t: 30,
    subs: [],
    cfg: { trialShotControl: true },
    lab: { frame: { home } },
    teams: { home: { ps, sentOffAt: Array(11).fill(Infinity) } },
  } as unknown as MatchContext;
  expect(runner(c, 2)).toBe(2);
  ps.crossType = "lowCross";
  expect(runner(c, 2)).toBe(3);
});

it("orta hedefine yazılmak yetmez, temas ve yükseklik aynı karede doğrulanır", () => {
  const f = { home: [0, 0, 921, 340], ball: [925, 340], ballHeight: 19 };
  const contact = { owner: -1, sync: () => undefined };
  const c = {
    pos: "home",
    holder: 1,
    t: 10,
    limit: 11,
    cfg: { trialBalance: false },
    possessionTime: { home: 0, away: 0 },
    lab: { frame: f, contact },
    keyframes: [{}],
    zone: { band: 4, lane: 1 },
  } as unknown as MatchContext;
  expect(meetDelivery(c, 1.85, false)).toBe(false);
  expect(c.t).toBe(11);
  c.t = 10;
  contact.owner = 1;
  expect(meetDelivery(c, 1.85, false)).toBe(true);
  expect(meetDelivery(c, 0, false)).toBe(false);
  f.home[2] = 900;
  expect(meetDelivery(c, 1.85, false)).toBe(false);
});

it("ceza sahası çizgisi iki yönde de içeride, bir desimetre ilerisi dışarıda", () => {
  for (const side of ["home", "away"] as const) {
    const x = (depth: number) => (side === "home" ? 1050 - depth : depth);
    expect(insideArea(side, x(165), 340)).toBe(true);
    expect(insideArea(side, x(166), 340)).toBe(false);
    expect(insideArea(side, x(110), 541)).toBe(true);
    expect(insideArea(side, x(110), 542)).toBe(false);
    expect(insideArea(side, x(-1), 340)).toBe(false);
  }
});

it("havadan ortada uzaktaki hedef yerine merkeze yetişen koşucuyu seçer", () => {
  const home = [40, 340, 945, 85, 791, 490, 930, 345, ...Array(14).fill(300)];
  const ctx = {
    holder: 1,
    pos: "home",
    t: 30,
    subs: [],
    cfg: { trialShotControl: true, trialBalance: true },
    lab: { frame: { home }, contact: { owner: 1 } },
    teams: { home: { ps: { crossType: "early" }, sentOffAt: Array(11).fill(Infinity) } },
  } as unknown as MatchContext;
  expect(runner(ctx, 2)).toBe(3);
  ctx.cfg.trialBalance = false;
  expect(runner(ctx, 2)).toBe(2);
});
