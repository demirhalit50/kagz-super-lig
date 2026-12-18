import type { Side } from "@kagz/shared";

/**
 * Saha bölge modeli (Faz 1).
 *
 * Motor sahayı topa sahip takımın hücum yönüne göre 5 bant × 3 koridor olarak görür:
 *
 *   bant:     0 kendi ceza sahası · 1 savunma · 2 orta · 3 hücum · 4 rakip ceza sahası
 *   koridor:  0 sol · 1 orta · 2 sağ (hücum yönüne bakarken)
 *
 * Ceza sahası ayrı bir bant olduğu için şut kalitesi gerçekçi ayrışır: rakip ceza sahasının orta
 * koridoru "ceza sahası içi", kanat koridorları çizgiye yakın dar açılı alanlardır.
 *
 * Dışarıya (`MatchEvent.zone`) yine 3×3 bölge verilir (shared şeması değişmez):
 * bant 0–1 → savunma üçlüsü, 2 → orta üçlü, 3–4 → hücum üçlüsü.
 */
export type Band = 0 | 1 | 2 | 3 | 4;
export type Lane = 0 | 1 | 2;

export interface Zone {
  band: Band;
  lane: Lane;
}

/** Bantların takıma göreli x sınırları (0 = kendi kale çizgisi). Ceza sahası 16,5 m / 105 m ≈ 0,157. */
export const BAND_EDGES = [0, 0.157, 1 / 3, 2 / 3, 0.843, 1] as const;

export const BANDS: readonly Band[] = [0, 1, 2, 3, 4];
export const LANES: readonly Lane[] = [0, 1, 2];
/** 5 × 3 iç bölge sayısı. */
export const ZONE_COUNT = 15;

export const isWide = (lane: Lane): boolean => lane !== 1;

/** Rakip ceza sahasının içi (son bandın orta koridoru). */
export const inBox = (z: Zone): boolean => z.band === 4 && z.lane === 1;

/** İç bölge indeksi (0–14): önbellek tabloları için. */
export const zoneKey = (z: Zone): number => z.band * 3 + z.lane;

/** Bant → 3×3 çıktıdaki üçlü (0 savunma, 1 orta, 2 hücum). */
export function bandThird(band: Band): 0 | 1 | 2 {
  return band <= 1 ? 0 : band === 2 ? 1 : 2;
}

/** Bölgeyi rakibin bakışına çevirir (top el değiştirince aynı fiziksel yer). */
export function mirrorZone(z: Zone): Zone {
  return { band: (4 - z.band) as Band, lane: (2 - z.lane) as Lane };
}

/**
 * Çıktı bölgesi: ev sahibinin hücum yönüne göre 0–8 (0 = ev sahibi sol-geri).
 * Aynı fiziksel yer iki takımın bakışından da aynı sayıyı verir.
 */
export function outputZone(side: Side, z: Zone): number {
  const third = bandThird(z.band);
  return side === "home" ? z.lane * 3 + third : (2 - z.lane) * 3 + (2 - third);
}

/** Bölge merkezi, takıma göreli: [x 0–1 boy, y 0–1 en]. */
export function zoneCenter(z: Zone): [number, number] {
  const lo = BAND_EDGES[z.band];
  const hi = BAND_EDGES[z.band + 1]!;
  return [(lo + hi) / 2, (z.lane + 0.5) / 3];
}

/**
 * Bölge içinde bir nokta, takıma göreli. `u`, `v` 0–1 arası (görsel RNG'den gelir); kenarlardan
 * %15 içeride kalınır ki top çizgi üstünde görünmesin.
 */
export function zonePoint(z: Zone, u: number, v: number): [number, number] {
  const lo = BAND_EDGES[z.band];
  const hi = BAND_EDGES[z.band + 1]!;
  return [lo + (hi - lo) * (0.15 + 0.7 * u), (z.lane + 0.15 + 0.7 * v) / 3];
}

/**
 * Bölgenin içinde, verilen noktaya (takıma göreli) en yakın yer. Kenarlardan `zonePoint` gibi %15
 * içeride kalınır. Top, onu alan oyuncunun durduğu yere en yakın noktaya konur (görsel); topu
 * kazanacak savunmacı da bu noktaya yakınlığıyla seçilir (`zoneDistanceSq`). Yalnızca karşılaştırma
 * ve dört işlem kullanılır.
 */
export function zoneNearest(z: Zone, x: number, y: number): [number, number] {
  const lo = BAND_EDGES[z.band];
  const hi = BAND_EDGES[z.band + 1]!;
  const x0 = lo + (hi - lo) * 0.15;
  const x1 = lo + (hi - lo) * 0.85;
  const y0 = (z.lane + 0.15) / 3;
  const y1 = (z.lane + 0.85) / 3;
  return [x < x0 ? x0 : x > x1 ? x1 : x, y < y0 ? y0 : y > y1 ? y1 : y];
}

/** Saha ölçüleri (metre) ve kale genişliği. */
const LENGTH_M = 105;
const WIDTH_M = 68;
const GOAL_M = 7.32;

/**
 * Noktanın (takıma göreli) bölgeye uzaklığının karesi (m²): topun bölgede konabileceği en yakın
 * yere (`zoneNearest`) göre; nokta oradaysa 0. Karekök alınmaz (yalnızca dört işlem).
 */
export function zoneDistanceSq(z: Zone, x: number, y: number): number {
  const [nx, ny] = zoneNearest(z, x, y);
  const dx = (x - nx) * LENGTH_M;
  const dy = (y - ny) * WIDTH_M;
  return dx * dx + dy * dy;
}

// --- Şut geometrisi (xG ve gol zorluk puanı) ---

export interface ShotGeometry {
  /** Kale çizgisine uzaklık ve kale ortasından yana sapma (metre). */
  dx: number;
  dy: number;
  /** Uzaklığın karesi (metre²). */
  distanceSq: number;
  /**
   * Kaleyi görme açısının yaklaşığı: 7,32 · dx / (dx² + dy²). Küçük açılarda açının tanjantına
   * yakındır; trigonometri kullanılmaz (her platformda birebir aynı).
   */
  view: number;
}

/** Takıma göreli şut noktasından (x 0–1 boy, y 0–1 en; rakip kale x = 1'de) geometri. */
export function shotGeometry(x: number, y: number): ShotGeometry {
  const dx = Math.max(0.5, (1 - x) * LENGTH_M);
  const dy = Math.abs(y - 0.5) * WIDTH_M;
  const distanceSq = dx * dx + dy * dy;
  return { dx, dy, distanceSq, view: (GOAL_M * dx) / distanceSq };
}

/** Penaltı noktası (takıma göreli). */
export const PENALTY_SPOT: [number, number] = [1 - 11 / LENGTH_M, 0.5];

/**
 * Bölgelerin ortalama görüş açısı: `zonePoint`'in kullandığı tekdüze dağılım üzerinde sabit bir
 * ızgarayla (rastgelelik yok). xG geometri çarpanı bölge ortalamasında 1 olsun diye.
 */
const ZONE_MEAN_VIEW: readonly number[] = (() => {
  const out: number[] = [];
  const steps = 24;
  for (const band of BANDS) {
    for (const lane of LANES) {
      let sum = 0;
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < steps; j++) {
          const [x, y] = zonePoint({ band, lane }, (i + 0.5) / steps, (j + 0.5) / steps);
          sum += shotGeometry(x, y).view;
        }
      }
      out[zoneKey({ band, lane })] = sum / (steps * steps);
    }
  }
  return out;
})();

/**
 * Şut noktasının xG çarpanı: aynı bölgede kaleyi daha iyi gören nokta daha yüksek. Bölge
 * ortalamasında ~1 (gol dengesi değişmez); 0,4–2 arasında.
 */
export function geometryFactor(zone: Zone, x: number, y: number): number {
  const ratio = shotGeometry(x, y).view / ZONE_MEAN_VIEW[zoneKey(zone)]!;
  const f = 0.5 + 0.5 * ratio;
  return f < 0.4 ? 0.4 : f > 2 ? 2 : f;
}

// --- Ceza sahasında topun yeri ---

/**
 * Ceza sahasında topun ayağa geldiği alan (metre): kale çizgisine 2,5–15,5 m, kale ortasından en çok
 * 10,8 m yana (orta koridorun içi). Alan `SPOT.steps`² hücreye bölünür ve hücreler kaleyi görme
 * açısına göre sıralanır. `window`: sırası bu kadar hücre yakın olanlar (alanın ~%5'i, kaleyi aynı
 * açıyla gören yay) eş sayılır; aralarından oyuncuya en yakını seçilir.
 */
const SPOT = { near: 2.5, far: 15.5, half: 10.8, steps: 24, window: 14 } as const;
const SPOT_CELL_X = (SPOT.far - SPOT.near) / SPOT.steps / LENGTH_M;
const SPOT_CELL_Y = (2 * SPOT.half) / SPOT.steps / WIDTH_M;

/** Hücre merkezleri (takıma göreli), kaleyi en kötü görenden en iyi görene. */
const BOX_SPOTS: readonly (readonly [number, number])[] = (() => {
  const cells: { x: number; y: number; view: number; i: number }[] = [];
  for (let i = 0; i < SPOT.steps; i++) {
    for (let j = 0; j < SPOT.steps; j++) {
      const x = 1 - SPOT.far / LENGTH_M + (i + 0.5) * SPOT_CELL_X;
      const y = 0.5 - SPOT.half / WIDTH_M + (j + 0.5) * SPOT_CELL_Y;
      cells.push({ x, y, view: shotGeometry(x, y).view, i: cells.length });
    }
  }
  // Eşit açıda (sol ve sağ simetrik hücreler) sıra hücre numarasına göre: her platformda aynı.
  cells.sort((a, b) => a.view - b.view || a.i - b.i);
  return cells.map((c) => [c.x, c.y] as const);
})();

/**
 * Ceza sahasında topun yeri (takıma göreli): `rank` 0–1, kaleyi görme açısının alandaki sırası
 * (0 en kötü: ceza sahasının yanları ve uzak köşeleri; 1 en iyi: kale ağzı, ortası). Sıra tekdüze
 * çekilirse noktalar alana tekdüze dağılır. `jx`, `jy` 0–1: hücrenin içindeki yer (görsel).
 * `near` (takıma göreli nokta; oyuncunun durduğu yer) verilirse kaleyi aynı açıyla gören yerlerden
 * (`SPOT.window`) ona en yakını seçilir: top oyuncunun bulunduğu tarafa, yakınına gelir. Rastgele
 * sayı tüketmez.
 *
 * Yer kararı belirler (`actions.ts` › `step`): ortada, kaleyi gören oyuncu vurur; yanda kalan pas
 * verir ya da çalım atar.
 */
export function boxSpot(
  rank: number,
  jx = 0.5,
  jy = 0.5,
  near?: readonly [number, number],
): [number, number] {
  const n = BOX_SPOTS.length;
  const at = rank <= 0 ? 0 : rank >= 1 ? n - 1 : Math.floor(rank * n);
  let cell = BOX_SPOTS[at]!;
  if (near) {
    let best = Infinity;
    const hi = Math.min(n - 1, at + SPOT.window);
    for (let i = Math.max(0, at - SPOT.window); i <= hi; i++) {
      const c = BOX_SPOTS[i]!;
      const dx = (c[0] - near[0]) * LENGTH_M;
      const dy = (c[1] - near[1]) * WIDTH_M;
      const d = dx * dx + dy * dy;
      // Eşitlikte küçük sıra numarası kalır: her platformda aynı.
      if (d < best) {
        best = d;
        cell = c;
      }
    }
  }
  return [cell[0] + (jx - 0.5) * SPOT_CELL_X, cell[1] + (jy - 0.5) * SPOT_CELL_Y];
}

/** `zonePoint` ızgarasında ceza sahasının xG geometri çarpanları, küçükten büyüğe. */
const BOX_GEOMETRY: readonly number[] = (() => {
  const box: Zone = { band: 4, lane: 1 };
  const steps = 24;
  const out: number[] = [];
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const [x, y] = zonePoint(box, (i + 0.5) / steps, (j + 0.5) / steps);
      out.push(geometryFactor(box, x, y));
    }
  }
  return out.sort((a, b) => a - b);
})();

/**
 * Ceza sahasından, topun geldiği yerden çekilen şutun xG geometri çarpanı. `rank` 0–1: şut çekilen
 * yerlerin (kaleyi iyi gören yerlerin) kendi içindeki sırası; 1 en iyi. Dağılımı, bölgede rastgele
 * bir noktadan çekilen şutun çarpanıyla aynıdır (ortalama ~1): gol dengesi değişmez, daha iyi yer
 * daha yüksek xG verir.
 */
export function boxGeometry(rank: number): number {
  const n = BOX_GEOMETRY.length;
  return BOX_GEOMETRY[rank <= 0 ? 0 : rank >= 1 ? n - 1 : Math.floor(rank * n)]!;
}
