import type { Formation, PlayerPublic, Role, Tactic } from "@kagz/shared";

/** GAME_DESIGN > Kadro sınırları: A takım en az 18, en fazla 25 oyuncu. */
export const SQUAD_MIN = 18;
export const SQUAD_MAX = 25;
/** Tactic şemasındaki yedek sınırı. */
export const BENCH_MAX = 7;

export interface Starter {
  player: PlayerPublic;
  slot: number;
  role: Role;
}

export interface SquadGroups {
  formation: Formation;
  starters: Starter[];
  bench: PlayerPublic[];
  reserves: PlayerPublic[];
}

/**
 * Kadroyu kayıtlı taktiğe göre ilk 11 / yedekler / kadro dışı olarak gruplar.
 * Kayıtlı taktik yoksa ya da artık oynanamıyorsa (oyuncu ayrılmış vb.) null döner; sunucu o
 * durumda maçta otomatik dizilim kullanır (`validateTacticForSquad` ile aynı kural).
 * Not: otomatik dizilim motorda hesaplanıyor ve web motoru yalnızca mock'larda kullanabiliyor.
 */
export function groupSquad(
  players: PlayerPublic[],
  saved: Tactic | null | undefined,
): SquadGroups | null {
  if (!saved) return null;
  const byId = new Map(players.map((p) => [p.id, p]));
  const ids = [...saved.lineup.map((s) => s.playerId), ...saved.bench];
  if (!ids.every((id) => byId.has(id))) return null;

  const starters = [...saved.lineup]
    .sort((a, b) => a.slot - b.slot)
    .map((s) => ({ player: byId.get(s.playerId)!, slot: s.slot, role: s.role }));
  const bench = saved.bench.map((id) => byId.get(id)!);
  const used = new Set(ids);
  return {
    formation: saved.formation,
    starters,
    bench,
    reserves: players.filter((p) => !used.has(p.id)),
  };
}

export type SquadSizeStatus = "short" | "ok" | "over";

export function squadSizeStatus(count: number): SquadSizeStatus {
  if (count < SQUAD_MIN) return "short";
  if (count > SQUAD_MAX) return "over";
  return "ok";
}
