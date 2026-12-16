import { formatMatchMinute, type MatchEvent, type Side, type Woodwork } from "@kagz/shared";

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
  outcome?: "save" | "block" | "miss";
  /** Şut direğe çarptı (yalnızca fırsatta, sonucu `miss`). */
  woodwork?: Woodwork;
}

/** Olayın eklenen süre dakikası, varsa. */
const addedOf = (e: MatchEvent) => (e.added ? { added: e.added } : {});

const OUTCOMES = new Set<MatchEvent["type"]>(["goal", "save", "block", "miss"]);

/** Maçın özet anları, maç saatine göre sıralı. Olaylardan çıkarılır, rastgelelik yoktur. */
export function highlightMoments(events: MatchEvent[]): HighlightMoment[] {
  const out: HighlightMoment[] = [];
  const chances: HighlightMoment[] = [];
  const score = { home: 0, away: 0 };
  events.forEach((e, k) => {
    if (!e.side) return;
    if (e.type === "goal") {
      score[e.side]++;
      out.push({
        kind: "goal",
        t: e.t,
        minute: e.minute,
        ...addedOf(e),
        side: e.side,
        playerId: e.playerId,
        score: { ...score },
        ...(events[k - 1]?.type === "ownGoal" ? { ownGoal: true } : {}),
      });
    } else if (e.type === "brawl") {
      out.push({
        kind: "brawl",
        t: e.t,
        minute: e.minute,
        ...addedOf(e),
        side: e.side,
        playerId: e.playerId,
      });
    } else if (e.type === "shot" && e.xg !== null) {
      const next = events
        .slice(k + 1, k + 4)
        .find((n) => OUTCOMES.has(n.type) || n.type === "shot");
      if (next?.type === "goal") return;
      const woodwork = next?.type === "miss" ? next.woodwork : undefined;
      if (e.xg < BIG_CHANCE_MIN_XG && !woodwork) return;
      const outcome = next?.type === "save" || next?.type === "block" ? next.type : "miss";
      chances.push({
        kind: "chance",
        t: e.t,
        minute: e.minute,
        ...addedOf(e),
        side: e.side,
        playerId: e.playerId,
        xg: e.xg,
        outcome,
        ...(woodwork ? { woodwork } : {}),
      });
    }
  });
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
    case "chance":
      return `${at} Büyük fırsat: ${who} (xG ${m.xg!.toFixed(2).replace(".", ",")}), ${
        m.woodwork ? WOODWORK_LABELS[m.woodwork] : OUTCOME_LABELS[m.outcome!]
      }`;
    case "brawl":
      return `${at} Kavga: ${who} başlattı`;
  }
}
