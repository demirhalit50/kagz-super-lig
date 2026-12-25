import { describe, expect, it } from "vitest";
import { SHOT_KINDS } from "./match";
import {
  formatShot,
  pickHardest,
  SHOT_KMH_MAX,
  shotDistance,
  shotReadings,
  shotSpeed,
  type ShotSpeedEvent,
} from "./shot-speed";

const ev = (seq: number, type: ShotSpeedEvent["type"], extra: Partial<ShotSpeedEvent> = {}) =>
  ({ seq, t: seq, type, side: "home", playerId: "p", ...extra }) satisfies ShotSpeedEvent;
const shot = (seq: number, extra: Partial<ShotSpeedEvent> = {}) =>
  ev(seq, "shot", { shotKind: "foot", ball: [830, 340], ...extra });

describe("şut hızı", () => {
  it("mesafeyle ve güçle hiç azalmaz, 45–130 km/sa arasında kalır", () => {
    for (const kind of SHOT_KINDS.filter((k) => k !== "header")) {
      for (const power of [1, 8, 13, 20]) {
        let prev = 0;
        for (let m = 0; m <= 70; m += 0.5) {
          const v = shotSpeed({ meters: m, kind, power })!;
          expect(v).toBeGreaterThanOrEqual(Math.max(45, prev));
          expect(v).toBeLessThanOrEqual(SHOT_KMH_MAX);
          expect(shotSpeed({ meters: m, kind, power: power + 2 })!).toBeGreaterThanOrEqual(v);
          prev = v;
        }
      }
    }
  });

  it("gerçek futbol aralıkları: dokunuş, plase, sert şut", () => {
    const foot = (meters: number, power = 14) => shotSpeed({ meters, kind: "foot", power })!;
    expect(foot(3)).toBeGreaterThanOrEqual(50);
    expect(foot(3)).toBeLessThanOrEqual(62);
    expect(foot(11)).toBeGreaterThanOrEqual(75);
    expect(foot(11)).toBeLessThanOrEqual(90);
    expect(foot(24, 17)).toBeGreaterThanOrEqual(100);
    expect(foot(24, 17)).toBeLessThanOrEqual(120);
  });

  it("mesafe topun çıktığı yerden hücum edilen kaleye", () => {
    expect(shotDistance([830, 340], "home")).toBe(22);
    expect(shotDistance([220, 340], "away")).toBe(22);
  });

  it("gol ve kurtarış okunur; auta giden, engellenen ve kendi kalesine gol okunmaz", () => {
    const list = shotReadings([
      shot(1),
      ev(2, "goal"),
      shot(3),
      ev(4, "save", { side: "away" }),
      shot(5),
      ev(6, "keeperError", { side: "away" }),
      ev(7, "goal"),
      shot(8),
      ev(9, "miss"),
      shot(10),
      ev(11, "block", { side: "away" }),
      shot(12),
      ev(13, "ownGoal", { side: "away" }),
      ev(14, "goal"),
    ]);
    expect(list.map((r) => [r.outcomeSeq, r.outcome, r.meters])).toEqual([
      [2, "goal", 22],
      [4, "save", 22],
      [7, "goal", 22],
    ]);
  });

  it("kafada yalnızca mesafe; eksik ya da inanılmaz kayıt gizlenir", () => {
    const one = (extra: Partial<ShotSpeedEvent>) =>
      shotReadings([shot(1, extra), ev(2, "goal")])[0];
    const header = one({ shotKind: "header", ball: [960, 340] })!;
    expect(header.kmh).toBeNull();
    expect(formatShot(header)).toBe("Kafa · 9 m");
    expect(formatShot({ kmh: 104, meters: 22 })).toBe("104 km/sa · 22 m");
    expect(one({ shotKind: "header", ball: [600, 60] })).toBeUndefined();
    expect(one({ ball: undefined })).toBeUndefined();
    expect(one({ shotKind: undefined })).toBeUndefined();
    expect(one({ shotKind: "penalty", ball: [975, 340] })!.meters).toBe(11);
  });

  it("en sert şut: hız, sonra uzun mesafe, sonra dakika; kafa giremez", () => {
    const s = (id: string, kmh: number | null, meters: number, t: number) => ({
      id,
      kmh,
      meters,
      t,
    });
    expect(pickHardest([])).toBeNull();
    expect(pickHardest([s("kafa", null, 9, 1)])).toBeNull();
    expect(pickHardest([s("a", 104, 22, 9), s("b", 110, 20, 50)])!.id).toBe("b");
    expect(pickHardest([s("a", 110, 22, 9), s("b", 110, 25, 50)])!.id).toBe("b");
    expect(pickHardest([s("a", 110, 25, 90), s("b", 110, 25, 50)])!.id).toBe("b");
    expect(pickHardest([s("a", 110, 25, 50), s("b", 110, 25, 50)])!.id).toBe("a");
  });
});
