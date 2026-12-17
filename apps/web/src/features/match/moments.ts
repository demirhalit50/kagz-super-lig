import {
  formatMatchMinute,
  type MatchEvent,
  type MatchLineups,
  type ShotKind,
  type Side,
} from "@kagz/shared";

/**
 * Sahadaki "anlar" (GAME_DESIGN › Maç izleme kuralları › Gol anı ve olay anları): gol duraklamasında
 * gösterilen gol kartı ile kart, penaltı, sakatlık, direk ve oyuncu değişikliğinde sahanın üstünde
 * kısa süre beliren şerit. Buradaki her şey yalnızca gösterimdir; olaylardan hesaplanır.
 */

const other = (side: Side): Side => (side === "home" ? "away" : "home");

interface PlayerRef {
  name: string;
  shirtNumber: number | null;
  side: Side;
}

/** Oyuncu id → ad, forma numarası ve takım (ilk 11 ve yedekler). */
function playerRefs(lineups: MatchLineups | null): Map<string, PlayerRef> {
  const map = new Map<string, PlayerRef>();
  for (const side of ["home", "away"] as const) {
    for (const p of [...(lineups?.[side] ?? []), ...(lineups?.bench?.[side] ?? [])]) {
      map.set(p.playerId, { name: p.name, shirtNumber: p.shirtNumber, side });
    }
  }
  return map;
}

const SHOT_KIND_LABEL: Partial<Record<ShotKind, string>> = {
  header: "Kafa golü",
  volley: "Vole",
  bicycle: "Rövaşata",
  freeKick: "Serbest vuruştan",
  penalty: "Penaltıdan",
};

export interface GoalMoment {
  seq: number;
  /** Golün yazıldığı takım. */
  side: Side;
  /** Golü atanın takımı: kendi kalesine golde rakip takım. */
  scorerSide: Side;
  scorer: string;
  shirtNumber: number | null;
  /** "45+2'" gibi. */
  minute: string;
  /** Golün nasıl atıldığı: "Kafa golü", "Penaltıdan", "Kendi kalesine" … */
  how: string | null;
  /** Asisti yapan (yoksa null). */
  assist: string | null;
  ownGoal: boolean;
}

/** İlk `count` olay içindeki son golün kartı; gol yoksa null. */
export function goalMoment(
  events: readonly MatchEvent[],
  count: number,
  lineups: MatchLineups | null,
): GoalMoment | null {
  let k = Math.min(count, events.length) - 1;
  while (k >= 0 && events[k]!.type !== "goal") k--;
  const e = events[k];
  if (!e || !e.side) return null;
  const refs = playerRefs(lineups);
  const prev = events[k - 1];
  const ownGoal = prev?.type === "ownGoal";
  // Golden önceki şut (aynı atak): vuruş tipi oradadır.
  let shot: MatchEvent | undefined;
  for (let i = k - 1; i >= Math.max(0, k - 4) && !shot; i--) {
    if (events[i]!.type === "shot") shot = events[i];
  }
  const scorer = e.playerId ? refs.get(e.playerId) : undefined;
  const assist = !ownGoal && e.targetPlayerId ? refs.get(e.targetPlayerId) : undefined;
  const how = ownGoal
    ? "Kendi kalesine"
    : prev?.type === "keeperError"
      ? "Kaleci hatası"
      : ((shot?.shotKind && SHOT_KIND_LABEL[shot.shotKind]) ?? null);
  return {
    seq: e.seq,
    side: e.side,
    scorerSide: scorer?.side ?? (ownGoal ? other(e.side) : e.side),
    scorer: scorer?.name ?? "?",
    shirtNumber: scorer?.shirtNumber ?? null,
    minute: formatMatchMinute(e),
    how,
    assist: assist?.name ?? null,
    ownGoal,
  };
}

/** Önem sırasıyla: aynı anda birkaçı açılırsa en baştaki gösterilir. */
export const MOMENT_KINDS = [
  "redCard",
  "penalty",
  "injury",
  "yellowCard",
  "woodwork",
  "substitution",
] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

export interface StageMoment {
  kind: MomentKind;
  seq: number;
  side: Side;
  /** Kısa başlık: "Sarı kart", "Penaltı!" … */
  title: string;
  /** Oyuncu (değişiklikte giren). */
  player: string;
  /** Oyuncu değişikliğinde çıkan oyuncu. */
  playerOut?: string;
}

function momentKind(e: MatchEvent): MomentKind | null {
  switch (e.type) {
    case "redCard":
    case "penalty":
    case "injury":
    case "yellowCard":
    case "substitution":
      return e.type;
    case "miss":
      return e.woodwork ? "woodwork" : null;
    default:
      return null;
  }
}

/**
 * [from, to) aralığında açılan olaylardan sahada gösterilecek an: en önemlisi (kırmızı kart >
 * penaltı > sakatlık > sarı kart > direk > oyuncu değişikliği), eşitlikte sonuncusu. Yoksa null.
 */
export function momentBetween(
  events: readonly MatchEvent[],
  from: number,
  to: number,
  lineups: MatchLineups | null,
): StageMoment | null {
  let best: { e: MatchEvent; kind: MomentKind; index: number } | null = null;
  for (let i = Math.max(0, from); i < Math.min(to, events.length); i++) {
    const e = events[i]!;
    const kind = momentKind(e);
    if (!kind || !e.side) continue;
    if (!best || MOMENT_KINDS.indexOf(kind) <= MOMENT_KINDS.indexOf(best.kind)) {
      best = { e, kind, index: i };
    }
  }
  if (!best) return null;
  const { e, kind, index } = best;
  const refs = playerRefs(lineups);
  const name = (id: string | null) => (id && refs.get(id)?.name) || "?";
  const prev = events[index - 1];
  const secondYellow =
    kind === "redCard" && prev?.type === "yellowCard" && prev.playerId === e.playerId;
  const title =
    kind === "redCard"
      ? secondYellow
        ? "İkinci sarıdan kırmızı"
        : "Kırmızı kart"
      : kind === "penalty"
        ? "Penaltı!"
        : kind === "injury"
          ? "Sakatlık"
          : kind === "yellowCard"
            ? "Sarı kart"
            : kind === "woodwork"
              ? e.woodwork === "bar"
                ? "Üst direk!"
                : "Direk!"
              : "Oyuncu değişikliği";
  return {
    kind,
    seq: e.seq,
    side: e.side!,
    title,
    player: name(e.playerId),
    ...(kind === "substitution" ? { playerOut: name(e.targetPlayerId) } : {}),
  };
}

/** Olay anının sahada kalma süresi (gerçek zaman, ms). */
export const MOMENT_MS = 2600;
