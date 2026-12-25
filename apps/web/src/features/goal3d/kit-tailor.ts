import { bleed, drape, neckHole, readGarment, type Garment, type Pixels } from "./kit-atlas";
import { eraseNumber, findNumber } from "./kit-number";

/**
 * Bir formanın bütün hesabı: ön ve arka görselden giydirilecek dokular ve numaranın biçimi. Görsel
 * başına yarım saniyeyi bulabilir; tarayıcıda ayrı iş parçacığında koşar (kit-worker.ts).
 */
export interface NumberStyle {
  /** Rakamların ortası ve ölçüleri: x gövdenin yarı genişliği, y etekten yakaya 0–1. */
  x: number;
  y: number;
  height: number;
  digit: number;
  stem: number;
  gap: number;
  outline: number;
  /** Yukarıdan aşağıya renkler ve kontur (css). */
  fill: string[];
  outlineColor: string | null;
}

export interface TailorInput {
  front: Pixels | null;
  back: Pixels | null;
  size: number;
}
export interface Tailored {
  front: Pixels | null;
  /** Numarası silinmiş arka yüz. */
  back: Pixels | null;
  /** Görselin kendi numarasıyla arka yüz ("10"); numara bulunamadıysa null. */
  sample: Pixels | null;
  number: NumberStyle | null;
}

const css = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;

/** Yalnızca ön yüzü yüklenmiş formanın arkası: önün kumaşı, yakası ve göğüs işaretleri olmadan. */
function backFromFront(g: Garment, flat: Float32Array): Float32Array {
  const n = g.size;
  const out = new Float32Array(flat);
  const mid = Math.round((g.left + g.right) / 2);
  const deep = Math.round(g.top + 0.17 * (g.hem - g.top));
  const half = Math.round(0.24 * (g.right - g.left));
  for (let y = g.top; y < deep; y++)
    for (let x = mid - half; x <= mid + half; x++) {
      // Yaka açıklığının üçgeni: altındaki ilk kumaş satırıyla dolar.
      if (Math.abs(x - mid) / half + (y - g.top) / (deep - g.top) > 1.25) continue;
      for (let c = 0; c < 3; c++) out[3 * (y * n + x) + c] = flat[3 * (deep * n + x) + c]!;
    }
  return out;
}

export function tailor({ front, back, size }: TailorInput): Tailored {
  const out: Tailored = { front: null, back: null, sample: null, number: null };
  const f = front && readGarment(front);
  const flat = f && bleed(f);
  if (f && flat) out.front = drape(f, flat, neckHole(f, flat), size, false);
  const b = back && readGarment(back);
  if (b) {
    const cloth = bleed(b);
    const number = findNumber(b, cloth);
    out.back = drape(b, number ? eraseNumber(b, cloth, number) : cloth, null, size, true);
    if (number) {
      out.sample = drape(b, cloth, null, size, true);
      const { box, height, digit, stem, gap, fill, outline } = number;
      const half = (b.right - b.left) / 2;
      const tall = b.hem - b.top;
      out.number = {
        x: ((box.x0 + box.x1) / 2 - (b.left + b.right) / 2) / half,
        y: (b.hem - (box.y0 + box.y1) / 2) / tall,
        height: height / tall,
        digit: digit / half,
        stem: stem / half,
        gap: gap / half,
        outline: (outline?.width ?? 0) / half,
        fill: fill.map(css),
        outlineColor: outline ? css(outline.color) : null,
      };
    }
  } else if (f && flat) out.back = drape(f, backFromFront(f, flat), null, size, true);
  return out;
}
