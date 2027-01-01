/**
 * 3D gol tekrarının kalite kademeleri (Burak, 2026-12-22: "gol tekrarı takılıyor"). Tekrar cihazın
 * gücüne göre bir kademeyle başlar; kare hızı düşerse kendiliğinden bir kademe iner ve bulunan
 * kademe cihazda saklanır, sonraki tekrar oradan başlar. Tam maç (`continuous`) kendi ayarını
 * kullanır: orada yalnızca çözünürlük iner (`fieldScale`).
 */
export interface Quality {
  /** Kenar yumuşatma örneği (MSAA) görüntü işleme hedefinde; 0 ise FXAA. */
  samples: number;
  /** Ortam gölgesi (GTAO): oyuncunun ayağı ve direk zemine oturur. */
  ao: boolean;
  /** Işık parlaması (bloom). */
  bloom: boolean;
  /** Güneşin gölge haritası (kare, piksel). */
  shadowSize: number;
  /** Gece maçında ikinci projektörün de gölgesi olsun mu. */
  secondShadow: boolean;
  /** En yüksek çizim katı (ekran pikseline göre) ve toplam piksel sınırı. */
  maxScale: number;
  maxPixels: number;
  /** Bu uzaklıktan (m) ötedeki oyuncunun yüzü ve saçı sade çizilir. */
  detailDistance: number;
}

export const LEVELS: readonly Quality[] = [
  // Ayrı ekran kartı
  {
    samples: 4,
    ao: true,
    bloom: true,
    shadowSize: 4096,
    secondShadow: true,
    maxScale: 2,
    maxPixels: 4_194_304,
    detailDistance: 20,
  },
  // Tümleşik ekran kartı, yeni telefon
  {
    samples: 4,
    ao: false,
    bloom: true,
    shadowSize: 2048,
    secondShadow: false,
    maxScale: 1.5,
    maxPixels: 2_304_000,
    detailDistance: 14,
  },
  {
    samples: 0,
    ao: false,
    bloom: true,
    shadowSize: 1536,
    secondShadow: false,
    maxScale: 1.25,
    maxPixels: 1_600_000,
    detailDistance: 11,
  },
  {
    samples: 0,
    ao: false,
    bloom: false,
    shadowSize: 1024,
    secondShadow: false,
    maxScale: 1,
    maxPixels: 1_036_800,
    detailDistance: 8,
  },
];

export const LOWEST = LEVELS.length - 1;

/** Çizim katı: kademenin üst sınırı ve piksel bütçesi, ama tuvalin yarısının altına inmez. */
export function replayScale(width: number, height: number, dpr: number, q: Quality): number {
  const px = Math.max(1, width * height);
  const best = Math.min(Math.max(1.75, dpr), q.maxScale, Math.sqrt(q.maxPixels / px));
  return Math.round(Math.max(0.5, best) * 100) / 100;
}

/** Ekran kartı adına ve ekrana göre başlangıç kademesi. */
export function startLevel(gpu: string, coarse: boolean): number {
  if (/swiftshader|llvmpipe|basic render/i.test(gpu)) return LOWEST;
  // Eski tümleşik kartlar ve telefonlar; Intel Arc ve Apple M ayrı kart gibi güçlü.
  if (/\barc\b|apple m\d/i.test(gpu)) return 0;
  // Dizüstlerindeki Intel UHD / HD: Burak'ın bilgisayarında 1. kademe 30 kareyi zor buluyor.
  if (/intel.*\bu?hd\b/i.test(gpu)) return 2;
  if (coarse || /intel|mali|adreno|powervr|videocore|vega \d|radeon\(?tm\)? graphics/i.test(gpu))
    return 1;
  return 0;
}

const KEY = "kagz.3d.level";

/** Bir kez takılan cihaz birkaç gün sonra yeniden üst kademeden denesin. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

/** Saklanan kademe yalnızca aynı ekran kartı için ve birkaç gün geçerli. */
export function savedLevel(gpu: string): number | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (!raw || typeof raw !== "object") return null;
    const { gpu: g, level, at } = raw as { gpu?: unknown; level?: unknown; at?: unknown };
    if (g !== gpu || typeof level !== "number") return null;
    if (typeof at !== "number" || Math.abs(Date.now() - at) > KEEP_MS) return null;
    return Math.max(0, Math.min(LOWEST, Math.round(level)));
  } catch {
    return null;
  }
}

export function saveLevel(gpu: string, level: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ gpu, level, at: Date.now() }));
  } catch {
    // Saklama kapalıysa sonraki tekrar yine baştan ölçer.
  }
}

/** Kare hızı ölçümü: yavaşsa `true` (bir kademe in). Arka plandaki sekmenin kareleri sayılmaz. */
export function createPace(limitMs: number, frames: number, settleFrames: number) {
  let last = 0,
    sum = 0,
    count = 0,
    settle = settleFrames;
  return {
    tick(now: number, hidden: boolean): boolean {
      const dt = now - last;
      last = now;
      if (dt <= 0 || dt > 1500 || hidden) return false;
      if (settle > 0) {
        settle--;
        return false;
      }
      sum += dt;
      count++;
      // Çok yavaş cihazda bütün pencereyi bekleme: süre dolunca da karar ver.
      if (count < frames && sum < frames * limitMs) return false;
      const slow = sum / count > limitMs;
      sum = count = 0;
      if (slow) settle = settleFrames;
      return slow;
    },
  };
}

export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  } catch {
    return "";
  }
}
