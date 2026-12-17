/**
 * Renk kontrastı (WCAG 2): kulüp kısaltması gibi kullanıcının seçtiği iki rengin üst üste geldiği
 * yerlerde yazının okunur kalması için (arayüz incelemesi, madde 18).
 */
type Rgb = readonly [number, number, number];

const DARK: Rgb = [14, 20, 27]; // --color-background
const LIGHT: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/** `#rgb` ya da `#rrggbb` → 0–255 üçlüsü; tanınmazsa `null`. */
export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as unknown as Rgb;
}

const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Göreli parlaklık (0 siyah, 1 beyaz). */
export function luminance([r, g, b]: Rgb): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** İki rengin kontrast oranı (1–21). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as unknown as Rgb;

/** Zeminin yazıdan uzaklaştırılabileceği en büyük pay; fazlası kulübün rengini tanınmaz kılar. */
const MAX_SHIFT = 0.6;

/**
 * Zemin + yazı çiftini okunur hâle getirir. Kontrast yeterliyse renkler aynen döner. Değilse yazı
 * rengi korunur, zemin yazıdan uzaklaşacak yönde (yazı açıksa koyuya, koyuysa açığa) gerektiği
 * kadar kaydırılır: mavi üstünde beyaz yazılı kulüp yine mavi-beyazdır, yalnızca mavisi biraz
 * koyudur. Bu da yetmezse zemin aynen kalır, yazı siyah ya da beyaz olur.
 *
 * `keep: "background"`: zemin hiç kaydırılmaz, yalnızca yazı değişir (rengin kendisi mesajsa, ör.
 * pembe forma trolü).
 */
export function readablePair(
  background: string,
  text: string,
  min = 4.5,
  keep: "text" | "background" = "text",
): { background: string; color: string } {
  const bg = parseHex(background);
  const fg = parseHex(text);
  if (!bg || !fg || contrastRatio(bg, fg) >= min) return { background, color: text };
  const away = luminance(fg) >= luminance(bg) ? DARK : LIGHT;
  for (let t = 0.04; keep === "text" && t <= MAX_SHIFT + 1e-9; t += 0.04) {
    // Yuvarlanmış renk ölçülür: ekrana giden odur.
    const shifted = toHex(mix(bg, away, t));
    if (contrastRatio(parseHex(shifted)!, fg) >= min) return { background: shifted, color: text };
  }
  // Orta parlaklıktaki zeminde koyu tema rengi yetmeyebilir; o zaman tam siyah.
  const best = [LIGHT, DARK, BLACK].reduce((a, b) =>
    contrastRatio(bg, b) > contrastRatio(bg, a) ? b : a,
  );
  return { background, color: toHex(best) };
}
