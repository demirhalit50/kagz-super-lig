import { expect, it } from "vitest";
import { trialMatch, trialByVersion } from "@/mocks/trial";
import { trialApproach } from "./trial-motion";
import { frameStats, trialShots } from "./trial-run";
import { describePlay, playFrame } from "./play-track";
import { motionWindow } from "./motion";
import { openingFrame, LINEUP_AT } from "./opening-trial";
import { ACTION_LEAD, clipActions } from "./clip";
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

import { halfPlan } from "@/mocks/trial";
import { trialMotion } from "./trial-motion";
import { DEFAULT_INSTRUCTIONS } from "@kagz/shared";
it("yeni kararlar aynı oyuncularla farklı hücumlar üretir ve ilk yarı geleceği okumaz", () => {
  const old = trialMatch(),
    m = trialMatch(true);
  expect(m.lineups).toEqual(old.lineups);
  expect(m.events.filter((e) => e.type === "pass").map((e) => e.targetPlayerId)).not.toEqual(
    old.events.filter((e) => e.type === "pass").map((e) => e.targetPlayerId),
  );
  const end = m.events.findIndex((e) => e.type === "halfTime");
  expect(end).toBeGreaterThan(0);
  expect(halfPlan(m.events, "home", DEFAULT_INSTRUCTIONS)).toEqual(
    halfPlan(m.events.slice(0, end), "home", DEFAULT_INSTRUCTIONS),
  );
  const { frames, events, lineups } = m;
  describePlay(frames, events, lineups, true);
  const move = trialMotion(frames, 0.5, events);
  let changed = 0;
  for (let i = 0; i < frames.length; i += 2) {
    const f = playFrame(frames, i * 0.5, 0.5)!;
    const before = f.ball;
    move(f, i * 0.5);
    if (before !== f.ball) {
      changed++;
      expect(f.locked || f.hidden || f.loft).toBeFalsy();
      expect(Math.hypot(f.ball[0] - before[0], f.ball[1] - before[1])).toBeLessThan(13);
    }
  }
  expect(changed).toBeGreaterThan(10);
}, 60000);

it("dengeli taslakta aynı kadro ve tohumla V5.3'e göre daha az pas ve daha çok şut", () => {
  const previous = trialMatch(true, "balanced", false);
  const next = trialMatch(true, "balanced", true);
  expect(next.lineups).toEqual(previous.lineups);
  expect(next.meta.seed).toEqual(previous.meta.seed);
  const count = (match: typeof next, kind: "shot" | "pass") =>
    match.events.filter((e) => e.type === kind).length;
  expect(count(next, "shot")).toBeGreaterThan(count(previous, "shot"));
  expect(count(next, "pass")).toBeLessThan(count(previous, "pass"));
}, 60000);

it("V5.5 tek başına çalışır ve eski sürümün kararları tekrar üretilebilir", () => {
  const previous = trialByVersion("v54", "direct");
  const match = trialByVersion("v55", "direct");
  const same = trialByVersion("v55", "direct");
  const old = trialMatch(true, "direct", true);
  expect(previous.events).toEqual(old.events);
  expect(match.lineups).toEqual(previous.lineups);
  expect(match.meta.seed).toBe(previous.meta.seed);
  expect(match.events).toEqual(same.events);
  const shots = trialShots(match.events);
  expect(shots.length).toBeGreaterThan(0);
  expect(shots.every((s) => Number.isFinite(s.distance) && s.depth !== undefined)).toBe(true);
  expect(shots.filter((s) => s.distance > 35).length).toBeLessThan(
    trialShots(previous.events).filter((s) => s.distance > 35).length,
  );
}, 90000);

it("V5.6 ortada ve duran topta fiziksel teması bekler", () => {
  const match = trialByVersion("v56", "wings");
  const shots = trialShots(match.events, match.lineups);
  expect(shots.some((s) => s.kind === "header")).toBe(true);
  expect(shots.some((s) => s.kind === "foot")).toBe(true);
  expect(shots.length).toBe(match.stats.shots.home + match.stats.shots.away);
  for (const shot of shots) {
    expect(shot.gap).toBeLessThanOrEqual(1.5);
    if (shot.kind === "header") expect(shot.height).toBeGreaterThan(1.4);
    if (shot.kind === "foot") {
      expect(shot.height).toBeLessThanOrEqual(0.4);
      expect(shot.distance).toBeLessThanOrEqual(34.5);
    }
  }
}, 60000);

it("V5.7 iki yönde de şutları fiziksel temasla kaydeder", () => {
  const match = trialByVersion("v57", "wings");
  const shots = trialShots(match.events, match.lineups);
  expect(shots.some((s) => s.kind === "header")).toBe(true);
  for (const s of shots) {
    expect(s.gap).toBeLessThanOrEqual(1.5);
    if (s.kind === "header") expect(s.height).toBeGreaterThan(1.4);
    if (s.kind === "foot" || s.kind === "freeKick") expect(s.distance).toBeLessThanOrEqual(35);
  }
}, 60000);

it("V5.8 seken topa temas eder ve kaleci ikinci vuruştan sonra tepki verir", () => {
  const { frames, events, lineups } = trialByVersion("v58", "direct");
  const i = events.findIndex(
    (e, j) => e.type === "shot" && events[j - 1]?.type === "save" && events[j + 1]?.type === "save",
  );
  expect(i).toBeGreaterThan(0);
  const shot = events[i]!;
  expect(shot.t - events[i - 1]!.t).toBeLessThanOrEqual(2);
  const contact = trialShots(events, lineups).find((s) => s.t === shot.t)!;
  expect(contact.gap).toBeLessThanOrEqual(1.4);
  expect(contact.height).toBe(0);
  const shifted = events.map((e) => (e === shot ? { ...e, t: events[i - 1]!.t + 2.5 } : e));
  const window = { start: shot.t - 4, end: shot.t + 4 };
  const late = clipActions(shifted, lineups, { ...window, reboundWindow: 2.5 });
  expect(late.some((a) => a.reboundShot === shot.seq)).toBe(true);
  const classic = clipActions(shifted, lineups, window);
  expect(classic.some((a) => a.reboundShot === shot.seq)).toBe(false);
  const { actions } = motionWindow(events, lineups, frames, 0.5, Math.floor(shot.t), true);
  trialApproach(actions, frames, 0.5, true, true);
  const save = actions.find((a) => a.shotSeq === shot.seq)!;
  expect(save.followUp).toBe(true);
  expect(save.reactAt).toBeGreaterThan(save.flight!.release);
  expect(save.reactAt).toBeLessThan(save.t + ACTION_LEAD[save.kind]);
}, 60000);

it("V5.9 görsel ayak ayarı maçın kararlarını değiştirmez", () => {
  const prev = trialByVersion("v58", "balanced");
  const next = trialByVersion("v59", "balanced");
  expect(next.score).toEqual(prev.score);
  expect(next.events).toEqual(prev.events);
}, 90000);

it("V6.0 pres altında her iki kalede temas sınırını korur", () => {
  const match = trialByVersion("v60", "press");
  const shots = trialShots(match.events, match.lineups);
  expect(shots.length).toBe(match.stats.shots.home + match.stats.shots.away);
  expect(new Set(shots.map((s) => s.side)).size).toBe(2);
  for (const s of shots) {
    expect(s.gap).toBeLessThanOrEqual(1.5);
    if (s.kind === "foot") expect(s.distance).toBeLessThanOrEqual(34.5);
    if (s.kind === "header") expect(s.height).toBeGreaterThan(1.4);
  }
}, 60000);
