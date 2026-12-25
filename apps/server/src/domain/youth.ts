import { YOUTH_MAX_AGE, type AgeOutDecision, type YouthLineup } from "@kagz/shared";

/**
 * PAF takım kuralları (GAME_DESIGN › PAF takım ve altyapı; Halit kararları 2026-12-01, Hamıbıra
 * kararları 2026-12-02). Saf fonksiyonlar.
 */

const DAY_MS = 86_400_000;

/**
 * Lig saat dilimine göre hafta numarası (haftalar pazartesi 00:00'da döner). "Haftada bir taşıma"
 * kuralı bununla denetlenir: aynı numara aynı haftadır.
 */
export function weekIndex(at: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const days = Date.UTC(part("year"), part("month") - 1, part("day")) / DAY_MS;
  // 1970-01-05 pazartesiydi (gün 4).
  return Math.floor((days - 4) / 7);
}

/**
 * Oyuncuyu kayıtlı PAF maç kadrosundan çıkarır: ilk 11'deyse yerine ilk yedek geçer; yedek yoksa
 * kadro otomatiğe döner (null).
 */
export function dropFromLineup(lineup: YouthLineup | null, playerId: string): YouthLineup | null {
  if (!lineup) return null;
  const bench = lineup.bench.filter((id) => id !== playerId);
  if (!lineup.starters.includes(playerId)) return { starters: lineup.starters, bench };
  const [sub, ...rest] = bench;
  if (!sub) return null;
  return { starters: lineup.starters.map((id) => (id === playerId ? sub : id)), bench: rest };
}

/** Kadroda artık olmayan oyuncuları (satılan, bırakılan, taşınan) kayıtlı kadrodan düşer. */
export function repairLineup(
  lineup: YouthLineup | null,
  squad: ReadonlySet<string>,
): YouthLineup | null {
  let out = lineup;
  for (const id of [...(lineup?.starters ?? []), ...(lineup?.bench ?? [])]) {
    if (!squad.has(id)) out = dropFromLineup(out, id);
  }
  return out;
}

export interface IntakeQuality {
  averagePotential: number;
  wonderkidChance: number;
}

/**
 * Yeni gençlerin kalitesi: genç yetenek avcısının yeteneği (1–20) en zayıf ile en iyi arasında
 * doğrusal taşınır. Avcısı olmayan kulüp en zayıf seviyededir.
 */
export function intakeQuality(
  scoutAbility: number | null,
  rules: { worst: IntakeQuality; best: IntakeQuality },
): IntakeQuality {
  const t = scoutAbility === null ? 0 : (Math.min(20, Math.max(1, scoutAbility)) - 1) / 19;
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    averagePotential: mix(rules.worst.averagePotential, rules.best.averagePotential),
    wonderkidChance: mix(rules.worst.wonderkidChance, rules.best.wonderkidChance),
  };
}

/**
 * "Hazır genç" ihtimali (GAME_DESIGN › PAF takım ve altyapı › Hazır genç): avcının yeteneğine göre
 * en zayıf ile en iyi arasında doğrusal; avcısı olmayan kulüp en zayıf seviyededir.
 */
export function readyChance(
  scoutAbility: number | null,
  rules: { worst: number; best: number },
): number {
  const t = scoutAbility === null ? 0 : (Math.min(20, Math.max(1, scoutAbility)) - 1) / 19;
  return rules.worst + (rules.best - rules.worst) * t;
}

export interface IntakePlan {
  /** Avcının getirdiği genç sayısı. */
  scouted: number;
  /** Avcının gençlerine yer açmak için ayrılan dolgu genç sayısı (en zayıflar). */
  dropped: number;
  /** Kadroyu tamamlamak için gelen dolgu genç sayısı. */
  filled: number;
}

/**
 * Sezonluk genç alımının planı (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç). Önce avcının
 * gençleri gelir (`scoutCount`, altyapı seviyesine göre): dolgu gençler onlara yer kaplamaz, kadro
 * dolarsa en zayıf dolgular ayrılır. Sonra kadro hâlâ `fillSize`'ın altındaysa dolgu gençlerle
 * tamamlanır. `real`: PAF'taki dolgu olmayan oyuncular, `fillers`: PAF'taki dolgu gençler.
 */
export function intakePlan(squad: {
  real: number;
  fillers: number;
  scoutCount: number;
  fillSize: number;
  max: number;
}): IntakePlan {
  const scouted = Math.max(0, Math.min(squad.scoutCount, squad.max - squad.real));
  const dropped = Math.max(
    0,
    Math.min(squad.fillers, squad.real + squad.fillers + scouted - squad.max),
  );
  const staying = squad.real + squad.fillers - dropped + scouted;
  return { scouted, dropped, filled: Math.max(0, Math.min(squad.max, squad.fillSize) - staying) };
}

/**
 * Avcının haftada önereceği genç sayısı (GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş):
 * yeteneğinin ulaştığı en yüksek basamak. Avcısı olmayan kulübe öneri gelmez.
 */
export function weeklyProspectCount(
  scoutAbility: number | null,
  steps: readonly { minAbility: number; count: number }[],
): number {
  if (scoutAbility === null) return 0;
  let best: { minAbility: number; count: number } | null = null;
  for (const step of steps) {
    if (scoutAbility >= step.minAbility && (!best || step.minAbility > best.minAbility)) {
      best = step;
    }
  }
  return best?.count ?? 0;
}

/**
 * Dolgu genç kilidi (GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): kadroyu tamamlamak için
 * bedavaya gelen genç, PAF yaşını (21) geçene kadar lige satılamaz ve bırakılınca havuza girmez.
 * Yoksa PAF'ı her sezon boşaltıp satan kulüp bedava para kazanırdı.
 */
export const isLockedFiller = (player: { youthFiller: boolean; age: number }): boolean =>
  player.youthFiller && player.age <= YOUTH_MAX_AGE;

/** Avcının haftalık önerisinden alınan genç için aynı kilit (her hafta bedava genç gelir). */
export const isLockedWeekly = (player: { youthWeekly: boolean; age: number }): boolean =>
  player.youthWeekly && player.age <= YOUTH_MAX_AGE;

/**
 * 21 yaş kuralında uygulanacak karar: menajerin seçimi; seçmediyse A takımda yer varsa oraya,
 * yoksa havuza (Halit kararı). "A takıma al" seçilmiş ama yer yoksa da havuza konur.
 */
export function ageOutDecision(chosen: AgeOutDecision | null, hasRoom: boolean): AgeOutDecision {
  const decision = chosen ?? (hasRoom ? "promote" : "pool");
  return decision === "promote" && !hasRoom ? "pool" : decision;
}
