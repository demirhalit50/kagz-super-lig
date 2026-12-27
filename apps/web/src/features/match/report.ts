import type { ShotContact } from "./shot-contacts";
import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  formatShot,
  shotReadings,
  toShotSpeedEvent,
  type MatchDetail,
  type MatchEvent,
  type Score,
  type Side,
  type Woodwork,
} from "@kagz/shared";
import { highlightMoments } from "@/features/goal3d/highlights";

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

export function shotDistance(s: Pick<ReportShot, "side" | "x" | "y">) {
  return Math.hypot(s.side === "home" ? PITCH_LENGTH - s.x : s.x, PITCH_WIDTH / 2 - s.y) / 10;
}
export interface ReportShot {
  seq: number;
  t: number;
  contact?: ShotContact;
  eventBall: [number, number];
  kind: MatchEvent["shotKind"];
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
  /** Auta giden şut direkten döndüyse hangi direk (`miss` olayının `woodwork`'ü). */
  woodwork?: Woodwork;
}

/** Şutun sonucu yazıyla; direkten dönen şut "Auta" yerine "Direkten döndü". */
export function shotOutcomeLabel(s: Pick<ReportShot, "outcome" | "woodwork">): string {
  if (s.woodwork === "bar") return "Üst direkten döndü";
  if (s.woodwork === "post") return "Direkten döndü";
  return SHOT_OUTCOME_LABELS[s.outcome];
}

/**
 * Şut haritası verisi: her `shot` olayı, yayındaki vuruş yeri (yoksa olay anındaki top) ve sonucu (ardından
 * gelen gol / kurtarış / engelleme / auta). Sonuç olayı bulunamazsa auta sayılır.
 */
export function reportShots(
  match: MatchDetail,
  points?: ReadonlyMap<number, ShotContact>,
): ReportShot[] {
  const names = lineupNames(match.lineups);
  const out: ReportShot[] = [];
  match.events.forEach((e, i) => {
    if (e.type !== "shot" || e.side === null || e.xg === null) return;
    const next = match.events
      .slice(i + 1, i + 4)
      .find((n) => SHOT_OUTCOMES.has(n.type) || n.type === "shot");
    const outcome = next && next.type !== "shot" ? (next.type as ShotOutcome) : "miss";
    const woodwork = next?.type === "miss" ? next.woodwork : undefined;
    out.push({
      minute: e.minute,
      ...(e.added !== undefined ? { added: e.added } : {}),
      side: e.side,
      playerId: e.playerId,
      name: (e.playerId && names.get(e.playerId)) || "?",
      seq: e.seq,
      t: e.t,
      kind: e.shotKind,
      contact: points?.get(e.seq),
      eventBall: [e.snapshot.ball[0], e.snapshot.ball[1]],
      x: points?.get(e.seq)?.x ?? e.snapshot.ball[0],
      y: points?.get(e.seq)?.y ?? e.snapshot.ball[1],
      xg: e.xg,
      outcome,
      ...(woodwork ? { woodwork } : {}),
    });
  });
  return out;
}

export type KeyMomentKind =
  "goal" | "penaltyMiss" | "chance" | "yellowCard" | "redCard" | "injury" | "brawl" | "halfTime";

/** Maç raporunun "Önemli anlar" satırı (kullanıcı isteği, 2026-12-17). */
export interface KeyMoment {
  kind: KeyMomentKind;
  /** Maç saati (sn) ve dakika; sıralama ve "45+2'" yazısı için. */
  t: number;
  minute: number;
  added?: number;
  /** Anın takımı; devre arasında null. */
  side: Side | null;
  /** Oyuncu adı ya da "Devre arası". */
  title: string;
  /** Kısa açıklama: "Asist: Ali", "Penaltı", "xG 0,45 · kaleci çıkardı". */
  detail?: string;
  /** Golden sonra ve devre arasında skor. */
  score?: Score;
  /** Golde şutun hızı ve mesafesi: "104 km/sa · 22 m"; kayıt eksikse yok. */
  shot?: string;
  /** Spikerin bu ana bağlı satırı aranırken bakılacak olaylar, önce ana olay. */
  seqs: number[];
}

const OUTCOME_TEXT: Record<"save" | "block" | "miss", string> = {
  save: "kaleci çıkardı",
  block: "savunma engelledi",
  miss: "auta gitti",
};

const isOutcome = (e: MatchEvent) =>
  e.type === "goal" || e.type === "save" || e.type === "block" || e.type === "miss";

/** Şutun ardından gelen sonuç olayı (gol, kurtarış, engelleme, auta); yoksa undefined. */
function outcomeAfter(events: MatchEvent[], k: number): MatchEvent | undefined {
  return events.slice(k + 1, k + 4).find((n) => isOutcome(n) || n.type === "shot");
}

const missText = (o: MatchEvent | undefined) =>
  o?.type === "save" || o?.type === "block"
    ? OUTCOME_TEXT[o.type]
    : o?.woodwork === "bar"
      ? "üst direkten döndü"
      : o?.woodwork === "post"
        ? "direkten döndü"
        : OUTCOME_TEXT.miss;

const xgText = (xg: number) => `xG ${xg.toFixed(2).replace(".", ",")}`;

/**
 * Maçın önemli anları, maç saatine göre: goller (asist, penaltı, kendi kalesine), kaçan
 * penaltılar, büyük fırsatlar (3D özetteki gibi), kartlar, sakatlıklar, kavga ve devre arası.
 * Oyuncu değişiklikleri raporda ayrı kartta durur. Olaylardan çıkarılır, rastgelelik yoktur.
 */
export function keyMoments(match: MatchDetail): KeyMoment[] {
  const names = lineupNames(match.lineups);
  const name = (id: string | null) => (id && names.get(id)) || "?";
  const events = match.events;
  const shots = new Map(
    shotReadings(events.map(toShotSpeedEvent), match.shotPowers).map((r) => [r.outcomeSeq, r]),
  );
  const out: KeyMoment[] = [];
  const score = { home: 0, away: 0 };
  const yellows = new Set<string>();
  const used = new Set<number>();
  const at = (e: MatchEvent) => ({
    t: e.t,
    minute: e.minute,
    ...(e.added !== undefined ? { added: e.added } : {}),
  });

  events.forEach((e, k) => {
    switch (e.type) {
      case "goal": {
        if (!e.side) return;
        score[e.side]++;
        const prev = events[k - 1];
        const shot = events
          .slice(Math.max(0, k - 4), k)
          .reverse()
          .find((n) => n.type === "shot");
        const own = prev?.type === "ownGoal";
        const detail = own
          ? "Kendi kalesine"
          : shot?.shotKind === "penalty"
            ? "Penaltı"
            : prev?.type === "keeperError"
              ? "Kaleci hatası"
              : e.targetPlayerId
                ? `Asist: ${name(e.targetPlayerId)}`
                : undefined;
        out.push({
          kind: "goal",
          ...at(e),
          side: e.side,
          title: name(e.playerId),
          ...(detail ? { detail } : {}),
          score: { ...score },
          ...(shots.has(e.seq) ? { shot: formatShot(shots.get(e.seq)!) } : {}),
          seqs: [e.seq, ...(shot ? [shot.seq] : []), ...(prev && prev !== shot ? [prev.seq] : [])],
        });
        return;
      }
      case "penalty": {
        if (!e.side) return;
        const j = events.findIndex((n, i) => i > k && i <= k + 3 && n.type === "shot");
        const shot = events[j];
        if (!shot) return;
        const o = outcomeAfter(events, j);
        if (o?.type === "goal") return;
        used.add(shot.seq);
        out.push({
          kind: "penaltyMiss",
          ...at(e),
          side: e.side,
          title: name(shot.playerId ?? e.playerId),
          detail: `Penaltı kaçtı: ${missText(o)}`,
          seqs: [e.seq, shot.seq, ...(o ? [o.seq] : [])],
        });
        return;
      }
      case "yellowCard":
      case "redCard": {
        if (!e.side) return;
        const second = e.type === "redCard" && !!e.playerId && yellows.has(e.playerId);
        if (e.type === "yellowCard" && e.playerId) yellows.add(e.playerId);
        out.push({
          kind: e.type,
          ...at(e),
          side: e.side,
          title: name(e.playerId),
          detail:
            e.type === "yellowCard"
              ? "Sarı kart"
              : second
                ? "İkinci sarıdan kırmızı"
                : "Kırmızı kart",
          seqs: [e.seq],
        });
        return;
      }
      case "injury":
        if (!e.side) return;
        out.push({
          kind: "injury",
          ...at(e),
          side: e.side,
          title: name(e.playerId),
          detail: "Sakatlandı",
          seqs: [e.seq],
        });
        return;
      case "brawl":
        if (!e.side) return;
        out.push({
          kind: "brawl",
          ...at(e),
          side: e.side,
          title: "Kavga",
          detail: `${name(e.playerId)} ile ${name(e.targetPlayerId)} birbirine girdi`,
          seqs: [e.seq],
        });
        return;
      case "halfTime":
        out.push({
          kind: "halfTime",
          ...at(e),
          side: null,
          title: "Devre arası",
          score: { ...score },
          seqs: [e.seq],
        });
        return;
    }
  });

  // Büyük fırsatlar 3D özetle aynı: gole dönmeyen, xG'si yüksek ya da direkten dönen şutlar.
  for (const m of highlightMoments(events)) {
    if (m.kind !== "chance") continue;
    const k = events.findIndex(
      (e) => e.type === "shot" && e.t === m.t && e.playerId === m.playerId,
    );
    const shot = events[k];
    if (!shot || used.has(shot.seq)) continue;
    const o = outcomeAfter(events, k);
    out.push({
      kind: "chance",
      ...at(shot),
      side: m.side,
      title: name(m.playerId),
      detail: `Büyük fırsat (${xgText(m.xg ?? 0)}), ${missText(o)}`,
      seqs: [shot.seq, ...(o ? [o.seq] : [])],
    });
  }

  return out.sort((a, b) => a.t - b.t || a.seqs[0]! - b.seqs[0]!);
}
