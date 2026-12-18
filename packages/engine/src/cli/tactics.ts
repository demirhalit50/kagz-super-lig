/**
 * Ayrıntılı talimatların, duran top talimatlarının ve formasyonların bedel ölçümü (GAME_DESIGN ›
 * Ayrıntılı talimatlar: "her talimatın bir bedeli olmalı, hiçbiri her rakibe karşı üstün olmamalı").
 *
 *   pnpm --filter @kagz/engine tactics [--matches 2000] [--only sertlik] [--strength 1]
 *
 * `--only` grup ya da durum adının bir parçasıdır (ör. `--only "yerine dön"`; birden çoğu `|` ile). `--part 2/4` seçilen
 * durumların dörtte birini koşturur (ölçümü çekirdeklere bölmek için).
 *
 * Her satır bir durumdur: aynı takımlar ve aynı rakipler, bir kez talimatla bir kez talimatsız
 * oynar. "Δ puan" talimatı seçen takımın maç başına puan farkıdır (ev ve deplasman eşit sayıda);
 * 0,10 puan kabaca 3–4 kazanma puanına denk gelir. Ölçüm gürültüsü 2000 maçta yaklaşık ±0,04.
 */
import { parseArgs } from "node:util";
import {
  FORMATIONS,
  type AttributeKey,
  type Attributes,
  type Formation,
  type PlayerInstruction,
  type TeamInstructions,
} from "@kagz/shared";
import { computeCurrentAbility } from "../ability";
import { FORMATION_SLOTS } from "../formations";
import { autoPickTactic } from "../lineup";
import { simulateMatch } from "../simulate";
import { makeBalancedTeams } from "../test-helpers";
import type { EngineTeam, MatchResult } from "../types";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "2000" },
    only: { type: "string", default: "" },
    strength: { type: "string", default: "1" },
    seed: { type: "string", default: "taktik" },
    part: { type: "string", default: "1/1" },
  },
});
const N = Number(values.matches);
const tacticStrength = Number(values.strength);

type Change = (team: EngineTeam, opponent: EngineTeam) => EngineTeam;
const same: Change = (t) => t;

const ins =
  (patch: Partial<TeamInstructions>): Change =>
  (t) => ({ ...t, tactic: { ...t.tactic, instructions: { ...t.tactic.instructions, ...patch } } });

/** Takım aynı kadroyla başka formasyonda dizilir (her yuvaya en uygun oyuncu). */
const formation =
  (f: Formation): Change =>
  (t) => ({
    ...t,
    tactic: {
      ...t.tactic,
      ...autoPickTactic(
        t.players.map((p) => ({
          id: p.id,
          position: p.position,
          currentAbility: computeCurrentAbility(p.attributes, p.position),
        })),
        f,
        t.tactic.instructions,
      ),
    },
  });

const both =
  (...changes: Change[]): Change =>
  (t, o) =>
    changes.reduce((team, change) => change(team, o), t);

/** İlk 11'deki seçilen yuvaların özelliklerini kaydırır (1–20 arasında). */
function shift(
  pick: (slot: { position: string; x: number; y: number }) => boolean,
  keys: readonly AttributeKey[] | "all",
  delta: number,
): Change {
  return (t) => {
    const slots = FORMATION_SLOTS[t.tactic.formation];
    const ids = new Set(t.tactic.lineup.filter((s) => pick(slots[s.slot]!)).map((s) => s.playerId));
    const move = (a: Attributes): Attributes => {
      const out = structuredClone(a) as unknown as Record<string, Record<string, number>>;
      for (const group of Object.values(out)) {
        for (const key of Object.keys(group)) {
          if (keys === "all" || keys.includes(key as AttributeKey)) {
            group[key] = Math.max(1, Math.min(20, group[key]! + delta));
          }
        }
      }
      return out as unknown as Attributes;
    };
    return {
      ...t,
      players: t.players.map((p) => (ids.has(p.id) ? { ...p, attributes: move(p.attributes) } : p)),
    };
  };
}

const outfield = (s: { position: string }) => s.position !== "GK";
const keeper = (s: { position: string }) => s.position === "GK";
const defenders = (s: { x: number; position: string }) => s.position !== "GK" && s.x < 0.3;
/** En ilerideki hat (forvetler ve ileri kanatlar): 4-4-2'de santrforlar x = 0,56'dadır. */
const forwards = (s: { x: number }) => s.x >= 0.5;
/** Rakibin sağ kanadı (bizim sol kanadımızın karşısı). */
const rightSide = (s: { y: number; position: string }) => s.position !== "GK" && s.y > 0.6;
const TECHNIQUE: AttributeKey[] = ["passing", "firstTouch", "dribbling"];
const DEFENDING: AttributeKey[] = ["tackling", "positioning"];
const AERIAL: AttributeKey[] = ["heading", "strength"];

/** Rakibin en ileri oyuncusu (yıldız): yakın markaj hedefi. */
const starSlot = (t: EngineTeam) => {
  const slots = FORMATION_SLOTS[t.tactic.formation];
  return [...t.tactic.lineup].sort((a, b) => slots[b.slot]!.x - slots[a.slot]!.x)[0]!;
};
/** Yıldızın bütün özellikleri 4 puan artar. */
const makeStar: Change = (t) => {
  const star = starSlot(t).playerId;
  const boost = (a: Attributes): Attributes => {
    const out = structuredClone(a) as unknown as Record<string, Record<string, number>>;
    for (const group of Object.values(out)) {
      for (const key of Object.keys(group)) group[key] = Math.min(20, group[key]! + 4);
    }
    return out as unknown as Attributes;
  };
  return {
    ...t,
    players: t.players.map((p) => (p.id === star ? { ...p, attributes: boost(p.attributes) } : p)),
  };
};
const markStar: Change = (t, o) => ({
  ...t,
  tactic: { ...t.tactic, tightMarking: starSlot(o).playerId },
});
const markOrdinary: Change = (t, o) => {
  const slots = FORMATION_SLOTS[o.tactic.formation];
  const mid = [...o.tactic.lineup].sort(
    (a, b) => Math.abs(slots[a.slot]!.x - 0.4) - Math.abs(slots[b.slot]!.x - 0.4),
  )[0]!;
  return { ...t, tactic: { ...t.tactic, tightMarking: mid.playerId } };
};

/** Duran top vurucusu olarak ilk 11'in o işte en kötü saha oyuncusu seçilir. */
const worstTaker =
  (kind: "corner" | "penalty"): Change =>
  (t) => {
    const skill = (a: Attributes) =>
      kind === "corner"
        ? 3 * a.technical.crossing + a.technical.passing
        : 3 * a.technical.shooting + 2 * a.mental.composure;
    const byId = new Map(t.players.map((p) => [p.id, p]));
    const worst = t.tactic.lineup
      .filter((s) => s.slot !== 0)
      .sort(
        (a, b) => skill(byId.get(a.playerId)!.attributes) - skill(byId.get(b.playerId)!.attributes),
      )[0]!;
    return {
      ...t,
      tactic: {
        ...t.tactic,
        setPieceTakers: { ...t.tactic.setPieceTakers, [kind]: worst.playerId },
      },
    };
  };

const fullBacks = (s: { position: string }) => s.position === "LB" || s.position === "RB";
const midfield = (s: { position: string }) => ["DM", "CM", "AM"].includes(s.position);
const wideMen = (s: { position: string }) => ["LM", "RM", "LW", "RW"].includes(s.position);

/** İlk 11'de seçilen yuvalardaki oyunculara oyuncu talimatı (paket 3). */
const personal =
  (
    pick: (slot: { position: string; x: number; y: number }) => boolean,
    order: Omit<PlayerInstruction, "playerId">,
  ): Change =>
  (t) => {
    const slots = FORMATION_SLOTS[t.tactic.formation];
    const ids = t.tactic.lineup
      .filter((s) => s.slot !== 0 && pick(slots[s.slot]!))
      .map((s) => s.playerId);
    return {
      ...t,
      tactic: {
        ...t.tactic,
        playerInstructions: (order.freeRole ? ids.slice(0, 1) : ids).map((playerId) => ({
          playerId,
          ...order,
        })),
      },
    };
  };
/** Rakibin yıldızına (en ilerideki oyuncu) serbest dolaş: kendi yıldızımıza. */
const freeStar: Change = (t) => ({
  ...t,
  tactic: { ...t.tactic, playerInstructions: [{ playerId: starSlot(t).playerId, freeRole: true }] },
});
const shootingStar: Change = (t) => ({
  ...t,
  tactic: {
    ...t.tactic,
    playerInstructions: [{ playerId: starSlot(t).playerId, focus: "shootMore" }],
  },
});
const passingStar: Change = (t) => ({
  ...t,
  tactic: {
    ...t.tactic,
    playerInstructions: [{ playerId: starSlot(t).playerId, focus: "passMore" }],
  },
});
/** Yıldızın seçilen özellikleri kayar. */
const starShift =
  (keys: readonly AttributeKey[], delta: number): Change =>
  (t) =>
    shift((s) => s === FORMATION_SLOTS[t.tactic.formation][starSlot(t).slot], keys, delta)(t, t);
const doubleStar: Change = (t, o) => ({
  ...t,
  tactic: { ...t.tactic, doubleMarking: starSlot(o).playerId },
});
const doubleOrdinary: Change = (t, o) => {
  const slots = FORMATION_SLOTS[o.tactic.formation];
  const mid = [...o.tactic.lineup].sort(
    (a, b) => Math.abs(slots[a.slot]!.x - 0.4) - Math.abs(slots[b.slot]!.x - 0.4),
  )[0]!;
  return { ...t, tactic: { ...t.tactic, doubleMarking: mid.playerId } };
};
const orderStar =
  (action: "hardTackle" | "press"): Change =>
  (t, o) => ({
    ...t,
    tactic: { ...t.tactic, opponentInstructions: [{ playerId: starSlot(o).playerId, action }] },
  });

/**
 * Tek tek seçilince küçük kazanç getiren talimatların hepsi birden ("META"). Taktik adaleti ölçümünde
 * (motor 0.40.0) 3-4-3 ile birlikte sekiz rakip tipinin hepsine +0,14 ile +0,28 puan getiriyordu.
 */
const META = ins({
  dribbling: "free",
  targetForward: true,
  transition: "direct",
  finalThird: "workIntoBox",
  offsideTrap: true,
  aggression: "hard",
});

interface Scenario {
  group: string;
  name: string;
  /** Talimat (ölçülen). */
  option: Change;
  /** İki koşuda da geçerli olan kendi ayarımız. */
  us?: Change;
  /** Rakibin ayarı. */
  them?: Change;
}

const SCENARIOS: Scenario[] = [
  {
    group: "top kazanınca",
    name: "hemen ileri · nötr rakip",
    option: ins({ transition: "direct" }),
  },
  {
    group: "top kazanınca",
    name: "hemen ileri · hücumcu, yüksek hatlı rakip (+)",
    option: ins({ transition: "direct" }),
    them: ins({ mentality: 5, defensiveLine: 5 }),
  },
  {
    group: "top kazanınca",
    name: "hemen ileri · derin, defansif rakip (−)",
    option: ins({ transition: "direct" }),
    them: ins({ mentality: 1, defensiveLine: 1 }),
  },
  { group: "top kazanınca", name: "topu tut · nötr rakip", option: ins({ transition: "hold" }) },
  {
    group: "top kazanınca",
    name: "topu tut · pres yapmayan rakip (+)",
    option: ins({ transition: "hold" }),
    them: ins({ pressing: 1 }),
  },
  {
    group: "top kazanınca",
    name: "topu tut · yoğun presli rakip (−)",
    option: ins({ transition: "hold" }),
    them: ins({ pressing: 5 }),
  },
  { group: "markaj", name: "adam adama · nötr rakip", option: ins({ marking: "man" }) },
  {
    group: "markaj",
    name: "adam adama · tekniği zayıf rakip (+)",
    option: ins({ marking: "man" }),
    them: shift(outfield, TECHNIQUE, -3),
  },
  {
    group: "markaj",
    name: "adam adama · tekniği iyi rakip (−)",
    option: ins({ marking: "man" }),
    them: shift(outfield, TECHNIQUE, 3),
  },
  { group: "ofsayt", name: "tuzak · nötr (hat 3)", option: ins({ offsideTrap: true }) },
  {
    group: "ofsayt",
    name: "tuzak · yüksek hat, pozisyon alması iyi savunma (+)",
    option: ins({ offsideTrap: true }),
    us: both(ins({ defensiveLine: 5 }), shift(defenders, ["positioning"], 3)),
  },
  {
    group: "ofsayt",
    name: "tuzak · derin hat, pozisyon alması zayıf savunma (−)",
    option: ins({ offsideTrap: true }),
    us: both(ins({ defensiveLine: 1 }), shift(defenders, ["positioning"], -3)),
  },
  { group: "hücum yönü", name: "sol · nötr rakip", option: ins({ attackSide: "left" }) },
  {
    group: "hücum yönü",
    name: "sol · rakibin o kanadı zayıf (+)",
    option: ins({ attackSide: "left" }),
    them: shift(rightSide, DEFENDING, -4),
  },
  {
    group: "hücum yönü",
    name: "sol · rakibin o kanadı güçlü (−)",
    option: ins({ attackSide: "left" }),
    them: shift(rightSide, DEFENDING, 4),
  },
  { group: "hücum yönü", name: "merkez · nötr rakip", option: ins({ attackSide: "center" }) },
  { group: "oyun kurulumu", name: "kısa · nötr rakip", option: ins({ buildUp: "short" }) },
  {
    group: "oyun kurulumu",
    name: "kısa · pres yapmayan rakip (+)",
    option: ins({ buildUp: "short" }),
    them: ins({ pressing: 1 }),
  },
  {
    group: "oyun kurulumu",
    name: "kısa · yoğun presli rakip (−)",
    option: ins({ buildUp: "short" }),
    them: ins({ pressing: 5 }),
  },
  { group: "oyun kurulumu", name: "uzun · nötr rakip", option: ins({ buildUp: "long" }) },
  {
    group: "oyun kurulumu",
    name: "uzun · kafası iyi forvetler, yoğun presli rakip (+)",
    option: ins({ buildUp: "long" }),
    us: shift(forwards, AERIAL, 4),
    them: ins({ pressing: 5 }),
  },
  {
    group: "oyun kurulumu",
    name: "uzun · havada güçlü stoperler (−)",
    option: ins({ buildUp: "long" }),
    them: shift(defenders, AERIAL, 4),
  },
  { group: "sertlik", name: "sert · nötr rakip", option: ins({ aggression: "hard" }) },
  {
    group: "sertlik",
    name: "sert · tekniği zayıf rakip (+)",
    option: ins({ aggression: "hard" }),
    them: shift(outfield, TECHNIQUE, -3),
  },
  { group: "sertlik", name: "dikkatli · nötr rakip", option: ins({ aggression: "careful" }) },
  {
    group: "yakın markaj",
    name: "rakibin yıldızına (+)",
    option: markStar,
    them: makeStar,
  },
  { group: "yakın markaj", name: "sıradan bir orta sahaya (−)", option: markOrdinary },
  // --- Ek seçenekler, paket 1 ---
  { group: "top kaybedince", name: "hemen bas · nötr rakip", option: ins({ onLoss: "press" }) },
  {
    group: "top kaybedince",
    name: "hemen bas · tekniği zayıf rakip (+)",
    option: ins({ onLoss: "press" }),
    them: shift(outfield, TECHNIQUE, -3),
  },
  {
    group: "top kaybedince",
    name: "hemen bas · tekniği iyi rakip (−)",
    option: ins({ onLoss: "press" }),
    them: shift(outfield, TECHNIQUE, 3),
  },
  { group: "top kaybedince", name: "yerine dön · nötr rakip", option: ins({ onLoss: "regroup" }) },
  {
    group: "top kaybedince",
    name: "yerine dön · hücumcu oynarken hızlı, kontracı rakip (+)",
    option: ins({ onLoss: "regroup" }),
    us: ins({ mentality: 5, defensiveLine: 5 }),
    them: both(ins({ transition: "direct" }), shift(forwards, ["pace"], 3)),
  },
  {
    group: "top kaybedince",
    name: "yerine dön · sabırlı, kısa pas oynayan rakip (−)",
    option: ins({ onLoss: "regroup" }),
    them: ins({ transition: "hold", passingStyle: 1, tempo: 2 }),
  },
  { group: "son bölge", name: "orta aç · nötr rakip", option: ins({ finalThird: "cross" }) },
  {
    group: "son bölge",
    name: "orta aç · kafası iyi forvetler (+)",
    option: ins({ finalThird: "cross" }),
    us: shift(forwards, AERIAL, 4),
  },
  {
    group: "son bölge",
    name: "orta aç · havada güçlü stoperler (−)",
    option: ins({ finalThird: "cross" }),
    them: shift(defenders, AERIAL, 4),
  },
  {
    group: "son bölge",
    name: "araya pas · nötr rakip",
    option: ins({ finalThird: "throughBall" }),
  },
  {
    group: "son bölge",
    name: "araya pas · yüksek hatlı rakip (+)",
    option: ins({ finalThird: "throughBall" }),
    them: ins({ defensiveLine: 5 }),
  },
  {
    group: "son bölge",
    name: "araya pas · derin hatlı rakip (−)",
    option: ins({ finalThird: "throughBall" }),
    them: ins({ defensiveLine: 1 }),
  },
  {
    group: "son bölge",
    name: "ceza sahasına gir · nötr rakip",
    option: ins({ finalThird: "workIntoBox" }),
  },
  {
    group: "son bölge",
    name: "ceza sahasına gir · geniş savunan rakip (+)",
    option: ins({ finalThird: "workIntoBox" }),
    them: ins({ width: 5 }),
  },
  {
    group: "son bölge",
    name: "ceza sahasına gir · dar savunan rakip (−)",
    option: ins({ finalThird: "workIntoBox" }),
    them: ins({ width: 1 }),
  },
  // Duran toplar (paket 2).
  { group: "duran top", name: "yakın direk · nötr rakip", option: ins({ corners: "nearPost" }) },
  {
    group: "duran top",
    name: "yakın direk · çıkışı iyi kaleci (+)",
    option: ins({ corners: "nearPost" }),
    them: shift(keeper, ["rushingOut", "handling"], 5),
  },
  { group: "duran top", name: "uzak direk · nötr rakip", option: ins({ corners: "farPost" }) },
  {
    group: "duran top",
    name: "uzak direk · kafası iyi takım (+)",
    option: ins({ corners: "farPost" }),
    us: shift(outfield, AERIAL, 4),
  },
  {
    group: "duran top",
    name: "uzak direk · kafası zayıf takım (−)",
    option: ins({ corners: "farPost" }),
    us: shift(outfield, AERIAL, -4),
  },
  { group: "duran top", name: "kısa korner · nötr rakip", option: ins({ corners: "short" }) },
  {
    group: "duran top",
    name: "kısa korner · havada güçlü rakip (+)",
    option: ins({ corners: "short" }),
    them: shift(outfield, AERIAL, 4),
  },
  { group: "duran top", name: "ceza yayı · nötr rakip", option: ins({ corners: "edgeOfBox" }) },
  {
    group: "duran top",
    name: "ceza yayı · iyi şutçular (+)",
    option: ins({ corners: "edgeOfBox" }),
    us: shift(outfield, ["shooting", "composure"], 4),
  },
  {
    group: "duran top",
    name: "alan savunması · nötr rakip",
    option: ins({ cornerDefense: "zone" }),
  },
  {
    group: "duran top",
    name: "alan savunması · kafası iyi rakip (+)",
    option: ins({ cornerDefense: "zone" }),
    them: shift(outfield, AERIAL, 4),
  },
  {
    group: "duran top",
    name: "alan savunması · kısa korner oynayan rakip (−)",
    option: ins({ cornerDefense: "zone" }),
    them: ins({ corners: "short" }),
  },
  {
    group: "duran top",
    name: "adam savunması · nötr rakip",
    option: ins({ cornerDefense: "man" }),
  },
  {
    group: "duran top",
    name: "adam savunması · kafası zayıf rakip (+)",
    option: ins({ cornerDefense: "man" }),
    them: shift(outfield, AERIAL, -4),
  },
  {
    group: "duran top",
    name: "adam savunması · kafası iyi rakip (−)",
    option: ins({ cornerDefense: "man" }),
    them: shift(outfield, AERIAL, 4),
  },
  {
    group: "duran top",
    name: "ileride adam bırak · nötr rakip",
    option: ins({ leaveForward: true }),
  },
  {
    group: "duran top",
    name: "serbest vuruş şut · nötr rakip",
    option: ins({ freeKicks: "shoot" }),
  },
  {
    group: "duran top",
    name: "serbest vuruş şut · iyi şutçular (+)",
    option: ins({ freeKicks: "shoot" }),
    us: shift(outfield, ["shooting", "composure"], 4),
  },
  {
    group: "duran top",
    name: "serbest vuruş şut · zayıf şutçular (−)",
    option: ins({ freeKicks: "shoot" }),
    us: shift(outfield, ["shooting", "composure"], -4),
  },
  {
    group: "duran top",
    name: "serbest vuruş orta · nötr rakip",
    option: ins({ freeKicks: "cross" }),
  },
  {
    group: "duran top",
    name: "serbest vuruş orta · kafası iyi takım (+)",
    option: ins({ freeKicks: "cross" }),
    us: shift(outfield, AERIAL, 4),
  },
  { group: "vurucular", name: "en kötü ortacı kornerci (−)", option: worstTaker("corner") },
  { group: "vurucular", name: "en kötü şutçu penaltıcı (−)", option: worstTaker("penalty") },
  // Oyun tarzı (paket 3).
  {
    group: "oyun tarzı",
    name: "gördüğün yerde vur · nötr rakip",
    option: ins({ shooting: "early" }),
  },
  {
    group: "oyun tarzı",
    name: "gördüğün yerde vur · iyi şutçular (+)",
    option: ins({ shooting: "early" }),
    us: shift(outfield, ["shooting", "composure"], 4),
  },
  {
    group: "oyun tarzı",
    name: "gördüğün yerde vur · defansif rakip (+)",
    option: ins({ shooting: "early" }),
    them: ins({ mentality: 1 }),
  },
  {
    group: "oyun tarzı",
    name: "gördüğün yerde vur · zayıf şutçular (−)",
    option: ins({ shooting: "early" }),
    us: shift(outfield, ["shooting", "composure"], -4),
  },
  { group: "oyun tarzı", name: "sabırlı · nötr rakip", option: ins({ shooting: "patient" }) },
  {
    group: "oyun tarzı",
    name: "sabırlı · hücumcu rakip (+)",
    option: ins({ shooting: "patient" }),
    them: ins({ mentality: 5 }),
  },
  {
    group: "oyun tarzı",
    name: "sabırlı · defansif rakip (−)",
    option: ins({ shooting: "patient" }),
    them: ins({ mentality: 1 }),
  },
  { group: "oyun tarzı", name: "erken orta · nötr rakip", option: ins({ crossType: "early" }) },
  {
    group: "oyun tarzı",
    name: "erken orta · hızlı forvetler (+)",
    option: ins({ crossType: "early" }),
    us: shift(forwards, ["pace"], 5),
  },
  { group: "oyun tarzı", name: "çizgiye in · nötr rakip", option: ins({ crossType: "byline" }) },
  {
    group: "oyun tarzı",
    name: "çizgiye in · çalımcı kanatlar (+)",
    option: ins({ crossType: "byline" }),
    us: shift(wideMen, ["dribbling", "pace"], 4),
  },
  {
    group: "oyun tarzı",
    name: "çizgiye in · çalımı zayıf kanatlar (−)",
    option: ins({ crossType: "byline" }),
    us: shift(wideMen, ["dribbling", "pace"], -4),
  },
  {
    group: "oyun tarzı",
    name: "çizgiye in · derin blok rakip (−)",
    option: ins({ crossType: "byline" }),
    them: ins({ mentality: 1, defensiveLine: 1 }),
  },
  { group: "oyun tarzı", name: "yerden kes · nötr rakip", option: ins({ crossType: "lowCross" }) },
  {
    group: "oyun tarzı",
    name: "yerden kes · havada güçlü rakip (+)",
    option: ins({ crossType: "lowCross" }),
    them: shift(outfield, AERIAL, 4),
  },
  { group: "oyun tarzı", name: "bindir · nötr rakip", option: ins({ fullBackRuns: "overlap" }) },
  {
    group: "oyun tarzı",
    name: "bindir · dar savunan rakip (+)",
    option: ins({ fullBackRuns: "overlap" }),
    them: ins({ width: 1 }),
  },
  {
    group: "oyun tarzı",
    name: "bindir · kontracı rakip (−)",
    option: ins({ fullBackRuns: "overlap" }),
    them: ins({ transition: "direct" }),
  },
  {
    group: "oyun tarzı",
    name: "içe kat et · nötr rakip",
    option: ins({ fullBackRuns: "underlap" }),
  },
  {
    group: "oyun tarzı",
    name: "içe kat et · geniş savunan rakip (+)",
    option: ins({ fullBackRuns: "underlap" }),
    them: ins({ width: 5 }),
  },
  {
    group: "oyun tarzı",
    name: "bekler yerinde · nötr rakip",
    option: ins({ fullBackRuns: "stay" }),
  },
  {
    group: "oyun tarzı",
    name: "bekler yerinde · kontracı rakip (+)",
    option: ins({ fullBackRuns: "stay" }),
    them: ins({ transition: "direct" }),
  },
  { group: "oyun tarzı", name: "hedef forvet · nötr rakip", option: ins({ targetForward: true }) },
  {
    group: "oyun tarzı",
    name: "hedef forvet · kafası iyi forvetler (+)",
    option: ins({ targetForward: true }),
    us: shift(forwards, AERIAL, 5),
  },
  {
    group: "oyun tarzı",
    name: "hedef forvet · kafası iyi stoperler (−)",
    option: ins({ targetForward: true }),
    them: shift(defenders, AERIAL, 4),
  },
  { group: "oyun tarzı", name: "serbest çalım · nötr rakip", option: ins({ dribbling: "free" }) },
  {
    group: "oyun tarzı",
    name: "serbest çalım · çalımcı takım (+)",
    option: ins({ dribbling: "free" }),
    us: shift(outfield, ["dribbling", "agility", "pace"], 4),
  },
  {
    group: "oyun tarzı",
    name: "serbest çalım · tekniği zayıf takım (−)",
    option: ins({ dribbling: "free" }),
    us: shift(outfield, TECHNIQUE, -4),
  },
  { group: "oyun tarzı", name: "az çalım · nötr rakip", option: ins({ dribbling: "less" }) },
  {
    group: "oyun tarzı",
    name: "içe zorla · nötr rakip",
    option: ins({ pressDirection: "inside" }),
  },
  {
    group: "oyun tarzı",
    name: "içe zorla · orta sahası zayıf rakip (+)",
    option: ins({ pressDirection: "inside" }),
    them: shift(midfield, TECHNIQUE, -4),
  },
  {
    group: "oyun tarzı",
    name: "içe zorla · orta sahası güçlü rakip (−)",
    option: ins({ pressDirection: "inside" }),
    them: shift(midfield, TECHNIQUE, 4),
  },
  {
    group: "oyun tarzı",
    name: "kanada zorla · nötr rakip",
    option: ins({ pressDirection: "outside" }),
  },
  {
    group: "oyun tarzı",
    name: "kanada zorla · kanatları zayıf rakip (+)",
    option: ins({ pressDirection: "outside" }),
    them: shift((s) => fullBacks(s) || wideMen(s), TECHNIQUE, -4),
  },
  {
    group: "oyun tarzı",
    name: "kanada zorla · kanatları güçlü rakip (−)",
    option: ins({ pressDirection: "outside" }),
    them: shift((s) => fullBacks(s) || wideMen(s), TECHNIQUE, 4),
  },
  {
    group: "oyun tarzı",
    name: "dar savunma · nötr rakip",
    option: ins({ defensiveWidth: "narrow" }),
  },
  {
    group: "oyun tarzı",
    name: "dar savunma · merkezden oynayan rakip (+)",
    option: ins({ defensiveWidth: "narrow" }),
    them: ins({ attackSide: "center" }),
  },
  {
    group: "oyun tarzı",
    name: "dar savunma · geniş oynayıp orta yapan rakip (−)",
    option: ins({ defensiveWidth: "narrow" }),
    them: ins({ width: 5, finalThird: "cross" }),
  },
  {
    group: "oyun tarzı",
    name: "geniş savunma · nötr rakip",
    option: ins({ defensiveWidth: "wide" }),
  },
  {
    group: "oyun tarzı",
    name: "geniş savunma · orta yapan rakip (+)",
    option: ins({ defensiveWidth: "wide" }),
    them: ins({ finalThird: "cross" }),
  },
  {
    group: "oyun tarzı",
    name: "ortayı engelle · nötr rakip",
    option: ins({ crossDefense: "block" }),
  },
  {
    group: "oyun tarzı",
    name: "ortayı engelle · havada güçlü rakip (+)",
    option: ins({ crossDefense: "block" }),
    them: shift(outfield, AERIAL, 4),
  },
  {
    group: "oyun tarzı",
    name: "ortayı engelle · çalımcı kanatlar (−)",
    option: ins({ crossDefense: "block" }),
    them: shift(wideMen, ["dribbling", "pace"], 4),
  },
  {
    group: "oyun tarzı",
    name: "içeri davet et · nötr rakip",
    option: ins({ crossDefense: "invite" }),
  },
  {
    group: "oyun tarzı",
    name: "içeri davet et · havada güçlü savunma (+)",
    option: ins({ crossDefense: "invite" }),
    us: shift(defenders, AERIAL, 4),
  },
  {
    group: "oyun tarzı",
    name: "içeri davet et · havada güçlü rakip (−)",
    option: ins({ crossDefense: "invite" }),
    them: shift(outfield, AERIAL, 4),
  },
  {
    group: "oyun tarzı",
    name: "içeri davet et · merkezden oynayan rakip (+)",
    option: ins({ crossDefense: "invite" }),
    them: ins({ attackSide: "center" }),
  },
  {
    group: "oyun tarzı",
    name: "kaleci hızlı çıkar · nötr rakip",
    option: ins({ keeperDistribution: "fast" }),
  },
  {
    group: "oyun tarzı",
    name: "kaleci hızlı çıkar · öne çıkmış rakip (+)",
    option: ins({ keeperDistribution: "fast" }),
    them: ins({ defensiveLine: 5, mentality: 5 }),
  },
  {
    group: "oyun tarzı",
    name: "kaleci yavaşlatır · nötr rakip",
    option: ins({ keeperDistribution: "slow" }),
  },
  { group: "oyun tarzı", name: "zaman geçir · nötr rakip", option: ins({ timeWasting: true }) },
  {
    group: "oyun tarzı",
    name: "zaman geçir · güçlü takım (+)",
    option: ins({ timeWasting: true }),
    us: shift(outfield, "all", 2),
  },
  // Oyuncu talimatları (paket 3).
  {
    group: "oyuncu talimatı",
    name: "bekler ileri çık · nötr rakip",
    option: personal(fullBacks, { positioning: "getForward" }),
  },
  {
    group: "oyuncu talimatı",
    name: "bekler ileri çık · hücumcu bekler (+)",
    option: personal(fullBacks, { positioning: "getForward" }),
    us: shift(fullBacks, ["crossing", "dribbling", "pace"], 5),
  },
  {
    group: "oyuncu talimatı",
    name: "bekler ileri çık · ortası zayıf bekler (−)",
    option: personal(fullBacks, { positioning: "getForward" }),
    us: shift(fullBacks, ["crossing", "dribbling"], -5),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha ileri çık · nötr rakip",
    option: personal(midfield, { positioning: "getForward" }),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha ileri çık · golcü orta saha (+)",
    option: personal(midfield, { positioning: "getForward" }),
    us: shift(midfield, ["shooting", "composure"], 5),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha ileri çık · şutu zayıf orta saha (−)",
    option: personal(midfield, { positioning: "getForward" }),
    us: shift(midfield, ["shooting", "composure"], -5),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha ileri çık · hemen ileri oynayan rakip (−)",
    option: personal(midfield, { positioning: "getForward" }),
    them: ins({ transition: "direct" }),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha yerinde kal · nötr rakip",
    option: personal(midfield, { positioning: "holdPosition" }),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha yerinde kal · hemen ileri oynayan rakip (+)",
    option: personal(midfield, { positioning: "holdPosition" }),
    them: ins({ transition: "direct" }),
  },
  {
    group: "oyuncu talimatı",
    name: "yıldız daha çok şut · iyi şutçu (+)",
    option: shootingStar,
    us: starShift(["shooting", "composure"], 5),
  },
  {
    group: "oyuncu talimatı",
    name: "yıldız daha çok şut · zayıf şutçu (−)",
    option: shootingStar,
    us: starShift(["shooting", "composure"], -5),
  },
  {
    group: "oyuncu talimatı",
    name: "forvetler daha çok pas · nötr rakip",
    option: personal(forwards, { focus: "passMore" }),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha daha çok pas · nötr rakip",
    option: personal(midfield, { focus: "passMore" }),
  },
  {
    group: "oyuncu talimatı",
    name: "orta saha daha çok pas · pasör orta saha (+)",
    option: personal(midfield, { focus: "passMore" }),
    us: shift(midfield, ["vision", "passing"], 4),
  },
  {
    group: "oyuncu talimatı",
    name: "yıldız daha çok pas · pasör yıldız (+)",
    option: passingStar,
    us: starShift(["vision", "passing"], 5),
  },
  {
    group: "oyuncu talimatı",
    name: "yıldız daha çok pas · golcü yıldız (−)",
    option: passingStar,
    us: starShift(["shooting", "composure"], 5),
  },
  {
    group: "oyuncu talimatı",
    name: "yıldız serbest dolaş · yaratıcı yıldız (+)",
    option: freeStar,
    us: starShift(["vision", "passing", "dribbling"], 6),
  },
  {
    group: "oyuncu talimatı",
    name: "yıldız serbest dolaş · sıradan oyuncu (−)",
    option: freeStar,
  },
  // Rakip oyunculara görevler (paket 3).
  {
    group: "rakip talimatı",
    name: "çift markaj · rakibin yıldızına (+)",
    option: doubleStar,
    them: makeStar,
  },
  {
    group: "rakip talimatı",
    name: "çift markaj · sıradan oyuncuya (−)",
    option: doubleOrdinary,
  },
  {
    group: "rakip talimatı",
    name: "sert gir · soğukkanlılığı zayıf yıldız (+)",
    option: orderStar("hardTackle"),
    them: (t) => starShift(["composure"], -6)(makeStar(t, t), t),
  },
  {
    group: "rakip talimatı",
    name: "sert gir · soğukkanlı yıldız (−)",
    option: orderStar("hardTackle"),
    them: (t) => starShift(["composure"], 6)(makeStar(t, t), t),
  },
  {
    group: "rakip talimatı",
    name: "pres yap · kondisyonu zayıf yıldız (+)",
    option: orderStar("press"),
    them: (t) => starShift(["stamina"], -6)(makeStar(t, t), t),
  },
  { group: "rakip talimatı", name: "pres yap · nötr rakip", option: orderStar("press") },
  // Talimatların üst üste binmesi (motor 0.41.0): tek tek küçük kazançlar toplanıp her rakibi yenen
  // bir taktik çıkarmamalı.
  { group: "birleşik", name: "META · nötr rakip", option: META },
  {
    group: "birleşik",
    name: "META · derin blok + kontra rakip",
    option: META,
    them: ins({ mentality: 1, defensiveLine: 1, pressing: 2, tempo: 4 }),
  },
  {
    group: "birleşik",
    name: "META · pres + yüksek hat rakip",
    option: META,
    them: ins({ pressing: 5, defensiveLine: 5, mentality: 4, tempo: 4 }),
  },
  // Formasyonlar: aynı kadro 4-4-2 yerine bu formasyonla (rakip 4-4-2). Hiçbiri belirgin üstün olmamalı.
  ...FORMATIONS.filter((f) => f !== "4-4-2").map((f): Scenario => ({
    group: "formasyon",
    name: `${f} · 4-4-2 rakip`,
    option: formation(f),
  })),
];

interface Totals {
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  fouls: number;
  yellows: number;
  reds: number;
  penalties: number;
}

function run(scenario: Scenario, withOption: boolean): Totals {
  const teams = makeBalancedTeams(String(values.seed), 12);
  const t: Totals = {
    points: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    fouls: 0,
    yellows: 0,
    reds: 0,
    penalties: 0,
  };
  for (let i = 0; i < N; i++) {
    const a = i % 12;
    const b = (a + 1 + (Math.floor(i / 12) % 11)) % 12;
    const rawThem = (scenario.them ?? same)(teams[b]!, teams[a]!);
    let us = (scenario.us ?? same)(teams[a]!, rawThem);
    if (withOption) us = scenario.option(us, rawThem);
    const home = i % 2 === 0;
    const r: MatchResult = simulateMatch(
      home ? us : rawThem,
      home ? rawThem : us,
      `${values.seed}:${scenario.name}:${i}`,
      { recordFrames: false, substitutions: true, tacticStrength },
    );
    const side = home ? "home" : "away";
    const opp = home ? "away" : "home";
    const gf = r.score[side];
    const ga = r.score[opp];
    t.points += gf > ga ? 3 : gf === ga ? 1 : 0;
    t.goalsFor += gf;
    t.goalsAgainst += ga;
    t.fouls += r.stats.fouls[side];
    for (const e of r.events) {
      if (e.side !== side) continue;
      if (e.type === "yellowCard") t.yellows++;
      else if (e.type === "redCard") t.reds++;
    }
    t.penalties += r.events.filter((e) => e.type === "penalty" && e.side === opp).length;
  }
  return t;
}

const per = (v: number) => v / N;
const signed = (v: number, digits = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(digits)}`;

console.log(
  `\nAyrıntılı talimatların bedeli (durum başına ${N} maç, güç ${tacticStrength}). Δ: talimatla − talimatsız.\n`,
);
console.log(
  `${"durum".padEnd(58)} ${"Δ puan".padStart(7)} ${"Δ attığı".padStart(9)} ${"Δ yediği".padStart(9)} ${"Δ faul".padStart(7)} ${"Δ sarı".padStart(7)} ${"Δ pen.".padStart(7)}`,
);
let group = "";
const [part, parts] = String(values.part).split("/").map(Number) as [number, number];
const only = String(values.only).split("|").filter(Boolean);
const chosen = SCENARIOS.filter(
  (scenario) =>
    only.length === 0 || only.some((o) => scenario.group.includes(o) || scenario.name.includes(o)),
).filter((_, i) => i % parts === part - 1);
for (const scenario of chosen) {
  if (scenario.group !== group) {
    group = scenario.group;
    console.log(`— ${group}`);
  }
  const base = run(scenario, false);
  const opt = run(scenario, true);
  console.log(
    `${("  " + scenario.name).padEnd(58)} ${signed(per(opt.points) - per(base.points)).padStart(7)} ${signed(per(opt.goalsFor) - per(base.goalsFor)).padStart(9)} ${signed(per(opt.goalsAgainst) - per(base.goalsAgainst)).padStart(9)} ${signed(per(opt.fouls) - per(base.fouls), 1).padStart(7)} ${signed(per(opt.yellows) - per(base.yellows)).padStart(7)} ${signed(per(opt.penalties) - per(base.penalties), 3).padStart(7)}`,
  );
}
console.log("");
