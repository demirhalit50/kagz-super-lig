import { expect, it } from "vitest";
import { trialMatch } from "@/mocks/trial";
import { frameStats } from "./trial-run";
import { describePlay, playFrame } from "./play-track";
import { motionWindow } from "./motion";
import { openingFrame, LINEUP_AT } from "./opening-trial";
import { ACTION_LEAD } from "./clip";
import { chooseKind } from "./shot-kinds";

it("aynı kurgusal maç ve pozisyon lig verisi olmadan yeniden üretilir", () => {
  const a = trialMatch(),
    b = trialMatch();
  expect(a.lineups.home).toHaveLength(11);
  expect(a.lineups.away).toHaveLength(11);
  expect(a.events.filter((e) => e.type === "goal").length).toBeGreaterThan(0);
  expect(a.frames.length).toBeGreaterThan(9000);
  expect(a.score).toEqual(b.score);
  expect(a.frames[760]).toEqual(b.frames[760]);
  expect(a.events.filter((e) => e.type === "goal")).toEqual(
    b.events.filter((e) => e.type === "goal"),
  );
}, 30000);

it("zaman aralıklarından gerçek ortalamayı ve yavaş kareleri hesaplar", () => {
  const gaps = [...Array<number>(18).fill(10), 50, 170];
  expect(frameStats(gaps)).toEqual({ fps: 50, p95: 50 });
  expect(frameStats([])).toEqual({ fps: 0, p95: 0 });
});

it("seremonide 22 oyuncu iki ayrı sıra oluşturur", () => {
  const f = openingFrame(LINEUP_AT);
  expect(f.home).toHaveLength(22);
  expect(f.away).toHaveLength(22);
  expect(new Set([...f.home, ...f.away].filter((_, i) => i % 2 === 0)).size).toBe(22);
});
it("taslak maç: santra, yön değiştirme, baskı, korner ve aut kayıt zamanını korur", () => {
  const { frames, events, lineups } = trialMatch();
  const original = JSON.stringify(frames.slice(0, 200));
  describePlay(frames, events, lineups, true);
  const at = (t: number) => playFrame(frames, t, 0.5)!;
  for (let n = 0; n <= 60; n++) expect(at(n / 60).ball).toEqual([525, 340]);
  const pass = motionWindow(events, lineups, frames, 0.5, 19, false).actions.find(
    (a) => a.side === "away" && a.slot === 2 && a.kind === "kick" && a.t > 18,
  )!;
  expect(pass.t + ACTION_LEAD.kick).toBeCloseTo(19);
  expect(pass.launch!.dx).toBeLessThan(0);
  let back = 0;
  for (let n = 1; n <= 90; n++) {
    const t = 16 + n / 30;
    back += Math.max(0, at(t).away[4]! - at(t - 1 / 30).away[4]!);
  }
  expect(back).toBeLessThan(3);
  expect(at(20).ball[0]).toBeCloseTo(307, 0);
  const duel = at(41);
  expect(Math.hypot(duel.home[12]! - duel.ball[0], duel.home[13]! - duel.ball[1])).toBeLessThan(8);
  expect(at(59).hidden).toBe(true);
  for (let n = 0; n < 72; n++) {
    const f = at(88.8 + n / 30);
    expect(f.locked).toBe(true);
    expect(f.ball).toEqual(at(88.8).ball);
  }
  expect(at(91.4).ball[0]).toBeGreaterThan(48);
  expect(JSON.stringify(frames.slice(0, 200))).toBe(original);
}, 30000);

it("açılı plase, dış ayak ve düşen vuruş farklı yaklaşmalardan seçilir", () => {
  const s = {
    foot: 1,
    power: 0.86,
    distance: 17,
    height: 1.5,
    freeKick: false,
    penalty: false,
    speed: 4,
    lateral: 1,
    offset: 0.1,
    nearest: 3,
    angle: 0.25,
    seed: 0.01,
    duration: 0.8,
  };
  expect(chooseKind(s, 0.2)).toBe("finesse");
  expect(chooseKind({ ...s, height: 0.32 }, 0.2)).toBe("outside");
  expect(chooseKind({ ...s, angle: 0.06 }, 0.2)).toBe("dip");
});
