import type { Turf } from "./turf";
import type { PerspectiveCamera } from "three";
import type { SceneOptions } from "./scene";

// Zeminin ve tribünün dokusu bir kez hazırlanır. Piksellerden kameraya göre
// dünyaya ışın gönderilir. Three kameralarında yatay eksen yere paralel.
function surface(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) throw Error("Saha dokusu açılamadı");
  return g;
}
function pixels(g: CanvasRenderingContext2D) {
  return new Uint32Array(g.getImageData(0, 0, g.canvas.width, g.canvas.height).data.buffer);
}
function pitch(night: boolean, wet: boolean, { field, tuft }: Turf["maps"]) {
  const g = surface(2048, 1536);
  // WebGL'deki saha yıpranması ve çim öbeklerini aynı dünya koordinatlarında bir kez işle.
  const image = g.createImageData(2048, 1536);
  const data = image.data;
  for (let j = 0, k = 0; j < 1536; j++) {
    const z = j / 16 - 48;
    const across = (z / 34) ** 2;
    const row = (j >> 2) * 512;
    const tile = ((((j * 512) / 96) | 0) & 511) * 512;
    const band = Math.floor(z / 5.667) & 1 ? 1 : -1;
    for (let i = 0; i < 2048; i++, k += 4) {
      const x = i / 16 - 64,
        d = 52.5 - Math.abs(x);
      const u = d < 16.5 ? d / 5.5 : 3 + (d - 16.5) / 6;
      const lane = Math.floor(x > 0 ? 18 - u : u) & 1 ? 1 : -1;
      const f = (row + (i >> 2)) * 4;
      const t = (tile + ((((i * 512) / 96) | 0) & 511)) * 4;
      const wear = field[f + 1]! / 255;
      const tone =
        (field[f]! - 128) * 0.075 +
        (tuft[t]! - 128) * 0.155 +
        (tuft[t + 1]! - 128) * 0.069 -
        (tuft[t + 2]! - 128) * 0.041;
      const distance = night
        ? Math.min(1, Math.max(0, ((x / 52.5) ** 2 + across - 0.32) / 1.33))
        : 0;
      const light =
        (d < 0 || Math.abs(z) > 34 ? 0.72 : 1) *
        (night ? 1.005 - 0.16 * distance * distance * (3 - 2 * distance) : 1) *
        (wet ? 0.88 : 1);
      data[k] = (43 + 12 * lane + band * 2 + tone + wear * 32 + field[f + 2]! * 0.038) * light;
      data[k + 1] = (125 + 14 * lane + band * 3 + tone - wear * 5) * light;
      data[k + 2] = (55 + 3 * lane + tone * 0.5 - wear * 7) * light;
      data[k + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  g.translate(1024, 768);
  g.scale(16, 16);
  g.strokeStyle = "#ecfbee";
  g.lineWidth = 0.145;
  g.strokeRect(-52.5, -34, 105, 68);
  g.beginPath();
  g.moveTo(0, -34);
  g.lineTo(0, 34);
  g.stroke();
  function arc(x: number, y: number, r: number, start = 0, end = 2 * Math.PI) {
    g.beginPath();
    g.arc(x, y, r, start, end);
    g.stroke();
  }
  arc(0, 0, 9.15);
  arc(0, 0, 0.09);
  for (const s of [-1, 1]) {
    g.save();
    g.scale(s, 1);
    g.strokeRect(-52.5, -20.16, 16.5, 40.32);
    g.strokeRect(-52.5, -9.16, 5.5, 18.32);
    arc(-41.5, 0, 0.09);
    arc(-41.5, 0, 9.15, -0.926, 0.926);
    arc(-52.5, -34, 1, 0, Math.PI / 2);
    arc(-52.5, 34, 1, -Math.PI / 2, 0);
    g.restore();
  }
  const near = pixels(g);
  // En uzak dilimde bir piksel birkaç metreyi kapsar. Çizgi izini
  // genişletip saydamlaştır, uzaktaki çizgi aralıklı görünmesin.
  const far = surface(512, 384);
  far.imageSmoothingQuality = "high";
  far.drawImage(g.canvas, 0, 0, 512, 384);
  const mid = surface(1024, 768);
  mid.imageSmoothingQuality = "high";
  mid.drawImage(g.canvas, 0, 0, 1024, 768);
  return { near, mid: pixels(mid), far: pixels(far) };
}
function terrace(color: string, second: string) {
  const g = surface(1024, 512);
  g.fillStyle = "#102238";
  g.fillRect(0, 0, 1024, 512);
  let seed = 781;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let j = 0; j < 37; j++) {
    const y = 40 + j * 12;
    g.fillStyle = "#303e51";
    g.fillRect(0, y + 6, 1024, 2);
    for (let col = 0; col < 128; col++) {
      const x = col * 8 + rand() * 2;
      if (x % 256 < 18 || rand() < 0.04) continue;
      const top = y + rand() * 4;
      const shirt =
        rand() < 0.58 ? color : rand() < 0.55 ? second : rand() < 0.5 ? "#283548" : "#b4b8bb";
      const face = rand() < 0.57 ? "#d7a27d" : "#925637";
      g.fillStyle = "#0b1622";
      g.fillRect(x, top + 4, 6, 6);
      g.fillStyle = shirt;
      g.beginPath();
      g.ellipse(x + 3, top + 2, 3.2, 4.4, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = face;
      g.beginPath();
      g.arc(x + 3, top - 3, 2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#19171c";
      g.fillRect(x + 1, top - 5, 4, 1.7);
      if (rand() < 0.29) {
        g.strokeStyle = shirt;
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(x - 1, top - 5);
        g.lineTo(x + 3, top + 2);
        g.lineTo(x + 7, top - 6);
        g.stroke();
        if (rand() < 0.5) {
          g.fillStyle = second;
          g.fillRect(x - 2, top - 7, 10, 2);
        }
      }
    }
  }
  for (const y of [0, 248, 480]) {
    g.fillStyle = "#091430";
    g.fillRect(0, y, 1024, 32);
    g.fillStyle = "#4dcbe0";
    g.fillRect(0, y, 1024, 2);
    g.fillStyle = "#f1fcff";
    g.font = "italic bold 18px sans-serif";
    for (let x = 14; x < 1024; x += 256)
      g.fillText(y === 480 ? "KAGZ TV      /      MAÇ GÜNÜ" : "KAGZ    SÜPER LİG", x, y + 24, 225);
  }
  const dark = g.createLinearGradient(0, 0, 0, 512);
  dark.addColorStop(0, "#050f26ba");
  dark.addColorStop(0.95, "#08152b4a");
  dark.addColorStop(1, "#091a3700");
  g.fillStyle = dark;
  g.fillRect(0, 0, 1024, 512);
  const far = surface(512, 256);
  far.drawImage(g.canvas, 0, 0, 512, 256);
  return pixels(far);
}
function blend(a: number, b: number, k: number) {
  // Paketli renklerde farkı tek çarpımla uygula. Kanalların sekiz bitlik payı taşmayı önler.
  const rb = a & 0xff00ff;
  const green = a & 0xff00;
  return (
    0xff000000 |
    ((rb + (Math.imul((b & 0xff00ff) - rb, k) >> 8)) & 0xff00ff) |
    ((green + (Math.imul((b & 0xff00) - green, k) >> 8)) & 0xff00)
  );
}
function bilinear(map: Uint32Array, width: number, fx: number, fy: number) {
  const ix = fx | 0,
    iy = fy | 0,
    at = iy * width + ix;
  const a = ((fx - ix) * 256) | 0,
    b = ((fy - iy) * 256) | 0;
  const row1 = blend(map[at]!, map[at + 1]!, a);
  const row2 = blend(map[at + width]!, map[at + width + 1]!, a);
  return blend(row1, row2, b);
}
export function stadiumSurface(opts: SceneOptions, maps: Turf["maps"]) {
  const grass = pitch(!!opts.atmosphere?.night, !!opts.atmosphere?.rain, maps);
  const home = terrace(opts.home.primary, opts.home.secondary),
    away = terrace(opts.away.primary, opts.away.secondary);
  return (camera: PerspectiveCamera, w: number, h: number, out: Uint32Array) => {
    const { x, y, z } = camera.position,
      m = camera.matrixWorld.elements;
    const focal = h * 0.5 * camera.projectionMatrix.elements[5];
    const dx = m[0] / focal,
      dz = m[2] / focal;
    const left = -(w - 1) * 0.5;
    for (let j = 0, k = 0; j < h; j++) {
      const up = ((h - 1) * 0.5 - j) / focal;
      let rx = left * dx + m[4] * up - m[8],
        rz = left * dz + m[6] * up - m[10];
      const ry = m[5] * up - m[9];
      const t = ry < 0 ? -y / ry : Infinity;
      // Aynı tarama satırında zemin derinliği sabit.
      const footprint = (t * t) / (y * focal);
      const scale = footprint > 0.44 ? 4 : footprint > 0.19 ? 8 : 16;
      const width = scale * 128;
      const map = scale === 4 ? grass.far : scale === 8 ? grass.mid : grass.near;
      // Satırın tamamı çimse aynı ışın/sınır hesabını her pikselde yapma.
      const gx0 = x + t * rx,
        gz0 = z + t * rz;
      if (
        Math.abs(gx0) < 62 &&
        Math.abs(gz0) < 39 &&
        Math.abs(gx0 + t * dx * (w - 1)) < 62 &&
        Math.abs(gz0 + t * dz * (w - 1)) < 39
      ) {
        const sx = t * dx * scale,
          sy = t * dz * scale;
        let fx = (64 + gx0) * scale - 0.5,
          fy = (48 + gz0) * scale - 0.5;
        for (const end = k + w; k < end; k++, fx += sx, fy += sy)
          out[k] = bilinear(map, width, fx, fy);
        continue;
      }
      for (let i = 0; i < w; i++, k++, rx += dx, rz += dz) {
        const gx = x + t * rx,
          gz = z + t * rz;
        if (Math.abs(gx) < 62 && Math.abs(gz) < 39) {
          const fx = (64 + gx) * scale - 0.5,
            fy = (48 + gz) * scale - 0.5;
          out[k] = bilinear(map, width, fx, fy);
        } else {
          const end = ((rx < 0 ? -62 : 62) - x) / rx,
            side = ((rz < 0 ? -39 : 39) - z) / rz;
          const height = y + ry * Math.min(end, side);
          // Dört reklam panosunun da ön yüzü sahaya bakar.
          const along =
            end < side ? (z + rz * end) * (rx < 0 ? -1 : 1) : (x + rx * side) * (rz > 0 ? -1 : 1);
          const u = Math.floor(24 * along) & 1023;
          const v = Math.floor(511 - height * 32);
          out[k] =
            v < 0
              ? v > -9 && u % 160 < 85
                ? 0xfff7fbff
                : 0xff29160c
              : (end < side && rx > 0 ? away : home)[(Math.min(511, v) >> 1) * 512 + (u >> 1)]!;
        }
      }
    }
  };
}
