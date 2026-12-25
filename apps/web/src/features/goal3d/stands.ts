import * as THREE from "three";
import { CROWD_GLSL, farPerson, markParts } from "./crowd-look";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kit } from "./players";

/**
 * 3D tekrarın tribünü ve seyircisi (Halit kararı, 2026-12-04; docs/3D_ASSETS.md › Tribün ve
 * seyirci). Tribün kodla çizilir (basamaklar, koltuklar takım renginde; dosya yok). Seyirci tek
 * ya da birkaç modelin çok kopyası (`InstancedMesh`); model yoksa basit bir figür. Renkler ve
 * doluluk yerden türetilir (rastgelesiz): aynı maç hep aynı görünür. Golde seyirci zıplar.
 *
 * Eksenler sahneyle aynı (metre, saha ortası sıfır): x uzunluk, z en, y yukarı. Ev sahibi -x
 * kalesini korur: ev sahibi taraftarı -x kale arkasında, deplasmanınki +x kale arkasında.
 */

const PITCH_L = 105;
const PITCH_W = 68;
/** Yan tribünün taç çizgisine, kale arkası tribününün kale çizgisine uzaklığı (m). */
export const SIDE_GAP = 10;
/** Kale arkası kamerası kale çizgisinin 22 m gerisinde: tribün ondan da geride başlar. */
export const END_GAP = 26;
export const STAND_ROWS = 10;
export const ROW_DEPTH = 0.85;
export const ROW_RISE = 0.45;
/** Koltuk aralığı (m) ve dolu koltuk oranı (telefonda da akıcı kalsın diye seyrek). */
const SEAT_SPACING = 0.8;
const OCCUPANCY = 0.81;

export type StandSide = "north" | "south" | "west" | "east";

export interface StandRow {
  side: StandSide;
  row: number;
  /** Basamağın ortası ve boyu (m). */
  center: [number, number, number];
  size: [number, number, number];
}

export interface Seat {
  sector: number;
  x: number;
  y: number;
  z: number;
  /** Sahaya bakış (radyan, y ekseni çevresinde). */
  yaw: number;
  /** Kimin taraftarı (forma rengi buradan). */
  fan: "home" | "away";
  /** Zıplama evresi (0–2π). */
  phase: number;
}

/** Yerden türetilen 0–1 arası sayı (rastgelesiz; aynı yer hep aynı sonucu verir). */
function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const SIDES: StandSide[] = ["north", "south", "west", "east"];

/** Tribünün bir kenarı: başlangıç uzaklığı, uzunluk, dışarı yönü ve sahaya bakış. */
function sideFrame(side: StandSide, endGap: number) {
  const halfL = PITCH_L / 2;
  const halfW = PITCH_W / 2;
  if (side === "north" || side === "south") {
    const s = side === "north" ? -1 : 1;
    return {
      length: PITCH_L + 2 * (endGap - 1),
      inner: halfW + SIDE_GAP,
      at: (along: number, out: number) => [along, s * out] as const,
      yaw: s > 0 ? Math.PI : 0,
      horizontal: true,
    };
  }
  const s = side === "west" ? -1 : 1;
  return {
    length: PITCH_W + 2 * (SIDE_GAP - 1),
    inner: halfL + endGap,
    at: (along: number, out: number) => [s * out, along] as const,
    yaw: s > 0 ? -Math.PI / 2 : Math.PI / 2,
    horizontal: false,
  };
}

/** Basamaklar: her kenarda `STAND_ROWS` sıra, dışa doğru yükselir. */
export function standRows(endGap = END_GAP): StandRow[] {
  const rows: StandRow[] = [];
  for (const side of SIDES) {
    const f = sideFrame(side, endGap);
    for (let r = 0; r < STAND_ROWS; r++) {
      const out = f.inner + (r + 0.5) * ROW_DEPTH;
      const h = (r + 1) * ROW_RISE;
      const [x, z] = f.at(0, out);
      rows.push({
        side,
        row: r,
        center: [x, h / 2, z],
        size: f.horizontal ? [f.length, h, ROW_DEPTH] : [ROW_DEPTH, h, f.length],
      });
    }
  }
  return rows;
}

/** Kimin taraftarı: kale arkaları kendi takımının, yanlar çoğunlukla ev sahibinin. */
function fanOf(side: StandSide, along: number, row: number): "home" | "away" {
  if (side === "west") return "home";
  if (side === "east") return "away";
  return hash(Math.round(along * 10), row, side === "north" ? 1 : 2) < 0.7 ? "home" : "away";
}

/** Dolu koltuklar (rastgelesiz). */
export function crowdSeats(endGap = END_GAP): Seat[] {
  const seats: Seat[] = [];
  SIDES.forEach((side, si) => {
    const f = sideFrame(side, endGap);
    const n = Math.floor(f.length / SEAT_SPACING);
    for (let r = 0; r < STAND_ROWS; r++) {
      const out = f.inner + (r + 0.5) * ROW_DEPTH;
      for (let i = 0; i < n; i++) {
        if (i % 26 === 0 || hash(i, r, si + 7) >= OCCUPANCY) continue;
        const along = -f.length / 2 + (i + 0.5) * SEAT_SPACING;
        const [x, z] = f.at(along, out);
        seats.push({
          sector: si * 10 + Math.floor(i / 26),
          x,
          y: (r + 1) * ROW_RISE,
          z,
          yaw: f.yaw + (hash(i, r, si + 31) - 0.5) * 0.6,
          fan: fanOf(side, along, r),
          phase: hash(i, r, si + 53) * Math.PI * 2,
        });
      }
    }
  });
  return seats;
}

/** Golden sonra seyircinin zıplama gücü (0–1): hemen başlar, 6 sn'de söner. */
export function cheerAmount(t: number, cheerT: number | null): number {
  if (cheerT === null) return 0;
  const d = t - cheerT;
  if (d < 0 || d > 6) return 0;
  return Math.min(1, d / 0.3) * (1 - d / 6);
}

/**
 * Model yoksa seyirci: gövde ve baş (ayaklar y = 0'da, yüz +z). Köşe rengi modelinkiyle aynı
 * düzende: rgb taban renk, alfa 1 olan köşe takım rengine boyanır (burada hepsi).
 */
export function fallbackPerson(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.2, 0.24, 1.1, 6);
  body.translate(0, 0.55, 0);
  const head = new THREE.SphereGeometry(0.15, 6, 5);
  head.translate(0, 1.32, 0);
  const g = mergeGeometries([body, head])!;
  const n = g.getAttribute("position").count;
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(n * 4).fill(1), 4));
  return g;
}

export interface Stands {
  group: THREE.Group;
  /** Maç saati ile seyirci zıplaması. */
  update(t: number, cheer: number): void;
  /** Uzaktaki tribün bölümlerini sade figürle çiz (kameradan `distance` metre ötesi). */
  setView(eye: THREE.Vector3, distance: number): void;
}

/**
 * Tribünü ve seyirciyi sahneye kurar. `people`: seyirci modelinin pozları (`crowd.glb`; ayaklar
 * y = 0, yüz +z, köşe rengi vec4: rgb ten / pantolon / ayakkabı, alfa 1 tişört); boşsa yedek
 * figür. Koltuklar pozlara sırayla dağıtılır. Tişört taraftarın takım renginde.
 */
export function buildStands(
  home: Kit,
  away: Kit,
  people: THREE.BufferGeometry[] = [],
  lowPower = false,
  endGap = END_GAP,
  /** Tribün dışında oturanlar (kulübe). */
  extra: Seat[] = [],
): Stands {
  const group = new THREE.Group();
  group.name = "stands";

  // Basamaklar: beton, her sıranın önünde takım renginde koltuk şeridi.
  const concrete = new THREE.MeshStandardMaterial({ color: 0x354354, roughness: 0.95 });
  const seatMat = {
    home: new THREE.MeshStandardMaterial({
      color: new THREE.Color(home.primary).multiplyScalar(0.35),
      roughness: 0.8,
    }),
    away: new THREE.MeshStandardMaterial({
      color: new THREE.Color(away.primary).multiplyScalar(0.35),
      roughness: 0.8,
    }),
  };
  // Aynı malzemeli sabit basamakları her tribünde birleştir. Dört yön ayrı
  // kalır, kamera arkasındaki tribünler hâlâ elenebilir.
  const rows = standRows(endGap);
  for (const side of ["north", "south", "west", "east"] as const) {
    const steps: THREE.BufferGeometry[] = [];
    const strips: THREE.BufferGeometry[] = [];
    const horizontal = side === "north" || side === "south";
    for (const r of rows) {
      if (r.side !== side) continue;
      steps.push(new THREE.BoxGeometry(...r.size).translate(...r.center));
      strips.push(
        new THREE.BoxGeometry(
          horizontal ? r.size[0] : 0.35,
          0.12,
          horizontal ? 0.35 : r.size[2],
        ).translate(r.center[0], r.size[1] + 0.06, r.center[2]),
      );
    }
    const step = new THREE.Mesh(mergeGeometries(steps), concrete);
    step.receiveShadow = true;
    group.add(
      step,
      new THREE.Mesh(mergeGeometries(strips), seatMat[side === "east" ? "away" : "home"]),
    );
    for (const part of [...steps, ...strips]) part.dispose();
  }

  // Seyirci: pozlara göre birkaç InstancedMesh; renk forma renginden, zıplama gölgelendiricide.
  const seats = [...crowdSeats(endGap), ...extra];
  const poses = (people.length ? people : [fallbackPerson()]).map((g) => markParts(g));
  const simple = [farPerson(), farPerson(true)];
  const uniforms = { uCheer: { value: 0 }, uTime: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    // Uzakta tek piksele inen seyircilerin ışık farklarını yumuşat.
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      float distanceFade = smoothstep(35., 95., length(vViewPosition));
      outgoingLight = mix(outgoingLight, vec3(.095,.105,.125), .19*distanceFade);
      #include <opaque_fragment>
    `,
    );
    s.vertexShader =
      "uniform float uCheer;\nuniform float uTime;\nattribute float aPhase;\nattribute vec3 aScarf;\n" +
      CROWD_GLSL +
      s.vertexShader
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float wave = sin(uTime * 2.6 + aPhase);
          float upper = smoothstep(0.55,1.6,position.y);
          // Tribünün üçte biri maç boyunca tezahüratla yaylanır, golde herkes zıplar.
          float fan = step(.66, fract(aPhase*7.31));
          float bounce = fan * .07 * abs(sin(uTime * 4.4 + floor(aPhase*2.)*.35));
          transformed.x += upper * (0.064 + 0.07*uCheer) * wave;
          transformed.y += upper * 0.035 * wave + bounce + uCheer * 0.35 * abs(sin(uTime * 9.0 + aPhase));
          transformed.z += upper * 0.045 * cos(uTime*1.75+aPhase);`,
        )
        // Tişört ve atkı takım renginde, ten, saç ve pantolon kişiye göre (crowd-look.ts).
        .replace(
          "#include <color_vertex>",
          "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n" +
            "vColor.rgb = fanColor( instanceColor.rgb, aScarf );\n#endif",
        );
  };
  material.customProgramCacheKey = () => "crowd-2";
  const colors = {
    home: [new THREE.Color(home.primary), new THREE.Color(home.secondary)],
    away: [new THREE.Color(away.primary), new THREE.Color(away.secondary)],
  };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const size = new THREE.Vector3();
  const tint = new THREE.Color();
  const neutral = [0x222f40, 0x7a8d9a, 0xc4c0b5, 0x273343];
  // Birbirine yakın koltukları birlikte çiz. Diğer tribünler kamera dışında
  // kaldığında Three.js bu grupları tek seferde eleyebilir.
  const sections = new Map<number, Seat[]>();
  const blocks: {
    mesh: THREE.InstancedMesh;
    near: THREE.BufferGeometry;
    far: THREE.BufferGeometry;
    center: THREE.Vector3;
  }[] = [];
  const local = new THREE.Vector3();
  seats.forEach((seat, i) => {
    if (lowPower && i % 2 === 1) return;
    const id = seat.sector * 2 + (lowPower ? 0 : i % 2);
    const rows = sections.get(id) ?? [];
    rows.push(seat);
    sections.set(id, rows);
  });
  sections.forEach((mine, id) => {
    const geometry = poses[id % poses.length]!;
    const g = geometry.clone();
    const phase = new THREE.InstancedBufferAttribute(new Float32Array(mine.map((s) => s.phase)), 1);
    // Atkı kulübün öbür renginde (ana renkteki tişörtün üstünde seçilsin).
    const scarf = new THREE.InstancedBufferAttribute(
      new Float32Array(mine.flatMap((s) => colors[s.fan][1]!.toArray())),
      3,
    );
    const far = simple[id % 3 === 0 ? 1 : 0]!.clone();
    for (const geo of [g, far]) {
      geo.setAttribute("aPhase", phase);
      geo.setAttribute("aScarf", scarf);
    }
    const mesh = new THREE.InstancedMesh(g, material, mine.length);
    mine.forEach((s, i) => {
      q.setFromAxisAngle(up, s.yaw);
      const seed = Math.round(s.phase * 10000);
      const width = 0.86 + hash(i, seed, 3) * 0.26;
      size.set(width, 0.88 + hash(i, seed, 4) * 0.19, width);
      m.compose(new THREE.Vector3(s.x, s.y, s.z), q, size);
      mesh.setMatrixAt(i, m);
      // Taraftarların çoğu ana renkte, bir kısmı ikinci renkte.
      const pair = colors[s.fan];
      const roll = hash(i, seed, 5);
      if (roll < 0.76) tint.copy(pair[roll < 0.59 ? 0 : 1]!);
      else tint.setHex(neutral[seed % neutral.length]!);
      mesh.setColorAt(i, tint.multiplyScalar(0.39 + hash(i, seed, 7) * 0.56));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 0.35;
    group.add(mesh);
    blocks.push({ mesh, near: g, far, center: mesh.boundingSphere!.center });
  });

  return {
    group,
    update(t, cheer) {
      uniforms.uTime.value = t;
      uniforms.uCheer.value = cheer;
    },
    setView(eye, distance) {
      group.worldToLocal(local.copy(eye));
      for (const b of blocks) {
        const geometry = local.distanceTo(b.center) > distance ? b.far : b.near;
        if (b.mesh.geometry !== geometry) b.mesh.geometry = geometry;
      }
    },
  };
}
