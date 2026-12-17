import { PITCH_LENGTH, PITCH_WIDTH } from "@kagz/shared";

/** 2D sahanın en-boy oranı (`Pitch` viewBox'ı: saha + 2 m kenar payı). */
export const PITCH_RATIO = (PITCH_LENGTH + 40) / (PITCH_WIDTH + 40);

/** Kontrol satırının (44 px) ve altındaki boşluğun sahadan aldığı yükseklik. */
const CONTROLS_HEIGHT = 52;
const GAP = 8;
/** Yan panelin okunur kaldığı en dar genişlik. */
const SIDE_MIN = 224;
/** Çekmece düzeninde sağda kalan dar sütun (skor, son olay, panel düğmeleri). */
const RAIL_MIN = 96;
/** Bu yükseklikten alçak sahne telefonun yatay sahnesidir; üstündeki masaüstü düzeninde kalır. */
const COMPACT_BELOW = 480;
/** Yan panel açıkken saha en az bu genişlikte kalıyorsa çekmeceye gerek yok. */
const DOCKED_PITCH_MIN = 460;

/**
 * Maç sahnesinin düzeni (kullanıcı kararı, 2026-12-17: saha telefonda ekranı doldursun).
 *
 * - `tall`: skor sahanın üstünde, paneller yanda ya da altta (masaüstü; ölçüm yokken de bu).
 * - `docked`: telefon yatay, ekran geniş: saha sahnenin bütün yüksekliğini alır, skor ve paneller
 *   sağdaki sütunda.
 * - `drawer`: telefon yatay, ekran dar (ör. iPhone'da Safari): paneller sahanın yanına sığmaz;
 *   sağda dar bir sütun (skor, son olay, panel düğmeleri) kalır, panel sahanın üstüne açılır.
 */
export type StageLayout =
  | { mode: "tall" }
  | { mode: "docked"; pitchWidth: number }
  | { mode: "drawer"; pitchWidth: number };

/**
 * @param width sahnenin iç genişliği (px)
 * @param height sahnenin iç yüksekliği (px)
 * @param phoneStage telefonun tam ekran sahnesi mi (`.landscape-stage` medya sorgusu)
 */
export function stageLayout(width: number, height: number, phoneStage: boolean): StageLayout {
  if (!phoneStage || height >= COMPACT_BELOW || width <= 0 || height <= 0) return { mode: "tall" };
  const byHeight = Math.floor((height - CONTROLS_HEIGHT) * PITCH_RATIO);
  const docked = Math.min(byHeight, width - SIDE_MIN - GAP);
  const drawer = Math.min(byHeight, width - RAIL_MIN - GAP);
  if (docked >= DOCKED_PITCH_MIN || drawer < docked * 1.15) {
    return { mode: "docked", pitchWidth: Math.max(0, docked) };
  }
  return { mode: "drawer", pitchWidth: Math.max(0, drawer) };
}

/** Oyuncu yuvarlağının ekranda hedeflenen yarıçapı (px): numara telefonda okunsun. */
const DOT_TARGET_PX = 10;
/** Yuvarlağın saha ölçeğindeki taban yarıçapı (dm) ve büyüyebileceği en büyük kat. */
export const DOT_RADIUS = 17;
const DOT_MAX_SCALE = 24 / DOT_RADIUS;

/**
 * Oyuncu yuvarlaklarının büyütme katsayısı: saha küçük çizildikçe (telefon) yuvarlak büyür ki
 * ekranda yaklaşık 20 px çapında kalsın; büyük sahada (masaüstü) 1'dir. Üst sınır yuvarlakların
 * birbirini örtmesini sınırlar.
 */
export function dotScale(pitchPixelWidth: number | null): number {
  if (!pitchPixelWidth || pitchPixelWidth <= 0) return 1;
  const pxPerUnit = pitchPixelWidth / (PITCH_LENGTH + 40);
  const wanted = DOT_TARGET_PX / pxPerUnit / DOT_RADIUS;
  return Math.min(DOT_MAX_SCALE, Math.max(1, wanted));
}
