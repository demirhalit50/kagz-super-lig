import type { MatchEvent, PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { followTension } from "@/lib/audio/synth";
import * as mock from "@/mocks/data";
import { crowdTension } from "./crowd-tension";
import { eventCountAt } from "./replay";

const team = (x: number) => Array.from({ length: 11 }, (_, i) => [x, 60 * i + 20]).flat();
const frame = (t: number, ball: [number, number], away = team(1000)): PositionFrame => ({
  t,
  ball,
  home: team(500),
  away,
});
const event = (type: MatchEvent["type"], side: "home" | "away" | null, t = 0, extra = {}) =>
  ({ seq: 0, t, minute: 0, type, side, playerId: null, ...extra }) as MatchEvent;
/** Top `ball`da dururken gerilim. */
const at = (ball: [number, number], events: MatchEvent[], t = 1, away?: number[]) =>
  crowdTension(
    [0, 0.5, 1].map((s) => frame(s, ball, away)),
    0.5,
    events,
    events.length,
    t,
  );

describe("tribün gerilimi", () => {
  const pass = [event("pass", "home")];

  it("orta sahada sakin, kaleye yaklaştıkça artar", () => {
    expect(at([525, 340], pass).home).toBe(0);
    const levels = [640, 760, 850, 930, 1000].map((x) => at([x, 340], pass).home);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    expect(levels[0]).toBeLessThan(0.1);
    expect(levels[4]).toBeGreaterThan(0.75);
    // Köşe bayrağının dibi kalenin önü kadar tehlikeli değil.
    expect(at([1000, 20], pass).home).toBeLessThan(levels[4]! / 2);
  });

  it("taraf doğru: sağ kale ev sahibinin, sol kale deplasmanın atağı", () => {
    expect(at([960, 340], pass)).toMatchObject({ away: 0 });
    const away = at([90, 340], [event("pass", "away")]);
    expect(away.home).toBe(0);
    expect(away.away).toBeGreaterThan(0.6);
  });

  it("savunma topu kazanınca, kurtarışta ve golden sonra iner; şutta nefes tutulur", () => {
    const danger = at([960, 340], pass).home;
    expect(at([960, 340], [event("tackle", "away")]).home).toBeLessThan(danger / 2);
    expect(at([960, 340], [...pass, event("save", "away")]).home).toBeLessThan(danger / 3);
    expect(at([1050, 340], [event("goal", "home")])).toEqual({ home: 0, away: 0, hush: false });
    expect(at([960, 340], [event("shot", "home", 0.5)]).hush).toBe(true);
  });

  it("karşı karşıya, penaltı, korner ve son dakikalar daha gergin", () => {
    const clear = team(500);
    expect(at([800, 340], pass, 1, clear).home).toBeGreaterThan(at([800, 340], pass).home + 0.2);
    expect(at([940, 340], [event("penalty", "home")]).home).toBeGreaterThanOrEqual(0.9);
    expect(at([1050, 0], [event("corner", "home")]).home).toBeGreaterThanOrEqual(0.55);
    // Uzayan duraklamada beklenti söner.
    const corner = [event("corner", "home")];
    const waiting = crowdTension([frame(0, [1050, 0])], 0.5, corner, 1, 60).home;
    expect(waiting).toBeLessThan(0.2);
    const late = (goals: number) => {
      const events = Array.from({ length: goals }, () => event("goal", "home"));
      events.push(event("halfTime", null, 2700), event("pass", "home", 5300));
      return crowdTension([frame(0, [850, 340])], 0.5, events, events.length, 5350).home;
    };
    expect(late(1)).toBeGreaterThan(late(3) * 1.2);
  });

  it("yumuşatma: 0,8 sn'de yükselir, 2,5 sn'de iner", () => {
    const run = (from: number, to: number, seconds: number) => {
      let v = from;
      for (let s = 0; s < seconds - 1e-6; s += 0.1) v = followTension(v, to, 0.1);
      return v;
    };
    expect(run(0, 1, 0.8)).toBeCloseTo(0.95, 2);
    expect(run(1, 0, 0.8)).toBeGreaterThan(0.35);
    expect(run(1, 0, 2.5)).toBeCloseTo(0.05, 2);
  });

  it("gerçek maçta gol öncesi yükselir, golü yiyenin değil atanın atağıdır", () => {
    const played = mock.fixturesWithScores().filter((f) => f.score && f.score.home + f.score.away);
    const { frames, frameInterval: interval } = mock.matchReplay(played[0]!);
    const { events } = mock.getResult(played[0]!);
    const level = (t: number) => crowdTension(frames, interval, events, eventCountAt(events, t), t);
    let sum = 0;
    let n = 0;
    for (let t = 0; t < frames.length * interval; t += 5) {
      const v = level(t);
      sum += Math.max(v.home, v.away);
      n++;
    }
    const average = sum / n;
    expect(average).toBeLessThan(0.3);
    const goals = events.filter((e) => e.type === "goal" && e.side);
    for (const g of goals) {
      const peak = Math.max(...[0.3, 1, 2, 3].map((b) => level(g.t - b)[g.side!]));
      expect(peak).toBeGreaterThan(average * 2);
    }
  });
});
