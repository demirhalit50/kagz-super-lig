import type { MatchEvent, MatchLineups, MatchRatings, Score, Side } from "@kagz/shared";
import { MODEL } from "./model";

/**
 * Maç sonu çıktıları (GAME_DESIGN › Maç sonu raporu): asistler, oyuncu puanları ve maçın oyuncusu.
 * Maç bittikten sonra olay listesinden hesaplanır; maçın sonucunu etkilemez. Oyuncular yalnızca
 * olaylarda adı geçtiği için ayırt edilir; kimliğe göre ayrıcalık yoktur.
 */

const DEFENDERS = new Set(["CB", "LB", "RB"]);
const FORWARDS = new Set(["ST", "LW", "RW"]);
/** Topu arkadaşına gönderen olaylar (taçtaki atış `pass` ya da `longThrow` olarak gelir). */
const DELIVERIES = new Set(["pass", "longBall", "cross", "longThrow"]);
/** Atak sırasında yazılan ama topa sahipliği değiştirmeyen olaylar. */
const NEUTRAL = new Set(["substitution", "tacticChange", "injury", "yellowCard", "redCard"]);
/** Atağı kesen olaylar: santra, devre arası, faul (duran top, penaltı). */
const BREAKS = new Set(["kickoff", "halfTime", "foul", "penalty", "freeKick"]);

const other = (s: Side): Side => (s === "home" ? "away" : "home");

/**
 * `index`teki olaydan geriye doğru, aynı atakta `playerId`ye topu veren son takım arkadaşının
 * pas / uzun top / orta olayı. Rakibin topa dokunduğu ya da oyunun durduğu yerde durur.
 */
function deliveryTo(events: readonly MatchEvent[], index: number, side: Side, playerId: string) {
  for (let j = index - 1; j >= 0; j--) {
    const e = events[j]!;
    if (BREAKS.has(e.type)) return null;
    if (e.side && e.side !== side && !NEUTRAL.has(e.type)) return null;
    if (
      DELIVERIES.has(e.type) &&
      e.side === side &&
      e.targetPlayerId === playerId &&
      e.playerId !== playerId
    ) {
      return e;
    }
  }
  return null;
}

/** Gol (seq) → asist yapan oyuncu. Kendi kalesine golde ve penaltıda asist yoktur. */
export function findAssists(events: readonly MatchEvent[]): Map<number, string> {
  const out = new Map<number, string>();
  events.forEach((g, k) => {
    if (g.type !== "goal" || !g.side || !g.playerId) return;
    if (events[k - 1]?.type === "ownGoal") return;
    const d = deliveryTo(events, k, g.side, g.playerId);
    if (d?.playerId) out.set(g.seq, d.playerId);
  });
  return out;
}

interface Participation {
  side: Side;
  position: string;
  start: number;
  end: number;
  /** Çıktıdaki sıra: ilk 11, sonra oyuna girenler. */
  order: number;
}

/**
 * Kim, hangi mevkide, kaçıncı dakikadan kaçıncı dakikaya oynadı. `length` verilmezse maçın süresi
 * (uzatmalı kupa maçında 120 dakika) maç sonu olayının dakikasıdır.
 */
function participation(events: readonly MatchEvent[], lineups: MatchLineups, length?: number) {
  const map = new Map<string, Participation>();
  const last = events.at(-1);
  length ??= last?.type === "fullTime" ? last.minute : 90;
  let order = 0;
  for (const side of ["home", "away"] as const) {
    for (const p of lineups[side]) {
      map.set(p.playerId, { side, position: p.position, start: 0, end: length, order: order++ });
    }
  }
  for (const e of events) {
    if (e.type === "substitution" && e.playerId && e.targetPlayerId && e.side) {
      const out = map.get(e.targetPlayerId);
      if (out) out.end = e.minute;
      map.set(e.playerId, {
        side: e.side,
        position: out?.position ?? "CM",
        start: e.minute,
        end: length,
        order: order++,
      });
    }
    if (e.type === "redCard" && e.playerId) {
      const p = map.get(e.playerId);
      if (p) p.end = e.minute;
    }
  }
  return map;
}

/**
 * Oyuncu başına oynanan dakika: ilk 11 baştan, yedek girdiği dakikadan; değiştirilen ya da oyundan
 * atılan oyuncu o dakikaya kadar. Sunucu haftalık gelişimin süre faktörünü (S) bundan hesaplar.
 */
export function minutesPlayed(
  events: readonly Pick<MatchEvent, "type" | "minute" | "side" | "playerId" | "targetPlayerId">[],
  lineups: MatchLineups,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, p] of participation(events as readonly MatchEvent[], lineups)) {
    out[id] = Math.max(0, p.end - p.start);
  }
  return out;
}

export interface MatchAwards {
  ratings: MatchRatings;
  playerOfTheMatchId: string | null;
}

/**
 * Olaylardan oyuncu başına puan (tabana eklenecek) ve gol sayısı. Skor kazanma / kaybetme ve gol
 * yememe payı içindir; süreler `played`den gelir. Maçın tamamını oynamayan oyuncunun oynamadığı
 * süre ortalama bir oyuncununki gibi sayılır (`MODEL.ratings.partialFill`).
 */
function ratingPoints(
  events: readonly MatchEvent[],
  played: Map<string, Participation>,
  score: Score,
) {
  const R = MODEL.ratings;
  const points = new Map<string, number>();
  const goals = new Map<string, number>();
  const sentOff = new Set<string>();
  const add = (id: string | null | undefined, v: number) => {
    if (id && played.has(id)) points.set(id, (points.get(id) ?? 0) + v);
  };
  const onPitch = (side: Side, minute: number, filter: (p: Participation) => boolean) =>
    [...played.entries()]
      .filter(([, p]) => p.side === side && p.start <= minute && minute <= p.end && filter(p))
      .map(([id]) => id);

  const assists = findAssists(events);
  events.forEach((e, k) => {
    switch (e.type) {
      case "pass":
      case "longBall": {
        // Taçtaki kısa atış puana yazılmaz (asist ve kilit pas yine sayılır).
        const prev = events[k - 1];
        if (prev?.type === "throwIn" && prev.playerId === e.playerId) break;
        add(e.playerId, e.targetPlayerId ? R.passCompleted : R.passFailed);
        break;
      }
      case "cross":
      case "longThrow":
        if (e.targetPlayerId) add(e.playerId, R.cross);
        break;
      case "dribble":
        add(e.playerId, R.dribble);
        break;
      case "tackle":
      case "interception":
      case "block": {
        const position = e.playerId ? played.get(e.playerId)?.position : undefined;
        add(
          e.playerId,
          position && DEFENDERS.has(position)
            ? R.defensiveActionDefender
            : position && FORWARDS.has(position)
              ? R.defensiveActionForward
              : R.defensiveAction,
        );
        break;
      }
      case "save":
        add(e.playerId, R.save);
        break;
      case "shot": {
        // İsabetli şut (kurtarılan) ve şutu hazırlayan pas.
        if (events[k + 1]?.type === "save") add(e.playerId, R.shotOnTarget);
        if (!e.side || !e.playerId) break;
        const d = deliveryTo(events, k, e.side, e.playerId);
        const scored = events.slice(k + 1, k + 3).some((x) => x.type === "goal");
        if (d && !scored) add(d.playerId, R.keyPass);
        break;
      }
      case "goal": {
        if (!e.side) break;
        const own = events[k - 1]?.type === "ownGoal";
        if (!own && e.playerId) {
          const penalty = events.slice(Math.max(0, k - 3), k).some((x) => x.type === "penalty");
          add(e.playerId, penalty ? R.penaltyGoal : R.goal);
          goals.set(e.playerId, (goals.get(e.playerId) ?? 0) + 1);
          add(assists.get(e.seq), R.assist);
        }
        const conceding = other(e.side);
        for (const id of onPitch(conceding, e.minute, (p) => p.position === "GK")) {
          add(id, R.concededKeeper);
        }
        for (const id of onPitch(conceding, e.minute, (p) => DEFENDERS.has(p.position))) {
          add(id, R.concededDefender);
        }
        break;
      }
      case "ownGoal":
        add(e.playerId, R.ownGoal);
        break;
      case "keeperError":
        add(e.playerId, R.keeperError);
        break;
      case "foul": {
        // Faulden sonra (kart ve sakatlık olaylarını atlayarak) penaltı geliyorsa: penaltıya sebep.
        const next = events.slice(k + 1).find((x) => !NEUTRAL.has(x.type));
        if (next?.type === "penalty") add(e.playerId, R.penaltyConceded);
        break;
      }
      case "yellowCard":
        add(e.playerId, R.yellow);
        break;
      case "redCard":
        add(e.playerId, R.red);
        if (e.playerId) sentOff.add(e.playerId);
        break;
    }
  });

  // Maçın süresi: sonuna kadar oynayanların çıkış dakikası.
  let length = 0;
  for (const p of played.values()) length = Math.max(length, p.end);
  for (const [id, p] of played) {
    // Maçın tamamını oynamayan oyuncunun oynamadığı süre ortalama bir oyuncununki gibi sayılır.
    const share = length > 0 ? (p.end - p.start) / length : 1;
    if (share < 1 && !sentOff.has(id)) add(id, (1 - share) * R.partialFill);
    const own = score[p.side];
    const opp = score[other(p.side)];
    if (own > opp) add(id, R.win);
    else if (own < opp) add(id, R.loss);
    if (opp === 0 && p.end - p.start >= R.cleanSheetMinutes) {
      if (p.position === "GK") add(id, R.cleanSheetKeeper);
      else if (DEFENDERS.has(p.position)) add(id, R.cleanSheetDefender);
    }
  }

  return { points, goals };
}

/** Taban + olay puanı, 1–10 arası, bir ondalık. */
function ratingOf(points: number): number {
  const value = Math.min(10, Math.max(1, MODEL.ratings.base + points));
  return Math.round(value * 10) / 10;
}

/** Oyuncu puanları (1–10, bir ondalık) ve maçın oyuncusu. */
export function computeRatings(
  events: readonly MatchEvent[],
  lineups: MatchLineups,
  score: Score,
): MatchAwards {
  const played = participation(events, lineups);
  const { points, goals } = ratingPoints(events, played, score);

  const ratings: MatchRatings = { home: [], away: [] };
  const rated: { id: string; side: Side; rating: number; order: number }[] = [];
  for (const [id, p] of [...played.entries()].sort((a, b) => a[1].order - b[1].order)) {
    if (p.end - p.start < MODEL.ratings.minMinutes) continue;
    const rating = ratingOf(points.get(id) ?? 0);
    ratings[p.side].push({ playerId: id, rating });
    rated.push({ id, side: p.side, rating, order: p.order });
  }

  // Maçın oyuncusu: en yüksek puan; eşitlikte kazanan takım, sonra çok gol, sonra kadro sırası.
  const winner = score.home > score.away ? "home" : score.home < score.away ? "away" : null;
  rated.sort(
    (a, b) =>
      b.rating - a.rating ||
      Number(b.side === winner) - Number(a.side === winner) ||
      (goals.get(b.id) ?? 0) - (goals.get(a.id) ?? 0) ||
      a.order - b.order,
  );
  return { ratings, playerOfTheMatchId: rated[0]?.id ?? null };
}

/**
 * Canlı puan (GAME_DESIGN › Maç izleme kuralları): maçın o ana kadarki olaylarından (`events` o
 * ana kadar açılmış olaylar), maç o an bitseymiş gibi hesaplanır: skor, kazanma / kaybetme ve gol
 * yememe süresi o anki dakikaya göredir. Maç sonundaki gibi en az 10 dakika oynayan puan alır.
 * Bütün olaylarla maç sonu puanlarıyla aynıdır.
 */
export function liveRatings(events: readonly MatchEvent[], lineups: MatchLineups): MatchRatings {
  const played = participation(events, lineups, events.at(-1)?.minute ?? 0);
  const score: Score = { home: 0, away: 0 };
  for (const e of events) if (e.type === "goal" && e.side) score[e.side]++;
  const { points } = ratingPoints(events, played, score);
  const ratings: MatchRatings = { home: [], away: [] };
  for (const [id, p] of [...played.entries()].sort((a, b) => a[1].order - b[1].order)) {
    if (p.end - p.start < MODEL.ratings.minMinutes) continue;
    ratings[p.side].push({ playerId: id, rating: ratingOf(points.get(id) ?? 0) });
  }
  return ratings;
}
