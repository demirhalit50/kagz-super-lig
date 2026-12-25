/**
 * Yüklenen forma görselini (GAME_DESIGN › Forma tasarımı; 512×512, düz serilmiş forma) oyuncunun
 * gövdesine giydirilecek dokuya çevirir (Burak, 2026-12-23: "hangi formayı tasarladıysak sahada
 * birebir aynısı olmalı"). Görselde gövde, koltuk altı, kol ağzı ve yaka boşluğu bulunur; her parça
 * oyuncu modelinin bağlanma pozundaki yerine taşınır. Saf hesap: piksel dizisi alır, verir.
 *
 * Doku ekseni model eksenidir (metre): x −0,36…0,36 (sol +x), y 0,955…1,565. Ön yüz önden, arka yüz
 * arkadan bakanın gördüğü gibidir; arka yüzde x ters çevrilir.
 */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export const ATLAS = { x: 0.36, y0: 0.955, y1: 1.565 } as const;
/** Formanın modeldeki eteği ve yakasının üstü; kolun başladığı ve bittiği yer (m). */
const HEM = 0.972;
const NECK = 1.548;
const ARM = { from: 0.19, to: 0.351, low: 1.365, high: 1.506 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Görselin gövdesi önden görünen yüze sığar; kalan pay (koltuk altından ele) yan paneldir. */
const FACE = 0.9;
/** Yan panelin payı: kolun birleştiği yerde biter. */
const flank = (y: number) => 1 - smooth(ARM.low - 0.05, ARM.low - 0.005, y);

/** Gövdenin yarı genişliği: bel dar, göğüs geniş. */
const halfWidth = (y: number) => lerp(0.161, 0.192, smooth(1.16, 1.34, y));

type Point = [x: number, y: number];

/** Formanın görseldeki parçaları (piksel). */
export interface Garment {
  /** Eksiği tamamlanmış görsel. */
  image: Pixels;
  size: number;
  /** Formanın içi mi (1/0). */
  mask: Uint8Array;
  top: number;
  hem: number;
  /** Gövdenin sol ve sağ kenarı (bakana göre). */
  left: number;
  right: number;
  sleeves: { left: Sleeve; right: Sleeve };
}
interface Sleeve {
  /** Omuzdan kol ağzına üst kenar, koltuk altından kol ağzına alt kenar. */
  upper: Point[];
  lower: [Point, Point];
}

function median(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1] ?? 0;
}

/** Arka planı saydam olmayan görselde (damalı "saydam" zemin) kenardan içeri zemin temizlenir. */
function backdrop({ data, width: n }: Pixels, solid: Uint8Array) {
  const seen = new Uint8Array(n * n);
  const queue: number[] = [];
  // Zemin renkleri: kenar piksellerinin kabaca kümeleri.
  const colors = new Map<number, number>();
  const key = (i: number) =>
    ((data[4 * i]! >> 4) << 8) | ((data[4 * i + 1]! >> 4) << 4) | (data[4 * i + 2]! >> 4);
  const grey = (i: number) => {
    const [r, g, b] = [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!];
    return Math.max(r, g, b) - Math.min(r, g, b);
  };
  const border: number[] = [];
  for (let k = 0; k < n; k++) border.push(k, (n - 1) * n + k, k * n, k * n + n - 1);
  for (const i of border) colors.set(key(i), (colors.get(key(i)) ?? 0) + 1);
  const common = new Set([...colors].filter(([, c]) => c > border.length * 0.008).map(([k]) => k));
  // Damalı zeminde her küçük pencerede hem açık hem koyu kare bulunur; formanın gölgesinde bulunmaz.
  const light = (i: number) => (data[4 * i]! + data[4 * i + 1]! + data[4 * i + 2]!) / 3;
  const edge = border.map(light).sort((a, b) => a - b);
  const dark = edge[Math.floor(edge.length * 0.2)]!;
  const pale = edge[Math.floor(edge.length * 0.8)]!;
  const checker = pale - dark > 12;
  const third = (pale - dark) / 3;
  const sums = [new Int32Array((n + 1) * (n + 1)), new Int32Array((n + 1) * (n + 1))] as const;
  if (checker)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const v = light(y * n + x);
        const plain = grey(y * n + x) < 30 && v > dark - 2 * third && v < pale + 2 * third;
        const o = (y + 1) * (n + 1) + x + 1;
        for (const [k, sum] of sums.entries()) {
          const hit = plain && (k ? v > pale - third : v < dark + third);
          sum[o] = Number(hit) + sum[o - 1]! + sum[o - n - 1]! - sum[o - n - 2]!;
        }
      }
  const both = (i: number) => {
    const x = i % n;
    const y = (i / n) | 0;
    const x0 = Math.max(0, x - 4);
    const x1 = Math.min(n, x + 5);
    const y0 = Math.max(0, y - 4);
    const y1 = Math.min(n, y + 5);
    const area = (x1 - x0) * (y1 - y0);
    return sums.every(
      (s) =>
        s[y1 * (n + 1) + x1]! -
          s[y0 * (n + 1) + x1]! -
          s[y1 * (n + 1) + x0]! +
          s[y0 * (n + 1) + x0]! >
        0.16 * area,
    );
  };
  const like = (i: number) => (checker ? both(i) : common.has(key(i)) && grey(i) < 26);
  for (const i of border)
    if (!seen[i] && like(i)) {
      seen[i] = 1;
      queue.push(i);
    }
  // Damalar arasındaki yumuşak geçiş için bir piksel atlanabilir.
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % n;
    const y = (i / n) | 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [2, 0],
      [-2, 0],
      [0, 2],
      [0, -2],
    ] as const) {
      const X = x + dx;
      const Y = y + dy;
      if (X < 0 || Y < 0 || X >= n || Y >= n) continue;
      const j = Y * n + X;
      if (seen[j] || !like(j)) continue;
      seen[j] = 1;
      queue.push(j);
    }
  }
  for (let i = 0; i < n * n; i++) if (seen[i]) solid[i] = 0;
  // Damaların arasında kalan ince artıklar da zemindir (açma: aşındır, genişlet).
  const shift = (grow: boolean) => {
    const old = new Uint8Array(solid);
    for (let y = 1; y < n - 1; y++)
      for (let x = 1; x < n - 1; x++) {
        const i = y * n + x;
        const sides = old[i - 1]! + old[i + 1]! + old[i - n]! + old[i + n]!;
        solid[i] = grow ? Number(old[i]! + sides > 0) : Number(old[i]! && sides === 4);
      }
  };
  for (let k = 0; k < 4; k++) shift(false);
  for (let k = 0; k < 4; k++) shift(true);
}

/** Yalnızca en büyük parça kalır (toz, köşede kalan zemin atılır); alanını verir. */
function largest(mask: Uint8Array, n: number): number {
  const label = new Int32Array(n * n);
  let best = 0;
  let area = 0;
  let count = 0;
  for (let s = 0; s < n * n; s++) {
    if (!mask[s] || label[s]) continue;
    const cells = [s];
    label[s] = ++count;
    for (let q = 0; q < cells.length; q++) {
      const i = cells[q]!;
      const x = i % n;
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, i - n, i + n])
        if (j >= 0 && j < n * n && mask[j] && !label[j]) {
          label[j] = count;
          cells.push(j);
        }
    }
    if (cells.length > area) {
      area = cells.length;
      best = count;
    }
  }
  for (let i = 0; i < n * n; i++) mask[i] = Number(area > 0 && label[i] === best);
  return area;
}

/**
 * Arka planı silinirken formanın bir parçası da silinmiş görsel: eksik yer öbür yarıdaki eşinden
 * tamamlanır (kollar simetriktir). İki yarı zaten eşse dokunulmaz.
 */
function mend(img: Pixels, mask: Uint8Array, mid: number, least: number): Pixels {
  const n = img.width;
  const lost: [number, number][] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const m = Math.round(2 * mid - x);
      if (m >= 0 && m < n && !mask[y * n + x] && mask[y * n + m]) lost.push([y * n + x, y * n + m]);
    }
  if (lost.length <= least) return img;
  const data = new Uint8ClampedArray(img.data);
  for (const [i, j] of lost) for (let c = 0; c < 4; c++) data[4 * i + c] = data[4 * j + c]!;
  for (const [i] of lost) mask[i] = 1;
  return { ...img, data };
}

/** Görseldeki formayı parçalarına ayırır; forma gibi durmuyorsa null (şablon çizilir). */
export function readGarment(img: Pixels, mended = false): Garment | null {
  const n = img.width;
  if (img.height !== n) return null;
  const mask = new Uint8Array(n * n);
  let inside = 0;
  for (let i = 0; i < n * n; i++) if (img.data[4 * i + 3]! > 140) inside += mask[i] = 1;
  const painted = inside > 0.93 * n * n;
  if (painted) backdrop(img, mask);
  inside = largest(mask, n);
  if (inside < 0.15 * n * n || inside > 0.9 * n * n) return null;
  // Satır uçları; tek tük pikseller (gölge, toz) sayılmaz.
  const rowL = new Int32Array(n).fill(-1);
  const rowR = new Int32Array(n).fill(-1);
  for (let y = 0; y < n; y++) {
    let run = 0;
    for (let x = 0; x < n && rowL[y]! < 0; x++) {
      run = mask[y * n + x] ? run + 1 : 0;
      if (run >= 4) rowL[y] = x - 3;
    }
    run = 0;
    for (let x = n - 1; x >= 0 && rowR[y]! < 0; x--) {
      run = mask[y * n + x] ? run + 1 : 0;
      if (run >= 4) rowR[y] = x + 3;
    }
  }
  const rows = [...rowL.keys()].filter((y) => rowL[y]! >= 0);
  const top = rows[0] ?? 0;
  let hem = rows[rows.length - 1] ?? 0;
  const tall = hem - top;
  if (tall < 0.45 * n) return null;
  const low = rows.filter((y) => y > top + 0.62 * tall && y < top + 0.95 * tall);
  const left = median(low.map((y) => rowL[y]!));
  const right = median(low.map((y) => rowR[y]!));
  const wide = right - left;
  if (wide < 0.25 * n) return null;
  const mid = (left + right) / 2;
  if (!mended) {
    const whole = mend(img, mask, mid, painted ? 0 : 0.045 * inside);
    if (whole !== img) {
      for (let i = 0; i < n * n; i++) whole.data[4 * i + 3] = mask[i] ? 255 : 0;
      const again = readGarment(whole, true);
      return again && { ...again, image: whole };
    }
  }
  while (hem > top && !mask[hem * n + Math.round(mid)]) hem--;

  const sleeve = (s: 1 | -1): Sleeve | null => {
    const edge = s > 0 ? right : left;
    const end = s > 0 ? rowR : rowL;
    const beyond = (y: number) => end[y]! >= 0 && s * (end[y]! - edge) > 0.1 * wide;
    // Kol ağzının altı: gövdeden taşan en alt satır; üstü: en dıştaki nokta.
    let under = -1;
    for (let y = Math.round(top + 0.66 * tall); y > top; y--)
      if (beyond(y)) {
        under = y;
        break;
      }
    if (under < 0) return null;
    let tip = under;
    for (let y = top; y <= under; y++) if (end[y]! >= 0 && s * (end[y]! - end[tip]!) > 0) tip = y;
    const cuffOut: Point = [end[tip]!, tip];
    let ux = 0;
    let count = 0;
    const from = Math.max(top, under - 2);
    for (let y = from; y <= under; y++)
      for (let x = 0; x < n; x++)
        if (mask[y * n + x] && s * (x - edge) > 0.1 * wide) {
          ux += x;
          count++;
        }
    const cuffIn: Point = [count ? ux / count : end[under]!, under];
    // Koltuk altı: kolla gövdenin birleştiği en alt satır.
    let pit = Math.round(lerp(top, under, 0.8));
    const probe = Math.round(edge + s * 0.035 * wide);
    for (let y = under; y > top; y--)
      if (mask[y * n + probe]) {
        // Gövdenin kendi kıvrımı değil: birkaç satır yukarısı da dolu olmalı.
        let full = true;
        for (let k = 1; k < 0.05 * tall && full; k++) full = !!mask[(y - k) * n + probe];
        if (full) {
          pit = y;
          break;
        }
      }
    const upper: Point[] = [];
    for (let x = edge; s * (cuffOut[0] - x) > 0; x += s) {
      let y = top;
      while (y < cuffOut[1] && !mask[y * n + Math.round(x)]) y++;
      upper.push([x, y]);
    }
    upper.push(cuffOut);
    return { upper, lower: [[edge, pit], cuffIn] };
  };
  const l = sleeve(-1);
  const r = sleeve(1);
  if (!l || !r) return null;
  // Bir yanda kolun altı seçilemediyse öbür yanın koltuk altı alınır.
  const pit = Math.max(l.lower[0][1], r.lower[0][1]);
  for (const v of [l, r]) if (pit - v.lower[0][1] > 0.06 * tall) v.lower[0][1] = pit;
  return { image: img, size: n, mask, top, hem, left, right, sleeves: { left: l, right: r } };
}

/** Kırık çizginin uzunluğunca `s` (0–1) noktası. */
function along(line: Point[]): (s: number) => Point {
  const at = [0];
  for (let i = 1; i < line.length; i++)
    at.push(at[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const total = at[at.length - 1]! || 1;
  return (s) => {
    const d = clamp(s, 0, 1) * total;
    let i = 1;
    while (i < line.length - 1 && at[i]! < d) i++;
    const [a, b] = [line[i - 1]!, line[i] ?? line[i - 1]!];
    const k = (d - at[i - 1]!) / Math.max(1e-6, (at[i] ?? 1) - at[i - 1]!);
    return [lerp(a[0], b[0], clamp(k, 0, 1)), lerp(a[1], b[1], clamp(k, 0, 1))];
  };
}

/** Gövdenin görseldeki kenarı, satır satır (yarı ene oran): etek belden dar çizilmiş olabilir. */
function bodyEdge({ mask, size: n, left, right }: Garment, s: 1 | -1): Float32Array {
  const mid = (left + right) / 2;
  const half = (right - left) / 2;
  const raw = Array.from({ length: n }, (_, y) => {
    let x = Math.round(mid + s * 0.6 * half);
    while (x > 0 && x < n - 1 && mask[y * n + x + s]) x += s;
    return clamp(((x - mid) * s) / half, 0.7, 1);
  });
  return Float32Array.from(raw, (_, y) => median(raw.slice(Math.max(0, y - 9), y + 10)));
}

/** Model noktasının (bakana göre x, m) görseldeki pikseli. */
export function garmentMap(g: Garment): (x: number, y: number) => Point {
  const { left, right, top, hem } = g;
  const mid = (left + right) / 2;
  const half = (right - left) / 2;
  const row = (y: number) => lerp(hem, top, (y - HEM) / (NECK - HEM));
  const sides = ([-1, 1] as const).map((s) => {
    const v = s > 0 ? g.sleeves.right : g.sleeves.left;
    return { upper: along(v.upper), start: v.upper[0]![1], lower: v.lower, rim: bodyEdge(g, s) };
  });
  return (x, y) => {
    const s = x < 0 ? 0 : 1;
    const side = sides[s]!;
    const ax = Math.abs(x);
    const c = (y - ARM.low) / (ARM.high - ARM.low);
    // Kolun başladığı kenar: gövdeyle aynı satırlardan başlar, omuz çizgisinin içinde kalır.
    const joint = lerp(side.lower[0][1], side.start + 3, c);
    if (ax >= ARM.from) {
      const u = (ax - ARM.from) / (ARM.to - ARM.from);
      const [px, py] = side.upper(u);
      const [a, b] = side.lower;
      const k = clamp(c, 0.02, 0.98);
      return [lerp(lerp(a[0], b[0], u), px, k), lerp(lerp(a[1], b[1], u), py, k)];
    }
    const edge = smooth(0.158, ARM.from, ax) * smooth(ARM.low - 0.05, ARM.low, y);
    // Kenardaki biye ve şerit yana sıvanmasın diye gövde biraz içeride biter; ortası kıpırdamaz.
    const v = ax / Math.max(halfWidth(y), ax);
    const rim = 0.98 * side.rim[clamp(Math.round(row(y)), 0, g.size - 1)]!;
    const inner = v < 0.6 ? v : Math.min(0.6 + ((v - 0.6) * (rim - 0.6)) / (FACE - 0.6), rim);
    const u = lerp(v, inner, flank(y));
    return [mid + Math.sign(x) * u * half, lerp(row(y), joint, edge)];
  };
}

/**
 * Formanın dışı (ve görseldeki delikler) en yakın forma rengiyle dolar; kenardaki siyah kontur ve
 * yarı saydam pikseller atılır. Ardından hafif keskinleştirilir (512 pikselden büyütülecek).
 */
export function bleed({ image: img, mask }: Garment): Float32Array {
  const n = img.width;
  // Çizim gibi yapılmış formanın kalın siyah konturu kumaş değildir: kenar daha derinden kesilir.
  const drawn: number[] = [];
  for (let y = 0; y < n; y += 3) {
    let x = 0;
    while (x < n && !mask[y * n + x]) x++;
    if (x > n - 24) continue;
    const tone = (d: number) => {
      const i = 4 * (y * n + x + d);
      return (img.data[i]! + img.data[i + 1]! + img.data[i + 2]!) / 3;
    };
    drawn.push(tone(14) - tone(4));
  }
  const rim = median(drawn) > 45 ? 9 : 3;
  const keep = new Uint8Array(mask);
  for (let pass = 0; pass < rim; pass++) {
    const old = new Uint8Array(keep);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        if (
          old[i] &&
          (x === 0 ||
            y === 0 ||
            x === n - 1 ||
            y === n - 1 ||
            !old[i - 1] ||
            !old[i + 1] ||
            !old[i - n] ||
            !old[i + n])
        )
          keep[i] = 0;
      }
  }
  const from = new Int32Array(n * n).fill(-1);
  let front: number[] = [];
  for (let i = 0; i < n * n; i++)
    if (keep[i]) {
      from[i] = i;
      front.push(i);
    }
  while (front.length) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % n;
      for (const j of [
        x > 0 ? i - 1 : -1,
        x < n - 1 ? i + 1 : -1,
        i >= n ? i - n : -1,
        i < n * (n - 1) ? i + n : -1,
      ])
        if (j >= 0 && from[j]! < 0) {
          from[j] = from[i]!;
          next.push(j);
        }
    }
    front = next;
  }
  const flat = new Float32Array(n * n * 3);
  for (let i = 0; i < n * n; i++) {
    const s = Math.max(0, from[i]!) * 4;
    for (let c = 0; c < 3; c++) flat[3 * i + c] = img.data[s + c]!;
  }
  const out = new Float32Array(flat);
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const i = 3 * (y * n + x);
      for (let c = 0; c < 3; c++) {
        const k = i + c;
        const around = (flat[k - 3]! + flat[k + 3]! + flat[k - 3 * n]! + flat[k + 3 * n]!) / 4;
        out[k] = clamp(flat[k]! + 0.55 * (flat[k]! - around), 0, 255);
      }
    }
  return out;
}

/** Keskin büyütme (Catmull-Rom, 4×4). */
function cubic(src: Float32Array, n: number, x: number, y: number, out: Float32Array) {
  x = clamp(x - 0.5, 0, n - 1.001);
  y = clamp(y - 0.5, 0, n - 1.001);
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const w = (f: number, k: number) =>
    k === 0
      ? -0.5 * f + f * f - 0.5 * f * f * f
      : k === 1
        ? 1 - 2.5 * f * f + 1.5 * f * f * f
        : k === 2
          ? 0.5 * f + 2 * f * f - 1.5 * f * f * f
          : -0.5 * f * f + 0.5 * f * f * f;
  const w0 = w(fx, 0);
  const w1 = w(fx, 1);
  const w2 = w(fx, 2);
  const w3 = w(fx, 3);
  const a = 3 * Math.max(0, ix - 1);
  const b = 3 * ix;
  const c = 3 * Math.min(n - 1, ix + 1);
  const d = 3 * Math.min(n - 1, ix + 2);
  let r = 0;
  let g = 0;
  let u = 0;
  for (let k = 0; k < 4; k++) {
    const q = 3 * n * clamp(iy - 1 + k, 0, n - 1);
    const v = w(fy, k);
    r += v * (w0 * src[q + a]! + w1 * src[q + b]! + w2 * src[q + c]! + w3 * src[q + d]!);
    g +=
      v *
      (w0 * src[q + a + 1]! + w1 * src[q + b + 1]! + w2 * src[q + c + 1]! + w3 * src[q + d + 1]!);
    u +=
      v *
      (w0 * src[q + a + 2]! + w1 * src[q + b + 2]! + w2 * src[q + c + 2]! + w3 * src[q + d + 2]!);
  }
  out[0] = r;
  out[1] = g;
  out[2] = u;
}

/**
 * Yakanın içi (formanın ense tarafı görünür): sahada orada oyuncunun boynu olur. Üst ortadan
 * başlayan tek renk bölge aranır; formanın içine taşıyorsa yakası kapalı sayılır (null).
 */
export function neckHole(g: Garment, flat: Float32Array): Uint8Array | null {
  const { size: n, left, right, top, hem } = g;
  const mid = Math.round((left + right) / 2);
  const wide = right - left;
  const tall = hem - top;
  const deepest = top + 0.2 * tall;
  // Yakası kesik çizilmiş forma: ortada üstten boşluk zaten saydam.
  let first = top;
  while (first < deepest && !g.mask[first * n + mid]) first++;
  let best: { area: number; cells: number[] } | null = null;
  for (let seed = first + Math.round(0.012 * tall); seed < top + 0.13 * tall; seed += 2) {
    const s = 3 * (seed * n + mid);
    const seen = new Uint8Array(n * n);
    const cells = [seed * n + mid];
    seen[cells[0]!] = 1;
    let ok = true;
    let minX = mid;
    let maxX = mid;
    let low = seed;
    for (let q = 0; q < cells.length && ok; q++) {
      const i = cells[q]!;
      const x = i % n;
      const y = (i / n) | 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      low = Math.max(low, y);
      if (y > deepest || maxX - minX > 0.46 * wide) ok = false;
      for (const j of [i - 1, i + 1, i - n, i + n]) {
        if (j < 0 || j >= n * n || seen[j] || !g.mask[j]) continue;
        const near = Math.hypot(
          flat[3 * j]! - flat[3 * i]!,
          flat[3 * j + 1]! - flat[3 * i + 1]!,
          flat[3 * j + 2]! - flat[3 * i + 2]!,
        );
        const far = Math.hypot(
          flat[3 * j]! - flat[s]!,
          flat[3 * j + 1]! - flat[s + 1]!,
          flat[3 * j + 2]! - flat[s + 2]!,
        );
        if (near > 22 || far > 62) continue;
        seen[j] = 1;
        cells.push(j);
      }
    }
    const span = maxX - minX;
    if (!ok || span < 0.16 * wide || low - seed < 0.012 * tall) continue;
    if (Math.abs((minX + maxX) / 2 - mid) > 0.035 * wide) continue;
    if (cells.length < 0.12 * span * (low - top)) continue;
    if (!best || cells.length > best.area) best = { area: cells.length, cells };
  }
  if (!best) return null;
  // Bölgenin üstünde kalan (ense yakası) da boyundur.
  const hole = new Uint8Array(n * n);
  const bottom = new Int32Array(n).fill(-1);
  for (const i of best.cells) bottom[i % n] = Math.max(bottom[i % n]!, (i / n) | 0);
  for (let x = 0; x < n; x++) for (let y = 0; y <= bottom[x]!; y++) hole[y * n + x] = 1;
  // Kenarı yumuşat: yaka çizgisi tırtıklı durmasın.
  const soft = new Uint8Array(n * n);
  for (let y = 2; y < deepest + 6; y++)
    for (let x = 2; x < n - 2; x++) {
      let sum = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) sum += hole[(y + j) * n + x + i]!;
      soft[y * n + x] = Math.round((sum / 25) * 255);
    }
  return soft;
}

/**
 * Yan panelin rengi, satır satır: formanın kenar bandındaki ortanca renk. İnce biye ve görselin
 * kenarındaki kırpıntı ortancaya girmez; panel lekesiz, düz bir kumaş olur.
 */
function sidePanel(g: Garment, flat: Float32Array, right: boolean): Float32Array {
  const n = g.size;
  const mid = (g.left + g.right) / 2;
  const half = ((g.right - g.left) / 2) * (right ? 1 : -1);
  const rim = bodyEdge(g, right ? 1 : -1);
  const tone = new Float32Array(3 * n);
  const reach = Math.round(0.05 * n);
  const step = Math.max(1, Math.round(reach / 6));
  for (let y = 0; y < n; y++)
    for (let c = 0; c < 3; c++) {
      const seen: number[] = [];
      for (let r = -reach; r <= reach; r += step) {
        const row = Math.round(clamp(y + r, g.top, g.hem - 4));
        for (let k = 0; k < 9; k++) {
          const x = Math.round(mid + half * (rim[row]! - 0.03 - 0.025 * k));
          seen.push(flat[3 * (row * n + clamp(x, 0, n - 1)) + c]!);
        }
      }
      tone[3 * y + c] = median(seen);
    }
  const out = new Float32Array(3 * n);
  for (let y = 0; y < n; y++)
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let r = -reach; r <= reach; r++) sum += tone[3 * clamp(y + r, 0, n - 1) + c]!;
      out[3 * y + c] = sum / (2 * reach + 1);
    }
  return out;
}

/**
 * Giydirilecek doku (`size`×`size`): renk ve alfa (0: boyun). `mirror`: arka yüz.
 */
export function drape(
  g: Garment,
  flat: Float32Array,
  hole: Uint8Array | null,
  size: number,
  mirror: boolean,
): Pixels {
  const n = g.size;
  const map = garmentMap(g);
  const data = new Uint8ClampedArray(size * size * 4);
  const rgb = new Float32Array(3);
  const panels = [sidePanel(g, flat, false), sidePanel(g, flat, true)];
  for (let j = 0; j < size; j++) {
    const y = lerp(ATLAS.y1, ATLAS.y0, (j + 0.5) / size);
    const part = flank(y);
    for (let i = 0; i < size; i++) {
      const world = lerp(-ATLAS.x, ATLAS.x, (i + 0.5) / size);
      const o = 4 * (j * size + i);
      // Kolların altı boş: hiçbir köşe oraya düşmez.
      if (Math.abs(world) > 0.235 && y < 1.33) {
        data[o + 3] = 255;
        continue;
      }
      const seen = mirror ? -world : world;
      const [px, py] = map(seen, y);
      cubic(flat, n, px, py, rgb);
      const side = part * smooth(FACE - 0.008, FACE + 0.008, Math.abs(seen) / halfWidth(y));
      if (side > 0) {
        const panel = panels[seen > 0 ? 1 : 0]!;
        const row = 3 * clamp(Math.round(py), 0, n - 1);
        for (let c = 0; c < 3; c++) rgb[c] = lerp(rgb[c]!, panel[row + c]!, side);
      }
      data[o] = rgb[0]!;
      data[o + 1] = rgb[1]!;
      data[o + 2] = rgb[2]!;
      data[o + 3] = 255;
      if (hole && py < 0.4 * n) {
        const ix = clamp(Math.floor(px - 0.5), 0, n - 2);
        const iy = clamp(Math.floor(py - 0.5), 0, n - 2);
        const fx = clamp(px - 0.5 - ix, 0, 1);
        const fy = clamp(py - 0.5 - iy, 0, 1);
        const q = iy * n + ix;
        data[o + 3] =
          255 -
          lerp(lerp(hole[q]!, hole[q + 1]!, fx), lerp(hole[q + n]!, hole[q + n + 1]!, fx), fy);
      }
    }
  }
  return { data, width: size, height: size };
}
