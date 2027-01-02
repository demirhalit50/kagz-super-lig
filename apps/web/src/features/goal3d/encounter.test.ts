import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { fixturesWithScores, matchDetail, matchReplay } from "@/mocks/data";
import { mirrorFrame } from "../match/replay";
import { groundPlay, planDuels } from "./duels";
import { describePlay, playFrame, trackOf } from "./play-track";
import { spacePlayers } from "./spacing";

const H = 1 / 30;
const lineups = Object.fromEntries(
  ["home", "away"].map((side) => [
    side,
    Array.from({ length: 11 }, (_, slot) => ({ slot, playerId: side + slot, position: "CM" })),
  ]),
) as unknown as MatchLineups;

/** Topu süren ev sahibi 9 numaralı yuva, `(x, y)`de bekleyen deplasman 5. */
function match(type: "dribble" | "tackle", x: number, y: number) {
  const frames: PositionFrame[] = Array.from({ length: 41 }, (_, i) => {
    const t = i / 2;
    const home = Array.from({ length: 11 }, (_, s) => [60 + 20 * s, 60]).flat();
    const away = Array.from({ length: 11 }, (_, s) => [980 - 20 * s, 620]).flat();
    const run = 300 + 35 * Math.min(t, 11);
    home.splice(18, 2, run, 340);
    away.splice(10, 2, x, y);
    // Kapılan top 12. saniyede savunmacının ayağından uzağa gider.
    const gone = Math.max(0, t - 11);
    return { t, home, away, ball: [run + 6 - 60 * gone, 340] };
  });
  const own = type === "dribble";
  const event = {
    seq: 4,
    t: 9,
    minute: 1,
    type,
    side: own ? "home" : "away",
    playerId: own ? "home9" : "away5",
    targetPlayerId: own ? "away5" : "home9",
    zone: null,
    xg: null,
    snapshot: frames[18],
  } as unknown as MatchEvent;
  const events = [event];
  describePlay(frames, events, lineups);
  return { frames, events, scenes: trackOf(frames, 0.5).encounters };
}
const gapAt = (f: PositionFrame) =>
  Math.hypot(f.home[18]! - f.away[10]!, f.home[19]! - f.away[11]!) / 10;

describe("Çalım ve müdahalede buluşma", () => {
  it.each(["dribble", "tackle"] as const)("%s: uzaktaki savunmacı yan yana gelir", (type) => {
    const { frames, scenes } = match(type, 660, 385);
    expect(scenes).toHaveLength(1);
    const e = scenes[0]!;
    expect(gapAt(frames[Math.round(e.t * 2)]!)).toBeGreaterThan(1.8);
    const gap = gapAt(playFrame(frames, e.t)!);
    expect(gap).toBeGreaterThan(0.6);
    expect(gap).toBeLessThan(1.4);
    // Koşarak gelir ve döner: hiçbir anda sıçramaz, sahne bitince kayıttaki yerindedir.
    let last = playFrame(frames, e.start - 0.5)!;
    for (let t = e.start - 0.5 + H; t < Math.min(e.end + 0.5, 19); t += H) {
      const f = playFrame(frames, t)!;
      const step = Math.hypot(f.away[10]! - last.away[10]!, f.away[11]! - last.away[11]!);
      expect(step / 10 / H).toBeLessThan(9.5);
      last = f;
    }
  });

  it("yetişilemeyecek kadar uzaktaki savunmacı zorlanmaz", () => {
    expect(match("dribble", 1000, 640).scenes).toEqual([]);
  });

  it("aynı an her zaman aynı kareyi verir, devre arasında aynalanır", () => {
    const { frames, events, scenes } = match("dribble", 660, 385);
    const e = scenes[0]!;
    const contacts = planDuels(events, lineups, frames, 0.5, 5, 14);
    expect(contacts[0]?.at).toBe(e.t);
    const t = e.t + 0.2;
    const f = playFrame(frames, t)!;
    playFrame(frames, 15);
    expect(playFrame(frames, t)).toEqual(f);
    const left = groundPlay(f, contacts, t, 0);
    const right = groundPlay(mirrorFrame(f), contacts, t, 0, true);
    expect(right.frame.ball[0]).toBeCloseTo(mirrorFrame(left.frame).ball[0], 5);
    // Savunmacının gövdesi boşa hamlededir.
    expect(["lunge", "wrongfoot", "slide"]).toContain(left.cues.away[5]?.kind);
    // Boşa kayan ayak topu kendine çekmez.
    if (left.cues.away[5]?.kind === "slide") expect(left.cues.away[5].miss).toBe(true);
    expect(right.cues.away[5]?.kind).toBe(left.cues.away[5]?.kind);
  });

  it("gerçek maçta çalımların ve müdahalelerin çoğu yan yana oynanır", () => {
    // Tek maçta oran ±0,05 oynar: dört maç birlikte ölçülür.
    const fixtures = fixturesWithScores()
      .filter((f) => f.status === "played")
      .slice(0, 4);
    let duels = 0;
    const gaps = fixtures.flatMap((fixture) => {
      const { events, lineups: squads } = matchDetail(fixture);
      const { frames } = matchReplay(fixture);
      describePlay(frames, events, squads, true);
      duels += events.filter((e) => e.type === "dribble" || e.type === "tackle").length;
      return trackOf(frames, 0.5).encounters.map(({ t, attacker: a, defender: d }) => {
        const f = playFrame(frames, t)!;
        return Math.hypot(
          f[a.side][2 * a.slot]! - f[d.side][2 * d.slot]!,
          f[a.side][2 * a.slot + 1]! - f[d.side][2 * d.slot + 1]!,
        );
      });
    });
    expect(gaps.length / duels).toBeGreaterThan(0.6);
    expect(gaps.filter((g) => g < 14).length / gaps.length).toBeGreaterThan(0.85);
  });
});

it("tam üst üste geçen iki oyuncu bir karede yer değiştirmez", () => {
  // Yan yana 1–2 dm açıkla karşılaşıp geçen iki rakip.
  const frames: PositionFrame[] = Array.from({ length: 13 }, (_, i) => {
    const x = 25 * (i - 6);
    return { t: i / 2, home: [0, 0, 500 + x, 340], away: [0, 0, 500 - x, 341], ball: [100, 100] };
  });
  const at = (t: number) => {
    const u = t * 2 - 6;
    const f: PositionFrame = {
      t,
      home: [0, 0, 500 + 25 * u, 340 - 0.6 * u],
      away: [0, 0, 500 - 25 * u, 341 + 0.6 * u],
      ball: [100, 100],
    };
    return spacePlayers(f, t, 1, { frames, interval: 0.5 });
  };
  let last = at(2);
  for (let t = 2 + H; t < 4; t += H) {
    const f = at(t);
    expect(
      Math.hypot(f.home[2]! - last.home[2]!, f.home[3]! - last.home[3]!) / 10 / H,
    ).toBeLessThan(11);
    last = f;
  }
});
