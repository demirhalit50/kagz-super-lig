import { expect, it } from "vitest";
import { trialMatch } from "@/mocks/trial";
import { frameStats } from "./trial-run";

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
