import type { Attributes } from "./attributes";
import { PITCH_LENGTH, PITCH_WIDTH, type MatchEvent, type ShotKind, type Side } from "./match";

/**
 * Şut hızı ve mesafesi (Burak isteği, 2026-12-24; GAME_DESIGN › Maç izleme kuralları › Şut hızı).
 * **Gösterim değeridir:** motorun kararlarına ve sonuca girmez. Sunucu, web ve mock aynısını kullanır.
 *
 * Neden doğrudan ölçülmüyor: motor her şutun sonucunu vuruştan tam 1 sn sonra yazar. Kayıttaki ham
 * hız (mesafe / süre) bu yüzden mesafenin kendisidir: 42 m'den şut 42 m/sn (150 km/sa), 5 m'den
 * dokunuş 5 m/sn çıkar. İkisi de gerçek değil.
 *
 * Yöntem: ham hız (m/sn = metre), doyan bir eğriyle gerçek futbol aralığına taşınır:
 * `km/sa = taban + aralık × (1 − e^(−ham / 16)) × güç payı`. Eğri tekdüzedir: aynı vuruş tipi ve
 * aynı güçte daha uzaktan çekilen şut hiçbir zaman daha yavaş görünmez (35 m'den sonra artmaz).
 * Güç payı şutçunun **herkese açık** Şut ve Güç özelliğinden gelir (maça girdiği değer).
 * Kabaca: yerden dokunuş 50–60, plase 75–90, sert şut 100–120, tavan 130.
 */

export const SHOT_KMH_MAX = 130;
/** Bu hız ve üstündeki isabetli şutun kurtarışında da hız gösterilir. */
export const HARD_SHOT_KMH = 100;

const CURVE_METERS = 16;
const RAW_CAP = 35;
/** Penaltının mesafesi kuraldır; kayıttaki top yeri vuruş hazırlığında birkaç metre oynayabilir. */
const PENALTY_METERS = 11;
/**
 * Havadan gelen topta kayıt bazen topu hâlâ ortayı açanın yanında gösterir (motor notu, ROADMAP).
 * Bundan uzak kafa, vole ve rövaşata ölçülmemiş sayılır.
 */
const AERIAL_MAX_METERS: Partial<Record<ShotKind, number>> = {
  header: 18,
  volley: 25,
  bicycle: 18,
};

/** Vuruş tipinin tabanı ve aralığı (km/sa). Kafanın hızı yok: yalnızca mesafesi gösterilir. */
const KIND_SPEED: Record<Exclude<ShotKind, "header">, { base: number; span: number }> = {
  foot: { base: 45, span: 85 },
  volley: { base: 45, span: 85 },
  bicycle: { base: 45, span: 65 },
  freeKick: { base: 45, span: 78 },
  penalty: { base: 65, span: 65 },
};

/** Özellik 1–20; değeri bilinmeyen şutçu ortalama sayılır. */
const ATTRIBUTE_MAX = 20;
const DEFAULT_POWER = 13;

/** Oyuncunun vuruş gücü (1–20): yalnızca herkese açık Şut ve Güç özelliklerinden. */
export const shotPower = (a: Pick<Attributes, "technical" | "physical">): number =>
  Math.round((0.7 * a.technical.shooting + 0.3 * a.physical.strength) * 10) / 10;

/** Oyuncu id → vuruş gücü (`MatchDetail.shotPowers`). */
export type ShotPowers = Readonly<Record<string, number>>;

export const shotPowers = (
  players: readonly { id: string; attributes: Pick<Attributes, "technical" | "physical"> }[],
): Record<string, number> =>
  Object.fromEntries(players.map((p) => [p.id, shotPower(p.attributes)]));

/** Topun çıkış noktasından kale çizgisinin ortasına uzaklık (m). */
export function shotDistance(ball: readonly [number, number], side: Side): number {
  const goalX = side === "home" ? PITCH_LENGTH : 0;
  return Math.hypot(goalX - ball[0], PITCH_WIDTH / 2 - ball[1]) / 10;
}

/** Gösterilen şut hızı (km/sa, tam sayı); kafada null. */
export function shotSpeed(shot: {
  meters: number;
  kind: ShotKind;
  power?: number | undefined;
}): number | null {
  if (shot.kind === "header") return null;
  const { base, span } = KIND_SPEED[shot.kind];
  const raw = Math.min(Math.max(shot.meters, 0), RAW_CAP);
  const power = Math.min(Math.max(shot.power ?? DEFAULT_POWER, 0), ATTRIBUTE_MAX) / ATTRIBUTE_MAX;
  const kmh = base + span * (1 - Math.exp(-raw / CURVE_METERS)) * (0.55 + 0.45 * power);
  return Math.min(SHOT_KMH_MAX, Math.round(kmh));
}

export type ShotSpeedEvent = Pick<MatchEvent, "seq" | "t" | "type" | "side" | "playerId"> & {
  shotKind?: ShotKind | undefined;
  /** Olay anındaki top (`snapshot.ball`); kayıt eksikse yok. */
  ball?: readonly [number, number] | null | undefined;
};

export const toShotSpeedEvent = (e: MatchEvent): ShotSpeedEvent => ({
  seq: e.seq,
  t: e.t,
  type: e.type,
  side: e.side,
  playerId: e.playerId,
  shotKind: e.shotKind,
  ball: e.snapshot.ball,
});

export interface ShotReading {
  /** Şutun ve sonucunun (gol ya da kurtarış) olay sırası. */
  shotSeq: number;
  outcomeSeq: number;
  /** Sonucun maç saati (sn). */
  t: number;
  outcome: "goal" | "save";
  side: Side;
  playerId: string;
  kind: ShotKind;
  /** Kafada null. */
  kmh: number | null;
  meters: number;
}

/**
 * İsabetli şutların (gol ve kurtarış) hızı ve mesafesi, olay sırasıyla. Kendi kalesine gol, vuruş
 * tipi ya da top yeri kayıtta olmayan şut (eski maç) listeye girmez.
 */
export function shotReadings(
  events: readonly ShotSpeedEvent[],
  powers: ShotPowers = {},
): ShotReading[] {
  const out: ShotReading[] = [];
  let shot: ShotSpeedEvent | null = null;
  for (const e of events) {
    if (e.type === "shot") {
      shot = e;
      continue;
    }
    if (e.type === "keeperError") continue;
    const s = shot;
    shot = null;
    if (!s || (e.type !== "goal" && e.type !== "save")) continue;
    if (!s.side || !s.playerId || !s.shotKind || !s.ball) continue;
    // Golde olayın takımı atan, kurtarışta kaleciye ait takımdır.
    if ((e.type === "goal") !== (e.side === s.side)) continue;
    const measured = s.shotKind === "penalty" ? PENALTY_METERS : shotDistance(s.ball, s.side);
    if (measured > (AERIAL_MAX_METERS[s.shotKind] ?? Infinity)) continue;
    out.push({
      shotSeq: s.seq,
      outcomeSeq: e.seq,
      t: e.t,
      outcome: e.type,
      side: s.side,
      playerId: s.playerId,
      kind: s.shotKind,
      kmh: shotSpeed({ meters: measured, kind: s.shotKind, power: powers[s.playerId] }),
      meters: Math.max(1, Math.round(measured)),
    });
  }
  return out;
}

/** "104 km/sa · 22 m"; kafada "Kafa · 9 m". */
export const formatShot = (s: Pick<ShotReading, "kmh" | "meters">): string =>
  s.kmh === null ? `Kafa · ${s.meters} m` : `${s.kmh} km/sa · ${s.meters} m`;

/**
 * En sert şut: hız, eşitlikte uzun mesafe, sonra maç saati küçük olan; o da eşitse listede önce
 * gelen (çağıran maçları başlama saatiyle sıralar). Kimliğe bakılmaz.
 */
export function pickHardest<T extends { kmh: number | null; meters: number; t: number }>(
  list: readonly T[],
): (T & { kmh: number }) | null {
  let best: (T & { kmh: number }) | null = null;
  for (const s of list) {
    if (s.kmh === null) continue;
    const c = s as T & { kmh: number };
    const diff = best ? c.kmh - best.kmh || c.meters - best.meters || best.t - c.t : 1;
    if (diff > 0) best = c;
  }
  return best;
}
