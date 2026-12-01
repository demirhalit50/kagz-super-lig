import type { FixtureStatus } from "@kagz/shared";

/** Kilit hesabı için fikstür bilgisi (kulübün maçları). */
export interface LockFixture {
  id: string;
  scheduledAt: Date;
  status: FixtureStatus;
}

export interface TacticLock {
  /** Kilidin bağlı olduğu maç: kulübün sıradaki oynanmamış maçı. */
  fixtureId: string;
  /** Kilit anı: maç saatinden `lockMinutes` önce. */
  locksAt: Date;
  /** Şu an kilitli mi (kilit anı geçti ya da maç başladı; maç oynanana kadar sürer). */
  locked: boolean;
}

/** Oynanmamış ve ertelenmemiş maç durumları (kilidi belirleyen maçlar). */
const PENDING: readonly FixtureStatus[] = ["scheduled", "locked", "live"];

/**
 * Taktik kilidi (GAME_DESIGN › Lig ve sezon yapısı: taktik maçtan 1 saat önce kilitlenir).
 * Kulübün sıradaki maçı: oynanmamış, ertelenmemiş en erken maç. Kilit anı geçtiyse ya da maç
 * başladıysa (`locked`, `live`) maç oynanana kadar kilitlidir; maç saati geçmiş ama henüz
 * oynatılmamış maç da kilitli kalır. Ertelenen maç kilidi kaldırır. Maç yoksa `null`.
 */
export function tacticLock(
  clubFixtures: readonly LockFixture[],
  now: Date,
  lockMinutes: number,
): TacticLock | null {
  let next: LockFixture | null = null;
  for (const f of clubFixtures) {
    if (!PENDING.includes(f.status)) continue;
    if (!next || f.scheduledAt.getTime() < next.scheduledAt.getTime()) next = f;
  }
  if (!next) return null;
  const locksAt = new Date(next.scheduledAt.getTime() - lockMinutes * 60_000);
  return {
    fixtureId: next.id,
    locksAt,
    locked: next.status !== "scheduled" || now.getTime() >= locksAt.getTime(),
  };
}
