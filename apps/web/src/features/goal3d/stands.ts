import * as THREE from "three";
import { fanGeometry, fanMaterial, fanUniforms, farFan, wideFan, wideFanMaterial } from "./fans";
import type { CrowdMood } from "./crowd-mood";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kit } from "./players";

/**
 * 3D tekrarın tribünü ve seyircisi (Halit kararı, 2026-12-04; docs/3D_ASSETS.md › Tribün ve
 * seyirci). Tribün kodla çizilir (basamaklar, koltuklar takım renginde; dosya yok). Seyirci tek
 * gövdenin çok kopyası (`InstancedMesh`, `fans.ts`). Renkler ve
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
const SEAT_SPACING = 0.72;
const OCCUPANCY = 0.9;
/** Merdiven boşluğu: her bu kadar koltukta bir. */
const AISLE = 30;
/** Ortadan bir yana en çok koltuk (merdiven aralığının katı). */
const SEATS = AISLE * 5;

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
  /** Hareketin, yüzün ve kıyafetin tohumu (0–2π). */
  phase: number;
  /** 1: oturur, golde kalkar. 2: kulübede, hep oturur. */
  sit?: 0 | 1 | 2;
  /** Üstündeki renk (yoksa taraftarın takım renklerinden). */
  shirt?: string;
}

/** Yerden türetilen 0–1 arası sayı (rastgelesiz; aynı yer hep aynı sonucu verir). */
function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 0 erkek, 1 kadın, 2 çocuk. */
function personOf(s: Seat, i: number): 0 | 1 | 2 {
  const h = hash(i, Math.round(s.phase * 10000), 23);
  return s.sit === 2 || h < 0.62 ? 0 : h < 0.93 ? 1 : 2;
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

/** Sıranın boyu: köşede komşu tribünle birleşsin diye geri sıralar uzar. */
const rowLength = (length: number, row: number) => length + 2 * (1 + (row + 0.5) * ROW_DEPTH);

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
        size: f.horizontal
          ? [rowLength(f.length, r), h, ROW_DEPTH]
          : [ROW_DEPTH, h, rowLength(f.length, r)],
      });
    }
  }
  return rows;
}

/** Kimin taraftarı: stat ev sahibinindir, deplasmana yalnızca doğu kale arkası ayrılır. */
const fanOf = (side: StandSide): "home" | "away" => (side === "east" ? "away" : "home");

/** Dolu koltuklar (rastgelesiz). */
export function crowdSeats(endGap = END_GAP): Seat[] {
  const seats: Seat[] = [];
  SIDES.forEach((side, si) => {
    const f = sideFrame(side, endGap);
    for (let r = 0; r < STAND_ROWS; r++) {
      const out = f.inner + (r + 0.5) * ROW_DEPTH;
      // Koltuklar bütün sıralarda aynı hizadadır; ilk koltuk merdivendir.
      const n = 2 * SEATS;
      for (let i = 0; i < n; i++) {
        if (i % AISLE === 0 || hash(i, r, si + 7) >= OCCUPANCY) continue;
        const along = (i - SEATS + 0.5) * SEAT_SPACING;
        if (side === "east" && Math.abs(along) > 29.5) continue;
        if (Math.abs(along) > rowLength(f.length, r) / 2 - 0.4) continue;
        const [x, z] = f.at(along, out);
        seats.push({
          sector: si * 10 + Math.floor(i / AISLE),
          x,
          y: (r + 1) * ROW_RISE,
          z,
          yaw: f.yaw + (hash(i, r, si + 31) - 0.5) * 0.6,
          fan: fanOf(side),
          phase: hash(i, r, si + 53) * Math.PI * 2,
          // Kale arkasında maraton tribününe göre daha fazla ayakta seyirci.
          sit: hash(i, r, si + 71) < (f.horizontal ? 0.82 : 0.53) ? 1 : 0,
        });
      }
    }
  });
  return seats;
}

export interface Stands {
  group: THREE.Group;
  /** Seyircinin o anki havası (crowd-mood.ts). */
  update(mood: CrowdMood): void;
  /** Uzaktaki tribün bölümlerini sade figürle çiz (kameradan `distance` metre ötesi). */
  setView(eye: THREE.Vector3, distance: number, wideDistance?: number): void;
  disposeInactive(): void;
}

/** Koltuk sırtlıkları: sıra boyunca tek yüzey, koltuk araları ve merdivenler kesilir. */
function seatMaterial(color: string) {
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.42),
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec2 vSeat;\n" +
      s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvSeat=uv;");
    s.fragmentShader =
      "varying vec2 vSeat;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec2 q=vec2(abs(fract(vSeat.x)-.5),vSeat.y);
      if(mod(floor(vSeat.x),${AISLE}.)<.5 || q.x>.44-.16*smoothstep(.8,1.,q.y)) discard;
      diffuseColor.rgb*=.5+.6*q.y;`,
      );
  };
  // UV: x koltuk sırası, y alttan üste.
  m.defines = { ...m.defines, USE_UV: "" };
  m.customProgramCacheKey = () => "seats-1";
  return m;
}

/** Tribünü ve seyirciyi sahneye kurar. */
export function buildStands(
  home: Kit,
  away: Kit,
  lowPower = false,
  endGap = END_GAP,
  /** Tribün dışında oturanlar (kulübe). */
  extra: Seat[] = [],
): Stands {
  const group = new THREE.Group();
  group.name = "stands";

  // Basamaklar: beton, her sırada seyircinin arkasında takım renginde koltuklar.
  const concrete = new THREE.MeshStandardMaterial({ color: 0x354354, roughness: 0.95 });
  const seatMat = { home: seatMaterial(home.primary), away: seatMaterial(away.primary) };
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
      const length = horizontal ? r.size[0] : r.size[2];
      const back = new THREE.PlaneGeometry(length, 0.46);
      const uv = back.getAttribute("uv");
      for (let i = 0; i < uv.count; i++)
        uv.setX(i, ((uv.getX(i) - 0.5) * length) / SEAT_SPACING + SEATS);
      if (!horizontal) back.rotateY(-Math.PI / 2);
      const outward = side === "north" || side === "west" ? -1 : 1;
      strips.push(
        back.translate(
          r.center[0] + (horizontal ? 0 : outward * 0.33),
          r.size[1] + 0.52,
          r.center[2] + (horizontal ? outward * 0.33 : 0),
        ),
      );
    }
    // Tribün önünde iki yatay korkuluk ve eşit aralıklı dikmeler.
    // Basamaklarla aynı geometride kalır, arkadaki tribün ayrı elenebilir.
    const front = sideFrame(side, endGap);
    for (const h of [0.62, 1.04]) {
      const [x, z] = front.at(0, front.inner - 0.14);
      steps.push(
        new THREE.BoxGeometry(
          horizontal ? front.length : 0.052,
          0.052,
          horizontal ? 0.052 : front.length,
        ).translate(x, h, z),
      );
    }
    const sections = Math.ceil(front.length / 2.8);
    for (let i = 0; i <= sections; i++) {
      const [x, z] = front.at(front.length * (i / sections - 0.5), front.inner - 0.14);
      steps.push(new THREE.BoxGeometry(0.058, 1.04, 0.058).translate(x, 0.52, z));
    }
    const step = new THREE.Mesh(mergeGeometries(steps), concrete);
    step.receiveShadow = true;
    group.add(
      step,
      new THREE.Mesh(mergeGeometries(strips), seatMat[side === "east" ? "away" : "home"]),
    );
    for (const part of [...steps, ...strips]) part.dispose();
  }

  // Seyirci: bölüm başına bir InstancedMesh; hareket ve renk gölgelendiricide (fans.ts).
  const seats = [...crowdSeats(endGap), ...extra];
  const near = fanGeometry();
  const far = farFan();
  const wide = wideFan();
  const colors = {
    home: [new THREE.Color(home.primary), new THREE.Color(home.secondary)],
    away: [new THREE.Color(away.primary), new THREE.Color(away.secondary)],
  };
  const uniforms = fanUniforms(colors.home[0]!, colors.away[0]!);
  const material = fanMaterial(uniforms);
  const distantMaterial = wideFanMaterial(uniforms);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const size = new THREE.Vector3();
  const tint = new THREE.Color();
  const neutral = [0x1c2430, 0x6d7780, 0xb9b3a4, 0x1b1c20, 0x4a4436, 0x3a4a63, 0x5b2a2a, 0x8b7a5e];
  // Birbirine yakın koltukları birlikte çiz. Diğer tribünler kamera dışında
  // kaldığında Three.js bu grupları tek seferde eleyebilir.
  const sections = new Map<number, Seat[]>();
  const blocks: {
    mesh: THREE.InstancedMesh;
    near: THREE.BufferGeometry;
    far: THREE.BufferGeometry;
    wide: THREE.BufferGeometry;
    center: THREE.Vector3;
  }[] = [];
  const local = new THREE.Vector3();
  seats.forEach((seat, i) => {
    // Telefonda her üç kişiden biri çizilmez, yerinde boş koltuğu görünür.
    if (lowPower && i % 3 === 2) return;
    const id = seat.sector;
    const rows = sections.get(id) ?? [];
    rows.push(seat);
    sections.set(id, rows);
  });
  sections.forEach((mine) => {
    const g = near.clone();
    const phase = new THREE.InstancedBufferAttribute(new Float32Array(mine.map((s) => s.phase)), 1);
    // Atkı kulübün öbür renginde (ana renkteki tişörtün üstünde seçilsin).
    const scarf = new THREE.InstancedBufferAttribute(
      new Float32Array(mine.flatMap((s) => colors[s.fan][1]!.toArray())),
      3,
    );
    const sit = new THREE.InstancedBufferAttribute(
      new Float32Array(mine.map((s) => s.sit ?? 0)),
      1,
    );
    const people = mine.map((s, i) => personOf(s, i));
    // Yan yana ayakta duran ikililer golde birbirine sarılır.
    const hugs = new Float32Array(mine.length);
    for (let i = 0; i + 1 < mine.length; i++) {
      const [a, b] = [mine[i]!, mine[i + 1]!];
      const beside = Math.hypot(a.x - b.x, a.z - b.z) < SEAT_SPACING * 1.1 && a.y === b.y;
      if (!beside || hugs[i] || a.sit || b.sit || a.fan !== b.fan) continue;
      if (people[i] === 2 || people[i + 1] === 2 || hash(i, mine.length, 17) > 0.3) continue;
      // Komşunun, bakana göre hangi yanda olduğu.
      const s = Math.sign((b.x - a.x) * Math.cos(a.yaw) - (b.z - a.z) * Math.sin(a.yaw)) || 1;
      hugs[i] = s;
      hugs[i + 1] = -s;
    }
    const who = new THREE.InstancedBufferAttribute(
      new Float32Array(mine.flatMap((s, i) => [people[i]!, s.fan === "home" ? 0 : 1, hugs[i]!])),
      3,
    );
    const simple = mine[0]?.sit === 2 ? g : far.clone();
    const tiny = simple === g ? g : wide.clone();
    for (const geo of [g, simple, tiny]) {
      geo.setAttribute("aPhase", phase);
      geo.setAttribute("aScarf", scarf);
      geo.setAttribute("aSit", sit);
      geo.setAttribute("aWho", who);
    }
    const mesh = new THREE.InstancedMesh(g, material, mine.length);
    mine.forEach((s, i) => {
      q.setFromAxisAngle(up, s.yaw);
      const seed = Math.round(s.phase * 10000);
      const width = 0.86 + hash(i, seed, 3) * 0.26;
      const child = people[i] === 2;
      const tall = (people[i] === 1 ? 0.84 : 0.89) + hash(i, seed, 4) * 0.16;
      size.set(
        child ? 0.72 : width,
        child ? 0.62 + 0.14 * hash(i, seed, 4) : tall,
        child ? 0.74 : width,
      );
      m.compose(new THREE.Vector3(s.x, s.y, s.z), q, size);
      mesh.setMatrixAt(i, m);
      // Taraftarların çoğu ana renkte, bir kısmı ikinci renkte.
      const pair = colors[s.fan];
      const roll = hash(i, seed, 5);
      if (s.shirt) tint.set(s.shirt);
      else if (roll < 0.88) tint.copy(pair[roll < 0.63 ? 0 : 1]!);
      else tint.setHex(neutral[seed % neutral.length]!);
      mesh.setColorAt(
        i,
        tint.multiplyScalar((s.shirt ? 0.83 : 0.53) + hash(i, seed, 7) * (s.shirt ? 0.17 : 0.43)),
      );
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 0.9;
    group.add(mesh);
    blocks.push({ mesh, near: g, far: simple, wide: tiny, center: mesh.boundingSphere!.center });
  });

  return {
    group,
    update(mood) {
      uniforms.uTime.value = mood.time;
      uniforms.uCheer.value.fromArray(mood.cheer);
      uniforms.uSad.value.fromArray(mood.sad);
      uniforms.uTense.value.fromArray(mood.tense);
      uniforms.uBall.value.fromArray(mood.ball);
    },
    disposeInactive() {
      if (!blocks.some((b) => b.mesh.material === distantMaterial)) distantMaterial.dispose();
      if (!blocks.some((b) => b.mesh.material === material)) material.dispose();
      for (const b of blocks)
        for (const g of new Set([b.near, b.far, b.wide])) if (g !== b.mesh.geometry) g.dispose();
    },
    setView(eye, distance, wideDistance = Infinity) {
      group.worldToLocal(local.copy(eye));
      for (const b of blocks) {
        const d = local.distanceToSquared(b.center);
        const nearEdge = distance * (b.mesh.geometry === b.near ? 1.04 : 0.96);
        const farEdge = wideDistance * (b.mesh.geometry === b.wide ? 0.96 : 1.04);
        const geometry = d < nearEdge ** 2 ? b.near : d > farEdge ** 2 ? b.wide : b.far;
        if (b.mesh.geometry !== geometry) {
          b.mesh.geometry = geometry;
          b.mesh.material = geometry === b.wide ? distantMaterial : material;
        }
      }
    },
  };
}
