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
 * Kadroyu bir taktiğe göre ilk 11 / yedekler / kadro dışı olarak gruplar. Kadro ekranı bunu
 * sunucunun sıradaki maçta oynatacağı taktikle (`getTactic` › `matchTactic`) çağırır; o yoksa
 * kayıtlı taktikle. Taktik yoksa ya da kadroda olmayan bir oyuncuyu içeriyorsa null döner.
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

/** Maç dizilimine kayıtlı taktikteki bir oyuncunun yerine giren oyuncu. */
export interface LineupChange {
  slot: number;
  out: PlayerPublic;
  in: PlayerPublic;
}

/**
 * Kayıtlı taktik ile sıradaki maçta oynayacak taktik arasındaki ilk 11 değişiklikleri: sunucu
 * kadrodan çıkan, sakat ya da cezalı oyuncunun yuvasını formasyonu koruyarak doldurur, bu yüzden
 * yuvalar aynı numarayla eşlenir. Formasyonlar farklıysa (otomatik dizilim) karşılaştırma yapılmaz.
 * Kadroda olmayan (satılan, kiralık dönen) oyuncu listede yer almaz; yerine gireni ilk 11'de görünür.
 */
export function lineupChanges(
  players: PlayerPublic[],
  saved: Tactic | null | undefined,
  match: Tactic | null | undefined,
): LineupChange[] {
  if (!saved || !match || saved.formation !== match.formation) return [];
  const byId = new Map(players.map((p) => [p.id, p]));
  const changes: LineupChange[] = [];
  for (const entry of [...match.lineup].sort((a, b) => a.slot - b.slot)) {
    const before = saved.lineup.find((s) => s.slot === entry.slot);
    if (!before || before.playerId === entry.playerId) continue;
    const out = byId.get(before.playerId);
    const incoming = byId.get(entry.playerId);
    if (out && incoming) changes.push({ slot: entry.slot, out, in: incoming });
  }
  return changes;
}

export type SquadSizeStatus = "short" | "ok" | "over";

export function squadSizeStatus(count: number): SquadSizeStatus {
  if (count < SQUAD_MIN) return "short";
  if (count > SQUAD_MAX) return "over";
  return "ok";
}
