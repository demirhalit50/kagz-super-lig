import * as THREE from "three";
import type { Pixels } from "./kit-atlas";
import { tailor, type NumberStyle, type Tailored, type TailorInput } from "./kit-tailor";
import type { Kit } from "./players";

/**
 * Yüklenen forma görselinin sahadaki kumaşı (Burak, 2026-12-23): hesabı `kit-tailor.ts` yapar,
 * burası görseli okur, dokuya çevirir ve saklar. Aynı takımın on oyuncusu aynı dokuyu paylaşır.
 */
export interface KitCloth {
  front: THREE.Texture | null;
  back: THREE.Texture | null;
  sample: THREE.Texture | null;
  number: NumberStyle | null;
}

/** Doku kenarı (piksel): görselden iki kat büyük, telefonda görselin kendi çözünürlüğünde. */
const SIZE = { full: 1024, low: 640 };
/** Görsellerin beklenen boyu (KIT_IMAGE_SIZE). */
const SOURCE = 512;
const KEEP = 4;

const jobs = new Map<string, Promise<KitCloth | null>>();
const ready = new Map<string, KitCloth | null>();
const keyOf = (kit: Kit, low: boolean) =>
  kit.imageUrl || kit.backImageUrl
    ? `${kit.imageUrl ?? ""}|${kit.backImageUrl ?? ""}|${low ? 1 : 0}`
    : null;

function pixelsOf(url: string | undefined): Promise<Pixels | null> {
  return new Promise((resolve) => {
    if (!url || typeof Image === "undefined" || typeof document === "undefined")
      return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SOURCE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, SOURCE, SOURCE);
        const { data } = ctx.getImageData(0, 0, SOURCE, SOURCE);
        resolve({ data, width: SOURCE, height: SOURCE });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

let worker: Worker | null | undefined;
let serial = 0;
const waiting = new Map<number, (r: Tailored | null) => void>();
/** Ayrı iş parçacığı açılamazsa hesap burada yapılır. */
function cut(input: TailorInput): Promise<Tailored | null> {
  if (worker === undefined) {
    try {
      worker =
        typeof Worker === "undefined"
          ? null
          : new Worker(new URL("./kit-worker.ts", import.meta.url), { type: "module" });
    } catch {
      worker = null;
    }
    if (worker) {
      worker.onmessage = ({ data }: MessageEvent<{ id: number; result: Tailored }>) => {
        waiting.get(data.id)?.(data.result);
        waiting.delete(data.id);
      };
      worker.onerror = () => {
        worker = null;
        for (const done of waiting.values()) done(null);
        waiting.clear();
      };
    }
  }
  const here = () => {
    try {
      return tailor(input);
    } catch {
      return null;
    }
  };
  if (!worker) return Promise.resolve(here());
  const id = ++serial;
  return new Promise<Tailored | null>((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, ...input });
  }).then((r) => r ?? (worker ? null : here()));
}

function textureOf(p: Pixels | null): THREE.Texture | null {
  if (!p) return null;
  const tex = new THREE.DataTexture(
    new Uint8Array(p.data.buffer as ArrayBuffer, p.data.byteOffset, p.data.byteLength),
    p.width,
    p.height,
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Formanın kumaşı; görsel yoksa ya da forma gibi durmuyorsa null (şablon çizilir). */
export function loadKitCloth(kit: Kit, low = false): Promise<KitCloth | null> {
  const key = keyOf(kit, low);
  if (!key) return Promise.resolve(null);
  let job = jobs.get(key);
  if (!job) {
    job = Promise.all([pixelsOf(kit.imageUrl), pixelsOf(kit.backImageUrl)])
      .then(([front, back]) =>
        front || back ? cut({ front, back, size: low ? SIZE.low : SIZE.full }) : null,
      )
      .then((r) => {
        const cloth =
          r && (r.front || r.back)
            ? {
                front: textureOf(r.front),
                back: textureOf(r.back),
                sample: textureOf(r.sample),
                number: r.number,
              }
            : null;
        ready.set(key, cloth);
        return cloth;
      });
    jobs.set(key, job);
    // Eski maçların formaları bellekte birikmesin.
    for (const old of [...jobs.keys()].slice(0, Math.max(0, jobs.size - KEEP))) {
      jobs.delete(old);
      ready.delete(old);
    }
  }
  return job;
}

/** Daha önce hazırlandıysa hemen. */
export function kitClothNow(kit: Kit, low = false): KitCloth | null | undefined {
  const key = keyOf(kit, low);
  return key ? ready.get(key) : null;
}

/** Görselinde numara olmayan (ya da şablon) formanın numarası. */
export function plainNumber(color: string): NumberStyle {
  return {
    x: 0,
    y: 0.405,
    height: 0.36,
    digit: 0.6,
    stem: 0.19,
    gap: 0.12,
    outline: 0,
    fill: [color],
    outlineColor: null,
  };
}

type Stroke = [number, number][];
/**
 * Forma rakamları: köşeleri kesik blok yazı. Çizgi ortasından verilir; ölçü rakamın kendi eni ve
 * boyudur, `t` çizgi kalınlığının yarısı.
 */
export function digitStrokes(digit: number, w: number, h: number, t: number): Stroke[] {
  const [L, R, T, B] = [t, w - t, t, h - t];
  const M = h / 2;
  const c = Math.min(w, h) * 0.2;
  const q = Math.min(h * 0.3, T + c + h * 0.08);
  switch (digit) {
    case 0:
      return [
        [
          [L + c, T],
          [R - c, T],
          [R, T + c],
          [R, B - c],
          [R - c, B],
          [L + c, B],
          [L, B - c],
          [L, T + c],
          [L + c, T],
          [R - c, T],
        ],
      ];
    case 1: {
      const x = w * 0.6;
      return [
        [
          [x, 0],
          [x, h],
        ],
        [
          [w * 0.12, h * 0.2],
          [x, T * 0.9],
        ],
      ];
    }
    case 2:
      return [
        [
          [L, q],
          [L, T + c],
          [L + c, T],
          [R - c, T],
          [R, T + c],
          [R, M - c * 0.5],
          [L, B - c * 0.55],
          [L, B],
          [w, B],
        ],
      ];
    case 3:
      return [
        [
          [L, q],
          [L, T + c],
          [L + c, T],
          [R - c, T],
          [R, T + c],
          [R, M - c * 0.7],
          [R - c * 0.7, M],
          [w * 0.36, M],
        ],
        [
          [w * 0.36, M],
          [R - c * 0.7, M],
          [R, M + c * 0.7],
          [R, B - c],
          [R - c, B],
          [L + c, B],
          [L, B - c],
          [L, h - q],
        ],
      ];
    case 4: {
      const x = w * 0.7;
      const y = h * 0.68;
      return [
        [
          [x, h],
          [x, 0],
        ],
        [
          [x - t * 0.4, T * 0.4],
          [L * 0.8, y],
          [w, y],
        ],
      ];
    }
    case 5:
      return [
        [
          [w - t * 0.4, T],
          [L, T],
          [L, M - h * 0.06],
          [R - c, M - h * 0.06],
          [R, M - h * 0.06 + c],
          [R, B - c],
          [R - c, B],
          [L + c, B],
          [L, B - c],
          [L, h - q],
        ],
      ];
    case 6:
    case 9: {
      const six: Stroke = [
        [R, q],
        [R, T + c],
        [R - c, T],
        [L + c, T],
        [L, T + c],
        [L, B - c],
        [L + c, B],
        [R - c, B],
        [R, B - c],
        [R, M - h * 0.03 + c],
        [R - c, M - h * 0.03],
        [L, M - h * 0.03],
      ];
      return [digit === 6 ? six : six.map(([x, y]) => [w - x, h - y])];
    }
    case 7:
      return [
        [
          [0, T],
          [R, T],
          [R, T + h * 0.1],
          [w * 0.36, h],
        ],
      ];
    default: {
      const k = c * 0.75;
      const loop = (a: number, b: number, l: number, r: number): Stroke => [
        [l + k, a],
        [r - k, a],
        [r, a + k],
        [r, b - k],
        [r - k, b],
        [l + k, b],
        [l, b - k],
        [l, a + k],
        [l + k, a],
        [r - k, a],
      ];
      return [loop(T, M, L, R), loop(M, B, L, R)];
    }
  }
}

export interface PrintedNumber {
  texture: THREE.Texture;
  /** Kapladığı yer: orta ve yarı ölçüler, `NumberStyle` biriminde. */
  box: THREE.Vector4;
}

/** Gövdenin yarı eni ve boyu (m) oranı: rakamlar kumaşta basık ya da uzun çıkmasın. */
const HALF = 0.168;
const TALL = 0.576;

const prints = new Map<string, PrintedNumber | null>();

/** Oyuncunun numarası, formanın kendi numarasıyla aynı yerde ve biçimde. */
export function printNumber(value: number, style: NumberStyle, low = false): PrintedNumber | null {
  const key = JSON.stringify([value, style, low]);
  if (prints.has(key)) return prints.get(key)!;
  if (typeof document === "undefined") return null;
  const digits = String(value).split("").map(Number);
  // Ölçüler piksele çevrilir (bir metre = `k` piksel).
  const high = low ? 192 : 384;
  const h = style.height * TALL;
  const edge = Math.max(style.outline * HALF, 0.0015);
  const k = high / (h + 4 * edge);
  const d = style.digit * HALF * k;
  const gap = style.gap * HALF * k;
  const width = digits.map((v) => (v === 1 ? 0.66 * d : d));
  const total = width.reduce((a, b) => a + b, 0) + gap * (digits.length - 1);
  // İki geniş rakam, görseldeki "10"dan en çok %12 taşar; fazlası daralır.
  const squeeze = Math.min(1, (1.12 * (1.66 * d + gap)) / total);
  const pad = 2 * edge * k;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(total * squeeze + 2 * pad);
  canvas.height = high;
  const ctx = canvas.getContext("2d");
  const ink = document.createElement("canvas");
  ink.width = canvas.width;
  ink.height = high;
  const pen = ink.getContext("2d");
  if (!ctx || !pen) {
    prints.set(key, null);
    return null;
  }
  const H = h * k;
  const stem = Math.min(style.stem * HALF * k, 0.42 * d);
  pen.lineJoin = "miter";
  pen.lineCap = "butt";
  pen.lineWidth = stem;
  // Kalın yazıda yatay çizgiler incelir: 8'in, 6'nın içi dolmaz.
  const slim = Math.min(1, (0.155 * H) / stem);
  pen.translate(pad, pad);
  pen.scale(squeeze, slim);
  let x = 0;
  digits.forEach((v, i) => {
    for (const line of digitStrokes(v, width[i]!, H / slim, stem / 2)) {
      pen.beginPath();
      line.forEach(([a, b], n) => (n ? pen.lineTo(x + a, b) : pen.moveTo(x + a, b)));
      pen.stroke();
    }
    x += width[i]! + gap;
  });
  const paint = (style: string | CanvasGradient) => {
    pen.save();
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalCompositeOperation = "source-in";
    pen.fillStyle = style;
    pen.fillRect(0, 0, ink.width, high);
    pen.restore();
  };
  if (style.outlineColor && style.outline > 0) {
    paint(style.outlineColor);
    const r = style.outline * HALF * k;
    for (let a = 0; a < 24; a++)
      ctx.drawImage(ink, r * Math.cos((a * Math.PI) / 12), r * Math.sin((a * Math.PI) / 12));
  }
  const shade = pen.createLinearGradient(0, pad, 0, pad + H);
  style.fill.forEach((c, i) => shade.addColorStop((i + 0.5) / style.fill.length, c));
  paint(shade);
  ctx.drawImage(ink, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const printed = {
    texture,
    box: new THREE.Vector4(style.x, style.y, canvas.width / 2 / k / HALF, high / 2 / k / TALL),
  };
  prints.set(key, printed);
  if (prints.size > 80) prints.delete(prints.keys().next().value!);
  return printed;
}
