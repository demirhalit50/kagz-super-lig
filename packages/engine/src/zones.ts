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

/**
 * Ceza sahasında, topun ayağa geldiği yerden çekilen şutun xG çarpanı: penaltı noktasında 1, kaleye
 * yaklaştıkça ve ortalandıkça artar, uzakta ve yanda düşer (görüş açısından hızlı: 8 m'den ~1,6,
 * 16 m'den ~0,6). Yer rastgele değil topun gerçek yeridir (`boxSpot`).
 */
export function spotGeometry(x: number, y: number): number {
  const ratio = shotGeometry(x, y).view / SPOT_VIEW;
  return ratio * (0.5 + 0.5 * ratio);
}
const SPOT_VIEW = shotGeometry(PENALTY_SPOT[0], PENALTY_SPOT[1]).view;

// --- Ceza sahasında topun yeri ---

/**
 * Topun ceza sahasında geleceği alanlar (metre): kale çizgisine `near`–`far`, kale ortasından en
 * çok `half` yana (motor 0.57.0; önce hepsi 2,5–15,5 m'ydi ve şut kaleyi en iyi gören yerden, yani
 * kalecinin dibinden çekiliyordu).
 * - `open`: ayağa gelen pas. Oyuncu açı bulduğu yerden vurur, altıpasa sürmez.
 * - `through`: karşı karşıya (net pozisyon) ve yerden kesilen orta: kaleye biraz daha yakın.
 * - `air`: ortadan gelen kafa ve vole; altıpasın içi yalnızca burada.
 */
const SPOT_AREAS = {
  open: { near: 8.5, far: 16.2, half: 10.8 },
  through: { near: 6.5, far: 13, half: 7.5 },
  air: { near: 4.5, far: 12, half: 7 },
} as const;
export type SpotArea = keyof typeof SPOT_AREAS;

/**
 * Alan `steps`² hücreye bölünür ve hücreler kaleyi görme açısına göre sıralanır. `window`: sırası bu
 * kadar hücre yakın olanlar (alanın ~%5'i, kaleyi aynı açıyla gören yay) eş sayılır; aralarından
 * oyuncuya en yakını seçilir.
 */
const SPOT = { steps: 24, window: 14 } as const;

interface SpotField {
  /** Hücre merkezleri (takıma göreli), kaleyi en kötü görenden en iyi görene. */
  cells: readonly (readonly [number, number])[];
  /** Hücrenin boyu ve eni (takıma göreli). */
  cellX: number;
  cellY: number;
  /** Alanın ortalama görüş açısı. */
  meanView: number;
}

function spotField({ near, far, half }: { near: number; far: number; half: number }): SpotField {
  const cellX = (far - near) / SPOT.steps / LENGTH_M;
  const cellY = (2 * half) / SPOT.steps / WIDTH_M;
  const cells: { x: number; y: number; view: number; i: number }[] = [];
  let sum = 0;
  for (let i = 0; i < SPOT.steps; i++) {
    for (let j = 0; j < SPOT.steps; j++) {
      const x = 1 - far / LENGTH_M + (i + 0.5) * cellX;
      const y = 0.5 - half / WIDTH_M + (j + 0.5) * cellY;
      const { view } = shotGeometry(x, y);
      sum += view;
      cells.push({ x, y, view, i: cells.length });
    }
  }
  // Eşit açıda (sol ve sağ simetrik hücreler) sıra hücre numarasına göre: her platformda aynı.
  cells.sort((a, b) => a.view - b.view || a.i - b.i);
  return {
    cells: cells.map((c) => [c.x, c.y] as const),
    cellX,
    cellY,
    meanView: sum / cells.length,
  };
}

const SPOT_FIELDS: Record<SpotArea, SpotField> = {
  open: spotField(SPOT_AREAS.open),
  through: spotField(SPOT_AREAS.through),
  air: spotField(SPOT_AREAS.air),
};

/**
 * Ceza sahasında topun yeri (takıma göreli): `rank` 0–1, kaleyi görme açısının alandaki sırası
 * (0 en kötü: ceza sahasının yanları ve uzak köşeleri; 1 en iyi: kaleye en yakın, ortası). Sıra
 * tekdüze çekilirse noktalar alana tekdüze dağılır. `jx`, `jy` 0–1: hücrenin içindeki yer (görsel).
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
  area: SpotArea = "open",
): [number, number] {
  const { cells, cellX, cellY } = SPOT_FIELDS[area];
  const n = cells.length;
  const at = rank <= 0 ? 0 : rank >= 1 ? n - 1 : Math.floor(rank * n);
  let cell = cells[at]!;
  if (near) {
    let best = Infinity;
    const hi = Math.min(n - 1, at + SPOT.window);
    for (let i = Math.max(0, at - SPOT.window); i <= hi; i++) {
      const c = cells[i]!;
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
  return [cell[0] + (jx - 0.5) * cellX, cell[1] + (jy - 0.5) * cellY];
}

/**
 * Havadan gelen topa vuruşun xG çarpanı: kafanın vurulduğu yerin görüş açısı, `air` alanının
 * ortalamasına göre (ortalaması 1: ortanın toplam değeri değişmez).
 */
export function airGeometry(x: number, y: number): number {
  return 0.5 + (0.5 * shotGeometry(x, y).view) / SPOT_FIELDS.air.meanView;
}

// --- Ceza sahası dışından şutun yeri ---

/**
 * Ceza sahası dışından (bant 3) şutun yeri (metre): kale çizgisine `near` + `span` × f(u),
 * f(u) = `flat`·u + (1 − `flat`)·u²: yakın yerler daha sık (oyuncu ceza yayına yaklaşınca vurur),
 * 30 m ve ötesi seyrek. Orta koridorda yana en çok `half` m; kanatta oyuncu içe kat edip vurur:
 * ortadan `wide` m yana (önce bölgenin her yerinden, 45 m'ye kadar).
 */
const RANGE = { near: 17.5, span: 15, flat: 0.35, half: 10, wide: [12, 20] } as const;

/**
 * Ceza sahası dışından ya da dar açıdan (son bandın kanadı) şutun çekildiği yer (takıma göreli);
 * `u`, `v` 0–1. `near` verilirse orta koridorda oyuncunun bulunduğu yarı seçilir: iki yarı kaleyi
 * aynı açıyla görür, sonuç değişmez.
 */
export function rangeSpot(
  z: Zone,
  u: number,
  v: number,
  near?: readonly [number, number],
): [number, number] {
  if (z.band !== 3) return zonePoint(z, u, v);
  const x = 1 - (RANGE.near + RANGE.span * (RANGE.flat * u + (1 - RANGE.flat) * u * u)) / LENGTH_M;
  if (isWide(z.lane)) {
    const side = (RANGE.wide[0] + (RANGE.wide[1] - RANGE.wide[0]) * v) / WIDTH_M;
    return [x, z.lane === 0 ? 0.5 - side : 0.5 + side];
  }
  const side = ((v - 0.5) * 2 * RANGE.half) / WIDTH_M;
  const flip = near !== undefined && (near[1] - 0.5) * side < 0;
  return [x, 0.5 + (flip ? -side : side)];
}

/**
 * Oyuncunun bir noktadan ötekine koşusunun yolu (metre), yaklaşık: büyük kenar + küçüğün 0,4 katı
 * (karekök yok; en çok ~%8 fark).
 */
export function runMetres(from: readonly [number, number], to: readonly [number, number]): number {
  const dx = Math.abs(from[0] - to[0]) * LENGTH_M;
  const dy = Math.abs(from[1] - to[1]) * WIDTH_M;
  return dx > dy ? dx + 0.4 * dy : dy + 0.4 * dx;
}
