import * as THREE from "three";
import { rgb, surface, type Rgb } from "./mascot-mesh";

/**
 * Yüklenen maskot görselinden (512×512 şeffaf PNG) peluş kafa (Burak, 2026-12-23). Görselin ne
 * olduğu bilinmez: yalnız kafa da olabilir, boydan figür de. Bu yüzden düz bir levhaya basmak
 * yerine şeffaflığın dış çizgisi biraz genişletilip yastık gibi şişirilir: ortası kabarık, kenarı
 * dikişli bir peluş çıkar, görsel ön yüzünde birebir durur. Kolların rengi görselin baskın rengidir.
 */
export interface ImageHead {
  geometry: THREE.BufferGeometry;
  front: THREE.Texture;
  back: THREE.Texture;
  /** Görselin baskın rengi: kostümün kolları ve bacakları. */
  fur: Rgb;
}

const N = 96;
/** Peluşun boyu (m) ve kenar payı (kenarın görsel dışına taşan kısmı, görsel boyunun oranı). */
export const IMAGE_SIZE = 0.98;
const MARGIN = 0.1;
const SEAM = 0.035;
const DEPTH = 0.19;
const ROUND = 0.2;

/** Alfadan işaretli uzaklık (içi eksi, kare kenarı 1), dikiş payı kadar genişletilmiş. */
export function outline(alpha: ArrayLike<number>, n: number): Float32Array {
  const chamfer = (inside: boolean) => {
    const d = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) d[i] = alpha[i]! > 90 === inside ? 1e4 : 0;
    const pass = (from: number, to: number, step: number) => {
      for (let y = from; y !== to; y += step)
        for (let x = from; x !== to; x += step) {
          const i = y * n + x;
          for (const [dx, dy, w] of [
            [step, 0, 1],
            [0, step, 1],
            [step, step, 1.414],
            [-step, step, 1.414],
          ] as const) {
            const px = x - dx;
            const py = y - dy;
            if (px < 0 || py < 0 || px >= n || py >= n) continue;
            d[i] = Math.min(d[i]!, d[py * n + px]! + w);
          }
        }
    };
    pass(0, n, 1);
    pass(n - 1, -1, -1);
    return d;
  };
  const inner = chamfer(true);
  const outer = chamfer(false);
  let field = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) field[i] = (outer[i]! - inner[i]!) / n - SEAM;
  for (let k = 0; k < 3; k++) {
    const next = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let sum = 0;
        let count = 0;
        for (let j = Math.max(0, y - 1); j <= Math.min(n - 1, y + 1); j++)
          for (let i = Math.max(0, x - 1); i <= Math.min(n - 1, x + 1); i++) {
            sum += field[j * n + i]!;
            count++;
          }
        next[y * n + x] = sum / count;
      }
    field = next;
  }
  return field;
}

/** En çok görülen canlı renk; siyah kontur ve beyaz sayılmaz. */
export function mainColor(data: ArrayLike<number>): Rgb {
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 200) continue;
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const hi = Math.max(r, g, b);
    const lo = Math.min(r, g, b);
    const w = hi < 45 || lo > 225 ? 0.12 : 0.5 + (hi - lo) / 255;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bins.set(key, [bin[0] + w, bin[1] + r * w, bin[2] + g * w, bin[3] + b * w]);
  }
  let best: [number, number, number, number] = [1, 150, 150, 150];
  for (const b of bins.values()) if (best[0] === 1 || b[0] > best[0]) best = b;
  const h = (v: number) =>
    Math.round(v / best[0])
      .toString(16)
      .padStart(2, "0");
  return rgb("#" + h(best[1]) + h(best[2]) + h(best[3]));
}

export function pillow(field: Float32Array, n: number, step: number): THREE.BufferGeometry {
  const at = (x: number, y: number) => {
    const u = Math.max(0, Math.min(n - 1.001, (x / IMAGE_SIZE + 0.5) * n - 0.5));
    const v = Math.max(0, Math.min(n - 1.001, (0.5 - y / IMAGE_SIZE) * n - 0.5));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const f = u - i;
    const g = v - j;
    const p = (a: number, b: number) => field[Math.min(n - 1, b) * n + Math.min(n - 1, a)]!;
    return (
      (p(i, j) * (1 - f) + p(i + 1, j) * f) * (1 - g) +
      (p(i, j + 1) * (1 - f) + p(i + 1, j + 1) * f) * g
    );
  };
  const half = IMAGE_SIZE / 2 + 0.02;
  const s = surface(
    (x, y, z) => {
      const d = at(x, y) * IMAGE_SIZE;
      if (d > 0) return Math.hypot(d, z);
      const u = 1 - Math.min(1, -d / ROUND);
      return (Math.abs(z) - DEPTH * Math.sqrt(1 - u * u)) * 0.6 - 0.004;
    },
    [-half, -half, -DEPTH - 0.05],
    [half, half, DEPTH + 0.05],
    step,
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(s.normal, 3));
  g.setIndex(s.index);
  return g;
}

/** Görseli yükler; okunamazsa null (maskot çizilmez). */
export function loadImageHead(url: string, rim: string, low: boolean): Promise<ImageHead | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const draw = (size: number, fill?: string) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: !fill })!;
          if (fill) {
            ctx.fillStyle = fill;
            ctx.fillRect(0, 0, size, size);
          }
          return { canvas, ctx };
        };
        // Şeffaf kenarı kırp: figür kareyi doldursun.
        const scan = draw(N);
        scan.ctx.drawImage(img, 0, 0, N, N);
        const raw = scan.ctx.getImageData(0, 0, N, N).data;
        let [x0, y0, x1, y1] = [N, N, 0, 0];
        for (let y = 0; y < N; y++)
          for (let x = 0; x < N; x++)
            if (raw[4 * (y * N + x) + 3]! > 90) {
              x0 = Math.min(x0, x);
              x1 = Math.max(x1, x + 1);
              y0 = Math.min(y0, y);
              y1 = Math.max(y1, y + 1);
            }
        if (x1 <= x0) return resolve(null);
        const k = img.naturalWidth / N;
        const box = Math.max(x1 - x0, y1 - y0);
        const put = (ctx: CanvasRenderingContext2D, size: number) => {
          const inner = size * (1 - 2 * MARGIN);
          const w = ((x1 - x0) / box) * inner;
          const h = ((y1 - y0) / box) * inner;
          ctx.drawImage(
            img,
            x0 * k,
            y0 * k,
            (x1 - x0) * k,
            (y1 - y0) * k,
            (size - w) / 2,
            (size - h) / 2,
            w,
            h,
          );
        };
        const mask = draw(N);
        put(mask.ctx, N);
        const { data } = mask.ctx.getImageData(0, 0, N, N);
        const alpha = Uint8Array.from({ length: N * N }, (_, i) => data[4 * i + 3]!);
        const fur = mainColor(data);
        const face = draw(low ? 512 : 1024, rim);
        put(face.ctx, face.canvas.width);
        const plain = draw(8, "#" + new THREE.Color(...fur).getHexString());
        const [front, back] = [face, plain].map(({ canvas }) => {
          const tex = new THREE.CanvasTexture(canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.flipY = false;
          tex.anisotropy = 8;
          return tex;
        });
        const geometry = pillow(outline(alpha, N), N, low ? 0.032 : 0.022);
        resolve({ geometry, front: front!, back: back!, fur });
      } catch {
        resolve(null);
      }
    };
    img.src = url;
  });
}
