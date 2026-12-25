import { type Garment } from "./kit-atlas";

/**
 * Arka yüz görselindeki örnek numara ("10"). Sahada her oyuncu kendi numarasını giyer: görseldeki
 * numara bulunur, altındaki desen tamamlanır, oyuncunun numarası aynı yere, aynı boyda ve aynı
 * renkte basılır (10 numara giyen oyuncuda görselin kendisi kalır). Saf hesap, piksel ölçüsünde.
 */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface BakedNumber {
  /** Konturuyla birlikte iki rakamın kapladığı yer. */
  box: Box;
  /** Rakamların kendisi (kontursuz): boy, bir rakamın eni ve çizgi kalınlığı. */
  height: number;
  digit: number;
  stem: number;
  gap: number;
  /** Rakamların yukarıdan aşağıya rengi ve varsa konturu. */
  fill: [number, number, number][];
  outline: { color: [number, number, number]; width: number } | null;
  /** Rakam pikselleri (görsel boyunda, 1/0). */
  ink: Uint8Array;
}

type Rgb = [number, number, number];
const gap3 = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number) =>
  Math.hypot(a[i]! - b[j]!, a[i + 1]! - b[j + 1]!, a[i + 2]! - b[j + 2]!);

/** Bölgenin belli başlı renkleri (k-ortalama; başlangıç sabit, rastgelesiz). */
function palette(flat: Float32Array, cells: number[], k: number): Float32Array {
  const bins = new Map<number, number[]>();
  for (const i of cells) {
    const key =
      ((flat[3 * i]! >> 5) << 6) | ((flat[3 * i + 1]! >> 5) << 3) | (flat[3 * i + 2]! >> 5);
    const b = bins.get(key) ?? [0, 0, 0, 0];
    b[0]!++;
    for (let c = 0; c < 3; c++) b[c + 1]! += flat[3 * i + c]!;
    bins.set(key, b);
  }
  const ranked = [...bins.values()].sort((a, b) => b[0]! - a[0]!);
  const centers: Rgb[] = [];
  for (const b of ranked) {
    const c: Rgb = [b[1]! / b[0]!, b[2]! / b[0]!, b[3]! / b[0]!];
    if (centers.every((o) => gap3(o, 0, c, 0) > 34)) centers.push(c);
    if (centers.length === k) break;
  }
  return new Float32Array(centers.flat());
}

export function findNumber(g: Garment, flat: Float32Array): BakedNumber | null {
  const n = g.size;
  const wide = g.right - g.left;
  const tall = g.hem - g.top;
  const mid = (g.left + g.right) / 2;
  const X0 = Math.round(mid - 0.46 * wide);
  const X1 = Math.round(mid + 0.46 * wide);
  const Y0 = Math.round(g.top + 0.14 * tall);
  const Y1 = Math.round(g.top + 0.8 * tall);
  const w = X1 - X0;
  const h = Y1 - Y0;
  const at = (x: number, y: number) => (y + Y0) * n + x + X0;
  const cells: number[] = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) cells.push(at(x, y));
  const colors = palette(flat, cells, 7);
  const count = colors.length / 3;
  const near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let best = Infinity;
      for (let c = 0; c < count; c++) {
        const d = gap3(flat, 3 * at(x, y), colors, 3 * c);
        if (d < best) {
          best = d;
          near[y * w + x] = c;
        }
      }
    }
  // Tek renk, ya da birbirine yakın iki-üç ton (parlak dolgu).
  const groups: number[][] = [];
  for (let a = 0; a < count; a++) {
    groups.push([a]);
    for (let b = a + 1; b < count; b++) {
      groups.push([a, b]);
      for (let c = b + 1; c < count; c++) groups.push([a, b, c]);
    }
  }
  let found: {
    score: number;
    one: Box;
    zero: Box;
    set: number[];
    label: Int32Array;
    ids: number[];
  } | null = null;
  for (const set of groups) {
    const spread = Math.max(
      0,
      ...set.flatMap((a) => set.map((b) => gap3(colors, 3 * a, colors, 3 * b))),
    );
    if (spread > 150) continue;
    const label = new Int32Array(w * h);
    const parts: { box: Box; area: number; id: number }[] = [];
    let id = 0;
    for (let s = 0; s < w * h; s++) {
      if (label[s] || !set.includes(near[s]!)) continue;
      const stack = [s];
      label[s] = ++id;
      const box: Box = { x0: w, y0: h, x1: 0, y1: 0 };
      let area = 0;
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % w;
        const y = (i / w) | 0;
        area++;
        box.x0 = Math.min(box.x0, x);
        box.x1 = Math.max(box.x1, x);
        box.y0 = Math.min(box.y0, y);
        box.y1 = Math.max(box.y1, y);
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
          if (j >= 0 && j < w * h && !label[j] && set.includes(near[j]!)) {
            label[j] = id;
            stack.push(j);
          }
      }
      const H = box.y1 - box.y0 + 1;
      const W = box.x1 - box.x0 + 1;
      if (H > 0.14 * tall && H < 0.5 * tall && W < 0.95 * H && W > 0.18 * H && area > 0.24 * W * H)
        parts.push({ box, area, id });
    }
    for (const a of parts)
      for (const b of parts) {
        const H = b.box.y1 - b.box.y0 + 1;
        if (a.box.x1 - b.box.x0 > 0.1 * H || b.box.x0 - a.box.x1 > 0.3 * H) continue;
        if (Math.abs(a.box.y0 - b.box.y0) > 0.09 * H || Math.abs(a.box.y1 - b.box.y1) > 0.09 * H)
          continue;
        const middle = (a.box.x0 + b.box.x1) / 2 + X0;
        if (Math.abs(middle - mid) > 0.12 * wide) continue;
        // Sıfırın ortası boş, köşeleri kesiktir.
        const zero = b.box;
        const cx = Math.round((zero.x0 + zero.x1) / 2);
        const cy = Math.round((zero.y0 + zero.y1) / 2);
        if (label[cy * w + cx] === b.id) continue;
        const score =
          H * (1 - 0.0008 * spread) +
          0.9 * Math.sqrt(a.area + b.area) -
          0.4 * Math.abs(middle - mid);
        if (!found || score > found.score + 1)
          found = { score, one: a.box, zero, set, label, ids: [a.id, b.id] };
      }
  }
  if (!found) return null;
  const { one, zero, label, ids } = found;
  const y0 = Math.min(one.y0, zero.y0);
  const y1 = Math.max(one.y1, zero.y1) + 1;
  const height = y1 - y0;
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && ids.includes(label[y * w + x]!);
  // Çizgi kalınlığı: sıfırın sol duvarı, orta satırlarda.
  const walls: number[] = [];
  for (let y = Math.round(y0 + 0.4 * height); y < y0 + 0.6 * height; y++) {
    let x = zero.x0;
    while (x < zero.x1 && !inside(x, y)) x++;
    let k = 0;
    while (inside(x + k, y)) k++;
    walls.push(k);
  }
  walls.sort((a, b) => a - b);
  const stem = walls[walls.length >> 1]!;
  const fill: Rgb[] = [];
  const STEPS = 12;
  for (let s = 0; s < STEPS; s++) {
    const sum = [0, 0, 0, 0];
    for (let y = Math.floor(y0 + (s * height) / STEPS); y < y0 + ((s + 1) * height) / STEPS; y++)
      for (let x = one.x0; x <= zero.x1; x++) {
        // Kenardaki karışık pikseller renge girmez.
        if (
          !inside(x, y) ||
          !inside(x - 2, y) ||
          !inside(x + 2, y) ||
          !inside(x, y - 2) ||
          !inside(x, y + 2)
        )
          continue;
        const i = 3 * at(x, y);
        for (let c = 0; c < 3; c++) sum[c]! += flat[i + c]!;
        sum[3]!++;
      }
    fill.push(
      sum[3]
        ? [sum[0]! / sum[3], sum[1]! / sum[3], sum[2]! / sum[3]]
        : (fill[s - 1] ?? [
            colors[3 * found.set[0]!]!,
            colors[3 * found.set[0]! + 1]!,
            colors[3 * found.set[0]! + 2]!,
          ]),
    );
  }
  const ink = new Uint8Array(n * n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) ink[at(x, y)] = 1;
  const pad = Math.round(0.055 * height + 3);
  return {
    box: {
      x0: Math.max(g.left, one.x0 + X0 - pad),
      y0: y0 + Y0 - pad,
      x1: Math.min(g.right, zero.x1 + X0 + 1 + pad),
      y1: y1 + Y0 + pad,
    },
    height,
    digit: zero.x1 - zero.x0 + 1,
    stem,
    gap: Math.max(1, zero.x0 - one.x1 - 1),
    fill,
    outline: null,
    ink,
  };
}

/** Rakamdan `reach` piksele kadar uzaklık (0: rakamın içi, −1: daha uzak). */
function distance(ink: Uint8Array, n: number, reach: number): Int16Array {
  const dist = new Int16Array(n * n).fill(-1);
  let ring: number[] = [];
  for (let i = 0; i < n * n; i++)
    if (ink[i]) {
      dist[i] = 0;
      ring.push(i);
    }
  for (let d = 1; d <= reach; d++) {
    const next: number[] = [];
    for (const i of ring)
      for (const j of [i - 1, i + 1, i - n, i + n])
        if (j >= 0 && j < n * n && dist[j]! < 0) {
          dist[j] = d;
          next.push(j);
        }
    ring = next;
  }
  return dist;
}

/**
 * Numaranın altındaki kumaşı tamamlar: rakam ve konturu silinir, her piksel desenin yönünde
 * (dikey ya da çapraz şerit) üstündeki ve altındaki gerçek kumaştan doldurulur. Konturun rengini
 * de bulur: silinen kumaştan farklı kalan halka.
 */
export function eraseNumber(g: Garment, flat: Float32Array, number: BakedNumber): Float32Array {
  const n = g.size;
  const { box, height } = number;
  const reach = Math.max(5, Math.round(0.062 * height));
  const dist = distance(number.ink, n, reach);
  const free = (x: number, y: number) =>
    x > g.left + 4 && x < g.right - 4 && y > g.top && y < g.hem && dist[y * n + x]! < 0;

  // Desenin yönü: açıkta kalan kumaş hangi eğimde kendine benziyor (dy başına dx).
  const step = Math.round(0.24 * height);
  let slope = 0;
  let least = Infinity;
  for (let k = -9; k <= 9; k++) {
    const dx = Math.round((k / 9) * 1.1 * step);
    let sum = 0;
    let count = 0;
    for (let y = box.y0 - 2; y < box.y1 + step; y += 2)
      for (let x = g.left + 6; x < g.right - 6; x += 2) {
        if (!free(x, y) || !free(x + dx, y + step)) continue;
        sum += Math.min(110, gap3(flat, 3 * (y * n + x), flat, 3 * ((y + step) * n + x + dx)));
        count++;
      }
    // Kararsızsa düz devam et.
    const cost = count ? (sum / count) * (1 + 0.012 * Math.abs(k)) + 0.12 * Math.abs(k) : Infinity;
    if (cost < least) {
      least = cost;
      slope = dx / step;
    }
  }

  const out = new Float32Array(flat);
  /** Yön boyunca ilk gerçek kumaş: yerinden birkaç piksel öteden, küçük bir ortalama. */
  const reachOut = (x: number, y: number, dir: 1 | -1) => {
    for (let k = 1; k < height * 1.3; k++) {
      const X = Math.round(x + dir * slope * k);
      const Y = y + dir * k;
      if (X <= g.left + 4 || X >= g.right - 4 || Y <= g.top || Y >= g.hem) return null;
      if (!free(X, Y) || !free(X, Y + dir)) continue;
      return { k, i: 3 * (Y * n + X), j: 3 * ((Y + dir) * n + X) };
    }
    return null;
  };
  for (let y = box.y0; y <= box.y1; y++)
    for (let x = box.x0; x <= box.x1; x++) {
      const o = y * n + x;
      if (dist[o]! < 0) continue;
      const a = reachOut(x, y, -1);
      const b = reachOut(x, y, 1);
      const near = a && b ? a.k / (a.k + b.k) : a ? 0 : 1;
      for (let c = 0; c < 3; c++) {
        const u = a ? (flat[a.i + c]! + flat[a.j + c]!) / 2 : 0;
        const v = b ? (flat[b.i + c]! + flat[b.j + c]!) / 2 : 0;
        if (a || b) out[3 * o + c] = u * (1 - near) + v * near;
      }
    }

  let width = 0;
  let strongest = 0;
  for (let d = 1; d <= reach; d++) {
    const mean: Rgb = [0, 0, 0];
    let differ = 0;
    let count = 0;
    for (let y = box.y0; y <= box.y1; y++)
      for (let x = box.x0; x <= box.x1; x++) {
        const i = y * n + x;
        if (dist[i] !== d) continue;
        const gap = gap3(flat, 3 * i, out, 3 * i);
        // Konturla aynı renkteki desenin üstünde fark görünmez: farkın olduğu yerlere bakılır.
        if (gap > 38) {
          differ++;
          for (let c = 0; c < 3; c++) mean[c]! += flat[3 * i + c]!;
        }
        count++;
      }
    if (differ < 0.3 * count) {
      if (width) break;
      continue;
    }
    const color = mean.map((v) => v / differ) as Rgb;
    const away = gap3(color, 0, number.fill[number.fill.length >> 1]!, 0);
    if (away < 45) continue;
    width = d;
    if (away > strongest) {
      strongest = away;
      number.outline = { color, width: d };
    }
  }
  if (number.outline) {
    number.outline.width = width;
    // Rakamla kumaş arasındaki yumuşak geçiş kontur değildir: rengi ikisinin arasında kalır.
    const main = number.fill[number.fill.length >> 1]!;
    const cloth: Rgb = [0, 0, 0];
    let count = 0;
    for (let y = box.y0; y <= box.y1; y++)
      for (let x = box.x0; x <= box.x1; x++)
        if (dist[y * n + x] === 1) {
          count++;
          for (let c = 0; c < 3; c++) cloth[c]! += out[3 * (y * n + x) + c]!;
        }
    for (let c = 0; c < 3; c++) cloth[c]! /= Math.max(1, count);
    const { color } = number.outline;
    const span = cloth.map((v, c) => v - main[c]!);
    const u = Math.min(
      1,
      Math.max(
        0,
        span.reduce((a, v, c) => a + v * (color[c]! - main[c]!), 0) /
          Math.max(
            1,
            span.reduce((a, v) => a + v * v, 0),
          ),
      ),
    );
    const off = Math.hypot(...color.map((v, c) => v - main[c]! - u * span[c]!));
    if (off < 26) number.outline = null;
  }
  return out;
}
