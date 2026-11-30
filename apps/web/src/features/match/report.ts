import type { MatchDetail, MatchEvent, Side } from "@kagz/shared";

export interface ReportGoal {
  minute: number;
  side: Side;
  playerId: string | null;
  name: string;
  /** Kendi kalesine gol: `playerId` topu kendi kalesine sokan rakip savunmacı. */
  ownGoal: boolean;
}

/** Oyuncu id → ad, iki kadrodan. */
export function lineupNames(lineups: MatchDetail["lineups"]): Map<string, string> {
  const map = new Map<string, string>();
  for (const side of ["home", "away"] as const) {
    for (const p of lineups?.[side] ?? []) map.set(p.playerId, p.name);
  }
  return map;
}

/** Gol listesi, dakika sırasıyla. */
export function reportGoals(match: MatchDetail): ReportGoal[] {
  const names = lineupNames(match.lineups);
  const out: ReportGoal[] = [];
  match.events.forEach((e, i) => {
    if (e.type !== "goal" || e.side === null) return;
    out.push({
      minute: e.minute,
      side: e.side,
      playerId: e.playerId,
      name: (e.playerId && names.get(e.playerId)) || "?",
      ownGoal: match.events[i - 1]?.type === "ownGoal",
    });
  });
  return out;
}

export interface XgPoint {
  minute: number;
  home: number;
  away: number;
}

/**
 * Birikimli xG serisi: 0. dakikada 0'dan başlar, her şutta bir nokta, maç sonunda biter.
 * Gol olayları şutun xG'sini tekrar taşıdığı için yalnızca `shot` olayları sayılır.
 */
export function xgSeries(events: MatchEvent[]): XgPoint[] {
  const out: XgPoint[] = [{ minute: 0, home: 0, away: 0 }];
  let home = 0;
  let away = 0;
  for (const e of events) {
    if (e.type !== "shot" || e.xg === null || e.side === null) continue;
    if (e.side === "home") home += e.xg;
    else away += e.xg;
    out.push({ minute: e.minute, home: round2(home), away: round2(away) });
  }
  const end = Math.max(90, ...events.map((e) => e.minute));
  out.push({ minute: end, home: round2(home), away: round2(away) });
  return out;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Puan rengi: 7+ iyi, 6 altı zayıf. Yalnızca görünüm eşiği, oyun kuralı değil. */
export function ratingTone(rating: number): "good" | "ok" | "poor" {
  return rating >= 7 ? "good" : rating >= 6 ? "ok" : "poor";
}
