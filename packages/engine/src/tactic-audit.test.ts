import type { Side, TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { updateScenarios } from "./actions";
import { createContext, refreshMarking } from "./context";
import { effectivePressing } from "./counters";
import { LiveOrderQueue } from "./live-orders";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { buildTeam } from "./team";
import { makeStartingTeams } from "./test-helpers";
import { DEFAULT_ENGINE_CONFIG, type EngineTeam } from "./types";

/**
 * Taktik denetimi (motor 0.60.0; GAME_DESIGN › Taktik denetimi): her talimat motorda okunur, ekranda
 * görünür ve talimatlar üst üste binince eşleşme taşmaz.
 */

const B: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};
const [A, X] = makeStartingTeams("denetim", 2) as [EngineTeam, EngineTeam];
const withTactic = (team: EngineTeam, tactic: Partial<EngineTeam["tactic"]>): EngineTeam => ({
  ...team,
  tactic: { ...team.tactic, instructions: B, ...tactic },
});
const playing = (ins: Partial<TeamInstructions>) =>
  withTactic(A, { instructions: { ...B, ...ins } });

const LIVE = new Set(["pass", "dribble", "longBall", "cross", "tackle", "interception"]);
type Spot = [x: number, y: number];
/** Ev sahibi topsuzken (açık oyun) her karede: oyuncular, top ve top kaybından beri geçen süre. */
function defending(
  home: EngineTeam,
  visit: (f: { home: Spot[]; away: Spot[]; ball: Spot; since: number }) => void,
  matches = 5,
) {
  for (let m = 0; m < matches; m++) {
    const r = simulateMatch(home, withTactic(X, {}), `denetim:${m}`, { recordFrames: true });
    let next = 0;
    let side: Side | null = null;
    let since = Infinity;
    for (const f of r.frames) {
      for (; next < r.events.length && r.events[next]!.t <= f.t; next++) {
        const e = r.events[next]!;
        const now = LIVE.has(e.type) ? e.side : null;
        if (now === "away" && side === "home") since = e.t;
        else if (now !== "away") since = Infinity;
        side = now;
      }
      if (side !== "away") continue;
      const spots = (c: readonly number[]) =>
        Array.from({ length: 11 }, (_, i): Spot => [c[2 * i]! / 10, c[2 * i + 1]! / 10]);
      visit({
        home: spots(f.home),
        away: spots(f.away),
        ball: [f.ball[0] / 10, f.ball[1] / 10],
        since: f.t - since,
      });
    }
  }
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const metres = (a: Spot, b: Spot) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);

describe("üst üste binen talimatlar", () => {
  it("presin topa sahip takıma karşı büyümesinin üst sınırı var", () => {
    const holder = A.players[5]!.attributes;
    const press = (victim: Partial<TeamInstructions>) =>
      effectivePressing(5, holder, { ...B, ...victim }, 100, 1);
    expect(press({ passingStyle: 1 })).toBeGreaterThan(press({}));
    expect(press({ passingStyle: 1, tempo: 1 })).toBeLessThanOrEqual(
      3 + 2 * MODEL.counters.pressStack + 1e-9,
    );
  });
});

describe("canlı emir ve senaryo sırası", () => {
  it("dakikası gelmiş emir bekliyorsa skor değişince senaryo devreye girmez", () => {
    const team = withTactic(A, { scenarios: { losing: { mentality: 5 } } });
    const setup = (minute: number) => {
      const c = createContext({ ...DEFAULT_ENGINE_CONFIG }, "sira", {
        home: buildTeam(team, "home"),
        away: buildTeam(withTactic(X, {}), "away"),
      });
      const queue = new LiveOrderQueue([
        { side: "home", minute, change: { instructions: { ...B, width: 5 } } },
      ]);
      c.orderDue = (side) => queue.due(c, side);
      // Penaltı gibi uzun bir adımın ortası: saat 30'u geçti, dakika henüz işlenmedi.
      c.t = 30 * 60 + 20;
      c.minute = 29;
      c.score.away = 1;
      updateScenarios(c);
      return { c, queue };
    };
    const { c, queue } = setup(30);
    expect(c.teams.home.scenario).toBe("base");
    c.minute = 30;
    queue.apply(c);
    expect(c.teams.home.ins).toEqual({ ...B, width: 5 });
    // Emrin dakikası gelmediyse senaryo olağan akışta.
    expect(setup(31).c.teams.home.scenario).toBe("losing");
  });
});

describe("talimat konum kaydında görünür", () => {
  /** Rakip orta sahadayken savunan on kişinin eni (m). */
  const width = (ins: Partial<TeamInstructions>) => {
    const w: number[] = [];
    defending(playing(ins), ({ home, ball }) => {
      if (ball[0] < 35 || ball[0] > 70) return;
      const ys = home.slice(1).map((p) => p[1]);
      w.push(Math.max(...ys) - Math.min(...ys));
    });
    return mean(w);
  };

  it("dar oynayan ve dar savunan takım topsuzken daralır, geniş savunan açılır", () => {
    const normal = width({});
    expect(width({ defensiveWidth: "narrow" })).toBeLessThan(normal - 1.5);
    expect(width({ width: 1 })).toBeLessThan(normal - 1.5);
    expect(width({ defensiveWidth: "wide" })).toBeGreaterThan(normal + 1.5);
  });

  it("top kaybedince: hemen basan topa koşar, yerine dönen topa çıkmaz", () => {
    /** Kayıptan 3–5 sn sonra topa en yakın saha oyuncusunun uzaklığı. */
    const nearest = (onLoss?: TeamInstructions["onLoss"]) => {
      const d: number[] = [];
      defending(playing(onLoss ? { onLoss } : {}), ({ home, ball, since }) => {
        if (since < 2.5 || since > 5 || ball[0] < 30) return;
        d.push(Math.min(...home.slice(1).map((p) => metres(p, ball))));
      });
      return mean(d);
    };
    const normal = nearest();
    expect(nearest("press")).toBeLessThan(normal);
    expect(nearest("regroup")).toBeGreaterThan(normal);
  });

  it("yakın markajdaki rakip yalnız kalmaz", () => {
    const star = X.tactic.lineup.find((s) => s.slot === 9)!.playerId;
    /** Savunma sırasında rakibin 9. yuvasına en yakın oyuncumuzun uzaklığı. */
    const gap = (tactic: Partial<EngineTeam["tactic"]>) => {
      const d: number[] = [];
      defending(withTactic(A, tactic), ({ home, away }) => {
        if (away[9]![0] > 55) return;
        d.push(Math.min(...home.slice(1).map((p) => metres(p, away[9]!))));
      });
      return mean(d);
    };
    const free = gap({});
    expect(gap({ tightMarking: star })).toBeLessThan(free - 1);
    expect(gap({ doubleMarking: star })).toBeLessThan(free - 1);
  });

  it("markaj görevi yalnızca görüntüdür: kayıt aynı kaldıkça yazılmaz", () => {
    const c = createContext({ ...DEFAULT_ENGINE_CONFIG }, "gorev", {
      home: buildTeam(
        withTactic(A, { tightMarking: X.tactic.lineup.find((s) => s.slot === 9)!.playerId }),
        "home",
      ),
      away: buildTeam(withTactic(X, {}), "away"),
    });
    refreshMarking(c);
    refreshMarking(c);
    expect(c.markDuties).toHaveLength(1);
    expect(c.markDuties[0]!.pairs[0]![1]).toBe(9);
  });
});
