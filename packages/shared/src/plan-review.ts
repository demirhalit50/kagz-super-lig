import { z } from "zod";
import { IdSchema } from "./common";
import { liveFirstHalfEnd, liveOrderTime, type LiveTacticOrder } from "./live-tactic";
import { PITCH_LENGTH, type MatchEvent, type Side } from "./match";
import { formatMatchMinute, matchClock, matchPeriods } from "./match-clock";
import { SCENARIOS, type Scenario, type Tactic, type TeamInstructions } from "./tactic";

/**
 * "Planın tuttu mu?" kartı (Burak isteği, 2026-12-24; GAME_DESIGN › Analist › Planın tuttu mu?).
 * Kulübün oynadığı her ana ayar için maçta OLANI sayar: seçilen ayara bakıp hüküm vermez. Yalnızca
 * herkese açık maç olayları ve kulübün kendi taktiği kullanılır; rakibin taktiği hiç okunmaz.
 * Hesaplar saf fonksiyondur; sunucu ve web mock'u aynısını kullanır.
 */

/** Sayım kuralları; sunucuda `settings` › `analyst.planReview` (varsayılanı budur). */
export const PlanRulesSchema = z.object({
  /** Analisti olmayan kulübe gösterilen satır sayısı (dengeden en uzak ayarlar). */
  basicRows: z.number().int().min(0).max(6),
  /** Ortalaması alınan önceki maç sayısı ve ortalamayı açan rapor seviyesi. */
  recentMatches: z.number().int().min(0).max(10),
  recentFromLevel: z.number().int().min(1).max(3),
  /** Satır, iki takımın sayıları bu orandan çok ayrışırsa artı ya da eksi sayılır. */
  clearRatio: z.number().min(1).max(10),
  /** Bu farkla ve üstüyle kaybeden takıma artı yazılmaz. */
  heavyLossGoals: z.number().int().min(1).max(10),
  /** Bundan kısa süren ayar dönemi ayrı gösterilmez (dakika). */
  minPhaseMinutes: z.number().min(0).max(45),
  /** Kendi yarısından bu sürede ceza sahasına inen ya da şut çeken rakip presi geçmiştir (sn). */
  pressBeatenSeconds: z.number().min(1).max(60),
  /** Kendi yarısında kazanılan topla son üçte bire bu sürede inmek kontradır (sn). */
  counterSeconds: z.number().min(1).max(60),
  /** Bundan çabuk kaybedilen top (sn). */
  quickLossSeconds: z.number().min(1).max(60),
});
export type PlanRules = z.infer<typeof PlanRulesSchema>;
export const DEFAULT_PLAN_RULES: PlanRules = {
  basicRows: 2,
  recentMatches: 5,
  recentFromLevel: 2,
  clearRatio: 1.5,
  heavyLossGoals: 3,
  minPhaseMinutes: 5,
  pressBeatenSeconds: 12,
  counterSeconds: 15,
  quickLossSeconds: 5,
};

export const PLAN_ROW_KEYS = [
  "pressing",
  "defensiveLine",
  "width",
  "passingStyle",
  "tempo",
  "counter",
] as const;
export const PlanRowKeySchema = z.enum(PLAN_ROW_KEYS);
export type PlanRowKey = z.infer<typeof PlanRowKeySchema>;

const Count = z.number().int().min(0);

const PlanMeasureSchema = z
  .object({
    label: z.string(),
    value: Count,
    /** Rakibin aynı maçtaki aynı sayısı. */
    opponent: Count,
    /** Kulübün önceki maçlarının ortalaması (Maç okuma yeterliyse ve maç varsa). */
    recent: z.number().min(0).nullable(),
  })
  .strict();
export type PlanMeasure = z.infer<typeof PlanMeasureSchema>;

const PlanPhaseSchema = z
  .object({
    /** "1'–60'" */
    minutes: z.string(),
    setting: z.string(),
    good: Count,
    bad: Count,
  })
  .strict();
export type PlanPhase = z.infer<typeof PlanPhaseSchema>;

export const PlanRowSchema = z
  .object({
    key: PlanRowKeySchema,
    title: z.string(),
    /** Ayarın değeri ("Yoğun"); maçta değiştiyse en uzun süre oynananı. */
    setting: z.string(),
    text: z.string(),
    good: PlanMeasureSchema,
    bad: PlanMeasureSchema,
    /** Rakiple kıyasta: lehe, aleyhe ya da belirgin fark yok. */
    tone: z.enum(["plus", "minus", "even"]),
    /** Ayar maçta değiştiyse (canlı emir ya da senaryo) dönem dönem sayılar; yoksa boş. */
    phases: z.array(PlanPhaseSchema),
  })
  .strict();
export type PlanRow = z.infer<typeof PlanRowSchema>;

export const PlanReviewSchema = z
  .object({
    fixtureId: IdSchema,
    clubId: IdSchema,
    /** Sonuca göre tek cümlelik çerçeve. */
    note: z.string(),
    rows: z.array(PlanRowSchema),
    /** Analist olsaydı görünecek satır sayısı. */
    hiddenRows: Count,
  })
  .strict();
export type PlanReview = z.infer<typeof PlanReviewSchema>;

// --- Olaylardan sayım ---

/** Sayım için gereken olay alanları (`ball`: olay anındaki top, `snapshot.ball`). */
export type PlanEvent = Pick<
  MatchEvent,
  "t" | "added" | "type" | "side" | "playerId" | "targetPlayerId"
> & { ball: readonly [number, number] | null };

export const toPlanEvent = (e: MatchEvent): PlanEvent => ({
  t: e.t,
  ...(e.added !== undefined ? { added: e.added } : {}),
  type: e.type,
  side: e.side,
  playerId: e.playerId,
  targetPlayerId: e.targetPlayerId,
  ball: e.snapshot.ball,
});

type FactKind =
  | "wonHigh" // rakip yarıda kapılan top
  | "wonPress" // rakip kaleye yakın üçte birde kapılan top (presin asıl hedefi)
  | "breakthrough" // kendi yarısından hızla ceza sahasına iniş ya da şut (karşı pres geçildi)
  | "behind" // savunma arkasına yerini bulan top
  | "caughtOffside"
  | "boxShot"
  | "farShot"
  | "crossHit"
  | "crossMiss"
  | "passHit"
  | "passMiss"
  | "longHit"
  | "longMiss"
  | "attackShot" // şutla biten atak
  | "quickLoss"
  | "counterShot"
  | "counterOnly";
/** `side`: olayı yapan takım. */
export interface PlanFact {
  t: number;
  side: Side;
  kind: FactKind;
}

const LAST_THIRD = 2 / 3;
/** Ceza sahası çizgisi (16,5 m) ve genişliği (40,3 m), saha oranıyla. */
const BOX_X = 1 - 165 / PITCH_LENGTH;
const BOX_Y: readonly [number, number] = [340 - 201.5, 340 + 201.5];

const otherSide = (s: Side): Side => (s === "home" ? "away" : "home");
/** Topun, takımın kendi kalesinden rakip kaleye ilerleyişi (0–1). */
const progress = (e: PlanEvent, side: Side) =>
  side === "home" ? e.ball![0] / PITCH_LENGTH : 1 - e.ball![0] / PITCH_LENGTH;

/** Topa sahip takımı gösteren olaylar; diğerleri (kart, faul, değişiklik…) oyunu bölmez. */
const BALL_EVENTS: ReadonlySet<string> = new Set([
  "kickoff",
  "pass",
  "longBall",
  "dribble",
  "cross",
  "tackle",
  "interception",
  "freeKick",
  "corner",
  "shot",
  "save",
  "penalty",
  "throwIn",
  "goalKick",
  "longThrow",
]);
const SET_PIECES: ReadonlySet<string> = new Set(["corner", "freeKick", "penalty", "longThrow"]);
const WINS: ReadonlySet<string> = new Set(["tackle", "interception"]);

/** Olaylardan sayılabilir gerçekler (iki takım için). */
export function planFacts(events: readonly PlanEvent[], rules: PlanRules): PlanFact[] {
  const facts: PlanFact[] = [];
  const add = (t: number, side: Side, kind: FactKind) => facts.push({ t, side, kind });
  for (const e of events) if (e.type === "offside" && e.side) add(e.t, e.side, "caughtOffside");

  const ball = events.filter((e) => e.side && e.ball && BALL_EVENTS.has(e.type));
  interface Possession {
    side: Side;
    start: number;
    last: number;
    /** Açık oyunda, kendi yarısında kazanılan top. */
    wonDeep: boolean;
    /** Son kez kendi yarısında görüldüğü an. */
    ownHalfAt: number | null;
    broke: boolean;
    counter: boolean;
    shot: boolean;
  }
  let p: Possession | null = null;
  const close = (nextWon: boolean) => {
    if (!p) return;
    if (p.counter) add(p.last, p.side, p.shot ? "counterShot" : "counterOnly");
    // Topu rakibin kapmasıyla çabuk biten hücum.
    if (nextWon && !p.shot && p.last - p.start < rules.quickLossSeconds) {
      add(p.last, p.side, "quickLoss");
    }
  };
  ball.forEach((e, i) => {
    const side = e.side!;
    const next = ball[i + 1];
    const prev = ball[i - 1];
    const x = progress(e, side);
    if (WINS.has(e.type)) {
      // Top taca ya da kornere çıktıysa kazanılmış sayılmaz: top rakipte kalır.
      if (
        next &&
        next.side !== side &&
        ["throwIn", "corner", "longThrow", "freeKick"].includes(next.type)
      )
        return;
      if (x >= 0.5) add(e.t, side, "wonHigh");
      if (x >= 2 / 3) add(e.t, side, "wonPress");
    }
    if (!p || p.side !== side) {
      close(WINS.has(e.type));
      p = {
        side,
        start: e.t,
        last: e.t,
        wonDeep: WINS.has(e.type) && x < 0.5,
        ownHalfAt: null,
        broke: false,
        counter: false,
        shot: false,
      };
    }
    p.last = e.t;
    if (x < 0.5) p.ownHalfAt = e.t;
    else if (
      !p.broke &&
      p.ownHalfAt !== null &&
      e.t - p.ownHalfAt <= rules.pressBeatenSeconds &&
      !SET_PIECES.has(e.type) &&
      (x >= BOX_X || e.type === "shot")
    ) {
      p.broke = true;
      add(e.t, side, "breakthrough");
    }
    if (x >= LAST_THIRD && p.wonDeep && e.t - p.start <= rules.counterSeconds) p.counter = true;

    if (e.type === "pass" || e.type === "longBall") {
      const hit = e.targetPlayerId !== null;
      add(e.t, side, hit ? "passHit" : "passMiss");
      if (e.type === "longBall") add(e.t, side, hit ? "longHit" : "longMiss");
      if (hit && x < LAST_THIRD && next?.side === side && progress(next, side) >= BOX_X) {
        add(e.t, side, "behind");
      }
    } else if (e.type === "cross" && prev?.type !== "corner" && prev?.type !== "freeKick") {
      add(e.t, side, e.targetPlayerId !== null ? "crossHit" : "crossMiss");
    } else if (e.type === "shot") {
      if (!p.shot) add(e.t, side, "attackShot");
      p.shot = true;
      if (prev?.type !== "penalty") {
        const y = e.ball![1];
        add(e.t, side, x >= BOX_X && y >= BOX_Y[0] && y <= BOX_Y[1] ? "boxShot" : "farShot");
      }
    }
  });
  close(false);
  return facts;
}

/** Kayıt sayım için yeterli mi (eski maç: olaylar ya da top yeri eksik). */
export function hasPlanRecord(events: readonly PlanEvent[]): boolean {
  const passes = events.filter((e) => e.type === "pass");
  return passes.length >= 50 && passes.every((e) => e.ball !== null);
}

// --- Kendi taktiğinin maç içindeki seyri ---

export interface PlanInstructionsAt {
  t: number;
  instructions: TeamInstructions;
}

/**
 * Kulübün talimatlarının seyri: maç öncesi taktik, devreye giren canlı emirler ve (canlı emir
 * verilmediyse) `tacticChange` olaylarındaki senaryolar. Senaryo, motorla aynı öncelikle bulunur.
 */
export function planTimeline(
  tactic: Tactic,
  side: Side,
  orders: readonly LiveTacticOrder[],
  events: readonly PlanEvent[],
): PlanInstructionsAt[] {
  const firstHalfEnd = liveFirstHalfEnd(events);
  const periods = matchPeriods(events);
  const live = orders
    .filter((o) => o.side === side && o.change)
    .map((o) => ({ t: liveOrderTime(o, firstHalfEnd), change: o.change! }))
    .sort((a, b) => a.t - b.t);
  const out: PlanInstructionsAt[] = [{ t: 0, instructions: tactic.instructions }];
  const defined = (k: Scenario) =>
    Object.keys(tactic.scenarios?.[k] ?? {}).length > 0 ||
    (tactic.substitutions?.[k]?.length ?? 0) > 0 ||
    tactic.scenarioShapes?.[k] !== undefined;
  let diff = 0;
  let early = false;
  let sentOff = 0;
  for (const e of events) {
    if (live[0] && e.t >= live[0].t) break;
    const minute = matchClock(e.t, periods).seconds / 60;
    if (e.type === "goal") {
      diff += e.side === side ? 1 : -1;
      if (e.side !== side && minute < 20) early = true;
    } else if (e.type === "redCard" && e.side === side) sentOff++;
    else if (e.type === "tacticChange" && e.side === side) {
      const fits: Record<Scenario, boolean> = {
        downToTen: sentOff > 0,
        drawingLate: diff === 0 && minute >= 75,
        concededEarly: early && diff < 0 && minute < 45,
        losing: diff < 0,
        winning: diff > 0,
      };
      const order: Scenario[] = ["downToTen", "drawingLate", "concededEarly", "losing", "winning"];
      const active = order.find((k) => SCENARIOS.includes(k) && fits[k] && defined(k));
      out.push({
        t: e.t,
        instructions: {
          ...tactic.instructions,
          ...(active ? tactic.scenarios?.[active] : undefined),
        } as TeamInstructions,
      });
    }
  }
  for (const o of live) {
    if (o.change.instructions) out.push({ t: o.t, instructions: o.change.instructions });
  }
  return out;
}

// --- Satırlar ---

type Variant = {
  good: { label: string; kind: FactKind; by: "own" | "opponent" };
  bad: { label: string; kind: FactKind; by: "own" | "opponent" };
  /** Artı / eksi yalnızca kötü sayıya göre (iyi sayının çokluğu tek başına iyi değilse). */
  badOnly?: boolean;
  text: (good: number, bad: number) => { good: string; bad: string };
};

const times = (n: number, did: string, never: string) => (n === 0 ? never : `${n} ${did}`);

const VARIANTS = {
  pressing: {
    good: { label: "önde kaptığın top", kind: "wonPress", by: "own" },
    bad: { label: "presin geçildi", kind: "breakthrough", by: "opponent" },
    text: (g, b) => ({
      good: g === 0 ? "önde hiç top kapamadın" : `önde ${g} top kaptın`,
      bad: times(b, "kez presi geçip arkana sarktılar", "presini geçip arkana sarkamadılar"),
    }),
  },
  highLine: {
    good: { label: "ofsayta düşürdün", kind: "caughtOffside", by: "opponent" },
    bad: { label: "arkana atılan top", kind: "behind", by: "opponent" },
    text: (g, b) => ({
      good: times(g, "kez ofsayta düşürdün", "hiç ofsayta düşüremedin"),
      bad: times(b, "top savunmanın arkasına indi", "savunmanın arkasına top indiremediler"),
    }),
  },
  deepBlock: {
    good: { label: "dışarıdan şut", kind: "farShot", by: "opponent" },
    bad: { label: "ceza sahandan şut", kind: "boxShot", by: "opponent" },
    badOnly: true,
    text: (g, b) => ({
      good: times(g, "şutu dışarıdan çektiler", "dışarıdan hiç şut çekmediler"),
      bad: times(b, "şutu ceza sahandan çektiler", "ceza sahandan hiç şut çekemediler"),
    }),
  },
  width: {
    good: { label: "isabetli orta", kind: "crossHit", by: "own" },
    bad: { label: "boşa giden orta", kind: "crossMiss", by: "own" },
    text: (g, b) => ({
      good: times(g, "ortan arkadaşını buldu", "hiçbir ortan arkadaşını bulmadı"),
      bad: times(b, "ortan boşa gitti", "boşa giden ortan olmadı"),
    }),
  },
  shortPass: {
    good: { label: "isabetli pas", kind: "passHit", by: "own" },
    bad: { label: "yarı sahanda kaptırdın", kind: "wonHigh", by: "opponent" },
    text: (g, b) => ({
      good: `${g} pasın yerini buldu`,
      bad: times(b, "topu kendi yarı sahanda kaptırdın", "kendi yarı sahanda top kaptırmadın"),
    }),
  },
  longPass: {
    good: { label: "isabetli uzun top", kind: "longHit", by: "own" },
    bad: { label: "boşa giden uzun top", kind: "longMiss", by: "own" },
    text: (g, b) => ({
      good: times(g, "uzun topun yerini buldu", "hiçbir uzun topun yerini bulmadı"),
      bad: times(b, "uzun topun boşa gitti", "boşa giden uzun topun olmadı"),
    }),
  },
  tempo: {
    good: { label: "şutla biten atak", kind: "attackShot", by: "own" },
    bad: { label: "çabuk kaybedilen top", kind: "quickLoss", by: "own" },
    text: (g, b) => ({
      good: times(g, "atağı şutla bitirdin", "hiçbir atağı şutla bitiremedin"),
      bad: times(b, "topu birkaç saniyede geri verdin", "topu hiç çabuk geri vermedin"),
    }),
  },
  counter: {
    good: { label: "şutla biten kontra", kind: "counterShot", by: "own" },
    bad: { label: "yarım kalan kontra", kind: "counterOnly", by: "own" },
    text: (g, b) => ({
      good: times(g, "kontran şutla bitti", "hiçbir kontran şutla bitmedi"),
      bad: times(b, "kontran yarım kaldı", "yarım kalan kontran olmadı"),
    }),
  },
} satisfies Record<string, Variant>;

const TITLES: Record<PlanRowKey, string> = {
  pressing: "Pres",
  defensiveLine: "Savunma hattı",
  width: "Genişlik",
  passingStyle: "Pas",
  tempo: "Tempo",
  counter: "Kontra",
};
const SETTING_NAMES: Record<Exclude<PlanRowKey, "counter">, [string, string, string]> = {
  pressing: ["Düşük", "Orta", "Yoğun"],
  defensiveLine: ["Derin", "Orta", "Yüksek"],
  width: ["Dar", "Orta", "Geniş"],
  passingStyle: ["Kısa", "Karışık", "Uzun"],
  tempo: ["Yavaş", "Orta", "Hızlı"],
};

/** Kontraya oynayan taktik: topu kazanınca hemen ileri ya da derin blok. */
const playsCounter = (i: TeamInstructions) =>
  i.transition === "direct" || (i.defensiveLine <= 2 && i.mentality <= 2);
const levelOf = (key: PlanRowKey, i: TeamInstructions): number =>
  key === "counter" ? (playsCounter(i) ? 5 : 3) : i[key];
const settingName = (key: PlanRowKey, level: number): string =>
  key === "counter"
    ? level > 3
      ? "Açık"
      : "Kapalı"
    : SETTING_NAMES[key][level <= 2 ? 0 : level === 3 ? 1 : 2];
const variantOf = (key: PlanRowKey, level: number): Variant =>
  key === "defensiveLine"
    ? level <= 2
      ? VARIANTS.deepBlock
      : VARIANTS.highLine
    : key === "passingStyle"
      ? level >= 4
        ? VARIANTS.longPass
        : VARIANTS.shortPass
      : VARIANTS[key];

/** Küçük sayılar (3'e 0 gibi) tek başına artı ya da eksi yazdırmasın diye iki yana da eklenir. */
const SMOOTH = 3;

const countFacts = (
  facts: readonly PlanFact[],
  m: Variant["good"],
  side: Side,
  from = 0,
  to = Infinity,
) => {
  const who = m.by === "own" ? side : otherSide(side);
  return facts.filter((f) => f.kind === m.kind && f.side === who && f.t >= from && f.t < to).length;
};

export interface PlanMatch {
  side: Side;
  events: readonly PlanEvent[];
}

/**
 * Kartın satırları. `level`: analistin rapor seviyesi, analist yoksa 0. Kayıt yetersizse null.
 * `recent`: kulübün önceki maçları (yetersiz kayıtlar atlanır).
 */
export function planReview(a: {
  side: Side;
  tactic: Tactic;
  orders: readonly LiveTacticOrder[];
  events: readonly PlanEvent[];
  goalsFor: number;
  goalsAgainst: number;
  level: 0 | 1 | 2 | 3;
  recent: readonly PlanMatch[];
  rules: PlanRules;
}): Pick<PlanReview, "note" | "rows" | "hiddenRows"> | null {
  const { side, rules } = a;
  if (!hasPlanRecord(a.events)) return null;
  const facts = planFacts(a.events, rules);
  const timeline = planTimeline(a.tactic, side, a.orders, a.events);
  const periods = matchPeriods(a.events);
  const end = Math.max(...a.events.map((e) => e.t)) + 1;
  const recent =
    a.level >= rules.recentFromLevel
      ? a.recent
          .filter((m) => hasPlanRecord(m.events))
          .map((m) => ({ side: m.side, facts: planFacts(m.events, rules) }))
      : [];
  const heavyLoss = a.goalsAgainst - a.goalsFor >= rules.heavyLossGoals;

  const rows: (PlanRow & { distance: number })[] = [];
  for (const key of PLAN_ROW_KEYS) {
    const phases = phasesOf(key, timeline, end, rules.minPhaseMinutes * 60);
    const longest = [...phases].sort((x, y) => y.to - y.from - (x.to - x.from))[0]!;
    const level = longest.level;
    // Kontra satırı yalnızca kontraya oynanan maçta.
    if (key === "counter" && !phases.some((p) => p.level > 3)) continue;
    const v = variantOf(key, level);
    const measure = (m: Variant["good"]): PlanMeasure => ({
      label: m.label,
      value: countFacts(facts, m, side),
      opponent: countFacts(facts, m, otherSide(side)),
      recent:
        recent.length > 0
          ? Math.round(
              (10 * recent.reduce((s, r) => s + countFacts(r.facts, m, r.side), 0)) / recent.length,
            ) / 10
          : null,
    });
    const good = measure(v.good);
    const bad = measure(v.bad);
    const badRatio = (bad.opponent + SMOOTH) / (bad.value + SMOOTH);
    const ratio = v.badOnly
      ? badRatio
      : ((good.value + SMOOTH) / (good.opponent + SMOOTH)) * badRatio;
    const tone =
      ratio >= rules.clearRatio && !heavyLoss
        ? "plus"
        : ratio <= 1 / rules.clearRatio
          ? "minus"
          : "even";
    rows.push({
      key,
      title: TITLES[key],
      setting: settingName(key, level),
      text: sentence(v.text(good.value, bad.value), good.value, bad.value, heavyLoss),
      good,
      bad,
      tone,
      phases:
        phases.length > 1
          ? phases.map((p) => ({
              minutes: `${formatMatchMinute(matchClock(p.from + 1, periods))}–${formatMatchMinute(matchClock(p.to - 1, periods))}`,
              setting: settingName(key, p.level),
              good: countFacts(facts, v.good, side, p.from, p.to),
              bad: countFacts(facts, v.bad, side, p.from, p.to),
            }))
          : [],
      distance: Math.max(...phases.map((p) => Math.abs(p.level - 3))),
    });
  }
  const shown =
    a.level > 0
      ? rows
      : [...rows].sort((x, y) => y.distance - x.distance).slice(0, rules.basicRows);
  const keys = new Set(shown.map((r) => r.key));
  return {
    note: planNote(a.goalsFor, a.goalsAgainst, heavyLoss),
    rows: rows.filter((r) => keys.has(r.key)).map(({ distance: _, ...row }) => row),
    hiddenRows: rows.length - shown.length,
  };
}

/** Ayarın aynı kaldığı dönemler; çok kısa dönem öncekine katılır. */
function phasesOf(key: PlanRowKey, timeline: PlanInstructionsAt[], end: number, min: number) {
  const out: { from: number; to: number; level: number }[] = [];
  timeline.forEach((s, i) => {
    const from = s.t;
    const to = timeline[i + 1]?.t ?? end;
    if (to <= from) return;
    const level = levelOf(key, s.instructions);
    const last = out.at(-1);
    if (last && (last.level === level || to - from < min)) last.to = to;
    else if (last && last.to - last.from < min) {
      last.to = to;
      last.level = level;
    } else out.push({ from, to, level });
  });
  return out.filter((p, i) => i === 0 || p.level !== out[i - 1]!.level || out.length === 1);
}

const upper = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

/** İki yönlü cümle: iki yanı da aynı şeyi söylüyorsa "ve", yoksa "ama"; ağır yenilgide önce kötü. */
function sentence(t: { good: string; bad: string }, good: number, bad: number, badFirst: boolean) {
  if (badFirst) return `${upper(t.bad)}; ${t.good}.`;
  const joiner = good > 0 === bad > 0 ? "ama" : "ve";
  return good === 0 && bad === 0
    ? `${upper(t.good)}; ${t.bad}.`
    : `${upper(t.good)} ${joiner} ${t.bad}.`;
}

function planNote(own: number, opp: number, heavyLoss: boolean): string {
  const score = `${own}-${opp}`;
  if (heavyLoss) return `${score} kaybettin; plan skora yetmedi. Maçta olanlar:`;
  if (own < opp) return `${score} kaybettin. Maçta olanlar:`;
  if (own > opp) return `${score} kazandın. Maçta olanlar:`;
  return `${score} berabere. Maçta olanlar:`;
}
