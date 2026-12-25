import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PositionFrame } from "@kagz/shared";
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { ACTION_LEAD, type ClipAction } from "./clip";
import { defenceGuards, shotBlocks, type GuardCue } from "./defence";
import { modelRig } from "./players";

const INTERVAL = 0.5;
/** Topu taşıyan deplasman 9 numara ile ev sahibi savunmacıları (1–3); ötekiler uzakta. */
function record(defenders: [number, number][], ball = (t: number) => [250 - 12 * t, 300]) {
  return Array.from({ length: 13 }, (_, i): PositionFrame => {
    const t = i * INTERVAL;
    const [bx, by] = ball(t) as [number, number];
    const home = Array.from({ length: 22 }, (_, k): number => (k % 2 ? 20 : 900));
    const away = Array.from({ length: 22 }, (_, k): number => (k % 2 ? 660 : 900));
    [home[0], home[1]] = [15, 340];
    defenders.forEach(([dx, dy], k) => ([home[2 * k + 2], home[2 * k + 3]] = [bx + dx, by + dy]));
    [away[18], away[19]] = [bx + 6, by];
    return { t, ball: [bx, by], home, away } as unknown as PositionFrame;
  });
}
const guard = (frames: PositionFrame[], t: number, actions: ClipAction[] = []) =>
  defenceGuards()(
    actions,
    { frames, interval: INTERVAL },
    frames[Math.round(t / INTERVAL)]!,
    { home: [], away: [] },
    [],
    t,
    0,
    { side: "away", slot: 9 },
    false,
  );

describe("savunma duruşu", () => {
  it("topla kalesi arasındaki savunmacı yan dönük karşılar; arkada kalan ve uzaktaki karşılamaz", () => {
    const g = guard(record([[-30, 0], [40, 5], [-160, 0]]), 4); // prettier-ignore
    const cue = g.home[1]!;
    expect(cue.kind).toBe("jockey");
    expect(cue.weight).toBeGreaterThan(0.7);
    // Rakip +x yönünde: gövde ona bakar ama tam karşısına değil, yarım yan.
    const off = Math.abs(cue.yaw - Math.PI / 2);
    expect(off).toBeGreaterThan(0.1);
    expect(off).toBeLessThan(0.65);
    expect(g.home[2]).toBeUndefined();
    expect(g.home[3]).toBeUndefined();
  });

  it("yaklaştıkça alçalır; oyun durmuşken kimse karşılamaz", () => {
    const near = guard(record([[-18, 0]]), 4).home[1]!;
    const far = guard(record([[-60, 0]]), 4).home[1]!;
    expect(near.low).toBeGreaterThan(far.low);
    expect(
      guard(
        record([[-30, 0]], () => [250, 300]),
        4,
      ).home[1],
    ).toBeUndefined();
  });

  it("şut çizgisindeki siper olur, bloklayan çizgiye uzanır, geridekiler etkilenmez", () => {
    const frames = record([[-30, 9], [-60, -4], [-50, 70]], () => [160, 340]); // prettier-ignore
    const [x, z] = [-52.5 + 16, 0];
    const shot = (block: boolean) =>
      ({
        kind: "strike",
        side: "away",
        slot: 9,
        t: 3 - ACTION_LEAD.strike,
        variant: 1,
        launch: { x, z, dx: -10, dz: 0 },
        target: { time: 0.4, height: 0.5, block },
      }) as ClipAction;
    const blocks = shotBlocks(shot(true), frames, INTERVAL);
    expect(blocks.map((b) => b.slot).sort()).toEqual([1, 2]);
    const full = blocks.find((b) => b.slot === 1)!;
    // Top −x'e gider, savunmacı +x'e bakar: solu −z. 0,9 m sağda duran sol ayağını uzatır.
    expect(full.reach).toBe(1);
    expect(full.foot).toBe(1);
    expect(guard(frames, 3, [shot(false)]).home[1]!.kind).toBe("block");
    expect(guard(frames, 1.5, [shot(false)]).home[1]?.kind).not.toBe("block");
  });
});

describe("savunma vücudu", () => {
  let model: GLTF;
  beforeAll(async () => {
    const bytes = readFileSync(resolve(__dirname, "../../../public/3d/player.glb"));
    const data = new Uint8Array(bytes.length);
    data.set(bytes);
    await MeshoptDecoder.ready;
    model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer, "");
  });
  /** Rakibin önünde 2 m/sn geri çekilen oyuncu (rakip +z yönünde). */
  const retreat = (cue?: GuardCue) => {
    const rig = modelRig(new THREE.Scene(), model, {
      slot: 4,
      side: "home",
      kit: { primary: "#123456", secondary: "#ffffff" },
      actions: [],
    });
    const at = (name: string) =>
      rig.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    const out: { l: THREE.Vector3; r: THREE.Vector3; hip: number }[] = [];
    for (let i = 0; i < 70; i++) {
      const z = -2 * (i / 30);
      const ball = new THREE.Vector3(0, 0.1, z + 2.4);
      const args = [undefined, 100, true, 0, 0, false, 0, undefined, undefined, cue] as const;
      rig.update(0, z, i / 30, i ? 1 / 30 : 0, ball, !i, ...args);
      out.push({ l: at("foot_l"), r: at("foot_r"), hip: at("pelvis").y });
    }
    return out.slice(20);
  };
  const jockey: GuardCue = { kind: "jockey", weight: 1, yaw: 0.3, side: -0.6, low: 1 };

  it("kalça iner, basan ayak kaymaz, bacaklar çaprazlanmaz, geri sarınca aynı", () => {
    const low = retreat(jockey);
    const plain = retreat();
    const hip = (v: typeof low) => v.reduce((s, f) => s + f.hip, 0) / v.length;
    expect(hip(low)).toBeLessThan(hip(plain) - 0.06);
    let planted = 0;
    let slip = 0;
    for (let i = 1; i < low.length; i++) {
      for (const k of ["l", "r"] as const) {
        const [a, b] = [low[i - 1]![k], low[i]![k]];
        if (a.y > 0.112 || b.y > 0.112) continue;
        planted++;
        slip = Math.max(slip, Math.hypot(b.x - a.x, b.z - a.z) * 30);
      }
      // Sol ayak hep solda (+x) kalır.
      expect(low[i]!.l.x - low[i]!.r.x).toBeGreaterThan(0.1);
    }
    expect(planted).toBeGreaterThan(30);
    expect(slip).toBeLessThan(0.6);
    const again = retreat(jockey);
    expect(again.at(-1)!.l.distanceTo(low.at(-1)!.l)).toBe(0);
  });

  it("siperde bacak yana açılır", () => {
    const block = retreat({ kind: "block", weight: 1, yaw: 0, side: 1, low: 0.8, reach: 1 }).at(
      -1,
    )!;
    const stand = retreat().at(-1)!;
    expect(block.l.x).toBeGreaterThan(stand.l.x + 0.4);
  });
});
