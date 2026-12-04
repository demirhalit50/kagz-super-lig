import type { MatchDetail, MatchEvent, Side } from "@kagz/shared";

export interface ReportGoal {
  minute: number;
  side: Side;
  playerId: string | null;
  name: string;
  /** Kendi kalesine gol: `playerId` topu kendi kalesine sokan rakip savunmacı. */
  ownGoal: boolean;
}

/** Oyuncu id → ad, iki kadrodan ve yedeklerden. */
export function lineupNames(lineups: MatchDetail["lineups"]): Map<string, string> {
  const map = new Map<string, string>();
  for (const side of ["home", "away"] as const) {
    for (const p of lineups?.[side] ?? []) map.set(p.playerId, p.name);
    for (const p of lineups?.bench?.[side] ?? []) map.set(p.playerId, p.name);
  }
  return map;
}

export interface ReportSubstitution {
  minute: number;
  side: Side;
  inName: string;
  outName: string;
}

/** Oyuncu değişiklikleri, dakika sırasıyla. */
export function reportSubstitutions(match: MatchDetail): ReportSubstitution[] {
  const names = lineupNames(match.lineups);
  return match.events
    .filter((e) => e.type === "substitution" && e.side !== null)
    .map((e) => ({
      minute: e.minute,
      side: e.side!,
      inName: (e.playerId && names.get(e.playerId)) || "?",
      outName: (e.targetPlayerId && names.get(e.targetPlayerId)) || "?",
    }));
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

export type ShotOutcome = "goal" | "save" | "block" | "miss";
const SHOT_OUTCOMES = new Set<string>(["goal", "save", "block", "miss"]);

export const SHOT_OUTCOME_LABELS: Record<ShotOutcome, string> = {
  goal: "Gol",
  save: "Kurtarış",
  block: "Engellendi",
  miss: "Auta",
};

export interface ReportShot {
  minute: number;
  side: Side;
  playerId: string | null;
  name: string;
  /** Şutun çekildiği yer (desimetre, saha koordinatı; ev sahibi sağa hücum eder). */
  x: number;
  y: number;
  xg: number;
  outcome: ShotOutcome;
}

/**
 * Şut haritası verisi: her `shot` olayı, çekildiği yer (olay anındaki top) ve sonucu (ardından
 * gelen gol / kurtarış / engelleme / auta). Sonuç olayı bulunamazsa auta sayılır.
 */
export function reportShots(match: MatchDetail): ReportShot[] {
  const names = lineupNames(match.lineups);
  const out: ReportShot[] = [];
  match.events.forEach((e, i) => {
    if (e.type !== "shot" || e.side === null || e.xg === null) return;
    const next = match.events
      .slice(i + 1, i + 4)
      .find((n) => SHOT_OUTCOMES.has(n.type) || n.type === "shot");
    const outcome = next && next.type !== "shot" ? (next.type as ShotOutcome) : "miss";
    out.push({
      minute: e.minute,
      side: e.side,
      playerId: e.playerId,
      name: (e.playerId && names.get(e.playerId)) || "?",
      x: e.snapshot.ball[0],
      y: e.snapshot.ball[1],
      xg: e.xg,
      outcome,
    });
  });
  return out;
}
