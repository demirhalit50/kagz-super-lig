import { kitWithImageNow } from "./kit-image";
import type { MatchEvent, MatchLineups, Side } from "@kagz/shared";
import * as THREE from "three";
import type { Signal } from "./intent";
import type { Kit } from "./players";

/**
 * Kulübe (Burak, 2026-12-22): karşı kenarda iki kulübe; önünde teknik direktörler, yanlarında ısınan
 * yedekler. Ev sahibi ekranda hep solda: takımlar yer değiştirse de kulübeler yerinde kalır.
 * Ölçüler dünya ekseninde metre, saatler maç saniyesi.
 */
export const BENCH_X = 13;
const BENCH_Z = -40.9;
const WIDTH = 8.6;
/** Reklam panosunun kulübeler önündeki açıklığının yarısı. */
export const BENCH_OPENING = 18.4;

const ease = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};
const pulse = (age: number, length: number) => ease(age / 0.5) * ease((length - age) / 0.6);

export const benchSign = (side: Side) => (side === "home" ? -1 : 1);

/** Kulübede oturanların yeri: bacakları zeminin altında kalır, uzaktan oturuyor görünür. */
export function benchSeats(): { x: number; z: number; side: Side; seed: number }[] {
  return (["home", "away"] as const).flatMap((side) =>
    Array.from({ length: 7 }, (_, i) => ({
      x: benchSign(side) * BENCH_X + (i - 3) * 1.05,
      z: BENCH_Z - 0.25,
      side,
      seed: i + (side === "home" ? 0 : 7),
    })),
  );
}

export function dugouts(home: Kit, away: Kit): THREE.Group {
  const group = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({
    color: 0xdfe5ea,
    roughness: 0.45,
    metalness: 0.3,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9fc3d8,
    roughness: 0.12,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Kavisli tavan: arkadan öne doğru uzanan çeyrek silindir.
  const roof = new THREE.CylinderGeometry(1.75, 1.75, WIDTH, 14, 1, true, Math.PI, Math.PI * 0.62);
  roof.rotateZ(Math.PI / 2);
  const back = new THREE.BoxGeometry(WIDTH, 0.55, 0.12);
  const strip = new THREE.BoxGeometry(WIDTH + 0.1, 0.24, 0.1);

  const post = new THREE.BoxGeometry(0.09, 2.1, 0.09);
  for (const side of ["home", "away"] as const) {
    const x = benchSign(side) * BENCH_X;
    const kit = kitWithImageNow(side === "home" ? home : away);
    const g = new THREE.Group();
    g.position.set(x, 0, BENCH_Z);
    const cover = new THREE.Mesh(roof, glass);
    cover.position.set(0, 0.55, 0.45);
    const wall = new THREE.Mesh(back, frame);
    wall.position.set(0, 0.28, -1.15);
    const band = new THREE.Mesh(
      strip,
      new THREE.MeshStandardMaterial({ color: kit.primary, roughness: 0.6 }),
    );
    band.position.set(0, 2.2, 0.62);
    g.add(cover, wall, band);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(post, frame);
      p.position.set((s * WIDTH) / 2, 1.05, 0.62);
      g.add(p);
    }
    // Oturma merkezleri benchSeats ile birebir. Tek çizim çağrısında koltuk,
    // yan destek, başlık, basamak, sağlık çantası ve soğutucu.
    const parts: [
      number,
      number,
      number,
      number,
      number,
      number,
      THREE.ColorRepresentation,
      number?,
    ][] = [];
    for (let i = -3; i <= 3; i++) {
      const u = i * 1.05;
      parts.push(
        [u, 0.68, -0.64, 0.77, 0.97, 0.17, 0x182534, -0.12],
        [u, 0.36, -0.28, 0.77, 0.14, 0.65, 0x243445],
        [u, 1.16, -0.69, 0.58, 0.22, 0.17, kit.primary],
        [u, 0.2, -0.4, 0.19, 0.35, 0.24, 0x111923],
      );
      for (const sign of [-1, 1])
        parts.push([u + sign * 0.38, 0.77, -0.53, 0.08, 0.66, 0.22, kit.primary, -0.12]);
    }
    parts.push(
      [0, 0.05, 0, WIDTH, 0.1, 1.98, 0x27323a],
      [0, 0.1, 0.96, WIDTH, 0.026, 0.07, 0xf0ce66],
      [3.76, 0.33, 0.4, 0.7, 0.45, 0.5, 0xbc4031],
      [3.76, 0.58, 0.4, 0.73, 0.07, 0.53, 0xe8eeee],
      [-3.74, 0.25, 0.48, 0.68, 0.3, 0.34, 0x19232e],
      [-3.74, 0.25, 0.66, 0.6, 0.06, 0.025, 0xff8740],
    );
    // Kavisli polikarbonatın taşıyıcıları ve arka pano.
    parts.push(
      [0, 0.87, -1.067, WIDTH, 0.65, 0.08, 0x1b2c41],
      [0, 1.22, -0.99, WIDTH, 0.055, 0.06, kit.primary],
      [0, 2.12, 0.48, WIDTH, 0.05, 0.35, 0x283648],
    );
    for (const u of [-WIDTH / 2, -1.575, 1.575, WIDTH / 2]) {
      for (let j = 0; j < 8; j++) {
        const a = ((j + 0.5) * Math.PI) / 16;
        parts.push([
          u,
          0.55 + 1.75 * Math.sin(a),
          0.45 - 1.75 * Math.cos(a),
          0.055,
          0.36,
          0.055,
          0xb2becb,
          a,
        ]);
      }
    }
    const furniture = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ roughness: 0.72 }),
      parts.length,
    );
    const obj = new THREE.Object3D();
    parts.forEach(([x, y, z, w, h, d, color, tilt], i) => {
      obj.position.set(x, y, z);
      obj.rotation.x = tilt ?? 0;
      obj.scale.set(w, h, d);
      obj.updateMatrix();
      furniture.setMatrixAt(i, obj.matrix);
      furniture.setColorAt(i, new THREE.Color(color));
    });
    furniture.receiveShadow = true;
    g.add(furniture);
    group.add(g);
  }
  return group;
}

/** Teknik direktör: koyu takım elbise, takımlar karışmasın diye yakası kulüp renginde. */
export const coachKit = (kit: Kit, side: Side): Kit => {
  const primary = side === "home" ? "#1c222c" : "#3b424c";
  return {
    primary,
    secondary: side === "home" ? "#171c25" : "#2c323b",
    collarColor: kitWithImageNow(kit).primary,
    wear: "suit",
  };
};

export interface Person {
  x: number;
  z: number;
  lookX: number;
  lookZ: number;
  gesture?: Signal;
}

/** Teknik direktörün yeri ve tepkisi: gol, kaçan fırsat, faul; arada oyuncularına seslenir. */
export function coachAt(
  events: readonly MatchEvent[],
  count: number,
  side: Side,
  t: number,
  ballX: number,
  ballZ: number,
): Person {
  const sign = benchSign(side);
  const seed = side === "home" ? 0 : 5.3;
  const x = sign * (10.6 + 2.6 * Math.sin((t + seed * 9) / 11));
  let gesture: Signal | undefined;
  for (let i = count - 1; i >= 0 && t - events[i]!.t < 40; i--) {
    const e = events[i]!;
    const age = t - e.t;
    const mine = e.side === side;
    if (e.type === "goal") {
      gesture = mine
        ? {
            kind: "raise",
            weight: pulse(age - 0.4, 22),
            hand: 1,
            // Yumruklarını sıkar, sonra alkışlar.
            cheer: { kind: age < 10 ? "fists" : "clap", time: (age / 2.6) % 4.6, seed: 0.4 },
          }
        : { kind: "regret", weight: pulse(age - 1, 22), hand: 1 };
      break;
    }
    if (
      age < 8 &&
      (e.type === "save" ||
        e.type === "yellowCard" ||
        e.type === "redCard" ||
        e.type === "corner" ||
        e.type === "penalty")
    ) {
      const weight = pulse(age - 0.15, 7.7);
      const step = Math.sin((Math.PI * age) / 8) ** 2;
      const hand = ballX > x ? 1 : -1;
      if (e.type === "save")
        gesture = mine
          ? { kind: "raise", weight, hand, cheer: { kind: "clap", time: age / 2.6, seed: 0.38 } }
          : { kind: "miss", weight, hand };
      else if (e.type === "corner") gesture = { kind: mine ? "point" : "organize", hand, weight };
      else if (e.type === "penalty") gesture = { kind: "offer", hand, weight };
      else gesture = { kind: mine ? "appeal" : "point", hand, weight };
      return {
        x: x + hand * step * 0.82,
        z: -36.9 + step * 1.26,
        lookX: ballX,
        lookZ: ballZ,
        gesture,
      };
    }
    if (e.type === "miss" && mine && (events[i - 1]?.xg ?? 0) >= 0.12 && age < 7) {
      gesture = { kind: "miss", weight: pulse(age - 0.4, 6), hand: 1 };
      break;
    }
    if ((e.type === "foul" || e.type === "offside") && age < 6) {
      // Aleyhine karar: kollarını açıp itiraz eder.
      if (mine) gesture = { kind: "appeal", weight: pulse(age - 0.8, 4.8), hand: -sign };
      break;
    }
  }
  if (!gesture) {
    const beat = (t + seed * 4) % 17;
    const call = pulse(beat - 3, 3.4) || pulse(beat - 10, 2.6);
    if (call > 0.01)
      gesture = { kind: beat < 8 ? "point" : "offer", weight: call, hand: ballX > x ? 1 : -1 };
  }
  return { x, z: -36.9, lookX: ballX, lookZ: ballZ, ...(gesture ? { gesture } : {}) };
}

/** Isınan yedekler: kulübenin yanında gidip gelir, uçlarda esner. Oyuna girenler listeden düşer. */
export function warmups(lineups: MatchLineups | null, used: ReadonlySet<string>, side: Side) {
  return (lineups?.bench?.[side] ?? [])
    .filter((p) => p.position !== "GK" && !used.has(p.playerId))
    .slice(0, 2);
}
export function warmupAt(side: Side, index: number, t: number): Person {
  const sign = benchSign(side);
  const period = 40;
  const u = ((t + index * 2.2 + (side === "home" ? 0 : 13)) % period) / period;
  // Gidiş, uçta durup esneme, dönüş, esneme.
  const run = u < 0.32 ? ease(u / 0.32) : u < 0.5 ? 1 : u < 0.82 ? 1 - ease((u - 0.5) / 0.32) : 0;
  const still = u > 0.34 && u < 0.5 ? (u - 0.34) * period : u > 0.84 ? (u - 0.84) * period : -1;
  const stretch = still >= 0 ? pulse(still, 0.16 * period) : 0;
  return {
    x: sign * (23.5 + 13 * run),
    z: -36.6 - index * 1.15,
    lookX: sign * 30,
    lookZ: 0,
    ...(stretch > 0.01
      ? { gesture: { kind: "raise" as const, weight: stretch * 0.9, hand: 1 } }
      : {}),
  };
}
