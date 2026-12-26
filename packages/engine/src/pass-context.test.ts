import { describe, expect, it } from "vitest";
import type { PendingEvent } from "./context";
import { meetingPoint } from "./meeting";
import { breakAdvantage, repeatLink } from "./pass-context";
import { openPlayReceiver } from "./pass-options";
import { Rng } from "./rng";
import { simulateMatch } from "./simulate";
import { buildTeam } from "./team";
import { makeBalancedTeams } from "./test-helpers";

const zone = { band: 2, lane: 1 } as const;
const out: PendingEvent = {
  side: "home",
  playerId: "a",
  targetPlayerId: "b",
  type: "pass",
  zone: 4,
  t: 3,
  period: 0,
  xg: null,
};
const back: PendingEvent = { ...out, t: 6, playerId: "b", targetPlayerId: "a" };
const [home, away] = makeBalancedTeams("movement-test", 2);

describe("Pas zinciri", () => {
  it("tek verkaçı, bölge değiştirmeyi ve duran topu tekrar saymaz", () => {
    expect(repeatLink([out], zone, zone)).toBe(false);
    expect(repeatLink([out, back], zone, zone)).toBe(true);
    expect(repeatLink([out, back], zone, { ...zone, band: 3 })).toBe(false);
    expect(repeatLink([out, { ...back, period: 1 }], zone, zone)).toBe(false);
    expect(repeatLink([out, { ...back, type: "foul" }, back], zone, zone)).toBe(false);
    expect(repeatLink([out, { ...back, t: 12 }], zone, zone)).toBe(false);
  });
  it("baskı yokken aynı ikili yerine başka alıcı arar, ek kura çekmez", () => {
    const a = buildTeam(home!, "home"),
      d = buildTeam(away!, "away");
    d.sentOffAt.fill(0, 1);
    function pick(loop: boolean) {
      const rng = new Rng("link");
      let count = 0;
      for (let i = 0; i < 500; i++)
        if (openPlayReceiver(a, d, zone, zone, 7, 6, false, rng, 3, loop) === 6) count++;
      return { count, next: rng.next() };
    }
    const first = pick(false),
      second = pick(true);
    expect(second.count).toBeLessThan(first.count / 2);
    expect(first.next).toBe(second.next);
  });
  it("kontrada boşalan hattı ve oyundan çıkan koşucuları hesaba katar", () => {
    const a = buildTeam(home!, "home"),
      d = buildTeam(away!, "away");
    d.sentOffAt.fill(0, 1);
    expect(breakAdvantage(a, d, 0.35, 0.5, 3)).toBe(true);
    a.sentOffAt.fill(0, 1);
    expect(breakAdvantage(a, d, 0.35, 0.5, 3)).toBe(false);
  });
  it("ters yöne koşan alıcıya anında yön değiştirtmez ve iki kanadı aynalar", () => {
    const [x, y] = meetingPoint(10, 8, -5, 0, 7, 6, 20, 10, 0.5, 0.5, 0.5);
    const [u, v] = meetingPoint(95, 60, 5, 0, 7, 6, 85, 58, 0.5, 0.5, 0.5);
    expect(x).toBeLessThan(10);
    expect(x + u).toBeCloseTo(105);
    expect(y + v).toBeCloseTo(68);
  });
  it("ilk yarıda alıcının ulaşamadığı pasları sınırlar", () => {
    const game = simulateMatch(home!, away!, "movement:0", { substitutions: true });
    let passes = 0,
      late = 0;
    for (let i = 0; i < game.events.length - 1; i++) {
      const e = game.events[i]!,
        n = game.events[i + 1]!;
      if (e.t > 2600) break;
      if (
        e.type !== "pass" ||
        !e.targetPlayerId ||
        !n.side ||
        n.side !== e.side ||
        n.playerId !== e.targetPlayerId
      )
        continue;
      const side = n.side,
        slot = game.lineups[side].find((p) => p.playerId === n.playerId)?.slot;
      if (!slot) continue;
      const j = slot * 2;
      let gap = Infinity;
      for (let k = Math.ceil(e.t * 2); k <= Math.round(n.t * 2); k++) {
        const f = game.frames[k]!;
        gap = Math.min(gap, Math.hypot(f.ball[0] - f[side][j]!, f.ball[1] - f[side][j + 1]!));
      }
      passes++;
      if (gap > 13) late++;
    }
    expect(passes).toBeGreaterThan(100);
    expect(late / passes).toBeLessThan(0.06);
  });
});
