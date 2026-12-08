import {
  FLANK_LABELS,
  positionPenalty,
  type BenchEntry,
  type ConditionSample,
  type Flank,
  type LiveAdviceRules,
  type MatchEvent,
  type MatchLineups,
  type Position,
  type RevealedTactic,
  type Side,
  type TeamInstructions,
} from "@kagz/shared";

/**
 * Maç içi danışman (GAME_DESIGN › Analist › Maç içi danışman): rakibi okuma, devre arası,
 * yorgunluk ve kart önerileri. Saf hesaplar; kart `LiveAdvice.tsx`'te.
 *
 * Öneri hiçbir zaman yanlış değildir: zayıf danışman (`concreteFrom` altı) yalnızca gördüğünü
 * söyler, iyi danışman somut talimat ya da oyuncu önerir, çok iyi danışman (`boldFrom`) rakibin
 * tehlikeli kanadını ve oyuncusunu da söyler. Okuma eşikleri yalnızca sunum içindir (maçı
 * etkilemez).
 */

export interface Advisor {
  role: "Antrenör" | "Analist";
  name: string;
  /** 1–20. */
  rating: number;
}

const other = (s: Side): Side => (s === "home" ? "away" : "home");

/** Bölgenin bizim hücum yönümüze göre kanadı (0 sol) ve üçte biri (0 bizim savunma bölgemiz). */
const laneOf = (zone: number, us: Side) =>
  us === "home" ? Math.floor(zone / 3) : 2 - Math.floor(zone / 3);
const thirdOf = (zone: number, us: Side) => (us === "home" ? zone % 3 : 2 - (zone % 3));
const FLANK_BY_LANE: Flank[] = ["left", "center", "right"];

/** Ceza sahası dışından şut: motorda dışarıdan xG 0,005–0,03, içeriden 0,087 üstü. */
const LONG_SHOT_XG = 0.05;

/** Rakibin maçta görünen oyunu (o ana kadarki olaylardan). */
export interface OpponentRead {
  /** Uzun topların bütün paslara oranı (0–1). */
  longBallShare: number;
  crosses: number;
  /** Rakibin en çok geldiği kanat, bizim yönümüze göre ("sol kanadımız"); yoksa null. */
  dangerFlank: Flank | null;
  /** Rakibin bizim savunma bölgemizde top kazanması (müdahale + araya girme). */
  press: number;
  shots: number;
  longShots: number;
  /** Şut, orta ve asistle en çok öne çıkan rakip oyuncu; yoksa null. */
  dangerPlayerId: string | null;
}

export function readOpponent(events: readonly MatchEvent[], us: Side, t: number): OpponentRead {
  const them = other(us);
  let passes = 0;
  let longBalls = 0;
  let crosses = 0;
  let press = 0;
  let shots = 0;
  let longShots = 0;
  const lanes = [0, 0, 0];
  const threat = new Map<string, number>();
  const add = (id: string | null, n: number) => {
    if (id) threat.set(id, (threat.get(id) ?? 0) + n);
  };
  for (const e of events) {
    if (e.t > t) break;
    if (e.side !== them) continue;
    const z = e.zone;
    if (e.type === "pass") passes++;
    if (e.type === "longBall") longBalls++;
    if (e.type === "cross") {
      crosses++;
      if (z !== null) lanes[laneOf(z, us)]! += 2;
      add(e.playerId, 1);
    }
    if ((e.type === "tackle" || e.type === "interception") && z !== null && thirdOf(z, us) === 0) {
      press++;
    }
    if (e.type === "shot") {
      shots++;
      if ((e.xg ?? 0) < LONG_SHOT_XG) longShots++;
      if (z !== null) lanes[laneOf(z, us)]!++;
      add(e.playerId, 3);
    }
    if (e.type === "goal") add(e.targetPlayerId, 1);
  }
  const busiest = Math.max(...lanes);
  const dangerPlayerId = [...threat.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    longBallShare: passes + longBalls > 0 ? longBalls / (passes + longBalls) : 0,
    crosses,
    dangerFlank: busiest > 0 ? FLANK_BY_LANE[lanes.indexOf(busiest)]! : null,
    press,
    shots,
    longShots,
    dangerPlayerId,
  };
}

/**
 * Okuma eşikleri (yalnızca sunum; 15 dakikaya göre). Motorla ölçüldü (2026-12-08, 20. dakika):
 * uzun top payı %20 ve üstü rakibin pas stili 5 iken maçların %83'ünde, diğerlerinde %3–7'sinde.
 * Pres ve hücum anlayışı olaylardan güvenilir okunmaz; onlar yalnızca gözlem olarak söylenir.
 */
const READ = { longBallShare: 0.2, crosses: 5, press: 4.5, shots: 4, longShots: 1.5 } as const;

/** Rakibin bir özelliği: gözlem (her danışman söyler) ve varsa karşılığı (talimat değişikliği). */
interface Trait {
  seen: string;
  counter?: { text: string; delta: Partial<Record<keyof TeamInstructions, number>> };
}

/**
 * Okumadan çıkan özellikler, en güvenilir önce. Öneri yanlış olmasın diye karşılık yalnızca iki
 * kaynaktan gelir (GAME_DESIGN › Taktiklerin birbirini kesmesi):
 * - analistin gördüğü talimatlar: yoğun prese ya da yüksek hatta uzun top, hücumcu rakibe derin
 *   blok, dar savunana geniş oyun;
 * - maçta görülen ve bizim taktiğimizin zayıf kaldığı durum: uzun topa karşı yüksek hat, orta
 *   açan rakibe karşı dar savunma, bizim yarı sahamızda top kaybederken kısa pas.
 */
export function opponentTraits(
  read: OpponentRead,
  minutes: number,
  own: TeamInstructions,
  revealed: Partial<TeamInstructions> = {},
): Trait[] {
  const per15 = (n: number) => (n * 15) / Math.max(1, minutes);
  const out: Trait[] = [];
  const longBall = { text: "Arkaya uzun toplarla oynayalım.", delta: { passingStyle: 1 } };
  if ((revealed.pressing ?? 0) >= 4) {
    out.push({ seen: "Rakip yoğun pres yapıyor.", counter: longBall });
  } else if ((revealed.defensiveLine ?? 0) >= 4) {
    out.push({ seen: "Rakip savunma hattını yüksek tutuyor.", counter: longBall });
  }
  if ((revealed.mentality ?? 0) >= 4) {
    out.push({
      seen: "Rakip hücumcu oynuyor.",
      counter: {
        text: "Hattı geri çekip derin blokla kontra arayalım.",
        delta: { defensiveLine: -1, mentality: -1 },
      },
    });
  }
  if (revealed.width !== undefined && revealed.width <= 2) {
    out.push({
      seen: "Rakip dar savunuyor.",
      counter: { text: "Oyunu genişletip kanatlardan gelelim.", delta: { width: 1 } },
    });
  }
  if (per15(read.press) >= READ.press) {
    out.push({
      seen: "Rakip bizim yarı sahamızda çok top kazanıyor.",
      ...(own.passingStyle <= 2
        ? {
            counter: {
              text: "Kısa çıkmayalım, topu daha uzun oynayalım.",
              delta: { passingStyle: 1 },
            },
          }
        : {}),
    });
  }
  if (read.longBallShare >= READ.longBallShare) {
    out.push({
      seen: "Rakip uzun toplarla oynuyor.",
      ...(own.defensiveLine >= 4
        ? {
            counter: {
              text: "Hattı biraz geri çekelim, arkamıza top atılmasın.",
              delta: { defensiveLine: -1 },
            },
          }
        : {}),
    });
  }
  if (per15(read.crosses) >= READ.crosses) {
    out.push({
      seen: "Rakip kanatlardan çok orta açıyor.",
      ...(own.width <= 2
        ? { counter: { text: "Dar kalmayalım, kanatları kapatalım.", delta: { width: 1 } } }
        : {}),
    });
  }
  if (per15(read.shots) >= READ.shots)
    out.push({ seen: "Rakip bizi sıkıştırıyor, çok şut atıyor." });
  if (per15(read.longShots) >= READ.longShots) out.push({ seen: "Rakip uzaktan şut deniyor." });
  return out;
}

export interface Advice {
  key: string;
  title: string;
  text: string;
  /** Uygulanırsa değişecek talimatlar; boşsa yalnızca söz. */
  change: Partial<TeamInstructions>;
  /** Önerilen oyuncu değişikliği (yalnızca somut danışman). */
  substitution?: { outPlayerId: string; inPlayerId: string };
}

const clamp = (v: number) => Math.min(5, Math.max(1, v));

/** Talimat farklarını şimdiki talimatlara uygular; sınırda değişmeyenler düşer. */
export function applyDelta(
  current: TeamInstructions,
  delta: Partial<Record<keyof TeamInstructions, number>>,
): Partial<TeamInstructions> {
  const change: Partial<TeamInstructions> = {};
  for (const [k, d] of Object.entries(delta) as [keyof TeamInstructions, number][]) {
    const before = current[k];
    if (typeof before !== "number") continue;
    const next = clamp(before + d);
    if (next !== before) (change as Record<string, number>)[k] = next;
  }
  return change;
}

const flankText = (f: Flank) =>
  f === "center" ? "merkezden" : `${FLANK_LABELS[f].replace(" kanat", "")} kanadımızdan`;

/** Rakibi okuma önerisi (bir kez, `adviceReadMinute`'te). Görülen bir şey yoksa null. */
export function readingAdvice(a: {
  read: OpponentRead;
  minutes: number;
  revealed?: Partial<TeamInstructions>;
  current: TeamInstructions;
  advisor: Advisor;
  rules: LiveAdviceRules;
  playerName: (id: string) => string | null;
}): Advice | null {
  const traits = opponentTraits(a.read, a.minutes, a.current, a.revealed);
  const who = `${a.advisor.role} ${a.advisor.name}`;
  const concrete = a.advisor.rating >= a.rules.concreteFrom;
  const bold = a.advisor.rating >= a.rules.boldFrom;
  const parts: string[] = [];
  let change: Partial<TeamInstructions> = {};
  if (traits.length === 0) {
    if (!concrete) return null;
    parts.push("Rakibin belirgin bir planı yok; böyle devam.");
  } else if (!concrete) {
    parts.push(traits[0]!.seen);
  } else {
    parts.push(...traits.slice(0, 2).map((t) => t.seen));
    const counter = traits.find(
      (t) => t.counter && Object.keys(applyDelta(a.current, t.counter.delta)).length > 0,
    )?.counter;
    if (counter) {
      parts.push(counter.text);
      change = applyDelta(a.current, counter.delta);
    }
  }
  if (bold) {
    if (a.read.dangerFlank) parts.push(`En çok ${flankText(a.read.dangerFlank)} geliyorlar.`);
    const name = a.read.dangerPlayerId ? a.playerName(a.read.dangerPlayerId) : null;
    if (name) parts.push(`${name}'e dikkat.`);
  }
  return {
    key: "read",
    title: "Rakibi okudum",
    text: `${who}: "${parts.join(" ")}"`,
    change,
  };
}

/** Devre arası özeti ve ikinci yarı için öneri. */
export function halfTimeAdvice(a: {
  diff: number;
  shots: Record<"us" | "them", number>;
  possession: number;
  read: OpponentRead;
  minutes: number;
  revealed?: Partial<TeamInstructions>;
  current: TeamInstructions;
  advisor: Advisor;
  rules: LiveAdviceRules;
}): Advice {
  const who = `${a.advisor.role} ${a.advisor.name}`;
  const concrete = a.advisor.rating >= a.rules.concreteFrom;
  const summary = `İlk yarı: şut ${a.shots.us}–${a.shots.them}, topa sahip olma %${a.possession}.`;
  const traits = opponentTraits(a.read, a.minutes, a.current, a.revealed);
  let text: string;
  let change: Partial<TeamInstructions> = {};
  if (!concrete) {
    text =
      a.diff < 0
        ? "Daha çok hücum etmeliyiz."
        : a.diff > 0
          ? "Skoru koruyalım."
          : "Dikkatli oynayalım.";
  } else if (a.diff < 0) {
    change = applyDelta(a.current, { mentality: 1, tempo: 1 });
    text = "İkinci yarı daha hücumcu ve hızlı oynayalım.";
  } else if (a.diff > 0) {
    change = applyDelta(a.current, { tempo: -1 });
    text = "Önündeyiz; tempoyu düşürüp topu elimizde tutalım.";
  } else {
    const counter = traits.find(
      (t) => t.counter && Object.keys(applyDelta(a.current, t.counter.delta)).length > 0,
    );
    if (counter?.counter) {
      change = applyDelta(a.current, counter.counter.delta);
      text = `${counter.seen} ${counter.counter.text}`;
    } else {
      text = "Plan tutuyor; böyle devam.";
    }
  }
  return { key: "half", title: "Devre arası", text: `${who}: "${summary} ${text}"`, change };
}

/** Sahadaki oyuncular, motor yuvasına göre (kondisyon örneği bu sırada): ilk 11 + değişiklikler. */
export function onPitchBySlot(
  lineups: MatchLineups,
  events: readonly MatchEvent[],
  side: Side,
  t: number,
): (string | null)[] {
  const slots: (string | null)[] = [];
  for (const p of lineups[side]) slots[p.slot] = p.playerId;
  for (const e of events) {
    if (e.t > t) break;
    if (e.side !== side) continue;
    if (e.type === "substitution") {
      const i = slots.indexOf(e.targetPlayerId);
      if (i >= 0) slots[i] = e.playerId;
    } else if (e.type === "redCard") {
      const i = slots.indexOf(e.playerId);
      if (i >= 0) slots[i] = null;
    }
  }
  return slots;
}

/** Yedeklerden çıkanın mevkisine en uygun olan (aynı mevki önce; eşitlikte yedek sırası). */
export function bestReplacement(
  outPosition: BenchEntry["position"],
  bench: readonly BenchEntry[],
): BenchEntry | null {
  let best: BenchEntry | null = null;
  let bestPenalty = Infinity;
  for (const b of bench) {
    const p = positionPenalty(b.position as Position, outPosition as Position);
    if (p < bestPenalty) {
      best = b;
      bestPenalty = p;
    }
  }
  return best;
}

/**
 * Yorgunluk ve kart önerileri (oyuncu başına bir kez; çağıran gösterilenleri ayıklar):
 * kondisyonu `tiredBelow`'un altındaki ve `bookedFrom`. dakikadan sonra sarı kartlı sahadaki
 * oyuncular. Somut danışman yedeklerden en uygun oyuncuyu adıyla önerir.
 */
export function playerAdvices(a: {
  lineups: MatchLineups;
  events: readonly MatchEvent[];
  side: Side;
  t: number;
  sample: ConditionSample | null;
  /** Oyuna girebilecek yedekler (canlı taktik durumundan). */
  bench: readonly string[];
  subsLeft: number;
  advisor: Advisor;
  rules: LiveAdviceRules;
}): Advice[] {
  if (a.subsLeft <= 0) return [];
  const slots = onPitchBySlot(a.lineups, a.events, a.side, a.t);
  const starters = new Map(a.lineups[a.side].map((p) => [p.playerId, p]));
  const benchInfo = new Map((a.lineups.bench?.[a.side] ?? []).map((p) => [p.playerId, p]));
  const info = (id: string) => starters.get(id) ?? benchInfo.get(id) ?? null;
  const available = a.bench.flatMap((id) => {
    const p = benchInfo.get(id);
    return p ? [p] : [];
  });
  const who = `${a.advisor.role} ${a.advisor.name}`;
  const concrete = a.advisor.rating >= a.rules.concreteFrom;
  const minute = Math.floor(a.t / 60);
  const booked = new Set(
    a.events
      .filter((e) => e.type === "yellowCard" && e.side === a.side && e.t <= a.t && e.playerId)
      .map((e) => e.playerId!),
  );
  const out: Advice[] = [];
  slots.forEach((id, slot) => {
    if (!id) return;
    const p = info(id);
    if (!p) return;
    const condition = a.sample?.[a.side][slot];
    const tired = condition !== undefined && condition < a.rules.tiredBelow;
    const card = booked.has(id) && minute >= a.rules.bookedFrom;
    if (!tired && !card) return;
    const kind = tired ? "tired" : "booked";
    const reason = tired
      ? `${p.name} yoruldu (%${Math.round(condition!)}).`
      : `${p.name} sarı kartlı; ikinci sarı riski var.`;
    const sub = concrete ? bestReplacement(p.position, available) : null;
    out.push({
      key: `${kind}:${id}`,
      title: tired ? "Yorgunluk" : "Kart riski",
      text: sub ? `${who}: "${reason} Yerine ${sub.name} girsin."` : `${who}: "${reason}"`,
      change: {},
      ...(sub ? { substitution: { outPlayerId: id, inPlayerId: sub.playerId } } : {}),
    });
  });
  return out;
}

/** Danışmanın gördüğü rakip talimatları, okumaya eklemek için (analist yoksa boş). */
export const revealedInstructions = (r: RevealedTactic | null | undefined) =>
  (r?.instructions ?? {}) as Partial<TeamInstructions>;
