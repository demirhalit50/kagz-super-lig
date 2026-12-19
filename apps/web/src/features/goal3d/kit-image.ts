import type { Kit } from "./players";

/**
 * Yüklenen forma görselinden (ön yüz, 512×512 şeffaf PNG) 3D formanın renkleri. Kulüp formasını
 * görsel olarak yüklediyse oyuncular o görsele benzesin (kullanıcı isteği, 2026-12-19): gövdenin
 * baskın rengi zemin, ikinci rengi desen, kolların rengi kol, yakanın rengi yaka olur. Gövdede iki
 * renk sık sık yer değiştiriyorsa dikey ya da yatay çizgili sayılır. Görsel okunamazsa (yüklenmedi,
 * başka kaynak) şablon renkleri kalır.
 */

type Rgb = [number, number, number];
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const SIZE = 96;
const TORSO: Box = { x0: 0.34, y0: 0.36, x1: 0.66, y1: 0.8 };
const SLEEVES: Box[] = [
  { x0: 0.04, y0: 0.2, x1: 0.2, y1: 0.4 },
  { x0: 0.8, y0: 0.2, x1: 0.96, y1: 0.4 },
];
const COLLAR: Box = { x0: 0.42, y0: 0.04, x1: 0.58, y1: 0.14 };

const hex = ([r, g, b]: Rgb) =>
  "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const distance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Görüntüden okunan renk özeti (test edilebilsin diye piksel dizisinden). */
export interface KitImageColors {
  base: string;
  pattern?: { color: string; kind: "verticalStripes" | "horizontalStripes" | null };
  sleeve?: string;
  collar?: string;
}

export function readKitColors(data: Uint8ClampedArray, size: number): KitImageColors | null {
  const at = (x: number, y: number): Rgb | null => {
    const i = (y * size + x) * 4;
    return data[i + 3]! > 200 ? [data[i]!, data[i + 1]!, data[i + 2]!] : null;
  };
  const palette = (boxes: Box[]) => {
    const bins = new Map<string, { n: number; sum: Rgb }>();
    let total = 0;
    for (const b of boxes)
      for (let y = Math.floor(b.y0 * size); y < Math.ceil(b.y1 * size); y++)
        for (let x = Math.floor(b.x0 * size); x < Math.ceil(b.x1 * size); x++) {
          const c = at(x, y);
          if (!c) continue;
          total++;
          const key = c.map((v) => v >> 5).join(",");
          const bin = bins.get(key) ?? { n: 0, sum: [0, 0, 0] as Rgb };
          bin.n++;
          bin.sum = [bin.sum[0] + c[0], bin.sum[1] + c[1], bin.sum[2] + c[2]];
          bins.set(key, bin);
        }
    const ranked = [...bins.values()]
      .sort((a, b) => b.n - a.n)
      .map((b) => ({ share: b.n / Math.max(1, total), color: b.sum.map((v) => v / b.n) as Rgb }));
    return { ranked, total };
  };

  const torso = palette([TORSO]);
  const main = torso.ranked[0];
  if (!main || torso.total < 40) return null;
  const second = torso.ranked.find((r) => r.share > 0.1 && distance(r.color, main.color) > 70);

  // Çizgi: gövdenin ortasından geçen satır/sütunda iki renk kaç kez yer değiştiriyor?
  const flips = (horizontal: boolean) => {
    if (!second) return 0;
    let last: 0 | 1 | null = null;
    let count = 0;
    const mid = Math.floor(((horizontal ? TORSO.y0 + TORSO.y1 : TORSO.x0 + TORSO.x1) / 2) * size);
    const from = Math.floor((horizontal ? TORSO.x0 : TORSO.y0) * size);
    const to = Math.ceil((horizontal ? TORSO.x1 : TORSO.y1) * size);
    for (let i = from; i < to; i++) {
      const c = horizontal ? at(i, mid) : at(mid, i);
      if (!c) continue;
      const side = distance(c, main.color) <= distance(c, second.color) ? 0 : 1;
      if (last !== null && side !== last) count++;
      last = side;
    }
    return count;
  };
  const across = flips(true);
  const down = flips(false);
  // İnce çizgiler (iğne çizgi) 3D'de kalın şerit olarak çizilince görsele daha az benzer: desen
  // yalnızca ikinci renk gövdenin dörtte birinden fazlaysa.
  const bold = !!second && second.share > 0.25;
  const kind = !bold
    ? null
    : across >= 4 && across >= down
      ? "verticalStripes"
      : down >= 4
        ? "horizontalStripes"
        : null;

  const sleeve = palette(SLEEVES).ranked[0];
  const collar = palette([COLLAR]).ranked[0];
  return {
    base: hex(main.color),
    ...(second ? { pattern: { color: hex(second.color), kind } } : {}),
    ...(sleeve && sleeve.share > 0.3 ? { sleeve: hex(sleeve.color) } : {}),
    ...(collar && collar.share > 0.3 ? { collar: hex(collar.color) } : {}),
  };
}

/** Okunan renkleri şablona uygula: desen türü görselde çizgi görülmediyse şablonunki kalır. */
export function applyKitColors(kit: Kit, c: KitImageColors): Kit {
  return {
    ...kit,
    primary: c.base,
    secondary: c.pattern?.color ?? kit.secondary,
    pattern: c.pattern?.kind ?? (c.pattern ? kit.pattern : "plain"),
    sleeve: c.sleeve ?? c.base,
    collarColor: c.collar ?? kit.collarColor,
  };
}

const cache = new Map<string, Promise<KitImageColors | null>>();
const done = new Map<string, KitImageColors | null>();

function colorsOf(url: string): Promise<KitImageColors | null> {
  let p = cache.get(url);
  if (!p) {
    p = new Promise<KitImageColors | null>((resolve) => {
      if (typeof Image === "undefined" || typeof document === "undefined") return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = SIZE;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return resolve(null);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0, SIZE, SIZE);
          resolve(readKitColors(ctx.getImageData(0, 0, SIZE, SIZE).data, SIZE));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    }).then((c) => {
      done.set(url, c);
      return c;
    });
    cache.set(url, p);
  }
  return p;
}

/** Görselin renkleri okunduysa hemen uygulanmış forma (yoksa şablon). */
export function kitWithImageNow(kit: Kit): Kit {
  const c = kit.imageUrl ? done.get(kit.imageUrl) : undefined;
  return c ? applyKitColors(kit, c) : kit;
}

/** Görselin renklerini okuyup uygulanmış forma. */
export async function kitWithImage(kit: Kit): Promise<Kit> {
  if (!kit.imageUrl) return kit;
  const c = await colorsOf(kit.imageUrl);
  return c ? applyKitColors(kit, c) : kit;
}
