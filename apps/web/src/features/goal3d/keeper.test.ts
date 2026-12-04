import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ACTION_LEAD, CATCH_MAX_XG, clipActions, goalClip } from "./clip";
import { diveSideOf, keeperYaw, shotWeights } from "./players";

const frame: PositionFrame = {
  t: 0,
  ball: [0, 0],
  home: Array(22).fill(0),
  away: Array(22).fill(0),
};
let seq = 0;
const ev = (t: number, type: MatchEvent["type"], extra: Partial<MatchEvent> = {}): MatchEvent => ({
  seq: seq++,
  t,
  minute: Math.floor(t / 60),
  type,
  side: "home",
  playerId: "p9",
  targetPlayerId: null,
  zone: null,
  xg: null,
  snapshot: frame,
  ...extra,
});
const lineups = {
  home: [
    { slot: 0, playerId: "h0" },
    { slot: 9, playerId: "p9" },
  ],
  away: [{ slot: 0, playerId: "a0" }],
} as unknown as MatchLineups;

describe("3D tekrarda kaleci ve kafa (Mixamo)", () => {
  const keeperAction = (xg: number | null) => {
    const list = [
      ev(100, "shot", { xg }),
      ev(100.5, "save", { side: "away", playerId: "a0" }),
      ev(105, "shot", { xg: 0.3 }),
      ev(106, "goal"),
    ];
    const acts = clipActions(list, lineups, goalClip(list, 106)!);
    return acts.find((a) => a.side === "away" && a.t < 102);
  };

  it("kolay şutu kaleci tutar, zoru uçarak çıkarır", () => {
    expect(keeperAction(CATCH_MAX_XG / 2)).toMatchObject({ kind: "catch", slot: 0 });
    expect(keeperAction(CATCH_MAX_XG / 2)!.t).toBeCloseTo(100.5 - ACTION_LEAD.catch);
    expect(keeperAction(0.4)).toMatchObject({ kind: "dive", slot: 0 });
    expect(keeperAction(null)).toMatchObject({ kind: "dive" });
  });

  it("kaleci sahaya bakar; top solundaysa sola uçar", () => {
    // -x kalesi: sahaya (+x) bakar, sol yanı -z.
    expect(keeperYaw(-50)).toBeCloseTo(Math.PI / 2);
    expect(diveSideOf(-50, 0, { x: -49, z: -3 })).toBe("Left");
    expect(diveSideOf(-50, 0, { x: -49, z: 3 })).toBe("Right");
    // +x kalesi: -x'e bakar, sol yanı +z.
    expect(keeperYaw(50)).toBeCloseTo(-Math.PI / 2);
    expect(diveSideOf(50, 0, { x: 49, z: 3 })).toBe("Left");
    expect(diveSideOf(50, 0, { x: 49, z: -3 })).toBe("Right");
  });

  it("Mixamo hareketi varsa o, yoksa yedeği oynar", () => {
    const has = new Set(["header", "keeperDiveRight"]);
    const pick = (fallback: string) => (c: string) => (has.has(c) ? c : fallback);
    expect(shotWeights("header", 0.5, pick("jump"))[0]!.clip).toBe("header");
    expect(shotWeights("catch", 0.5, pick("dive"))[0]!.clip).toBe("dive");
    expect(shotWeights("header", 0.5)[0]!.clip).toBe("header");
  });

  it("vuruş tipi varsa ona göre: vole, rövaşata, kafa; yoksa olay sırasından tahmin", () => {
    const shotAt = (shotKind?: MatchEvent["shotKind"]) => {
      const list = [
        ev(100, "cross", { playerId: "p9" }),
        ev(101, "shot", shotKind ? { xg: 0.05, shotKind } : { xg: 0.05 }),
        ev(102, "goal"),
      ];
      const acts = clipActions(list, lineups, goalClip(list, 102)!);
      return acts.find((a) => a.side === "home" && a.t > 100 && a.kind !== "celebrate");
    };
    expect(shotAt("bicycle")).toMatchObject({ kind: "bicycle", slot: 9 });
    expect(shotAt("bicycle")!.t).toBeCloseTo(101 - ACTION_LEAD.bicycle);
    expect(shotAt("volley")).toMatchObject({ kind: "volley" });
    expect(shotAt("foot")).toMatchObject({ kind: "kick" });
    expect(shotAt()).toMatchObject({ kind: "header" });
  });

  it("vole ve rövaşata Mixamo yoksa yedeğe düşer", () => {
    const none = (c: string) => (c === "bicycle" ? "jump" : c);
    expect(shotWeights("bicycle", 0.6, none)[0]!.clip).toBe("jump");
    expect(shotWeights("volley", 0.3)[0]!.clip).toBe("volley");
  });

  it("mixamo.json (yalnızca yerelde varsa) kemik adlarıyla okunur", () => {
    const path = resolve(__dirname, "../../../public/3d/private/mixamo.json");
    if (!existsSync(path)) return;
    const data = JSON.parse(readFileSync(path, "utf8")) as { clips: object[] };
    const clips = data.clips.map((c) =>
      THREE.AnimationClip.parse(c as Parameters<typeof THREE.AnimationClip.parse>[0]),
    );
    expect(clips.map((c) => c.name).sort()).toEqual(
      ["bicycle", "header", "keeperCatch", "keeperDiveLeft", "keeperDiveRight", "volley"].sort(),
    );
    for (const c of clips) {
      expect(c.duration).toBeGreaterThan(0.5);
      expect(c.tracks.some((t) => t.name === "pelvis.quaternion")).toBe(true);
    }
  });
});
