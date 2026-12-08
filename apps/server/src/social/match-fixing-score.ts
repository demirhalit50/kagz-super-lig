import {
  FORMATION_SLOTS,
  autoPickTactic,
  computeCurrentAbility,
  positionPenalty,
  slotAbility,
} from "@kagz/engine";
import type {
  MatchFixingException,
  MatchFixingLineupEntry,
  MatchFixingSignal,
  MatchFixingSuspectDetail,
  MatchInput,
  Tactic,
  TeamInstructions,
} from "@kagz/shared";
import type { SettingValue } from "../settings/defaults";

/**
 * Şüphe puanının saf hesabı (GAME_DESIGN › Admin paneli ve güven › Şike tespiti). Veritabanına
 * dokunmaz: girdiyi ve bağlamı `social/match-fixing.ts` toplar. Aynı girdi her zaman aynı puanı
 * verir.
 */

export type MatchFixingRules = SettingValue<"matchFixing.rules">;
type Team = MatchInput["home"];
type InputPlayer = Team["players"][number];

export interface SuspicionContext {
  /** Maçtaki canlı taktik değişikliklerinin takım talimatları (sırasıyla). */
  liveInstructions: readonly TeamInstructions[];
  /** Menajerin bu maçtan önceki son lig maçlarının talimatları (yeniden eskiye). */
  recent: readonly Pick<TeamInstructions, "mentality" | "pressing">[];
  /** Menajer bu maçta kendi takımının kazanmamasına iddia oynadı mı. */
  ownBetAgainst: boolean;
  /** Başkalarının bu takımın kazanmamasına yatırdığı toplam jeton. */
  othersAgainstStake: number;
  /** Rakip şampiyonluk ya da küme yarışında mı. */
  opponentInRace: boolean;
  /** Son günlerde iki kulüp arasında dengesiz takas oldu mu. */
  unbalancedTrade: boolean;
  /** A takımdan sakat ya da cezalı oyuncu sayısı. */
  unavailable: number;
  /** Yakında (önce ya da sonra) kupa ya da Salı Turnuvası maçı var mı. */
  rotation: boolean;
  /** Sezon hedefi "Gençlere süre" mi. */
  youthGoal: boolean;
}

export interface SuspicionResult {
  points: number;
  flagged: boolean;
  signals: MatchFixingSignal[];
  exceptions: MatchFixingException[];
  played: MatchFixingLineupEntry[];
  best: MatchFixingLineupEntry[];
  tactic: MatchFixingSuspectDetail["tactic"];
}

const ability = (p: InputPlayer, slot: InputPlayer["position"]) =>
  slotAbility(
    {
      position: p.position,
      currentAbility: computeCurrentAbility(p.attributes, p.position),
      attributes: p.attributes,
    },
    slot,
  );

const entry = (p: InputPlayer, slot: InputPlayer["position"]): MatchFixingLineupEntry => ({
  playerId: p.id,
  name: p.name,
  position: p.position,
  slotPosition: slot,
  ability: Math.round(ability(p, slot) * 10) / 10,
  condition: Math.round(p.condition ?? 100),
  age: p.age,
});

/** Taktiğin ilk 11'i yuva mevkileriyle (girdide olmayan oyuncu atlanır). */
export function lineupEntries(team: Team, tactic: Tactic = team.tactic): MatchFixingLineupEntry[] {
  const slots = FORMATION_SLOTS[tactic.formation];
  const byId = new Map(team.players.map((p) => [p.id, p]));
  return [...tactic.lineup]
    .sort((a, b) => a.slot - b.slot)
    .flatMap((s) => {
      const p = byId.get(s.playerId);
      const slot = slots[s.slot]?.position;
      return p && slot ? [entry(p, slot)] : [];
    });
}

/**
 * En iyi 11: aynı formasyonda otomatik dizilim, yalnızca kondisyonu `fitCondition` ve üstü olan
 * oyuncularla (yetmezse kondisyonu en yüksek olanlarla tamamlanır). 11 oyuncu yoksa null.
 */
export function bestTactic(team: Team, fitCondition: number): Tactic | null {
  if (team.players.length < 11) return null;
  const byCondition = [...team.players].sort(
    (a, b) => (b.condition ?? 100) - (a.condition ?? 100) || a.id.localeCompare(b.id),
  );
  const fit = byCondition.filter((p) => (p.condition ?? 100) >= fitCondition);
  const pool = fit.length >= 11 ? fit : byCondition.slice(0, Math.max(11, fit.length));
  return autoPickTactic(
    pool.map((p) => ({
      id: p.id,
      position: p.position,
      currentAbility: computeCurrentAbility(p.attributes, p.position),
      attributes: p.attributes,
    })),
    team.tactic.formation,
    team.tactic.instructions,
  );
}

const average = (xs: readonly number[]) =>
  xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
const fmt = (v: number) => v.toFixed(1).replace(".", ",");

export function computeSuspicion(
  team: Team,
  ctx: SuspicionContext,
  rules: MatchFixingRules,
): SuspicionResult {
  const played = lineupEntries(team);
  const best = (() => {
    const t = bestTactic(team, rules.fitCondition);
    return t ? lineupEntries(team, t) : played;
  })();

  const exceptions: MatchFixingException[] = [];
  if (ctx.unavailable >= rules.exceptions.injuredMin) exceptions.push("injuries");
  if (ctx.rotation) exceptions.push("rotation");
  if (ctx.youthGoal) exceptions.push("youthGoal");
  const factor = rules.exceptions.factor ** exceptions.length;

  const signals: MatchFixingSignal[] = [];
  const add = (kind: MatchFixingSignal["kind"], points: number, detail: string) => {
    if (points > 0) signals.push({ kind, points, detail });
  };

  // Kadro gücü düşüşü.
  const gap = average(best.map((e) => e.ability)) - average(played.map((e) => e.ability));
  add(
    "strength",
    Math.round(
      clamp((gap - rules.strength.free) * rules.strength.perPoint, rules.strength.max) * factor,
    ),
    `En iyi 11 ile sahadaki 11 arasında ortalama ${fmt(gap)} güç farkı`,
  );

  // Mevkisi dışında oynayan.
  let far = 0;
  let keepers = 0;
  for (const e of played) {
    const penalty = positionPenalty(e.position, e.slotPosition);
    if (penalty >= 1000) keepers++;
    else if (penalty >= rules.position.minPenalty) far++;
  }
  add(
    "position",
    Math.round(
      clamp(far * rules.position.perPlayer + keepers * rules.position.keeper, rules.position.max) *
        factor,
    ),
    keepers > 0
      ? `${far} oyuncu mevkisinden uzakta, ${keepers} kaleci ya da kaleye saha oyuncusu`
      : `${far} oyuncu mevkisinden uzakta`,
  );

  // Aşırı pasif taktik (kilitteki ve canlı değişikliklerdeki en pasif hal).
  const base = team.tactic.instructions;
  const all = [base, ...ctx.liveInstructions];
  const passiveOf = (i: Pick<TeamInstructions, "mentality" | "pressing">) =>
    i.mentality + i.pressing;
  const lowest = Math.min(...all.map(passiveOf));
  const recent = ctx.recent.slice(0, rules.passive.recentMatches);
  const usual = recent.length > 0 ? average(recent.map(passiveOf)) : rules.passive.baseline;
  const drop = usual - lowest;
  add(
    "passive",
    clamp((drop - rules.passive.free) * rules.passive.perPoint, rules.passive.max),
    `Oyun anlayışı + pres ${lowest}, son maçların ortalaması ${fmt(usual)}`,
  );

  const lineupSignals = signals.reduce((s, x) => s + x.points, 0) > 0;

  if (ctx.ownBetAgainst)
    add("ownBet", rules.ownBet, "Menajer kendi takımının kazanmamasına oynadı");
  if (ctx.othersAgainstStake >= rules.othersBet.minStake) {
    add(
      "othersBet",
      rules.othersBet.points,
      `Başkaları bu takımın kazanmamasına ${ctx.othersAgainstStake} jeton yatırdı`,
    );
  }
  if (lineupSignals && ctx.opponentInRace) {
    add("race", rules.race.points, "Rakip şampiyonluk ya da küme yarışında");
  }
  if (lineupSignals && ctx.unbalancedTrade) {
    add("trade", rules.trade.points, "İki kulüp arasında yakın zamanda dengesiz takas");
  }

  const points = Math.min(
    100,
    signals.reduce((s, x) => s + x.points, 0),
  );
  return {
    points,
    flagged: points >= rules.threshold,
    signals,
    exceptions,
    played,
    best,
    tactic: {
      formation: team.tactic.formation,
      mentality: base.mentality,
      pressing: base.pressing,
      minMentality: Math.min(...all.map((i) => i.mentality)),
      minPressing: Math.min(...all.map((i) => i.pressing)),
      liveChanges: ctx.liveInstructions.length,
    },
  };
}

/**
 * Kupondaki ya da canlı bahisteki seçim, `side` tarafının **kazanmamasına** mı (rakip kazanır,
 * beraberlik ya da tarafın kazanmadığı skor). Diğer pazarlar sayılmaz.
 */
export function betAgainst(market: string, pick: string, side: "home" | "away"): boolean {
  const own = side === "home" ? "1" : "2";
  switch (market) {
    case "result":
      return pick !== own;
    case "doubleChance":
      return side === "home" ? pick === "X2" : pick === "1X";
    case "htft": {
      const ft = pick.split("/")[1];
      return ft !== undefined && ft !== own;
    }
    case "correctScore": {
      const m = /^(\d+)-(\d+)$/.exec(pick);
      if (!m) return false;
      const home = Number(m[1]);
      const away = Number(m[2]);
      return side === "home" ? home <= away : away <= home;
    }
    default:
      return false;
  }
}
