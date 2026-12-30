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
function pitch(night: boolean, wet: boolean) {
  const g = surface(2048, 1536);
  g.translate(1024, 768);
  g.scale(16, 16);
  g.fillStyle = "#155633";
  g.fillRect(-64, -48, 128, 96);
  for (let i = 0; i < 20; i++) {
    g.fillStyle = i % 2 ? (wet ? "#257446" : "#338c49") : wet ? "#20693c" : "#287c41";
    g.fillRect(-52.5 + 5.25 * i, -34, 5.25, 68);
  }
  const light = g.createRadialGradient(0, 0, 4, 0, 0, 69);
  light.addColorStop(0, night ? "#fbffcd23" : "#fffacc17");
  light.addColorStop(1, "#00193155");
  g.fillStyle = light;
  g.fillRect(-64, -48, 128, 96);
  let seed = 42;
  const sample = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 48000; i++) {
    g.fillStyle = i % 2 ? "#dafa9420" : "#00210929";
    g.fillRect(sample() * 120 - 60, sample() * 80 - 40, 0.058, 0.092);
  }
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
  return { near, far: pixels(far) };
}
function terrace(color: string) {
  const g = surface(1024, 512);
  g.fillStyle = "#102238";
  g.fillRect(0, 0, 1024, 512);
  let seed = 781;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let y = 44; y < 482; y += 12)
    for (let x = 0; x < 1024; x += 8) {
      if (x % 256 < 16 || rand() < 0.045) continue;
      g.fillStyle = rand() < 0.58 ? color : rand() < 0.45 ? "#dddcc9" : "#263e59";
      g.fillRect(x, y, 7, 8);
      g.fillStyle = rand() < 0.6 ? "#bc9274" : "#6b4736";
      g.fillRect(x + 1, y - 4, 5, 4);
      g.fillStyle = "#141825";
      g.fillRect(x + 1, y - 5, 5, 2);
    }
  for (const y of [0, 248, 480]) {
    g.fillStyle = "#091430";
    g.fillRect(0, y, 1024, 32);
    g.fillStyle = "#4dcbe0";
    g.fillRect(0, y, 1024, 2);
    g.fillStyle = "#f1fcff";
    g.font = "bold 21px sans-serif";
    for (let x = 14; x < 1024; x += 256)
      g.fillText(y === 480 ? "KAGZ TV   /   MAÇ GÜNÜ" : "KAGZ    SÜPER LİG", x, y + 24);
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
export function stadiumSurface(opts: SceneOptions) {
  const grass = pitch(!!opts.atmosphere?.night, !!opts.atmosphere?.rain);
  const home = terrace(opts.home.primary),
    away = terrace(opts.away.primary);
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
      for (let i = 0; i < w; i++, k++, rx += dx, rz += dz) {
        const gx = x + t * rx,
          gz = z + t * rz;
        if (Math.abs(gx) < 62 && Math.abs(gz) < 39) {
          out[k] =
            t * t > y * focal * 0.12
              ? grass.far[Math.floor(192 + gz * 4) * 512 + Math.floor(256 + gx * 4)]!
              : grass.near[Math.floor(768 + gz * 16) * 2048 + Math.floor(1024 + gx * 16)]!;
        } else {
          const end = ((rx < 0 ? -62 : 62) - x) / rx,
            side = ((rz < 0 ? -39 : 39) - z) / rz;
          const height = y + ry * Math.min(end, side);
          const u = Math.floor(24 * (end < side ? z + rz * end : x + rx * side)) & 1023;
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
