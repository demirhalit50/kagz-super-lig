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

// --- Şut geometrisi (xG ve gol zorluk puanı) ---

/** Saha ölçüleri (metre) ve kale genişliği. */
const LENGTH_M = 105;
const WIDTH_M = 68;
const GOAL_M = 7.32;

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
