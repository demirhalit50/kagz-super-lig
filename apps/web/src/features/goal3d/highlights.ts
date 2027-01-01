import {
  PITCH_LENGTH,
  PITCH_WIDTH,
  formatMatchMinute,
  type MatchEvent,
  type Side,
  type Woodwork,
} from "@kagz/shared";

/**
 * 3D maç özeti (kullanıcı isteği, 2026-12-05; GAME_DESIGN › 3D gol tekrarı › 3D maç özeti): maçın
 * golleri, kavgası ve büyük fırsatları sırayla 3D'de oynar.
 */
export const highlights3dLink = (fixtureId: string) => `/matches/${fixtureId}/3d?kind=highlights`;

/**
 * Büyük fırsat: gole dönmeyen, xG'si en az bu kadar olan şut (Hamıbıra seçimi, 2026-12-05;
 * GAME_DESIGN'da yok). Ölçüm: maç başına ortalama ~1,1 (0,25'te ~0,4).
 */
export const BIG_CHANCE_MIN_XG = 0.2;
/**
 * Özete giren en çok büyük fırsat (önce direkten dönen şutlar, sonra xG'si en yüksekler; sırası
 * maç saatine göre). Direkten dönen şut xG'si küçük olsa da fırsat sayılır (GAME_DESIGN › Direk).
 */
export const BIG_CHANCE_MAX = 3;

export type HighlightKind = "goal" | "chance" | "brawl";

export interface HighlightMoment {
  kind: HighlightKind;
  /** Olayın maç saati (sn): golde gol olayı, fırsatta şut, kavgada kavga olayı. */
  t: number;
  minute: number;
  /** Eklenen sürenin dakikası ("90+2" → 2); normal sürede yok. */
  added?: number;
  /** Golü atan (yararlanan) takım, şutu çeken takım ya da kavgayı başlatanın takımı. */
  side: Side;
  /** Golü atan, şutu çeken ya da kavgayı başlatan. */
  playerId: string | null;
  /** Golden sonraki skor (yalnızca golde). */
  score?: { home: number; away: number };
  /** Kendi kalesine gol mü (yalnızca golde). */
  ownGoal?: boolean;
  /** Şutun xG'si ve sonucu (yalnızca fırsatta). */
  xg?: number;
  distance?: number;
  outcome?: "save" | "block" | "miss";
  /** Şut direğe çarptı (yalnızca fırsatta, sonucu `miss`). */
  woodwork?: Woodwork;
}

/** Olayın eklenen süre dakikası, varsa. */
const addedOf = (e: MatchEvent) => (e.added ? { added: e.added } : {});

const OUTCOMES = new Set<MatchEvent["type"]>(["goal", "save", "block", "miss"]);

/** Maçın özet anları, maç saatine göre sıralı. Olaylardan çıkarılır, rastgelelik yoktur. */
export type HighlightMode = "short" | "extended" | "all";
function fromShot(e: MatchEvent) {
  if (!e.side || !e.snapshot) return {};
  const [x, z] = e.snapshot.ball;
  return {
    distance: Math.hypot((e.side === "home" ? PITCH_LENGTH : 0) - x, z - PITCH_WIDTH / 2) / 10,
  };
}

export function highlightMoments(
  events: MatchEvent[],
  mode: HighlightMode = "short",
): HighlightMoment[] {
  const out: HighlightMoment[] = [];
  const chances: HighlightMoment[] = [];
  const scoringShots = new Map<MatchEvent, MatchEvent>();
  const score = { home: 0, away: 0 };
  events.forEach((e, k) => {
    if (!e.side) return;
    if (e.type === "goal") {
      score[e.side]++;
      const shot = scoringShots.get(e);
      if (mode === "all" && !shot) return;
      out.push({
        kind: "goal",
        ...(shot && shot.side === e.side && mode !== "short" ? fromShot(shot) : {}),
        t: e.t,
        minute: e.minute,
        ...addedOf(e),
        side: e.side,
        playerId: e.playerId,
        score: { ...score },
        ...(events[k - 1]?.type === "ownGoal" ? { ownGoal: true } : {}),
      });
    } else if (e.type === "brawl" && mode !== "all") {
      out.push({
        kind: "brawl",
        t: e.t,
        minute: e.minute,
        ...addedOf(e),
        side: e.side,
        playerId: e.playerId,
      });
    } else if (e.type === "shot" && (mode !== "short" || e.xg !== null)) {
      const next = events
        .slice(k + 1, k + 4)
        .find((n) => OUTCOMES.has(n.type) || n.type === "shot");
      if (next?.type === "goal") {
        scoringShots.set(next, e);
        return;
      }
      const woodwork = next?.type === "miss" ? next.woodwork : undefined;
      if (mode === "short" && (e.xg ?? 0) < BIG_CHANCE_MIN_XG && !woodwork) return;
      const outcome =
        next?.type === "save" || next?.type === "block"
          ? next.type
          : next?.type === "miss"
            ? "miss"
            : undefined;
      chances.push({
        kind: "chance",
        ...(mode !== "short" ? fromShot(e) : {}),
        t: e.t,
        minute: e.minute,
        ...addedOf(e),
        side: e.side,
        playerId: e.playerId,
        xg: e.xg ?? undefined,
        outcome,
        ...(woodwork ? { woodwork } : {}),
      });
    }
  });
  if (mode === "all") return [...out, ...chances].sort((a, b) => a.t - b.t);
  if (mode === "extended") {
    // İki takımın da kurtarılan şutları ve direkler; ayrıca en değerli iki deneme.
    const extra = { home: 0, away: 0 };
    const ranked = [...chances].sort((a, b) => (b.xg ?? 0) - (a.xg ?? 0) || a.t - b.t);
    for (const shot of ranked) {
      if (shot.woodwork || shot.outcome === "save" || (shot.xg ?? 0) >= BIG_CHANCE_MIN_XG)
        out.push(shot);
      else if (extra[shot.side] < 2) {
        extra[shot.side]++;
        out.push(shot);
      }
    }
    return out.sort((a, b) => a.t - b.t);
  }
  const best = [...chances]
    .sort((a, b) => Number(!!b.woodwork) - Number(!!a.woodwork) || b.xg! - a.xg! || a.t - b.t)
    .slice(0, BIG_CHANCE_MAX);
  return [...out, ...best].sort((a, b) => a.t - b.t);
}

const OUTCOME_LABELS: Record<NonNullable<HighlightMoment["outcome"]>, string> = {
  save: "kaleci çıkardı",
  block: "savunma engelledi",
  miss: "auta gitti",
};

const WOODWORK_LABELS: Record<Woodwork, string> = {
  post: "direkten döndü",
  bar: "üst direkten döndü",
};

/** Anın kısa yazısı: "23' Gol: Ali Yılmaz (1-0)", "41' Büyük fırsat: … (xG 0,45), kaleci çıkardı". */
export function momentLabel(m: HighlightMoment, nameOf: (id: string | null) => string): string {
  const who = nameOf(m.playerId);
  const at = formatMatchMinute(m);
  switch (m.kind) {
    case "goal":
      return `${at} Gol: ${who}${m.ownGoal ? " (k.k.)" : ""} (${m.score!.home}-${m.score!.away})`;
    case "chance": {
      const result = m.woodwork
        ? WOODWORK_LABELS[m.woodwork]
        : m.outcome
          ? OUTCOME_LABELS[m.outcome]
          : "";
      const quality = m.xg === undefined ? "" : ` (xG ${m.xg.toFixed(2).replace(".", ",")})`;
      const title = m.woodwork || (m.xg ?? 0) >= BIG_CHANCE_MIN_XG ? "Büyük fırsat" : "Şut";
      return `${at} ${title}: ${who}${quality}${result ? ", " + result : ""}`;
    }
    case "brawl":
      return `${at} Kavga: ${who} başlattı`;
  }
}
