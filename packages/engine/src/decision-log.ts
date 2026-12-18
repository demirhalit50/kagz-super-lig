import type { MatchEventType, Side } from "@kagz/shared";
import { eventMinute, type MatchContext } from "./context";
import type { Action } from "./model";
import type { ChanceQuality } from "./modifiers";
import type { Zone } from "./zones";

/**
 * Karar kaydı (yalnızca ölçüm; `cli/audit.ts`).
 *
 * Her adımda topa sahip oyuncunun aksiyon seçimi (pas, uzun top, çalım, orta, şut), seçeneklerin
 * olasılıklarıyla ve adımın sonucuyla birlikte kaydedilir. Kayıt yalnızca `recordDecisions` içinde
 * açıktır; kapalıyken hiçbir şey yapılmaz. Açıkken de rastgele sayı tüketilmez ve maç durumu
 * değişmez: aynı seed aynı maçı verir (`decision-log.test.ts` sınar).
 */
export interface DecisionRecord {
  /** Geçen süre (sn) ve maç dakikası. */
  t: number;
  minute: number;
  side: Side;
  /** Topu taşıyan yuva (0 = kaleci). */
  slot: number;
  /** Topun bölgesi, topa sahip takımın bakışından. */
  zone: Zone;
  quality: ChanceQuality;
  counter: boolean;
  /** Seçeneklerin olasılıkları (toplam 1). */
  probs: Record<Action, number>;
  action: Action;
  /** Karar anında topun yeri (mutlak, desimetre; motorun top kaydından). */
  ball: [number, number];
  /** Adımdan sonra. */
  after: {
    t: number;
    /** Top hâlâ aynı takımda mı (olay akışına göre; şut sonrası kaleci topu tutarsa false). */
    kept: boolean;
    slot: number;
    zone: Zone;
    ball: [number, number];
    /** Adım boyunca yazılan olaylar ve ilkinin `MatchResult.events` sırası (`seq`). */
    events: MatchEventType[];
    firstEvent: number;
  };
}

interface Pending {
  t: number;
  minute: number;
  side: Side;
  slot: number;
  zone: Zone;
  quality: ChanceQuality;
  counter: boolean;
  ball: [number, number];
  eventsAt: number;
  probs: Record<Action, number> | null;
  action: Action | null;
}

let sink: DecisionRecord[] | null = null;
let pending: Pending | null = null;

/** `fn` çalışırken yapılan bütün kararları kaydeder (iç içe çağrılamaz). */
export function recordDecisions<T>(fn: () => T): { result: T; decisions: DecisionRecord[] } {
  if (sink) throw new Error("recordDecisions iç içe çağrılamaz");
  const decisions: DecisionRecord[] = [];
  sink = decisions;
  pending = null;
  try {
    return { result: fn(), decisions };
  } finally {
    sink = null;
    pending = null;
  }
}

const lastBall = (c: MatchContext): [number, number] => {
  const k = c.keyframes[c.keyframes.length - 1];
  return k ? [k.x, k.y] : [0, 0];
};

/** Adım başı (`simulate.ts` › `play`): kayıt kapalıyken hiçbir şey yapmaz. */
export function beginDecision(c: MatchContext): void {
  if (!sink) return;
  pending = {
    t: c.t,
    minute: eventMinute(c.periods[c.periods.length - 1]!, c.t).minute,
    side: c.pos,
    slot: c.holder,
    zone: { ...c.zone },
    quality: c.quality,
    counter: c.counter > 0,
    ball: lastBall(c),
    eventsAt: c.pending.length,
    probs: null,
    action: null,
  };
}

/** Seçicinin ağırlıkları ve seçimi (`actions.ts` › `step`). */
export function noteChoice(weights: Record<Action, number>, action: Action): void {
  if (!sink || !pending) return;
  let total = 0;
  for (const k in weights) total += weights[k as Action];
  const probs = { ...weights };
  for (const k in probs) probs[k as Action] = total > 0 ? probs[k as Action] / total : 0;
  pending.probs = probs;
  pending.action = action;
}

/** Adım sonu: kaydı tamamlar. */
export function endDecision(c: MatchContext): void {
  if (!sink || !pending) return;
  const p = pending;
  pending = null;
  if (!p.probs || !p.action) return;
  sink.push({
    t: p.t,
    minute: p.minute,
    side: p.side,
    slot: p.slot,
    zone: p.zone,
    quality: p.quality,
    counter: p.counter,
    probs: p.probs,
    action: p.action,
    ball: p.ball,
    after: {
      t: c.t,
      kept: c.pos === p.side,
      slot: c.holder,
      zone: { ...c.zone },
      ball: lastBall(c),
      events: c.pending.slice(p.eventsAt).map((e) => e.type),
      firstEvent: p.eventsAt,
    },
  });
}
