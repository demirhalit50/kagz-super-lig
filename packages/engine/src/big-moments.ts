import type { MatchEvent, MatchRatings, Score, Side } from "@kagz/shared";
import { computeCurrentAbility } from "./ability";
import type { Rng } from "./rng";
import type { EngineTeam } from "./types";

/**
 * Büyük anlar (GAME_DESIGN › Gelişim, yaşlanma ve büyük anlar). Kritik bir anda belirleyici olan
 * genç oyuncunun potansiyeli belli bir şansla kalıcı olarak artar:
 *
 * | An                                              | Önem |
 * | ----------------------------------------------- | ---- |
 * | Şampiyonluğu getiren gol ya da kurtarış         | 1,0  |
 * | 85. dakikadan sonra kazandıran gol              | 0,7  |
 * | Kendinden çok güçlü rakibe karşı kazandıran gol | 0,6  |
 * | Hat-trick ya da maçın oyuncusu (puan 9+)        | 0,3  |
 *
 * `ihtimal = 0,25 × önem × Y_yaş × (1 + zayıf takım bonusu)`; artış potansiyele +2 … +5.
 *
 * Saf fonksiyonlar: anlar maçın olaylarından çıkarılır, maçın sonucunu etkilemez. Şampiyonluğun bu
 * maçla kesinleşip kesinleşmediğini (puan tablosu) ve kariyer sınırını sunucu bilir. Sayılar
 * sunucuda `settings` › `bigMoments.*` içindedir.
 */
export type BigMomentKind =
  "titleGoal" | "titleSave" | "lateWinner" | "giantKilling" | "hatTrick" | "starPerformance";

export interface BigMomentRules {
  /** Formüldeki sabit (0,25). */
  baseChance: number;
  importance: { title: number; lateWinner: number; giantKilling: number; performance: number };
  /** Kazandıran gol bu dakikadan SONRA atıldıysa "son dakika golü" sayılır. */
  lateMinute: number;
  /** Maçın oyuncusunun büyük an sayılması için en az puan. */
  starRating: number;
  /** "Kendinden çok güçlü rakip": rakibin ilk 11 ortalama MY'si en az bu kadar yüksek. */
  strongerGap: number;
  /** Şampiyonluk maçında bu dakikadan sonra yapılan, sonucu koruyan kurtarış sayılır. */
  titleSaveMinute: number;
  /** Yaş çarpanı: `fullTo` yaşına kadar 1, `halfTo` yaşına kadar `halfFactor`, sonrası 0. */
  age: { fullTo: number; halfTo: number; halfFactor: number };
  /** Zayıf takım bonusu: MY farkı `fullGap`'e vardığında `max`; arası doğrusal. */
  underdog: { max: number; fullGap: number };
  /** Potansiyel artışı (iki uç dahil). */
  gain: { min: number; max: number };
  /** Oyuncu başına kariyer boyunca en fazla. */
  careerMax: number;
}

export const DEFAULT_BIG_MOMENT_RULES: BigMomentRules = {
  baseChance: 0.25,
  importance: { title: 1, lateWinner: 0.7, giantKilling: 0.6, performance: 0.3 },
  lateMinute: 85,
  starRating: 9,
  // "Çok güçlü rakip" eşiği, kurtarışın dakikası ve bonusun tam farkı: GAME_DESIGN › Büyük anlar › Tanımlar.
  strongerGap: 5,
  titleSaveMinute: 75,
  age: { fullTo: 21, halfTo: 23, halfFactor: 0.5 },
  underdog: { max: 0.5, fullGap: 10 },
  gain: { min: 2, max: 5 },
  careerMax: 2,
};

/** Hat-trick: bir oyuncunun aynı maçta attığı gol sayısı. */
const HAT_TRICK = 3;

export interface BigMomentMatch {
  score: Score;
  /** Maçın bütün olayları, sırasıyla (kendi kalesine gol bir önceki olaydan anlaşılır). */
  events: readonly Pick<MatchEvent, "type" | "side" | "playerId" | "minute">[];
  ratings: MatchRatings;
  playerOfTheMatchId: string | null;
  /** İki takımın ilk 11'inin ortalama MY'si (`lineupStrength`). */
  strength: { home: number; away: number };
  /** Şampiyonluğu bu maçla kesinleşen taraf; yoksa null. */
  title: Side | null;
}

export interface BigMoment {
  playerId: string;
  side: Side;
  kind: BigMomentKind;
  importance: number;
  /** Anın dakikası (gol, kurtarış, üçüncü gol); maçın oyuncusunda null. */
  minute: number | null;
}

const other = (side: Side): Side => (side === "home" ? "away" : "home");

/** İlk 11'in ortalama MY'si: "zayıf takım" ve "çok güçlü rakip" bununla ölçülür. */
export function lineupStrength(team: EngineTeam): number {
  const byId = new Map(team.players.map((p) => [p.id, p]));
  let sum = 0;
  let count = 0;
  for (const slot of team.tactic.lineup) {
    const p = byId.get(slot.playerId);
    if (!p) continue;
    sum += computeCurrentAbility(p.attributes, p.position);
    count++;
  }
  return count === 0 ? 0 : sum / count;
}

/**
 * Maçtaki büyük an adayları. Oyuncu başına en çok bir an döner (önemi en yüksek olan).
 *
 * - **Kazandıran gol:** kazanan takımın, rakibin toplam golünden bir fazlasına ulaştığı gol
 *   (3–1'de ikinci gol). Kendi kalesine gol kimseye yazılmaz.
 * - **Şampiyonluğu getiren gol:** şampiyonluğun kesinleştiği maçta kazandıran gol; maç berabere
 *   bittiyse takımın son golü.
 * - **Şampiyonluğu getiren kurtarış:** aynı maçta kalecinin, `titleSaveMinute`'ten sonra ve
 *   takımı en çok bir farkla öndeyken (ya da berabere / gerideyken) yaptığı ilk kurtarış; takım
 *   maçı kaybetmediyse.
 */
export function detectBigMoments(match: BigMomentMatch, rules: BigMomentRules): BigMoment[] {
  const { score, events, strength, title } = match;
  const I = rules.importance;
  const found = new Map<string, BigMoment>();
  const offer = (m: BigMoment) => {
    const prev = found.get(m.playerId);
    if (!prev || m.importance > prev.importance) found.set(m.playerId, m);
  };

  const goals: { side: Side; scorer: string | null; minute: number }[] = [];
  const saves: { side: Side; keeper: string; minute: number; margin: number }[] = [];
  const running: Score = { home: 0, away: 0 };
  events.forEach((e, k) => {
    if (!e.side) return;
    if (e.type === "goal") {
      const own = events[k - 1]?.type === "ownGoal";
      goals.push({ side: e.side, scorer: own ? null : e.playerId, minute: e.minute });
      running[e.side]++;
    } else if (e.type === "save" && e.playerId) {
      saves.push({
        side: e.side,
        keeper: e.playerId,
        minute: e.minute,
        margin: running[e.side] - running[other(e.side)],
      });
    }
  });
  const goalsOf = (side: Side) => goals.filter((g) => g.side === side);

  const winner: Side | null =
    score.home > score.away ? "home" : score.away > score.home ? "away" : null;

  if (winner) {
    const decisive = goalsOf(winner)[score[other(winner)]];
    if (decisive?.scorer) {
      const base = { playerId: decisive.scorer, side: winner, minute: decisive.minute };
      if (title === winner) offer({ ...base, kind: "titleGoal", importance: I.title });
      if (decisive.minute > rules.lateMinute) {
        offer({ ...base, kind: "lateWinner", importance: I.lateWinner });
      }
      if (strength[other(winner)] - strength[winner] >= rules.strongerGap) {
        offer({ ...base, kind: "giantKilling", importance: I.giantKilling });
      }
    }
  } else if (title) {
    const last = goalsOf(title).at(-1);
    if (last?.scorer) {
      offer({
        playerId: last.scorer,
        side: title,
        kind: "titleGoal",
        importance: I.title,
        minute: last.minute,
      });
    }
  }

  if (title && winner !== other(title)) {
    const save = saves.find(
      (s) => s.side === title && s.minute > rules.titleSaveMinute && s.margin <= 1,
    );
    if (save) {
      offer({
        playerId: save.keeper,
        side: title,
        kind: "titleSave",
        importance: I.title,
        minute: save.minute,
      });
    }
  }

  const tally = new Map<string, number>();
  for (const g of goals) {
    if (!g.scorer) continue;
    const n = (tally.get(g.scorer) ?? 0) + 1;
    tally.set(g.scorer, n);
    if (n === HAT_TRICK) {
      offer({
        playerId: g.scorer,
        side: g.side,
        kind: "hatTrick",
        importance: I.performance,
        minute: g.minute,
      });
    }
  }

  const star = match.playerOfTheMatchId;
  if (star) {
    for (const side of ["home", "away"] as const) {
      const entry = match.ratings[side].find((r) => r.playerId === star);
      if (entry && entry.rating >= rules.starRating) {
        offer({
          playerId: star,
          side,
          kind: "starPerformance",
          importance: I.performance,
          minute: null,
        });
      }
    }
  }

  return [...found.values()];
}

/** Yaş çarpanı (Y): genç oyuncu tam, 22–23 yaş yarım, sonrası sıfır. */
export function bigMomentAgeFactor(age: number, rules: BigMomentRules): number {
  if (age <= rules.age.fullTo) return 1;
  return age <= rules.age.halfTo ? rules.age.halfFactor : 0;
}

/** Zayıf takım bonusu: takım rakibinden ne kadar zayıfsa o kadar yüksek (en fazla `max`). */
export function underdogBonus(own: number, opponent: number, rules: BigMomentRules): number {
  const gap = opponent - own;
  if (gap <= 0) return 0;
  if (rules.underdog.fullGap <= 0) return rules.underdog.max;
  return Math.min(1, gap / rules.underdog.fullGap) * rules.underdog.max;
}

/** `ihtimal = taban × önem × Y_yaş × (1 + zayıf takım bonusu)`. */
export function bigMomentChance(
  moment: { importance: number; age: number; own: number; opponent: number },
  rules: BigMomentRules,
): number {
  const chance =
    rules.baseChance *
    moment.importance *
    bigMomentAgeFactor(moment.age, rules) *
    (1 + underdogBonus(moment.own, moment.opponent, rules));
  return Math.max(0, Math.min(1, chance));
}

/** Zar: an tutarsa potansiyel artışı (+2 … +5), tutmazsa null. */
export function rollBigMoment(rng: Rng, chance: number, rules: BigMomentRules): number | null {
  if (!rng.chance(chance)) return null;
  return rng.int(rules.gain.min, rules.gain.max);
}
