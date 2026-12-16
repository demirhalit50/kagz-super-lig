import type { MatchDetail, MatchEvent, Side } from "@kagz/shared";

export interface ReportGoal {
  /** Golün geçen süresi (sn; eklenen süre dahil), grafikte yer için. */
  t: number;
  minute: number;
  /** Eklenen sürenin dakikası ("45+2" → 2). */
  added?: number;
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
  /** Eklenen sürenin dakikası ("90+2" → 2). */
  added?: number;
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
      ...(e.added !== undefined ? { added: e.added } : {}),
      side: e.side!,
      inName: (e.playerId && names.get(e.playerId)) || "?",
      outName: (e.targetPlayerId && names.get(e.targetPlayerId)) || "?",
    }));
}

export interface ReportBrawl {
  /** Kavganın maç saati (sn) ve dakikası. */
  t: number;
  minute: number;
  /** Eklenen sürenin dakikası ("90+2" → 2). */
  added?: number;
  /** Başlatan ve karşısındaki. */
  side: Side;
  name: string;
  targetName: string;
  /** Kavganın kartları (aynı oyuncuya ikinci sarı ise sarı ve kırmızı ayrı). */
  cards: { side: Side; name: string; red: boolean }[];
}

/** Maçtaki kavga (GAME_DESIGN › Derbiler › Kavga; en çok bir); yoksa null. */
export function reportBrawl(match: MatchDetail): ReportBrawl | null {
  const names = lineupNames(match.lineups);
  const name = (id: string | null) => (id && names.get(id)) || "?";
  const i = match.events.findIndex((e) => e.type === "brawl" && e.side !== null);
  const b = match.events[i];
  if (!b?.side) return null;
  const isCard = (type: string) => type === "yellowCard" || type === "redCard";
  const rest = match.events.slice(i + 1);
  const first = rest.find((e) => isCard(e.type));
  const cards = first
    ? rest
        .filter((e) => isCard(e.type) && e.t === first.t && e.side !== null)
        .map((e) => ({ side: e.side!, name: name(e.playerId), red: e.type === "redCard" }))
    : [];
  return {
    t: b.t,
    minute: b.minute,
    ...(b.added !== undefined ? { added: b.added } : {}),
    side: b.side,
    name: name(b.playerId),
    targetName: name(b.targetPlayerId),
    cards,
  };
}

/** Gol listesi, dakika sırasıyla. */
export function reportGoals(match: MatchDetail): ReportGoal[] {
  const names = lineupNames(match.lineups);
  const out: ReportGoal[] = [];
  match.events.forEach((e, i) => {
    if (e.type !== "goal" || e.side === null) return;
    out.push({
      t: e.t,
      minute: e.minute,
      ...(e.added !== undefined ? { added: e.added } : {}),
      side: e.side,
      playerId: e.playerId,
      name: (e.playerId && names.get(e.playerId)) || "?",
      ownGoal: match.events[i - 1]?.type === "ownGoal",
    });
  });
  return out;
}

export interface XgPoint {
  /** Geçen süre (sn; eklenen süre dahil): grafiğin yatay ekseni bununla çizilir, eklenen süredeki
   * şutlar 45. / 90. dakikada üst üste binmez. */
  t: number;
  minute: number;
  home: number;
  away: number;
}

/**
 * Birikimli xG serisi: 0. dakikada 0'dan başlar, her şutta bir nokta, maç sonunda biter.
 * Gol olayları şutun xG'sini tekrar taşıdığı için yalnızca `shot` olayları sayılır.
 */
export function xgSeries(events: MatchEvent[]): XgPoint[] {
  const out: XgPoint[] = [{ t: 0, minute: 0, home: 0, away: 0 }];
  let home = 0;
  let away = 0;
  for (const e of events) {
    if (e.type !== "shot" || e.xg === null || e.side === null) continue;
    if (e.side === "home") home += e.xg;
    else away += e.xg;
    out.push({ t: e.t, minute: e.minute, home: round2(home), away: round2(away) });
  }
  const end = Math.max(90, ...events.map((e) => e.minute));
  const endT = Math.max(90 * 60, ...events.map((e) => e.t));
  out.push({ t: endT, minute: end, home: round2(home), away: round2(away) });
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
  /** Eklenen sürenin dakikası ("90+2" → 2). */
  added?: number;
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
      ...(e.added !== undefined ? { added: e.added } : {}),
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
