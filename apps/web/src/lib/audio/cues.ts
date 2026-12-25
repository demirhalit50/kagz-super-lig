import type { MatchEvent } from "@kagz/shared";

/**
 * Maç ekranında çalan kısa sesler (GAME_DESIGN › Ses ve müzik). Hepsi tarayıcıda üretilir
 * (`synth.ts`); yalnızca golün alkışı bir ses dosyasıdır.
 */
export type Cue =
  /** Faul, ofsayt: kısa düdük. */
  | "whistleShort"
  /** Başlama vuruşu (maç, ikinci yarı ve golden sonra): tek uzun düdük. */
  | "whistleStart"
  /** Penaltı: sert, uzun düdük. */
  | "whistlePenalty"
  /** Devre arası: iki düdük. */
  | "whistleHalfTime"
  /** Maç sonu: üç düdük ve alkış. */
  | "whistleFullTime"
  /** Gol: tribün coşkusu ve alkış. */
  | "goal"
  /** Deplasman golü: ev sahibi tribünü susar, uzaktan küçük bir sevinç gelir. */
  | "goalAway"
  /** Küçük fırsat kaçtı: kısık, kısa bir "of". */
  | "sigh"
  /** Zayıf şut kurtarıldı: kısa, hafif alkış. */
  | "clap"
  /** Kurtarılan iyi / çok net fırsat: "ooo" ve kaleciye alkış. */
  | "save"
  | "bigSave"
  /** Kaçan iyi fırsat: tribünden "ooo". */
  | "chance"
  /** Direk ya da çok net fırsat: daha uzun, daha yüksek "ooo". */
  | "bigChance"
  /** Kırmızı kart, kavga: tribün dalgalanır. */
  | "uproar";

/** Bu xG'den büyük şut kaçınca ya da kurtarılınca tribün "ooo" der (altında kısık tepki). */
export const CHANCE_XG = 0.2;
/** Bu xG'den büyük şut kurtarılınca tepki "büyük fırsat" olur. */
export const BIG_CHANCE_XG = 0.35;
/**
 * Bir güncellemede bundan çok olay geçildiyse kullanıcı zaman çubuğuyla atlamış (ya da sekme
 * arkadan dönmüş) sayılır: aradaki olaylar seslendirilmez.
 */
export const MAX_CUE_STEP = 8;

/** Şutun sonucundan (kurtarış, auta giden) geriye doğru o şutun xG'si; bulunamazsa 0. */
function shotXgBefore(events: readonly MatchEvent[], index: number): number {
  for (let i = index - 1; i >= Math.max(0, index - 3); i--) {
    const e = events[i]!;
    if (e.type === "shot") return e.xg ?? 0;
  }
  return 0;
}

/** `events[index]` için çalacak ses (yoksa null). */
export function cueForEvent(events: readonly MatchEvent[], index: number): Cue | null {
  const e = events[index];
  if (!e) return null;
  switch (e.type) {
    case "kickoff":
      return "whistleStart";
    case "foul":
    case "offside":
      return "whistleShort";
    case "penalty":
      return "whistlePenalty";
    case "halfTime":
      return "whistleHalfTime";
    case "fullTime":
      return "whistleFullTime";
    case "goal":
      return e.side === "away" ? "goalAway" : "goal";
    case "redCard":
    case "brawl":
      return "uproar";
    case "miss": {
      if (e.woodwork) return "bigChance";
      return shotXgBefore(events, index) >= CHANCE_XG ? "chance" : "sigh";
    }
    case "save": {
      const xg = shotXgBefore(events, index);
      if (xg >= BIG_CHANCE_XG) return "bigSave";
      return xg >= CHANCE_XG ? "save" : "clap";
    }
    default:
      return null;
  }
}

/**
 * Açılan olay sayısı `from`dan `to`ya çıkınca çalacak sesler (2D maç ekranı). Geri gidişte ya da
 * büyük atlamada boştur.
 */
export function cuesBetween(events: readonly MatchEvent[], from: number, to: number): Cue[] {
  if (to <= from || to - from > MAX_CUE_STEP) return [];
  const cues: Cue[] = [];
  for (let i = from; i < to; i++) {
    const c = cueForEvent(events, i);
    if (c) cues.push(c);
  }
  return cues;
}

/** Maç saati bundan çok ilerlediyse (sn) atlama sayılır (3D tekrar). */
export const MAX_CUE_SECONDS = 2;

/** Maç saati `fromT`den `toT`ye (fromT < e.t ≤ toT) ilerlerken çalacak sesler (3D tekrar). */
export function cuesInWindow(events: readonly MatchEvent[], fromT: number, toT: number): Cue[] {
  if (toT <= fromT || toT - fromT > MAX_CUE_SECONDS) return [];
  const cues: Cue[] = [];
  events.forEach((e, i) => {
    if (e.t > fromT && e.t <= toT) {
      const c = cueForEvent(events, i);
      if (c) cues.push(c);
    }
  });
  return cues;
}
