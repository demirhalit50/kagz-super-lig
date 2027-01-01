import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it } from "vitest";
import {
  ACTION_LEAD,
  BLOCK_MIN_XG,
  CATCH_MAX_XG,
  alignActions,
  ballHeight,
  clipActions,
  goalClip,
  shotFlights,
  shotPosition,
  toWorld,
  KEEPER_PLACE_MIN_SECONDS,
  KEEPER_PLACE_SECONDS,
} from "./clip";
import { netImpact } from "./goal";
import { motionWindow } from "./motion";
import { drivePath } from "./strike";
import { playFrame } from "./play-track";
import {
  dirWeights,
  diveSideOf,
  KEEPER_READY_BALL,
  KEEPER_READY_CLIP,
  KEEPER_READY_SPEED,
  keeperReadyClip,
  keeperReadyWeight,
  keeperYaw,
  ONE_SHOT,
  shotDef,
  shotWeights,
} from "./players";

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

  it("kolay şutu kaleci tutar, yakından şutu vücuduyla keser, ötekini uçarak çıkarır", () => {
    expect(keeperAction(CATCH_MAX_XG / 2)).toMatchObject({ kind: "catch", slot: 0 });
    expect(keeperAction(CATCH_MAX_XG / 2)!.t).toBeCloseTo(100.5 - ACTION_LEAD.catch);
    expect(keeperAction(0.2)).toMatchObject({ kind: "dive", slot: 0 });
    expect(keeperAction(BLOCK_MIN_XG)).toMatchObject({ kind: "keeperBlock", slot: 0 });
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
    expect(shotAt("foot")).toMatchObject({ kind: "strike" });
    expect(shotAt("penalty")).toMatchObject({ kind: "penaltyKick" });
    expect(shotAt("freeKick")).toMatchObject({ kind: "kickLong" });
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
    const names = new Set(clips.map((c) => c.name));
    // Her hareketin animasyonu (çeşitleri, iki yönlüsü ve devamı dahil) dosyada.
    for (const s of Object.values(ONE_SHOT)) {
      if (!s.clip || s.alt === "jump" || !s.fallback) continue;
      for (const c of [s.clip, ...(s.variants ?? [])]) {
        if (s.sided) expect([...names]).toEqual(expect.arrayContaining([`${c}Left`, `${c}Right`]));
        else expect(names).toContain(c);
      }
      for (const n of s.then ?? []) expect(names).toContain(n.clip);
    }
    for (const c of ["jogF", "jogFL", "jogL", "jogBL", "jogB", "jogBR", "jogR", "jogFR"])
      expect(names).toContain(c);
    for (const c of clips) {
      expect(c.duration).toBeGreaterThan(0.3);
      expect(c.tracks.some((t) => t.name === "pelvis.quaternion")).toBe(true);
    }
  });

  it("Soccer Game Pack: pası karşılama, kalecinin atışı, pası, topu koyması; çeşit olaydan", () => {
    const list = [
      ev(100, "shot", { xg: 0.05 }),
      ev(100.5, "save", { side: "away", playerId: "a0" }),
      ev(103, "pass", { side: "away", playerId: "a0" }),
      ev(110, "shot", { xg: 0.05 }),
      ev(110.5, "miss"),
      ev(118, "longBall", { side: "away", playerId: "a0" }),
      ev(121, "pass", { side: "home", playerId: "h0" }),
      ev(123, "dribble", { playerId: "p9" }),
      ev(124, "shot", { xg: 0.3, shotKind: "foot" }),
      ev(125, "goal"),
    ];
    const acts = clipActions(list, lineups, { ...goalClip(list, 125)!, start: 99 });
    const of = (kind: string) => acts.filter((a) => a.kind === kind);
    expect(of("keeperThrow")).toEqual([expect.objectContaining({ side: "away", slot: 0 })]);
    expect(of("keeperThrow")[0]!.t).toBeCloseTo(103 - ACTION_LEAD.keeperThrow);
    expect(of("kickLong")).toEqual([expect.objectContaining({ side: "away", slot: 0 })]);
    expect(of("keeperPlace")[0]!.t).toBeCloseTo(118 - ACTION_LEAD.kickLong - KEEPER_PLACE_SECONDS);
    expect(of("keeperPlace")[0]!.duration).toBeUndefined();
    expect(of("keeperPass")).toEqual([expect.objectContaining({ side: "home", slot: 0 })]);
    expect(of("receive")).toEqual([expect.objectContaining({ side: "home", slot: 9 })]);
    // Çeşit, olayın sırası: aynı maç hep aynı hareketi gösterir.
    expect(of("strike").at(-1)).toMatchObject({ slot: 9, variant: list[8]!.seq });
  });

  it("Mixamo yoksa yeni hareketler eskisine düşer", () => {
    const none = () => false;
    expect(shotDef("strike", none).manual).toBe(true);
    expect(shotDef("tackle", none).clip).toBe("tackle");
    expect(shotDef("trip", none).clip).toBe("knockdown");
    expect(shotDef("concede", none).clip).toBe("keeperDive");
    expect(shotDef("receive", none).duration).toBe(0);
    const all = () => true;
    expect(shotDef("trip", all).clip).toBe("trip");
    expect(shotDef("concede", all).clip).toBe("keeperMiss");
  });

  it("çelme: düşüş, yerde yatma, kalkma sırayla", () => {
    expect(shotWeights("trip", 0.5)).toEqual([{ clip: "trip", weight: 1, time: 0.5 }]);
    expect(shotWeights("trip", 1.8)).toEqual([{ clip: "lying", weight: 1, time: 0.5 }]);
    expect(shotWeights("trip", 4.5)).toEqual([{ clip: "standUp", weight: 1, time: 4.5 - 3.6 }]);
  });

  it("sekiz yönlü koşu: komşu iki yön karışır", () => {
    expect(dirWeights(0)[0]).toBe(1);
    expect(dirWeights(Math.PI)[4]).toBeCloseTo(1);
    const half = dirWeights(Math.PI / 8);
    expect(half[0]).toBeCloseTo(0.5);
    expect(half[1]).toBeCloseTo(0.5);
    expect(dirWeights(-Math.PI / 2)[6]).toBeCloseTo(1);
    expect(dirWeights(-Math.PI / 8)[7]).toBeCloseTo(0.5);
    expect(dirWeights(-Math.PI / 8)[0]).toBeCloseTo(0.5);
  });
});

describe("kalecinin hazır duruşu", () => {
  it("top yakın ve kaleci yavaşken hazır duruşta; koşarken ya da top uzaktayken değil", () => {
    expect(keeperReadyWeight(0, 10)).toBe(1);
    expect(keeperReadyWeight(KEEPER_READY_SPEED.full, 10)).toBe(1);
    const mid = keeperReadyWeight((KEEPER_READY_SPEED.full + KEEPER_READY_SPEED.none) / 2, 10);
    expect(mid).toBeCloseTo(0.5);
    expect(keeperReadyWeight(KEEPER_READY_SPEED.none, 10)).toBe(0);
    expect(keeperReadyWeight(6, 10)).toBe(0);
    expect(keeperReadyWeight(0, KEEPER_READY_BALL + 1)).toBe(0);
  });

  it("modelde: kalça iner, ayaklar yerde ve kalçanın altında, dizler önde, eller önde ve aşağıda", async () => {
    const buf = readFileSync(resolve(__dirname, "../../../public/3d/player.glb"));
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const { MeshoptDecoder } = await import("three/examples/jsm/libs/meshopt_decoder.module.js");
    await MeshoptDecoder.ready;
    // jsdom'da `instanceof ArrayBuffer` Node'un tamponunu tanımaz: bu ortamın tamponuna kopyalanır.
    const ab = new ArrayBuffer(buf.byteLength);
    new Uint8Array(ab).set(buf);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(ab, "");
    const clip = keeperReadyClip(gltf)!;
    expect(clip.name).toBe(KEEPER_READY_CLIP);
    expect(keeperReadyClip(gltf)).toBe(clip);

    const at = (name: string) => {
      const root = cloneSkinned(gltf.scene);
      const mixer = new THREE.AnimationMixer(root);
      mixer.clipAction(gltf.animations.find((a) => a.name === name) ?? clip).play();
      mixer.update(0);
      root.updateMatrixWorld(true);
      const bones = new Map<string, THREE.Object3D>();
      root.traverse((n) => bones.set(n.name, n));
      return (bone: string) => bones.get(bone)!.getWorldPosition(new THREE.Vector3());
    };
    const idle = at("idle");
    const ready = at(KEEPER_READY_CLIP);
    // Model +z'ye bakar, sol yanı +x.
    expect(ready("pelvis").y).toBeLessThan(idle("pelvis").y - 0.03);
    for (const s of ["l", "r"]) {
      const foot = ready(`foot_${s}`);
      const knee = ready(`calf_${s}`);
      expect(foot.y).toBeGreaterThan(0.03);
      expect(foot.y).toBeLessThan(0.15);
      expect(Math.abs(foot.z - ready("pelvis").z)).toBeLessThan(0.15);
      expect(knee.z).toBeGreaterThan(foot.z + 0.15);
      const hand = ready(`hand_${s}`);
      expect(hand.z).toBeGreaterThan(ready("spine_03").z + 0.2);
      expect(hand.y).toBeLessThan(ready("upperarm_l").y - 0.2);
      expect(hand.y).toBeGreaterThan(ready("pelvis").y - 0.1);
    }
    // Ayaklar ve eller iki yanda (sol +x).
    expect(ready("foot_l").x).toBeGreaterThan(0.1);
    expect(ready("foot_r").x).toBeLessThan(-0.1);
    expect(ready("hand_l").x).toBeGreaterThan(0.15);
    expect(ready("hand_r").x).toBeLessThan(-0.15);
  });

  it("taç: atan oyuncu taç hareketini yapar, atış ayrıca vuruş olmaz; top başın üstünden çıkar", () => {
    const list = [
      ev(100, "throwIn", { playerId: "p9" }),
      ev(104, "pass", { playerId: "p9" }),
      ev(106, "shot", { xg: 0.3, shotKind: "foot" }),
      ev(107, "goal"),
    ];
    const acts = clipActions(list, lineups, { ...goalClip(list, 107)!, start: 99 });
    expect(acts.filter((a) => a.kind === "throwIn")).toEqual([
      expect.objectContaining({ side: "home", slot: 9, t: 104 - ACTION_LEAD.throwIn }),
    ]);
    expect(acts.some((a) => a.kind === "kick")).toBe(false);
    expect(ballHeight(list, 101)).toBeCloseTo(1.1);
    expect(ballHeight(list, 103.9)).toBeCloseTo(2.2);
    expect(ballHeight(list, 104)).toBeCloseTo(2.2);
    expect(ballHeight(list, 105.9)).toBeLessThan(0.5);
  });

  it("direğe çarpan şutta topun yüksekliği motorun kaydından gelir (çarpmadan sekmeye)", () => {
    const list = [
      ev(100, "shot", { xg: 0.1, shotKind: "foot" }),
      ev(101, "miss", { woodwork: "bar" }),
      ev(105, "goalKick", { side: "away", playerId: "gk" }),
    ];
    expect(ballHeight(list, 100.6, 2.44)).toBe(2.44);
    expect(ballHeight(list, 101.2, 1.1)).toBe(1.1);
    expect(ballHeight(list, 103, 0)).toBe(0);
    // Direğe çarpmayan şutta kayıt kullanılmaz (yükseklik olaydan tahmin edilir).
    const plain = [ev(100, "shot", { xg: 0.1, shotKind: "foot" }), ev(101, "miss")];
    expect(ballHeight(plain, 100.5, 2.44)).not.toBe(2.44);
  });

  it("uzun taç: atan taç hareketini yapar, top ceza sahasına yüksek yay çizer, şut kafa", () => {
    const list = [
      ev(100, "throwIn", { playerId: "p9" }),
      ev(101.5, "longThrow", { playerId: "p9", targetPlayerId: "p5" }),
      ev(103, "shot", { playerId: "p5", xg: 0.2 }),
      ev(104, "goal", { playerId: "p5" }),
    ];
    const withP5 = {
      ...lineups,
      home: [...lineups.home, { slot: 5, playerId: "p5" }],
    } as unknown as MatchLineups;
    const acts = clipActions(list, withP5, { ...goalClip(list, 104)!, start: 99 });
    expect(acts.filter((a) => a.kind === "throwIn")).toEqual([
      expect.objectContaining({ side: "home", slot: 9, t: 101.5 - ACTION_LEAD.throwIn }),
    ]);
    expect(acts.find((a) => a.slot === 5)?.kind).toBe("header");
    expect(ballHeight(list, 102.25)).toBeGreaterThan(4);
  });

  it("aut: motorun goalKick olayında kaleci topu koyar, sonra vurur", () => {
    const list = [
      ev(100, "goalKick", { side: "away", playerId: "a0" }),
      ev(108, "longBall", { side: "away", playerId: "a0" }),
      ev(112, "shot", { xg: 0.3, shotKind: "foot" }),
      ev(113, "goal"),
    ];
    const acts = clipActions(list, lineups, { ...goalClip(list, 113)!, start: 99 });
    expect(acts.find((a) => a.kind === "keeperPlace")).toMatchObject({ side: "away", slot: 0 });
    expect(acts.find((a) => a.kind === "kickLong")).toMatchObject({ side: "away", slot: 0 });
  });

  it("aut: motor kısa bekler (≤3 sn), araya değişiklik girse de kaleci topu hızlıca koyar", () => {
    const list = [
      ev(100, "goalKick", { side: "away", playerId: "a0" }),
      ev(101, "substitution", { side: "away", playerId: "a9", targetPlayerId: "a8" }),
      ev(102.8, "pass", { side: "away", playerId: "a0" }),
      ev(110, "shot", { xg: 0.3, shotKind: "foot" }),
      ev(111, "goal"),
    ];
    const acts = clipActions(list, lineups, { ...goalClip(list, 111)!, start: 99 });
    const place = acts.find((a) => a.kind === "keeperPlace");
    expect(place).toMatchObject({ side: "away", slot: 0, t: 100 });
    expect(place!.duration).toBeCloseTo(102.8 - ACTION_LEAD.keeperPass - 100);
    // Bekleyiş çok kısaysa koyma hareketi atlanır.
    const quick = [
      ev(200, "goalKick", { side: "away", playerId: "a0" }),
      ev(201.5, "pass", { side: "away", playerId: "a0" }),
      ev(205, "shot", { xg: 0.3, shotKind: "foot" }),
      ev(206, "goal"),
    ];
    const none = clipActions(quick, lineups, { ...goalClip(quick, 206)!, start: 199 });
    expect(none.some((a) => a.kind === "keeperPlace")).toBe(false);
    expect(KEEPER_PLACE_MIN_SECONDS).toBeGreaterThan(201.5 - ACTION_LEAD.keeperPass - 200);
  });
});

describe("3D hareketler karelerdeki topa göre", () => {
  // Şutçu (ev 9) 38 m'de, top ondan 1 sn geç çıkar (motor vuranı topa yetişene kadar bekletir) ve
  // kalecinin (deplasman 0) öbür yanından ağlara girer.
  const STRIKER: [number, number] = [900, 380];
  const KEEPER: [number, number] = [1045, 340];
  const ballAt = (t: number): [number, number] => {
    if (t <= 11) return STRIKER;
    const s = Math.min(1, (t - 11) / 1);
    return [STRIKER[0] + (1062 - STRIKER[0]) * s, STRIKER[1] + (300 - STRIKER[1]) * s];
  };
  const frames: PositionFrame[] = Array.from({ length: 41 }, (_, i) => {
    const home = Array<number>(22).fill(0);
    const away = Array<number>(22).fill(0);
    [home[18], home[19]] = STRIKER;
    [away[0], away[1]] = KEEPER;
    return { t: i * 0.5, ball: ballAt(i * 0.5), home, away };
  });
  const shotAt = () => {
    const shot = ev(10, "shot", { xg: 0.3, shotKind: "foot" });
    const goal = ev(11, "goal");
    return { shot, goal, events: [ev(2, "kickoff", { playerId: null }), shot, goal] };
  };
  const contact = (a: { t: number; kind: keyof typeof ACTION_LEAD }) => a.t + ACTION_LEAD[a.kind];

  it("3D saha şutun hazırlığını ve uçuşunu topa göre planlar, devre arasında yönü çevirir", () => {
    const { events } = shotAt();
    const first = motionWindow(events, lineups, frames, 0.5, 10, false);
    const second = motionWindow(events, lineups, frames, 0.5, 10, true);
    const strike = first.actions.find((a) => a.kind === "strike")!;
    expect(strike.t).toBeLessThan(11);
    expect(first.height(10.3, frame)).toBe(0);
    expect(first.height(11.5, frame)).toBeGreaterThan(0.3);
    for (const kind of ["strike", "concede"]) {
      const a = first.actions.find((a) => a.kind === kind)!;
      const b = second.actions.find((a) => a.kind === kind)!;
      expect(b.t).toBe(a.t);
      expect(b.toward).toEqual({ x: -a.toward!.x, z: -a.toward!.z });
    }
  });

  it("vuruş hareketi topun karelerde ayaktan çıktığı ana kayar", () => {
    const { events } = shotAt();
    const acts = alignActions(clipActions(events, lineups, goalClip(events, 11)!), frames);
    const strike = acts.find((a) => a.kind === "strike")!;
    // Olay 10. saniyede, top 11. saniyede çıkıyor.
    expect(Math.abs(contact(strike) - 11)).toBeLessThan(0.3);
  });

  it("yatay uçuş temas noktalarını korur, devre arasında aynalanır", () => {
    const { events } = shotAt();
    const { actions } = motionWindow(events, lineups, frames, 0.5, 10, false);
    const f = actions.find((a) => a.kind === "concede")!.flight!;
    expect(shotPosition(actions, f.release, 0, 0)).toEqual([f.x, f.z]);
    const [endX, endZ] = shotPosition(actions, f.end, 0, 0);
    expect(endX).toBeCloseTo(f.x + f.dx);
    expect(endZ).toBeCloseTo(f.z + f.dz);
    const t = (f.release + f.end) / 2;
    const [x, z] = shotPosition(actions, t, 0, 0);
    expect(x).toBeGreaterThan(f.x + f.dx / 2);
    expect(shotPosition(actions, t, 0, 0, true)).toEqual([-x, -z]);
  });

  it("yakın şutta topun geri sekmesini ikinci vuruş saymaz, kaleci çıkıştan sonra tepki verir", () => {
    const list = [
      ev(10, "shot", { shotKind: "foot", xg: 0.24 }),
      ev(10.3, "save", { side: "away", playerId: "a0" }),
    ];
    const series = Array.from({ length: 131 }, (_, i) => {
      const t = i / 10;
      const home = Array(22).fill(0);
      home[18] = 990;
      home[19] = 340;
      const ball: [number, number] = [
        990 + Math.min(1, Math.max(0, (t - 10) / 0.3)) * 18 - Math.max(0, t - 10.3) * 150,
        340,
      ];
      return { t, ball, home, away: [1008, 340, ...Array(20).fill(0)] };
    });
    const { actions } = motionWindow(list, lineups, series, 0.1, 10, false);
    const strike = actions.find((a) => a.kind === "strike")!;
    const save = actions.find((a) => a.shotSeq === list[0]!.seq)!;
    expect(contact(strike)).toBeCloseTo(10);
    // Top temastan temasa düz gider: varış en çok bir örnek (0,1 sn) oynar.
    expect(Math.abs(contact(save) - 10.3)).toBeLessThan(0.11);
    expect(save.closeDown?.release).toBeCloseTo(contact(strike));
    expect(save.closeDown?.step).toBeGreaterThan(0);
    expect(save.reactAt).toBeGreaterThan(contact(strike) + 0.1);
    expect(save.reactAt).toBeLessThan(contact(save));
  });

  it("vuruş olaydan önceyse yay hemen başlar ve tepe noktasında kesilmez", () => {
    const list = [
      ev(8, "pass"),
      ev(10, "shot", { shotKind: "foot" }),
      ev(11, "goal", { difficulty: 80 }),
    ];
    const flights = new Map([[list[1]!.seq, [9.5, 11] as const]]);
    const y = (t: number) => ballHeight(list, t, 0, flights);
    expect(y(9.5)).toBeCloseTo(0);
    expect(y(9.8)).toBeGreaterThan(0);
    expect(y(10.4)).toBeGreaterThan(2.44);
    expect((y(10.3) - 2 * y(10.4) + y(10.5)) / 0.01).toBeCloseTo(-9.81);
    expect(y(11)).toBeLessThan(2.44);
  });

  it("tutuş ve degaj arasında eksik kalan konumu eldivene taşır, sonra kayda döner", () => {
    const list = [
      ev(10, "shot", { shotKind: "foot", xg: 0.01 }),
      ev(10.5, "save", { side: "away", playerId: "a0" }),
      ev(10.6, "longBall", { side: "away", playerId: "a0" }),
    ];
    const series = frames.map((f) => ({
      ...f,
      ball: [900 + Math.max(0, 105 - Math.abs(f.t - 10.5) * 210), 380] as [number, number],
      away: [1045, 380, ...Array(20).fill(0)],
    }));
    const { actions } = motionWindow(list, lineups, series, 0.5, 10, false);
    const save = actions.find((a) => a.shotSeq === list[0]!.seq)!;
    const t = contact(save);
    const [x] = shotPosition(actions, t, 0, 0);
    // Kaleci açıyı kapatmak için çıkmıştır; top önünde, kollarının yetiştiği yerdedir.
    const [gx, gy] = playFrame(series, t)!.away;
    expect(gx!).toBeLessThan(1035);
    const depth = toWorld(gx!, gy!)[0] - x;
    expect(depth).toBeGreaterThan(0.2);
    expect(depth).toBeLessThan(0.95);
    expect(shotPosition(actions, t + 1.2, 9, 3)).toEqual([9, 3]);
  });

  it("öne çıkan kaleci top çizgiyi geçmeden uzanır ve şut kaleye kadar havada kalır", () => {
    const { events, shot } = shotAt();
    const advanced = frames.map((f) => ({ ...f, away: [970, 340, ...f.away.slice(2)] }));
    const actions = alignActions(clipActions(events, lineups, goalClip(events, 11)!), advanced);
    const save = actions.find((a) => a.kind === "concede")!;
    const flight = shotFlights(events, actions).get(shot.seq)!;
    // Ham ara kare yerine çizilen top kalecinin düzleminde olmalı.
    const [atKeeper] = shotPosition(actions, contact(save), 0, 0);
    expect(atKeeper).toBeCloseTo(toWorld(970, 340)[0], 2);
    expect(flight[1] - contact(save)).toBeGreaterThan(0.35);
    expect(flight[1]).toBeCloseTo(11.93, 1);
  });

  it("kaleci topun çizgiyi geçtiği yana, o ana göre uçar", () => {
    const { events } = shotAt();
    const acts = alignActions(clipActions(events, lineups, goalClip(events, 11)!), frames);
    const concede = acts.find((a) => a.kind === "concede")!;
    // Top 11,9. saniyede çizgiyi geçer (olay 11'de).
    expect(contact(concede)).toBeGreaterThan(11.4);
    expect(contact(concede)).toBeLessThan(12.1);
    const [kx, kz] = toWorld(...KEEPER);
    const [sx, sz] = toWorld(...STRIKER);
    // Hareketin başında top hâlâ şutçuda (kalecinin öbür yanında); kaleci topun gittiği yana uçar.
    expect(diveSideOf(kx, kz, concede.toward!)).not.toBe(diveSideOf(kx, kz, { x: sx, z: sz }));
  });

  it("kornerden orta ve doğrudan serbest vuruş şutu tek vuruş hareketi", () => {
    const corner = [
      ev(2, "kickoff", { playerId: null }),
      ev(100, "corner"),
      ev(103, "cross"),
      ev(104, "shot", { shotKind: "header", playerId: "h0" }),
      ev(105, "goal", { playerId: "h0" }),
    ];
    const long = (list: MatchEvent[], t: number) =>
      clipActions(list, lineups, goalClip(list, t)!).filter((a) => a.kind === "kickLong");
    expect(long(corner, 105)).toHaveLength(1);
    const direct = [
      ev(2, "kickoff", { playerId: null }),
      ev(200, "freeKick"),
      ev(200, "shot", { shotKind: "freeKick" }),
      ev(201, "goal"),
    ];
    const kicks = long(direct, 201);
    expect(kicks).toHaveLength(1);
    // Şutun hareketi (şutun uçuşu ona göre).
    expect(kicks[0]!.variant).toBe(direct[2]!.seq);
  });

  it("pası karelerde başka arkadaşı vuruyorsa (top kapmadan sonra) hareket onda", () => {
    // Olayda 9 pas veriyor ama 2D'de topu 10 vuruyor (9 ~20 m uzakta).
    const at = (t: number): PositionFrame => {
      const home = Array<number>(22).fill(0);
      [home[18], home[19]] = [500, 200];
      [home[20], home[21]] = [600, 340];
      const s = Math.max(0, t - 10.2);
      return { t, ball: [600 + 150 * s, 340], home, away: Array<number>(22).fill(0) };
    };
    const list = [
      ev(2, "kickoff", { playerId: null }),
      ev(10, "pass"),
      ev(12, "shot", { shotKind: "foot" }),
      ev(13, "goal"),
    ];
    const frames = Array.from({ length: 41 }, (_, i) => at(i * 0.5));
    const acts = alignActions(clipActions(list, lineups, goalClip(list, 13)!), frames);
    const pass = acts.find((a) => a.kind === "kick")!;
    expect(pass.slot).toBe(10);
    expect(Math.abs(contact(pass) - 10.2)).toBeLessThan(0.4);
  });

  it("şutun yayı topun gerçek uçuşunda çizilir; kayıtlı maçta uzun top kayıttan", () => {
    const { shot, events } = shotAt();
    const acts = alignActions(clipActions(events, lineups, goalClip(events, 11)!), frames);
    const flights = shotFlights(events, acts);
    const [t0, t1] = flights.get(shot.seq)!;
    // Top ayaktayken yerde; gol olayı geçse de top çizgiye varana kadar yayda.
    expect(ballHeight(events, (10 + t0) / 2, 0, flights)).toBe(0);
    expect(ballHeight(events, (t0 + t1) / 2, 0, flights)).toBeGreaterThan(0.3);
    expect(ballHeight(events, t1 - 0.05, 0, flights)).toBeGreaterThan(0.2);
    // Ağda yere düşer.
    expect(ballHeight(events, t1 + 0.1, 0, flights)).toBeGreaterThan(0);
    expect(ballHeight(events, t1 + 1, 0, flights)).toBe(0);
    // Uzun top: kayıt varsa (yeni maçlar) karenin yüksekliği, yoksa olaydan tahmin.
    const long = [ev(50, "longBall"), ev(53, "dribble")];
    expect(ballHeight(long, 51.5, 0)).toBe(0);
    expect(ballHeight(long, 51.5, 3.2)).toBe(3.2);
    expect(ballHeight(long, 51.5)).toBeGreaterThan(5);
  });
});

it.each([-1, 1])("merkezde kaydedilen kornere çelmeyi çıkış tarafına uzatır (%s)", (sign) => {
  const list = [
    ev(10, "shot", { shotKind: "foot", xg: 0.03 }),
    ev(11, "save", { side: "away", playerId: "a0" }),
    ev(11.5, "corner"),
  ];
  const frames = Array.from({ length: 30 }, (_, i) => {
    const t = i * 0.5,
      home = Array(22).fill(0);
    home[18] = 800;
    home[19] = 340;
    return {
      t,
      home,
      away: [1020, 340, ...Array(20).fill(0)],
      ball: [
        800 + 220 * Math.min(1, Math.max(0, t - 10)),
        340 + sign * Math.max(0, t - 11.5) * 76,
      ] as [number, number],
    };
  });
  const actions = motionWindow(list, lineups, frames, 0.5, 10, false).actions;
  const dive = actions.find((a) => a.parry)!;
  expect(dive.kind).toBe("dive");
  expect(dive.reach?.side).toBe(sign);
  expect(dive.fingertip).toBe(true);
  expect(dive.closeDown).toBeUndefined();
  const hit = dive.flight!.end;
  const z = shotPosition(actions, hit, 49.5, 0)[1];
  expect(z * sign).toBeGreaterThan(1.2);
  // Eldivenden çıkan top aynı yana, kaldığı yerden sürer (play-track.ts).
  const later = (t: number) => {
    const { ball } = playFrame(frames, t, 0.5)!;
    return shotPosition(actions, t, ...toWorld(ball[0], ball[1]))[1] * sign;
  };
  expect(later(hit + 0.6)).toBeGreaterThan(z * sign - 0.01);
  expect(later(hit + 1.2)).toBeGreaterThan(z * sign + 1);
  expect(shotPosition(actions, hit + 0.9, 49.5, 4 * sign)[1]).toBe(4 * sign);
  expect(shotPosition(actions, hit, -49.5, 0, true)[1]).toBeCloseTo(-z);
  const kept = motionWindow(list.slice(0, 2), lineups, frames, 0.5, 10, false).actions;
  expect(kept.find((a) => a.shotSeq !== undefined)?.kind).toBe("catch");
});

it("dönen topa ikinci şutun zamanını ve ters köşeyi ilk uçuştan ayırır", () => {
  const shot = (t: number) => ev(t, "shot", { shotKind: "foot", xg: 0.08 });
  const save = (t: number) => ev(t, "save", { side: "away", playerId: "a0" });
  const events = [shot(1.5), save(2), shot(2.5), save(3)];
  const frames = Array.from({ length: 13 }, (_, i): PositionFrame => {
    const home = Array(22).fill(0);
    home[18] = i <= 3 ? 906 : 966;
    home[19] = i <= 3 ? 337 : 322;
    return {
      home,
      away: [1018, 340],
      t: i * 0.5,
      ball: i < 4 ? [912, 337] : i === 4 ? [1018, 331] : i === 5 ? [972, 323] : [1018, 354],
    };
  });
  const { actions } = motionWindow(events, lineups, frames, 0.5, 2, false);
  const [one, two] = actions.filter((a) => a.shotSeq !== undefined);
  expect(one?.parry).toBe(true);
  expect(one?.reboundShot).toBe(two?.shotSeq);
  expect(two?.followUp).toBe(true);
  expect(two?.flight?.release).toBeCloseTo(2.5);
  expect(two?.flight?.end).toBeCloseTo(3);
  expect(two?.reactAt).toBeGreaterThan(2.5);
  expect(two?.reach?.side).toBe(1);
  expect(one?.reach?.side).toBe(-1);
  expect(two?.closeDown).toBeUndefined();
});

it("kaleci hatası araya girdiğinde kayıtlı topu kalecinin düzleminde izler", () => {
  const list = [
    ev(1.5, "shot", { shotKind: "foot" }),
    ev(2, "keeperError", { side: "away", playerId: "a0" }),
    ev(2, "goal"),
  ];
  const series: PositionFrame[] = Array.from({ length: 9 }, (_, i) => ({
    ...frame,
    t: i / 2,
    away: [1027, 340, ...Array(20).fill(0)],
    ball: [i <= 3 ? 940 : 1062, 322],
    ballHeight: i === 3 ? 7 : 0,
  }));
  const original = structuredClone(series);
  for (const flipped of [false, true]) {
    const result = motionWindow(list, lineups, series, 0.5, 1, flipped);
    const save = result.actions.find((a) => a.kind === "concede")!;
    expect(save.reach?.side).toBe(-1);
    expect(save.toward?.x).toBeCloseTo((flipped ? -1 : 1) * 50.2, 2);
    expect(save.reach!.interceptHeight).toBeLessThan(0.8);
    expect(save.t + ACTION_LEAD.concede).toBeLessThan(save.lineAt!);
  }
  expect(series).toEqual(original);
});
it("merkezden kaydedilen penaltı golünde uçuş, kaleci ve file aynı köşeyi izler", () => {
  const list = [
    ev(1.5, "shot", { shotKind: "penalty", xg: 0.76 }),
    ev(2.5, "goal", { difficulty: 5 }),
  ];
  const series: PositionFrame[] = Array.from({ length: 10 }, (_, i) => ({
    ...frame,
    t: i / 2,
    home: [...Array(18).fill(0), 937, 340, 0, 0],
    away: [1030, 340, ...Array(20).fill(0)],
    ball: [i <= 3 ? 940 : 1062, 340],
  }));
  const original = structuredClone(series);
  for (const flip of [false, true]) {
    const { actions } = motionWindow(list, lineups, series, 0.5, 1, flip);
    const save = actions.find((a) => a.kind === "concede")!;
    const at = save.lineAt!;
    const [, z] = shotPosition(actions, at, 0, 0, flip);
    expect(Math.abs(z)).toBeGreaterThan(2.75);
    expect(Math.abs(z)).toBeLessThan(3.46);
    const caught = netImpact(actions, at, flip)!;
    expect(caught.side * caught.run.ball(0)[2]).toBeCloseTo(z, 1);
    expect(shotPosition(actions, at + 0.15, flip ? -53 : 53, 0, flip)[1]).toBeCloseTo(z);
    expect(save.reach?.side).toBe(Math.sign(z) * (flip ? -1 : 1));
    expect(save.reactAt!).toBeGreaterThan(save.flight!.release);
    expect(save.reactAt!).toBeLessThan(save.t + ACTION_LEAD.concede);
  }
  expect(series).toEqual(original);
});
it("kalecinin ortada tuttuğu kısa penaltıda sahte yan dalış eklemez", () => {
  const list = [
    ev(1.5, "shot", { shotKind: "penalty", xg: 0.76 }),
    ev(2, "save", { side: "away", playerId: "a0" }),
  ];
  const series: PositionFrame[] = Array.from({ length: 10 }, (_, i) => ({
    ...frame,
    t: i / 2,
    home: [...Array(18).fill(0), 937, 340, 0, 0],
    away: [1030, 340, ...Array(20).fill(0)],
    ball: [i <= 3 ? 940 : 1030, 340],
  }));
  const save = motionWindow(list, lineups, series, 0.5, 1, false).actions.find(
    (a) => a.shotSeq === list[0]!.seq,
  )!;
  expect(Math.abs(save.reach!.side!)).toBe(0);
  expect(save.kind).not.toBe("concede");
});
it("bağlantısız gol çizgiden önce ham konumu korur, çizgide iki direğin içinde kalır", () => {
  const list = [ev(2, "goal")];
  const series: PositionFrame[] = Array.from({ length: 9 }, (_, i) => ({
    ...frame,
    t: i / 2,
    away: [1030, 340, ...Array(20).fill(0)],
    ball: [i <= 3 ? 940 : 1062, 385],
  }));
  const { actions } = motionWindow(list, lineups, series, 0.5, 1, false);
  const line = actions.find((a) => a.kind === "concede")!.lineAt!;
  for (const s of [-1, 1]) {
    expect(shotPosition(actions, line - 0.2, s * 49, s * 4.5, s < 0)[1]).toBe(s * 4.5);
    expect(shotPosition(actions, line, s * 52.5, s * 4.5, s < 0)[1]).toBeCloseTo(s * 3.42);
    expect(shotPosition(actions, line, s * 52.5, s * 1.1, s < 0)[1]).toBeCloseTo(s * 1.1);
  }
});

it("tutulan şutta yana adım vuruşu, eldiveni ve maç saatini birlikte korur", () => {
  const list = [
    ev(1.5, "shot", { shotKind: "foot", xg: 0.04 }),
    ev(2.5, "save", { side: "away", playerId: "a0" }),
  ];
  const series: PositionFrame[] = Array.from({ length: 10 }, (_, i) => ({
    ...frame,
    t: i / 2,
    home: [...Array(18).fill(0), 855, 340, 0, 0],
    away: [1030, 340, ...Array(20).fill(0)],
    ball: [i <= 3 ? 860 : i === 4 ? 947 : 1030, 340],
  }));
  for (const flip of [true, false]) {
    const { actions } = motionWindow(list, lineups, series, 0.5, 1, flip);
    const save = actions.find((a) => a.shotSeq === list[0]!.seq)!;
    expect(save.kind).toBe("catch");
    const step = save.sideStep!;
    expect(step.hit).toBeCloseTo(2.5, 1);
    const [, z] = shotPosition(actions, step.hit, 50.5, 0, flip);
    expect(z).toBeCloseTo(save.toward!.z);
    expect(z).toBeCloseTo((flip ? -1 : 1) * step.offset);
    expect(shotPosition(actions, step.hit + 0.04, 50.5, 0, flip)[1]).toBeCloseTo(z);
    expect(shotPosition(actions, step.end, 50.5, 0, flip)[1]).toBe(0);
  }
});

it("V1.2.3 ikinci şut merkezde kalsa bile ilk kurtarışın temas zamanını çalmaz", () => {
  const shot = (t: number) => ev(t, "shot", { shotKind: "foot", xg: 0.08 });
  const save = (t: number) => ev(t, "save", { side: "away", playerId: "a0" });
  const list = [shot(1.5), save(2), shot(2.5), save(3)];
  const frames = Array.from({ length: 14 }, (_, i): PositionFrame => ({
    t: i * 0.5,
    home: [...Array(18).fill(0), i <= 3 ? 906 : 962, i <= 3 ? 338 : 316, 0, 0],
    away: [1018, 340, ...Array(20).fill(0)],
    ball:
      i < 4
        ? [912, 337]
        : i === 4
          ? [1018, 320]
          : i === 5
            ? [968, 316]
            : i === 6
              ? [1018, 355]
              : [1018, 340],
  }));
  const input = structuredClone({ list, frames });
  for (const flip of [false, true]) {
    const m = motionWindow(list, lineups, frames, 0.5, 2, flip);
    const [first, second] = m.actions.filter((a) => a.shotSeq !== undefined);
    expect(first!.flight!.end).toBeCloseTo(2);
    expect(second!.flight!.end).toBeCloseTo(3);
    expect(second!.keeperPlan!.style).toBe("recover");
    expect(first!.keeperPlan!.side).toBe(-second!.keeperPlan!.side);
    expect(
      m.actions.find((a) => a.variant === second!.shotSeq && a.target)?.preparation?.firstTime,
    ).toBe(true);
    expect(m.height(2.01, frames[4]!)).toBeGreaterThan(0.45);
    expect(m.height(2.49999, frames[5]!)).toBeLessThan(0.001);
  }
  expect({ list, frames }).toEqual(input);
});

it("geç kaydedilen kurtarışta ayaktan seken top bir kareliğine göğüs hizasına çıkmaz", () => {
  const shot = ev(1, "shot", { shotKind: "foot" });
  const save = ev(1.8, "save", { side: "away", playerId: "a0" });
  const flights = new Map([
    [shot.seq, [1, 1.5, drivePath(1, 1.5, 43, 0, 6, 1, 0.12, 0.7, 0)] as const],
  ]);
  for (const t of [1.500001, 1.54, 1.59, 1.75]) {
    expect(ballHeight([shot, save], t, 0, flights)).toBeLessThanOrEqual(0.12);
  }
});
