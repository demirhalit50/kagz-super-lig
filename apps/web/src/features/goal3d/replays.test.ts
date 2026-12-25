import { describe, expect, it } from "vitest";
import * as mock from "@/mocks/data";
import { describePlay } from "./play-track";
import { planReplays, replayAt } from "./replays";

const fixture = mock.fixturesWithScores().find((f) => f.id === "fx-1")!;
const { events } = mock.matchDetail(fixture);
const { frames } = mock.matchReplay(fixture);
describePlay(frames, events);
const replays = planReplays(events, frames, 0.5);

describe("maç içi ağır çekim tekrar", () => {
  it("gol iki açıdan, oyun durmuşken ve ağır çekim gösterilir", () => {
    const goals = events.filter((e) => e.type === "goal");
    expect(goals.length).toBeGreaterThan(0);
    for (const g of goals) {
      const own = replays.filter((r) => r.kind === "goal" && r.from > g.t && r.from < g.t + 60);
      if (!own.length) continue;
      expect(own.map((r) => r.angle)).toEqual(["shooter", "behind"]);
      const next = events.find((e) => e.t > g.t && e.type === "kickoff");
      expect(own[1]!.until).toBeLessThan(next?.t ?? Infinity);
      // Topun ağlara gittiği an her iki açıda da vardır.
      for (const r of own) {
        expect(r.start).toBeLessThan(g.t);
        expect(r.end).toBeGreaterThan(g.t);
        expect((r.end - r.start) / (r.until - r.from)).toBeLessThan(0.35);
      }
    }
    expect(replays.some((r) => r.kind === "goal")).toBe(true);
  });

  it("tekrarlar çakışmaz; dışarıda canlı görüntü sürer, içeride an ileri akar", () => {
    const sorted = [...replays].sort((a, b) => a.from - b.from);
    sorted.forEach((r, i) => i && expect(r.from).toBeGreaterThanOrEqual(sorted[i - 1]!.until));
    const r = sorted[0]!;
    expect(replayAt(replays, r.from - 0.1)).toBeUndefined();
    const first = replayAt(replays, r.from + 0.1)!;
    const later = replayAt(replays, r.from + 4)!;
    expect(later.t).toBeGreaterThan(first.t);
    expect(later.t).toBeLessThanOrEqual(r.end);
  });
});
