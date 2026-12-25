import { describe, expect, it } from "vitest";
import type { MatchLineups, MatchEvent, PositionFrame } from "@kagz/shared";
import { motionWindow } from "./motion";
import { shotPosition, toWorld } from "./clip";
import { playFrame } from "./play-track";
import { groundPlay } from "./duels";

const initial = {
  home: ["g", "a", "b", "c"].map((playerId, slot) => ({ playerId, slot })),
  away: [{ slot: 1, playerId: "d" }],
} as unknown as MatchLineups;
const pass = (
  seq: number,
  t: number,
  playerId: string,
  targetPlayerId: string | null,
): MatchEvent => ({
  seq,
  t,
  side: "home",
  minute: 1,
  type: "pass",
  playerId,
  targetPlayerId,
  zone: null,
  xg: null,
  snapshot: { t, home: [], away: [], ball: [0, 0] },
});
const source = pass(5, 0.5, "a", "b");
const next = pass(6, 1.5, "b", "c");
function sample(delay = 0, press = 70, back = false, interval = 0.5) {
  const frames: PositionFrame[] = Array.from({ length: Math.round(4 / interval) + 1 }, (_, i) => {
    const t = i * interval;
    const u = Math.max(0, Math.min(1, t - 0.5)),
      v = Math.max(0, Math.min(1, t - 1.5 - delay));
    return {
      t,
      home: [0, 0, 344, 340, 503, 344, 500, 490],
      away: [1040, 340, 503, 344 + press],
      ball: [350 + 150 * u - (back ? 150 * v : 0), 340 + (back ? 0 : 150 * v)],
    };
  });
  const events = [source, { ...next, t: next.t + delay, targetPlayerId: back ? "a" : "c" }];
  const show = (swap = false) => motionWindow(events, initial, frames, interval, 1, swap);
  return { frames, events, show };
}
describe("Gerçek pas zinciri", () => {
  it.each([0.25, 0.5])(
    "tek pası arada bekletmeden bağlar, iki yönde de tek temas vardır (%s sn)",
    (interval) => {
      const { show, events, frames } = sample(0, 70, false, interval);
      const raw = JSON.stringify({ events, frames });
      for (const swap of [true, false]) {
        const { actions, contacts } = show(swap);
        const a = actions.find((a) => a.variant === 6)!;
        expect(a.kick?.pass).toBe("first");
        expect(contacts.some((c) => c.player.slot === 2)).toBe(false);
        const p = a.preparation!;
        expect(p.ready).toBeCloseTo(1.5);
        const at = (delta: number) => {
          const [x, z] = toWorld(...playFrame(frames, 1.5 + delta, interval)!.ball);
          return shotPosition(actions, 1.5 + delta, swap ? -x : x, swap ? -z : z, swap);
        };
        expect(at(0)[0]).toBeCloseTo(swap ? 2.5 : -2.5);
        // Top kendi yolunda yavaşlayarak gelir: ne durup bekler ne de ayağa doğru atlar.
        const delta = Math.abs(at(-0.04)[0] - at(0)[0]);
        expect(delta).toBeGreaterThan(0.32);
        const ratio = Math.abs(at(-0.08)[0] - at(-0.04)[0]) / delta;
        expect(ratio).toBeGreaterThanOrEqual(1);
        expect(ratio).toBeLessThan(1.5);
        expect(Math.abs(at(0.05)[1] - at(0)[1])).toBeGreaterThan(0.4);
        expect(a.stance?.x).toBeCloseTo(at(0)[0]);
      }
      expect(JSON.stringify({ events, frames })).toBe(raw);
    },
  );
  it("kontrollü pasta yeni yöne açılır, pres gelince topu rakipten uzak ayağında tutar", () => {
    const free = sample(1);
    const plan = free.show();
    expect(plan.actions.find((a) => a.variant === 6)?.kick?.pass).toBe("open");
    const touch = plan.contacts.find((c) => c.player.slot === 2)!;
    expect(touch.lead?.[1]).toBeGreaterThan(1);
    const tight = sample(1, 11)
      .show()
      .contacts.find((c) => c.player.slot === 2)!;
    const other = sample(1, -11)
      .show()
      .contacts.find((c) => c.player.slot === 2)!;
    expect(tight.lead).toBeUndefined();
    expect(other.foot).toBe(-tight.foot);
    expect(groundPlay(free.frames[3]!, plan.contacts, 1.5, 0).cues.home[2]?.kind).toBe("control");
  });
  it("duvar pasını ayağa alır, sabit topa tek pas demez", () => {
    const { actions, contacts } = sample(0.5, 70, true).show();
    expect(actions.find((a) => a.variant === 6)?.kick?.pass).toBe("return");
    expect(contacts.find((c) => c.player.slot === 2)?.lead).toBeUndefined();
  });
  it("alıcının önünden geçen topu ters yöndeki iade pası saymaz", () => {
    const { show, frames } = sample(0, 70, true);
    for (const frame of frames) if (frame.t > 1.5) frame.ball = [500 + 130 * (frame.t - 1.5), 340];
    const { actions, contacts } = show();
    expect(actions.find((a) => a.variant === 6)?.kick?.pass).toBeUndefined();
    expect(contacts.find((c) => c.player.slot === 2)?.kind).toBe("control");
  });
  it("kimlik, takım, yükseklik ve eksik yayın tamponu denetimlerini atlamaz", () => {
    for (const patch of [
      { side: "away" as const },
      { targetPlayerId: null },
      { playerId: "a" },
      { type: "dribble" as const },
    ]) {
      const { events, show } = sample();
      events[1] = { ...next, ...patch };
      expect(show().actions.some((a) => a.kick?.pass)).toBe(false);
    }
    const { frames, show } = sample();
    frames[2]!.ballHeight = 7;
    expect(show().actions.some((a) => a.kick?.pass === "first")).toBe(false);
    frames[2]!.ballHeight = 0;
    frames.length = 4;
    expect(show().actions.some((a) => a.kick?.pass)).toBe(false);
  });
});
