import { describe, expect, it } from "vitest";
import type { Action } from "./model";
import { PITCH_L, PITCH_W } from "./positions";
import { pickAction, shotRank } from "./selector";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

type MatchEvent = MatchResult["events"][number];

/**
 * Ceza sahasında karar topun geldiği yere bağlıdır (`zones.ts` › `boxSpot`, `actions.ts` › `step`):
 * ortada, kaleyi gören oyuncu vurur; yanda kalan pas verir. Kaçan pas taca giderken çizgiye yakın
 * bir arkadaşa doğru gider (`actions.ts` › `lastTouch`): top boşluğa, kimsenin olmadığı yere
 * atılmış görünmez. İkisi de görüntüdür: gol, şut ve taç sayıları denge testlerinde ölçülür.
 */

const teams = makeBalancedTeams("box-spot", 4) as EngineTeam[];
const pair = (i: number) => [teams[i % 4]!, teams[(i + 1 + (i % 3)) % 4]!] as const;
const play = (n: number, recordFrames: boolean): MatchResult[] =>
  Array.from({ length: n }, (_, i) => simulateMatch(...pair(i), `box-spot:${i}`, { recordFrames }));

/** Olay anında top: hücum eden takıma göre kale çizgisine ve kale ortasına uzaklık (metre). */
function fromGoal(e: MatchEvent): { depth: number; wide: number } {
  const [bx, by] = e.snapshot!.ball;
  const x = e.side === "home" ? bx / PITCH_L : 1 - bx / PITCH_L;
  const y = e.side === "home" ? by / PITCH_W : 1 - by / PITCH_W;
  return { depth: (1 - x) * 105, wide: Math.abs(y - 0.5) * 68 };
}

describe("seçici: tek çekimle karar", () => {
  const w: Record<Action, number> = { pass: 30, longBall: 0, dribble: 10, cross: 0, shot: 10 };
  const ROLLS = Array.from({ length: 1000 }, (_, i) => (i + 0.5) / 1000);

  it("küçük çekim pas, ortası çalım, büyüğü şut; paylar ağırlıklarla aynı", () => {
    const n: Record<Action, number> = { pass: 0, longBall: 0, dribble: 0, cross: 0, shot: 0 };
    for (const roll of ROLLS) n[pickAction(w, roll)]++;
    expect(n).toEqual({ pass: 600, longBall: 0, dribble: 200, cross: 0, shot: 200 });
    expect(pickAction(w, 0)).toBe("pass");
    expect(pickAction(w, 0.59)).toBe("pass");
    expect(pickAction(w, 0.61)).toBe("dribble");
    expect(pickAction(w, 0.81)).toBe("shot");
    // Yuvarlama payı: çekim 1'e dayansa da ağırlığı 0 olan aksiyon seçilmez.
    expect(pickAction({ ...w, shot: 0 }, 1)).toBe("dribble");
  });

  it("şut dilimindeki sıra 0'dan 1'e artar; şut yoksa 0", () => {
    expect(shotRank(w, 0.8)).toBeCloseTo(0, 9);
    expect(shotRank(w, 0.9)).toBeCloseTo(0.5, 9);
    expect(shotRank(w, 1)).toBeCloseTo(1, 9);
    expect(shotRank(w, 0.2)).toBe(0);
    expect(shotRank({ ...w, shot: 0 }, 0.9)).toBe(0);
    let prev = 0;
    for (const roll of ROLLS) {
      const rank = shotRank(w, roll);
      expect(rank).toBeGreaterThanOrEqual(prev);
      prev = rank;
    }
  });
});

describe("ceza sahasında karar topun yerine bağlı", () => {
  const results = play(120, false);
  type Count = { pass: number; dribble: number; shot: number };
  const centre: Count = { pass: 0, dribble: 0, shot: 0 };
  const side: Count = { pass: 0, dribble: 0, shot: 0 };
  for (const r of results) {
    for (const e of r.events) {
      if (!e.side || !e.snapshot) continue;
      if (e.type !== "pass" && e.type !== "dribble" && e.type !== "shot") continue;
      if (e.type === "shot" && e.shotKind !== "foot") continue;
      const { depth, wide } = fromGoal(e);
      if (depth >= 4 && depth <= 13 && wide <= 4) centre[e.type]++;
      else if (depth >= 3 && depth <= 15 && wide >= 8.5 && wide <= 10.8) side[e.type]++;
    }
  }
  const total = (c: Count) => c.pass + c.dribble + c.shot;

  // Önce (0.45.0) aynı alanda pas %51, şut %42'ydi: oyuncu penaltı noktasından kanada pas veriyordu.
  it("kale önünde, ortada (kaleye 4–13 m, ortadan en çok 4 m) oyuncu çoğunlukla vurur", () => {
    expect(total(centre)).toBeGreaterThan(200);
    expect(centre.shot / total(centre)).toBeGreaterThan(0.7);
    expect(centre.pass / total(centre)).toBeLessThan(0.2);
  });

  it("ceza sahasının yanında (ortadan 8,5 m ve ötesi) kalan pas verir", () => {
    expect(total(side)).toBeGreaterThan(100);
    expect(side.pass / total(side)).toBeGreaterThan(0.8);
    expect(side.shot / total(side)).toBeLessThan(0.1);
  });
});

describe("kaçan pas taca bir arkadaşın yanından çıkar", () => {
  const SKIP = new Set(["substitution", "tacticChange", "yellowCard", "addedTime"]);
  const gaps: number[] = [];
  for (const r of play(6, true)) {
    r.events.forEach((e, k) => {
      if ((e.type !== "pass" && e.type !== "longBall") || e.targetPlayerId || !e.side) return;
      const next = r.events.slice(k + 1).find((x) => !SKIP.has(x.type));
      // Kaçan pas ya da uzun top taca çıktı: tacı rakip atar.
      if (next?.type !== "throwIn" || next.side === e.side) return;
      const passer = r.lineups[e.side].findIndex((p) => p.playerId === e.playerId);
      // Topun yan çizgiye vardığı ilk kare.
      const frame = r.frames.find(
        (f) => f.t >= e.t && f.t <= next.t && (f.ball[1] <= 6 || f.ball[1] >= PITCH_W - 6),
      );
      if (!frame) return;
      const xs = frame[e.side];
      let gap = Infinity;
      for (let slot = 1; slot < 11; slot++) {
        if (slot === passer) continue;
        const d = Math.hypot(xs[2 * slot]! - frame.ball[0], xs[2 * slot + 1]! - frame.ball[1]);
        gap = Math.min(gap, d / 10);
      }
      gaps.push(gap);
    });
  }
  gaps.sort((a, b) => a - b);

  // Önce (0.45.0) top çizgiyi geçerken en yakın arkadaş ortalama 27 m uzaktaydı (6 m içinde %1):
  // oyuncu topu durduk yere taca atmış gibi görünüyordu.
  it("top çizgiyi geçerken çoğu kez yakınında pası bekleyen bir arkadaş var", () => {
    expect(gaps.length).toBeGreaterThan(100);
    expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThan(10);
    expect(gaps.filter((d) => d <= 6).length / gaps.length).toBeGreaterThan(0.35);
  });
});
