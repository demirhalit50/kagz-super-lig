import * as THREE from "three";
import { END_GAP, SIDE_GAP, STAND_ROWS, ROW_DEPTH, ROW_RISE } from "./stands";
import type { Kit } from "./players";

// Üst tribündeki küçük siluetler aynı atlasa çizilir. Dört kenar ve köşeler
// tek geometri kullanır, uzak sıralar için iskelet ya da ayrı ışık gerekmez.
/** Üst tribünün koltuk düzeni: doku ve önündeki insanlar aynı ızgarayı paylaşır. */
export const TIER = { rows: 21, seats: 56, repeat: 18, depth: 16, from: 2.67, to: 13 };

function terraceMap(kit: Kit, name: string | undefined, low: boolean, painted: boolean) {
  const canvas = document.createElement("canvas");
  // Çizim 1024×512 ölçüsündedir; güçlü cihazda iki kat keskin.
  const scale = low ? 1 : 2;
  canvas.width = 1024 * scale;
  canvas.height = 512 * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  const oval = (x: number, y: number, rx: number, ry: number) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  let seed = 43;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
  ctx.fillStyle = "#121d29";
  ctx.fillRect(0, 0, 1024, 512);
  const shirts = [
    kit.primary,
    kit.primary,
    kit.secondary,
    "#dadcd6",
    "#41536a",
    "#7c8291",
    "#1a2639",
    "#27313e",
    "#9b5139",
  ];
  const faces = ["#d7a486", "#895d48", "#ffd1aa", "#ad8065"];
  for (let r = 0; r < 21; r++) {
    const y = 8 + r * 21;
    ctx.fillStyle = "#455064";
    ctx.fillRect(0, y + 10, 1024, 3);
    for (let j = 0; j < 56; j++) {
      const x = 10 + 18 * j + 4 * (random() - 0.5);
      if (j % 28 < 2) {
        ctx.fillStyle = "#697079";
        ctx.fillRect(x - 9, y + 7, 19, 8);
        continue;
      }
      if (r > 13 && j % 28 >= 12 && j % 28 <= 17) continue;
      if (!painted) {
        // İnsanlar ayrı çizilir (upper-crowd.ts): burada koltukları durur.
        ctx.fillStyle = kit.primary;
        ctx.fillRect(x - 6, y - 3, 12, 11);
        ctx.fillStyle = "rgba(4,9,18,.62)";
        ctx.fillRect(x - 6, y - 3, 12, 11);
        continue;
      }
      if (random() < 0.055) continue;
      const top = y + random() * 5;
      const shirt = shirts[Math.floor(random() * shirts.length)]!;
      const face = faces[Math.floor(random() * faces.length)]!;
      const up = random();
      // Kalkan kollar gövdenin arkasında.
      ctx.lineCap = "round";
      ctx.lineWidth = 3;
      ctx.strokeStyle = shirt;
      for (const s of up < 0.16 ? [-1, 1] : up < 0.3 ? [1] : []) {
        ctx.beginPath();
        ctx.moveTo(x + s * 6, top + 5);
        ctx.lineTo(x + s * 8.5, top - 9);
        ctx.stroke();
        ctx.fillStyle = face;
        oval(x + s * 8.6, top - 11, 1.8, 2);
      }
      // Omuzları yuvarlak gövde.
      ctx.fillStyle = shirt;
      oval(x, top + 6, 7.4, 6);
      ctx.fillRect(x - 6.4, top + 6, 12.8, 12);
      if (random() < 0.3) {
        ctx.fillStyle = random() < 0.5 ? kit.secondary : kit.primary;
        ctx.fillRect(x - 4.4, top + 0.4, 8.8, 2.6);
      }
      ctx.fillStyle = random() > 0.16 ? "#201c20" : "#765d42";
      oval(x, top - 5.4, 4.3, 4.6);
      ctx.fillStyle = face;
      oval(x, top - 3.6, 3.5, 4.2);
      // Kişiden kişiye ışık farkı ve omuz altı gölgesi.
      ctx.fillStyle = "rgba(5,12,22," + (0.08 + random() * 0.34) + ")";
      ctx.fillRect(x - 8, top - 10, 16, 28);
      ctx.fillStyle = "rgba(5,12,22,.3)";
      ctx.fillRect(x - 8, top + 10, 16, 8);
    }
  }
  const shade = ctx.createLinearGradient(0, 0, 0, 440);
  shade.addColorStop(0, "rgba(5,12,20,.74)");
  shade.addColorStop(1, "rgba(8,17,28,.12)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 1024, 440);
  ctx.fillStyle = "#8695a2";
  ctx.fillRect(0, 442, 1024, 4);
  ctx.fillStyle = "#102338";
  ctx.fillRect(0, 446, 1024, 66);
  ctx.fillStyle = kit.primary;
  ctx.fillRect(0, 450, 1024, 5);
  ctx.fillRect(0, 505, 1024, 6);
  // Aynı atlasın alt kenarı korkuluktaki bez pankartlar. Ek doku ya da çizim yok.
  const title = name?.trim().toLocaleUpperCase("tr-TR") || "SÜPER LİG";
  ctx.textAlign = "center";
  for (const x of [256, 768]) {
    ctx.fillStyle = kit.primary;
    ctx.fillRect(x - 248, 451, 496, 59);
    ctx.fillStyle = x === 256 ? "rgba(6,12,24,.60)" : "rgba(255,255,255,.86)";
    ctx.fillRect(x - 203, 454, 406, 52);
    ctx.fillStyle = kit.secondary;
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(x + sign * 225 - 16 + (i % 2) * 16, 452 + i * 14, 16, 14);
      }
    }

    ctx.fillStyle = x === 256 ? "#fff" : "#0c1626";
    ctx.font = "italic 900 29px sans-serif";
    ctx.fillText(x === 256 ? title : name ? "HAYDİ " + title : "TEK YÜREK", x, 499, 391);
    for (let fold = -246; fold < 246; fold++) {
      const shade = Math.sin(fold * 0.094) + 0.5 * Math.sin(fold * 0.22);
      ctx.fillStyle = shade < 0 ? "rgba(0,0,0,.13)" : "rgba(255,255,255,.075)";
      ctx.globalAlpha = Math.min(1, Math.abs(shade));
      ctx.fillRect(x + fold, 451, 1, 59);
    }
    ctx.globalAlpha = 1;
  }
  // Panoların üstünde koridor aydınlatması ve camlı loca cephesi.
  // Mevcut atlasın alt kenarını kullanarak fazladan çizimden kaçın.
  const glass = ctx.createLinearGradient(0, 444, 0, 469);
  glass.addColorStop(0, "#060f1b");
  glass.addColorStop(0.35, "#39536b");
  glass.addColorStop(1, "#0b1a29");
  ctx.fillStyle = glass;
  ctx.fillRect(0, 444, 1024, 25);
  for (let x = 0; x < 1024; x += 32) {
    ctx.fillStyle = "#091421";
    ctx.fillRect(x, 444, 3, 25);
    ctx.fillStyle = random() < 0.25 ? "#879bab" : "#ffe3b1";
    ctx.fillRect(x + 6, 448, 20, 2);
    ctx.fillStyle = "rgba(180,213,240,.15)";
    ctx.fillRect(x + 4, 450, 3, 16);
    ctx.fillStyle = "#0d1824";
    for (let i = 0; i < 3; i++) {
      const a = x + 6 + i * 9;
      oval(a, 459 + random() * 3, 2, 2.5);
      oval(a, 467, 4, 5);
    }
  }
  ctx.fillStyle = "#071321";
  ctx.fillRect(0, 468, 1024, 3);
  ctx.fillStyle = "#84919b";
  ctx.fillRect(0, 466, 1024, 1);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export function upperTier(
  home: Kit,
  away: Kit,
  names?: { home?: string; away?: string },
  endGap = END_GAP,
  lowPower = false,
  /** Seyirci dokuya boyanır; değilse `upper-crowd.ts` ayrıca çizer. */
  painted = true,
) {
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[][] = [[], [], [], []];
  const width = 52.5 + endGap,
    depth = 34 + SIDE_GAP;
  const base = STAND_ROWS * ROW_RISE,
    start = STAND_ROWS * ROW_DEPTH;
  const dark = new THREE.MeshBasicMaterial({ color: 0x111d2c });
  const light = new THREE.MeshBasicMaterial({ color: 0xfffbe4, toneMapped: false });
  // Projektör panelleri. Uzakta hücreler tek şeride karışır, ek geometri gerekmez.
  light.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec2 vPanelUv;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPanelUv=uv;",
      );
    shader.fragmentShader =
      "varying vec2 vPanelUv;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
      vec2 panel=vPanelUv*vec2(12.,2.);
      vec2 px=fwidth(panel);
      vec2 border=abs(fract(panel)-.5);
      vec2 cell=1.-smoothstep(vec2(.32),vec2(.48),border);
      float farPanel=smoothstep(.35,1.3,max(px.x,px.y));
      vec3 lamp=mix(vec3(.0018,.0024,.004),vec3(.78,.90,1.),cell.x*cell.y);
      diffuseColor.rgb*=mix(lamp,vec3(.62,.72,.88),farPanel);`,
      );
  };
  const mats = [home, away].map(
    (kit, i) =>
      new THREE.MeshBasicMaterial({
        map: terraceMap(kit, i ? names?.away : names?.home, lowPower, painted),
        toneMapped: false,
      }),
  );
  const geo = new THREE.BufferGeometry();
  // Katın iç kenarı alt tribüne oturur. Yan yüzler köşelerde birleşir.
  for (const side of [0, 1, 2, 3]) {
    const along = side % 2 ? depth : width,
      out = side % 2 ? width : depth;
    const sign = side < 2 ? 1 : -1;
    function strip(
      d0: number,
      y0: number,
      d1: number,
      y1: number,
      mat: number,
      v0 = 0,
      v1 = 1,
      from = -1,
      to = 1,
    ) {
      const segments = d0 === d1 ? 1 : 24;
      for (let step = 0; step <= segments; step++) {
        const u = step / segments,
          f = from + (to - from) * u;
        const i = vertices.length / 3;
        for (const [d, y, v] of [
          [d0, y0, v0],
          [d1, y1, v1],
        ] as const) {
          const x = (along + d) * f * sign,
            z = -(out + d) * sign;
          if (side % 2) vertices.push(-z, y, x);
          else vertices.push(x, y, z);
          uv.push(u * Math.round(along / 18), v);
        }
        if (step > 0) indices[mat]!.push(i - 2, i, i - 1, i - 1, i, i + 1);
      }
    }
    const team = side === 1 ? 1 : 0;
    // Alt tribünün arka duvarı: son sıranın üstünden dışarısı görünmesin.
    strip(start, 0, start, base + 1.02, 2);
    // Çıkmalı balkon, alt gölge ve geri çekilmiş cam yüzey.
    strip(start, base + 1.02, start - 0.44, base + 1.04, 2);
    strip(start - 0.44, base + 1.04, start - 0.44, base + 1.94, team, 0, 41 / 512);
    strip(start - 0.44, base + 1.94, start, base + 1.96, 2);
    strip(start, base + 1.96, start, base + 2.67, team, 41 / 512, 0.137);
    strip(start, base + 2.67, start + 16, base + 13, team, 0.137, 1);
    strip(start + 16, base + 13, start + 16, base + 15, 2);
    strip(start + 16, base + 15, start + 3, base + 16, 2);
    strip(start + 3, base + 14.9, start + 3, base + 16, 2);
    const count = side % 2 ? 6 : 10;
    for (let j = 0; j < count; j++) {
      const mid = -1 + (2 * j + 1) / count;
      strip(
        start + 2.95,
        base + 15.14,
        start + 2.95,
        base + 15.68,
        3,
        0,
        1,
        mid - 0.44 / count,
        mid + 0.44 / count,
      );
    }
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  let first = 0;
  for (const [m, part] of indices.entries()) {
    geo.addGroup(first, part.length, m);
    first += part.length;
  }
  geo.setIndex(indices.flat());
  return new THREE.Mesh(geo, [...mats, dark, light]);
}

// Kumaşın direğe yakın ucu sabit kalır. Bütün bayraklar tek çizim çağrısıdır.
export function supporterFlags(home: Kit, away: Kit, endGap = END_GAP) {
  const positions: number[] = [],
    colors: number[] = [],
    weights: number[] = [],
    indices: number[] = [];
  for (const sign of [-1, 1]) {
    for (const end of [true, false]) {
      const kit = end && sign > 0 ? away : home;
      const primary = new THREE.Color(kit.primary),
        stripe = new THREE.Color(kit.secondary);
      const count = end ? 9 : 11;
      for (let i = 0; i < count; i++) {
        const along = (i - (count - 1) / 2) * (end ? 8 : Math.min(12, (52.5 + endGap) / 5.5));
        const row = 3 + ((i * 7 + (sign + 1)) % 6);
        const offset = (end ? 52.5 + endGap : 34 + SIDE_GAP) + row * ROW_DEPTH;
        const base = row * ROW_RISE + 1.13;
        const vertex = (d: number, h: number, c: THREE.Color, cloth: number) => {
          positions.push(
            end ? sign * offset : along + d,
            base + h,
            end ? along + d : sign * offset,
          );
          colors.push(c.r, c.g, c.b);
          weights.push(cloth, end ? 1 : 0, along * 0.28 + row);
        };
        const quad = (
          x: number,
          y: number,
          w: number,
          h: number,
          c: THREE.Color,
          cloth: boolean,
        ) => {
          const k = positions.length / 3;
          vertex(x, y, c, cloth ? x : 0);
          vertex(x + w, y, c, cloth ? x + w : 0);
          vertex(x, y + h, c, cloth ? x : 0);
          vertex(x + w, y + h, c, cloth ? x + w : 0);
          indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        };
        const big = i % 3 === 1;
        const step = (big ? 3.51 : 2.25) / 7;
        const height = big ? 0.68 : 0.46;
        quad(-0.025, 0, 0.05, 1.4 + 3 * height, stripe, false);
        for (let col = 0; col < 7; col++)
          for (let band = 0; band < 3; band++)
            quad(
              col * step,
              1.4 + band * height,
              step,
              height,
              (
                i % 3 === 0
                  ? (Math.floor(col / 2) + band) % 2 === 1
                  : i % 3 === 2
                    ? col >= 2 && col <= 4
                    : band === 1
              )
                ? stripe
                : primary,
              true,
            );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("cloth", new THREE.Float32BufferAttribute(weights, 3));
  geometry.setIndex(indices);
  const time = { value: 0 };
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader =
      "uniform float uTime; attribute vec3 cloth;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      float wave=sin(cloth.z+cloth.x*3.1-uTime*4.3)*.78+.36*sin(cloth.z*.6+cloth.x*1.76-uTime*2.55);
      float gust=.5+.5*sin(uTime*1.32+cloth.z*.31);
      float ripple=sin(9.*cloth.x-6.7*uTime+cloth.z)*cloth.x;
      wave=wave*(.91+.36*gust)+ripple*.21;
      transformed.xz+=vec2(cloth.y,1.-cloth.y)*cloth.x*.198*wave;
      transformed.y+=cloth.x*(wave*.109-.061+.084*sin(uTime*2.+cloth.z));
      vColor.rgb*=.87+.15*wave+.075*ripple;
    `,
      );
  };
  return { mesh: new THREE.Mesh(geometry, material), time };
}
