import type { Side, Woodwork } from "@kagz/shared";

/**
 * Topun izi ve saha koordinatları (yalnızca görsel; skoru ve olayları ETKİLEMEZ). Oyuncu ve top
 * hareketi `movement.ts`'de bu izden hesaplanır.
 */

/** Saha ölçüleri (desimetre). `@kagz/shared` PITCH_LENGTH/PITCH_WIDTH ile aynı olmalı (test eder). */
export const PITCH_L = 1050;
export const PITCH_W = 680;

/** Oyunun durumu: duran toplarda oyuncular özel dizilişe geçer (`movement.ts`). */
export type BallPhase =
  | "open"
  | "kickoff"
  | "goal"
  | "corner"
  | "penalty"
  | "freeKick"
  | "goalKick"
  | "out"
  | "throwIn"
  | "longThrow";

/**
 * Topun izi: top `t` anında bu noktada, `side` takımının `holder` yuvasında (−1: kimsede değil,
 * ör. ağlarda). Yalnızca görsel; sonucu etkilemez.
 */
export interface Keyframe {
  t: number;
  /** Mutlak top konumu (desimetre). */
  x: number;
  y: number;
  side: Side;
  holder: number;
  /**
   * `speed` varsa top buraya bir vuruşla geldi (pas, orta, şut; m/s); yoksa taşındı. `kickAt`
   * vuruş anı; verilmezse varış anından (`t`) uçuş süresi kadar geriye.
   */
  speed?: number;
  kickAt?: number;
  /** Duran top: top bu noktaya konur (santra, korner, penaltı, serbest vuruş, kale vuruşu, taç). */
  place?: boolean;
  /**
   * Vuruşla gelen top önce bu noktaya (direk; `x`, `y` desimetre, `z` metre yükseklik) çarpar,
   * oradan yavaşlayıp `x`, `y`'ye gider (yalnızca görsel).
   */
  via?: { x: number; y: number; z: number };
  /**
   * Bloklanan şut (yalnızca görsel): top vuruş anındaki yerinden `shooter` takımının hücum ettiği
   * kaleye doğru `d` m gidip `z` m yükseklikte savunmacıya çarpar, oradan seker: `back` varsa geriye
   * (kaleden uzağa) `r` m, `spread` kadar yana (−1,5…1,5; yön vektörüne dik bileşen); yoksa `x`,
   * `y`'ye (korner: kale çizgisinin dışı). Topun ekrandaki yerine göre hesaplanır.
   */
  block?: { shooter: Side; d: number; z: number; back?: { r: number; spread: number } };
  /**
   * Kaçan pas (yalnızca görsel; bkz. `OUT_TOUCH`): top kayıttaki noktaya iner, alıcıya doğru kaymaz.
   * Alıcı yetişirse top ondan seker, yetişemezse önünden geçer; ikisinde de sıradaki kayıtla çizgiden
   * çıkar.
   */
  stray?: boolean;
  phase: BallPhase;
}

/**
 * Kavganın süresi ve karışanlar (yalnızca görsel; GAME_DESIGN › Derbiler › Kavga). `players`
 * 0–10 ev sahibi, 11–21 deplasman yuvası: başlatan, karşısındaki ve kart görenler. Oyuncular
 * `t0`–`t1` arasında topun o anki yerine (faulün yeri) koşup itişir.
 */
export interface BrawlSpot {
  t0: number;
  t1: number;
  players: readonly number[];
}

/**
 * İkili mücadele (yalnızca görsel): `idx` (0–10 ev sahibi, 11–21 deplasman yuvası) `t` anında topu
 * kapar, faul yapar ya da çalımla geçilir. Hareket onu o ana kadar topa koşturur; yoksa olay anında
 * metrelerce uzakta görünür.
 */
export interface DuelSpot {
  t: number;
  idx: number;
  /**
   * Mücadele anında topu taşıyan rakip (aynı numaralama). Top henüz onda değilse (ör. ona pas
   * gidecek) savunmacı topa değil ona koşar; yoksa top başka oyuncudayken yanlış yöne koşar.
   */
  carrier?: number;
}

/**
 * Yakın ve çift markaj görevleri (yalnızca görsel): `t`'den sonra `side` takımında kim (yuva) kimi
 * (rakip yuvası) tutuyor.
 */
export interface MarkDuty {
  t: number;
  side: Side;
  pairs: readonly (readonly [marker: number, target: number])[];
}

/**
 * Şut yerinde topu alacak rakibe çıkış (yalnızca görsel): `side` savunan takım, `x`, `y` topun
 * geleceği yer (desimetre), `gap` savunmacının o anda bırakacağı mesafe (m). Kimin çıkacağını hareket
 * seçer: o yere en yakın duran oyuncu.
 */
export interface CloseDown {
  t: number;
  side: Side;
  x: number;
  y: number;
  gap: number;
}

/**
 * Geçilen savunmacı (yalnızca görsel): çalımda `idx` (0–21), pasla kırılan preste `side`: o an topa
 * basan oyuncu. Dengesi bozulur, geride kalır, sonra kovalar.
 */
export interface BeatenSpot {
  t: number;
  side: Side;
  idx?: number;
}

/** Takıma göreli (0–1) koordinatı mutlak desimetreye çevirir. */
export function toAbs(side: Side, fx: number, fy: number): [number, number] {
  return side === "home"
    ? [Math.round(fx * PITCH_L), Math.round(fy * PITCH_W)]
    : [Math.round((1 - fx) * PITCH_L), Math.round((1 - fy) * PITCH_W)];
}

/**
 * Golde top ağlarda, kale çizgisinin bu kadar (m) içinde durur (yalnızca görsel; ağ 2 m derin).
 * Önceden çizginin 0,5 m önünde duruyordu: top kaleye girmemiş görünüyordu.
 */
export const GOAL_NET_DEPTH = 1.2;

/** Topun vuruş hızları (m/s; yalnızca görsel). */
export const BALL_SPEED = { pass: 16, longBall: 22, cross: 20, shot: 28, throwIn: 12 } as const;

/**
 * Taç noktası: takıma göreli boy `fx` (0–1), sol (koridor 0) ya da sağ (koridor 2) yan çizgide.
 * `out` ise top çizginin üstünde (çıktığı an), değilse atan oyuncunun ayağının dibinde.
 */
export function touchlinePoint(side: Side, fx: number, lane: 0 | 2, out = false): [number, number] {
  const fy = out ? 0 : 0.004;
  return toAbs(side, fx, lane === 0 ? fy : 1 - fy);
}

/**
 * Taca çıkan kaçan pas ve uzun top (yalnızca görsel): top boşluğa değil, çizginin dibindeki arkadaşa
 * gider; o kontrol edemez, top ondan sekip çıkar. Arkadaşın topa değdiği yer, pasın yolu üstünde,
 * topun çıkacağı yerin `runMin` ile `runMin + runSpan` (desimetre) gerisinde ve yoldan en çok
 * `drift` (desimetre) yandadır. Top oradan çizgiye `roll` m/s ile yuvarlanır. Pas bundan `minPass`
 * (desimetre) uzun değilse ya da top, `maxSpeed` m/s ile vurulsa bile, taç atılmadan `margin`
 * saniye önce çıkmış olamayacaksa top doğrudan çıkar.
 */
export const OUT_TOUCH = {
  runMin: 25,
  runSpan: 35,
  drift: 12,
  roll: 7,
  minPass: 40,
  margin: 1,
  maxSpeed: 26,
} as const;

/** Auta giden şutta topun kale çizgisini geçtiği mesafe (desimetre; yalnızca görsel). */
export const MISS_PAST_LINE = 12;

/**
 * Auta giden şutun durduğu yer: `side` şutu çeken takım; top kale çizgisinin 1,2 m dışında, kalenin
 * `fy` (takıma göreli) hizasında.
 */
export function missOutPoint(side: Side, fy: number): [number, number] {
  return toAbs(side, 1 + MISS_PAST_LINE / PITCH_L, fy);
}

/**
 * Bloklanan şutun korner için auta gittiği yer: `side` şutu çeken takım, korner `lane` yanında kale
 * çizgisinin 1,2 m dışında (ceza sahası ile köşe bayrağı arasında). `u` 0–1 (görsel rastgelelik).
 */
export function blockOutPoint(side: Side, lane: 0 | 2, u: number): [number, number] {
  return toAbs(side, 1 + MISS_PAST_LINE / PITCH_L, lane === 0 ? 0.08 + 0.2 * u : 0.92 - 0.2 * u);
}

/** Kale (metre): direkler kale ortasından 3,66 m yanda, üst direk 2,44 m yüksekte. */
export const GOAL_POST_HALF = 3.66;
export const GOAL_BAR_HEIGHT = 2.44;

/**
 * Direğe çarpan şutta topun çarptığı yer (GAME_DESIGN › Direk): `side` şutu çeken takım, `outFy`
 * topun auta çıkacağı yan (bkz. `missOutPoint`). Yan direkte top o yandaki direğe 0,2–2 m
 * yükseklikte, üst direkte kalenin o yarısında bir noktaya çarpar. `u` 0–1 (görsel rastgelelik).
 */
export function woodworkPoint(
  side: Side,
  kind: Woodwork,
  outFy: number,
  u: number,
): { x: number; y: number; z: number } {
  const sign = outFy >= 0.5 ? 1 : -1;
  const off = kind === "post" ? GOAL_POST_HALF : 0.4 + u * (GOAL_POST_HALF - 0.9);
  const [x, y] = toAbs(side, 1, 0.5 + (sign * off * 10) / PITCH_W);
  return { x, y, z: kind === "post" ? 0.2 + u * 1.8 : GOAL_BAR_HEIGHT };
}

/**
 * Aut atışında topun konduğu yer: `side` autu kullanan takım (kalecinin takımı); kale alanının
 * içinde (çizgiden 4,2 m; kaleci topu alırken bir adım önüne çeker), topun çıktığı yanda. `outFy` topun çıktığı yer, şutu çekenin bakışıyla.
 */
export function goalKickSpot(side: Side, outFy: number): [number, number] {
  return toAbs(side, 0.04, 1 - outFy);
}

/** Korner noktası: takımın hücum ettiği kalenin sol (koridor 0) ya da sağ köşesi. */
export function cornerPoint(side: Side, lane: 0 | 2): [number, number] {
  return toAbs(side, 0.995, lane === 0 ? 0.01 : 0.99);
}
