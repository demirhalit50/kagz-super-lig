import type { Db } from "../db/client";
import { getSetting } from "../settings/service";

/** Maçlar arası toparlanma sayıları (`settings` › `condition.*`). */
export interface RecoveryRules {
  /** Ortalama oyuncunun gün başına toparlandığı kondisyon puanı. */
  perDay: number;
  /** Toparlanmanın yavaşlamaya başladığı yaş. */
  ageFrom: number;
  /** Bu yaştan sonraki her yıl için kayıp (oran). */
  agePenalty: number;
  /** Kondisyon özelliğinin etkisi: 1 → −oran, 20 → +oran. */
  staminaSpread: number;
}

export async function recoveryRules(db: Db): Promise<RecoveryRules> {
  return {
    perDay: await getSetting(db, "condition.recoveryPerDay"),
    ageFrom: await getSetting(db, "condition.recoveryAgeFrom"),
    agePenalty: await getSetting(db, "condition.recoveryAgePenalty"),
    staminaSpread: await getSetting(db, "condition.recoveryStaminaSpread"),
  };
}

export interface ConditionState {
  /** Son maçını bıraktığı andaki kondisyon (0–100). */
  condition: number;
  /** O an; hiç oynamadıysa null (tam kondisyon). */
  conditionAt: Date | null;
  age: number;
  /** Kondisyon özelliği (1–20). */
  stamina: number;
}

const DAY_MS = 86_400_000;
/** Yaş cezası toparlanmayı en fazla yarıya indirir. */
const MIN_AGE_FACTOR = 0.5;

/**
 * Maça giriş kondisyonu (GAME_DESIGN › Oyuncu durumu): son maçtaki yorgunluk, geçen süreye göre
 * toparlanır. Toparlanma hızı yaşa, kondisyon özelliğine ve kulübün antrenörünün kondisyoner
 * özelliğine (`coachFactor`; antrenörsüz 1) bağlıdır. Tam sayı döner (0–100).
 */
export function entryCondition(
  p: ConditionState,
  at: Date,
  rules: RecoveryRules,
  coachFactor = 1,
): number {
  if (p.conditionAt === null) return 100;
  const days = Math.max(0, (at.getTime() - p.conditionAt.getTime()) / DAY_MS);
  const ageFactor = Math.max(
    MIN_AGE_FACTOR,
    1 - rules.agePenalty * Math.max(0, p.age - rules.ageFrom),
  );
  const staminaFactor = 1 + rules.staminaSpread * ((p.stamina - 10.5) / 9.5);
  const value = p.condition + days * rules.perDay * ageFactor * staminaFactor * coachFactor;
  return Math.round(Math.max(0, Math.min(100, value)));
}
