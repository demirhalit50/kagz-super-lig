import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import type { MatchEvent, MatchStats, Score } from "./match";
import { regulationEvents } from "./match-clock";

/**
 * İddia (GAME_DESIGN › İddia ve kara market, Halit kararı 2026-12-01). Jeton menajerin kişisel
 * hesabıdır; kulüp kasasından ayrıdır ve oyun ekonomisine etkisi yoktur. Gerçek para yoktur.
 * Kupon: 1–3 banko + en çok 8 ek seçim. Bankoların hepsi tutarsa ödeme garanti (yatırılan ×
 * banko oranları); tutan her ek seçim ödemeyi kendi oranıyla çarpar, tutmayan ek seçim kuponu
 * yakmaz. Bir banko yatarsa kupon yanar.
 */

// --- Pazarlar ---

export const STANDARD_MARKETS = [
  "result",
  "doubleChance",
  "halfTime",
  "htft",
  "totalGoals",
  "btts",
  "goalRange",
  "correctScore",
] as const;
export const ADVANCED_MARKETS = [
  "anytimeScorer",
  "firstScorer",
  "firstGoalTime",
  "redCard",
  "penalty",
  "corners",
  "yellowCards",
  "playerOfMatch",
  "ownGoal",
  "lateGoal",
  "hatTrick",
] as const;
export const MARKETS = [...STANDARD_MARKETS, ...ADVANCED_MARKETS] as const;
export const MarketSchema = z.enum(MARKETS);
export type Market = z.infer<typeof MarketSchema>;

export const MARKET_LABELS: Record<Market, string> = {
  result: "Maç sonucu",
  doubleChance: "Çifte şans",
  halfTime: "İlk yarı sonucu",
  htft: "İlk yarı / maç sonu",
  totalGoals: "2,5 alt / üst",
  btts: "Karşılıklı gol",
  goalRange: "Toplam gol",
  correctScore: "Skor",
  anytimeScorer: "Golü kim atar",
  firstScorer: "İlk golü kim atar",
  firstGoalTime: "İlk gol dakikası",
  redCard: "Kırmızı kart",
  penalty: "Penaltı",
  corners: "Korner 9,5 alt / üst",
  yellowCards: "Sarı kart 3,5 alt / üst",
  playerOfMatch: "Maçın oyuncusu",
  ownGoal: "Kendi kalesine gol",
  lateGoal: "80. dakikadan sonra gol",
  hatTrick: "Hat-trick",
};

/** Alt/üst sınırları. */
export const TOTAL_GOALS_LINE = 2.5;
export const CORNERS_LINE = 9.5;
export const YELLOW_CARDS_LINE = 3.5;
export const LATE_GOAL_MINUTE = 80;

const RESULT_PICKS = ["1", "X", "2"] as const;
export const GOAL_RANGES = ["0-1", "2-3", "4-5", "6+"] as const;
export const FIRST_GOAL_TIMES = [
  "0-15",
  "16-30",
  "31-45",
  "46-60",
  "61-75",
  "76-90",
  "none",
] as const;
/** Tam skorda 0–4 arası her skor ve "other". */
export const CORRECT_SCORE_MAX = 4;

/** Oyuncu gerektirmeyen pazarların seçenekleri (oyuncu pazarlarında seçim oyuncu id'sidir). */
export function marketPicks(market: Market): readonly string[] | null {
  switch (market) {
    case "result":
    case "halfTime":
      return RESULT_PICKS;
    case "doubleChance":
      return ["1X", "12", "X2"];
    case "htft":
      return RESULT_PICKS.flatMap((a) => RESULT_PICKS.map((b) => `${a}/${b}`));
    case "totalGoals":
    case "corners":
    case "yellowCards":
      return ["under", "over"];
    case "goalRange":
      return GOAL_RANGES;
    case "correctScore": {
      const out: string[] = [];
      for (let h = 0; h <= CORRECT_SCORE_MAX; h++) {
        for (let a = 0; a <= CORRECT_SCORE_MAX; a++) out.push(`${h}-${a}`);
      }
      return [...out, "other"];
    }
    case "firstGoalTime":
      return FIRST_GOAL_TIMES;
    case "btts":
    case "redCard":
    case "penalty":
    case "ownGoal":
    case "lateGoal":
    case "hatTrick":
      return ["yes", "no"];
    case "anytimeScorer":
    case "playerOfMatch":
      return null;
    case "firstScorer":
      return null; // oyuncu id'si ya da "none"
  }
}

/** Seçeneğin Türkçe adı (oyuncu pazarlarında oyuncu adı ayrıca verilir). */
export function pickLabel(market: Market, pick: string): string {
  if (pick === "yes") return "Var";
  if (pick === "no") return "Yok";
  if (pick === "under") return "Alt";
  if (pick === "over") return "Üst";
  if (pick === "none") return "Gol yok";
  if (pick === "other") return "Diğer";
  if (market === "goalRange") return `${pick} gol`;
  if (market === "firstGoalTime") return `${pick}'`;
  if (market === "correctScore") return pick.replace("-", " – ");
  return pick;
}

// --- Maç sonucu özeti ve değerlendirme ---

/** Bahis değerlendirmesi için maçın normal süre özeti. */
export interface MatchOutcome {
  ht: Score;
  ft: Score;
  /** Gol atanlar (kendi kalesine gol hariç), sırayla. */
  scorers: string[];
  firstScorer: string | null;
  /** İlk golün dakikası (kendi kalesine gol dahil); gol yoksa null. */
  firstGoalMinute: number | null;
  redCards: number;
  yellowCards: number;
  penalties: number;
  corners: number;
  ownGoals: number;
  lateGoal: boolean;
  playerOfTheMatchId: string | null;
}

/** Olaylardan özet: yalnızca normal süre (kupada uzatma ve penaltı sayılmaz; `regulationEvents`). */
export function matchOutcome(
  allEvents: MatchEvent[],
  stats: MatchStats | null,
  playerOfTheMatchId: string | null,
): MatchOutcome {
  const o: MatchOutcome = {
    ht: { home: 0, away: 0 },
    ft: { home: 0, away: 0 },
    scorers: [],
    firstScorer: null,
    firstGoalMinute: null,
    redCards: 0,
    yellowCards: 0,
    penalties: 0,
    corners: (stats?.corners.home ?? 0) + (stats?.corners.away ?? 0),
    ownGoals: 0,
    lateGoal: false,
    playerOfTheMatchId,
  };
  const events = regulationEvents(allEvents);
  let firstHalf = true;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.type === "halfTime") firstHalf = false;
    else if (e.type === "redCard") o.redCards++;
    else if (e.type === "yellowCard") o.yellowCards++;
    else if (e.type === "penalty") o.penalties++;
    else if (e.type === "goal" && e.side) {
      o.ft[e.side]++;
      if (firstHalf) o.ht[e.side]++;
      o.firstGoalMinute ??= e.minute;
      if (e.minute >= LATE_GOAL_MINUTE) o.lateGoal = true;
      const prev = events[i - 1];
      const own = prev?.type === "ownGoal" && prev.playerId === e.playerId;
      if (own) o.ownGoals++;
      else if (e.playerId) {
        o.scorers.push(e.playerId);
        o.firstScorer ??= e.playerId;
      }
    }
  }
  return o;
}

const resultOf = (s: Score) => (s.home > s.away ? "1" : s.home < s.away ? "2" : "X");
const yesNo = (v: boolean) => (v ? "yes" : "no");

/** Seçim tuttu mu. Bilinmeyen seçim tutmamış sayılır. */
export function selectionWins(market: Market, pick: string, o: MatchOutcome): boolean {
  const total = o.ft.home + o.ft.away;
  const ft = resultOf(o.ft);
  switch (market) {
    case "result":
      return pick === ft;
    case "halfTime":
      return pick === resultOf(o.ht);
    case "doubleChance":
      return pick.includes(ft);
    case "htft":
      return pick === `${resultOf(o.ht)}/${ft}`;
    case "totalGoals":
      return pick === (total > TOTAL_GOALS_LINE ? "over" : "under");
    case "btts":
      return pick === yesNo(o.ft.home > 0 && o.ft.away > 0);
    case "goalRange":
      return pick === (total <= 1 ? "0-1" : total <= 3 ? "2-3" : total <= 5 ? "4-5" : "6+");
    case "correctScore": {
      const big = o.ft.home > CORRECT_SCORE_MAX || o.ft.away > CORRECT_SCORE_MAX;
      return pick === (big ? "other" : `${o.ft.home}-${o.ft.away}`);
    }
    case "anytimeScorer":
      return o.scorers.includes(pick);
    case "firstScorer":
      return pick === (o.firstScorer ?? "none");
    case "firstGoalTime": {
      const m = o.firstGoalMinute;
      if (m === null) return pick === "none";
      const band =
        m <= 15
          ? "0-15"
          : m <= 30
            ? "16-30"
            : m <= 45
              ? "31-45"
              : m <= 60
                ? "46-60"
                : m <= 75
                  ? "61-75"
                  : "76-90";
      return pick === band;
    }
    case "redCard":
      return pick === yesNo(o.redCards > 0);
    case "penalty":
      return pick === yesNo(o.penalties > 0);
    case "corners":
      return pick === (o.corners > CORNERS_LINE ? "over" : "under");
    case "yellowCards":
      return pick === (o.yellowCards > YELLOW_CARDS_LINE ? "over" : "under");
    case "playerOfMatch":
      return pick === o.playerOfTheMatchId;
    case "ownGoal":
      return pick === yesNo(o.ownGoals > 0);
    case "lateGoal":
      return pick === yesNo(o.lateGoal);
    case "hatTrick": {
      const counts = new Map<string, number>();
      for (const s of o.scorers) counts.set(s, (counts.get(s) ?? 0) + 1);
      return pick === yesNo([...counts.values()].some((c) => c >= 3));
    }
  }
}

/**
 * Kendi maçında yalnızca kendi takımının lehine seçim (GAME_DESIGN). `side` menajerin tarafı,
 * `ownPlayer` seçimdeki oyuncu menajerin takımındaysa true.
 */
export function ownMatchAllowed(
  market: Market,
  pick: string,
  side: "home" | "away",
  ownPlayer: boolean,
): boolean {
  const win = side === "home" ? "1" : "2";
  switch (market) {
    case "result":
    case "halfTime":
      return pick === win;
    case "doubleChance":
      return pick === (side === "home" ? "1X" : "X2");
    case "htft":
      return pick.endsWith(`/${win}`);
    case "correctScore": {
      if (pick === "other") return false;
      const [h, a] = pick.split("-").map(Number) as [number, number];
      return side === "home" ? h > a : a > h;
    }
    case "anytimeScorer":
    case "firstScorer":
    case "playerOfMatch":
      return ownPlayer;
    default:
      return false;
  }
}

// --- Şemalar ---

export const BettingRulesSchema = z
  .object({
    winReward: z.number().int().min(0),
    drawReward: z.number().int().min(0),
    lossReward: z.number().int().min(0),
    startBalance: z.number().int().min(0),
    minStake: z.number().int().min(1),
    maxStake: z.number().int().min(1),
    minBankos: z.number().int().min(1),
    maxBankos: z.number().int().min(1),
    maxExtras: z.number().int().min(0),
    closeMinutes: z.number().min(0),
    oddsBoost: z.number().min(0),
  })
  .strict();
export type BettingRules = z.infer<typeof BettingRulesSchema>;

export const OddsOptionSchema = z
  .object({
    pick: z.string().min(1).max(64),
    /** Oyuncu pazarlarında oyuncunun adı; diğerlerinde null. */
    playerName: z.string().nullable(),
    odds: z.number().min(1),
    /** Kendi maçında aleyhine olduğu için bu kullanıcıya kapalı. */
    restricted: z.boolean(),
  })
  .strict();
export type OddsOption = z.infer<typeof OddsOptionSchema>;

export const MarketOddsSchema = z
  .object({ market: MarketSchema, options: z.array(OddsOptionSchema).min(1) })
  .strict();
export type MarketOdds = z.infer<typeof MarketOddsSchema>;

export const FixtureOddsSchema = z
  .object({
    fixtureId: IdSchema,
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    scheduledAt: IsoDateTimeSchema,
    /** Kuponlar bu ana kadar oynanır (maçtan `closeMinutes` önce). */
    closesAt: IsoDateTimeSchema,
    /** Menajerin kendi maçı (yalnızca lehine seçim). */
    ownMatch: z.boolean(),
    markets: z.array(MarketOddsSchema),
  })
  .strict();
export type FixtureOdds = z.infer<typeof FixtureOddsSchema>;

export const BettingBoardSchema = z
  .object({ rules: BettingRulesSchema, fixtures: z.array(FixtureOddsSchema) })
  .strict();
export type BettingBoard = z.infer<typeof BettingBoardSchema>;

export const CouponPickSchema = z
  .object({
    fixtureId: IdSchema,
    market: MarketSchema,
    pick: z.string().min(1).max(64),
    banko: z.boolean(),
  })
  .strict();
export type CouponPick = z.infer<typeof CouponPickSchema>;

export const PlaceCouponBodySchema = z
  .object({
    stake: z.number().int().min(1),
    picks: z.array(CouponPickSchema).min(1).max(20),
  })
  .strict();
export type PlaceCouponBody = z.infer<typeof PlaceCouponBodySchema>;

export const SELECTION_STATUSES = ["pending", "won", "lost", "void"] as const;
export const COUPON_STATUSES = ["open", "won", "lost"] as const;

export const CouponSelectionSchema = CouponPickSchema.extend({
  /** Kupon oynandığı andaki oran (sabit). */
  odds: z.number().min(1),
  playerName: z.string().nullable(),
  status: z.enum(SELECTION_STATUSES),
}).strict();
export type CouponSelection = z.infer<typeof CouponSelectionSchema>;

export const CouponSchema = z
  .object({
    id: IdSchema,
    placedAt: IsoDateTimeSchema,
    stake: z.number().int().min(1),
    selections: z.array(CouponSelectionSchema).min(1),
    status: z.enum(COUPON_STATUSES),
    /** Bankoların hepsi tutarsa en az ödeme. */
    guaranteedPayout: z.number().int().min(0),
    /** Her seçim tutarsa ödeme. */
    maxPayout: z.number().int().min(0),
    /** Sonuçlanınca ödenen (yandıysa 0); açıkken null. */
    payout: z.number().int().min(0).nullable(),
  })
  .strict();
export type Coupon = z.infer<typeof CouponSchema>;

/**
 * `purchase`: kara marketten alışveriş (eksi). `seasonGoal`: tutan sezon hedefinin ödülü
 * (bkz. season-goal.ts; `refId` hedefin kimliği). `tournament`: Salı Turnuvası ödülü (şampiyon
 * ve finalist; bkz. `tournament.ts`).
 */
export const WALLET_TX_KINDS = [
  "start",
  "matchWin",
  "matchDraw",
  /** Kaybedilen maçın jetonu (Halit kararı, 2026-12-14). */
  "matchLoss",
  "stake",
  "payout",
  "purchase",
  "seasonGoal",
  "tournament",
  /** Şike cezası: maçın kuponları ve canlı bahisleri iptal (fark geri alınır ya da iade). */
  "betCancel",
  /** Bahisli dostluk maçı (shared `friendly.ts`): konan, geri alınan ve kazanılan jeton. */
  "friendlyWager",
  "friendlyWagerRefund",
  "friendlyWagerWin",
  /** Ayın menajeri ödülü (shared `manager-of-month.ts`). */
  "managerOfMonth",
] as const;
export const WalletTxSchema = z
  .object({
    id: IdSchema,
    at: IsoDateTimeSchema,
    kind: z.enum(WALLET_TX_KINDS),
    amount: z.number().int(),
    /** Maç, kupon ya da kara market eşyası. */
    refId: IdSchema.nullable(),
  })
  .strict();
export type WalletTx = z.infer<typeof WalletTxSchema>;

export const WalletSchema = z
  .object({
    /** Şike cezasıyla kupon iptalinden sonra eksi olabilir (GAME_DESIGN › Şike tespiti). */
    balance: z.number().int(),
    /** Yeniden eskiye, en çok 50. */
    transactions: z.array(WalletTxSchema).max(50),
  })
  .strict();
export type Wallet = z.infer<typeof WalletSchema>;

export const CouponsSchema = z.array(CouponSchema).max(100);

/** 409 `betting_closed`, `insufficient_balance`, `own_match_restricted`; 400 `invalid_coupon`. */
export const BETTING_ERROR_CODES = [
  "betting_closed",
  "insufficient_balance",
  "own_match_restricted",
  "invalid_coupon",
] as const;

/** Banko kuralıyla ödeme: banko yatarsa 0; tutan ek seçimler çarpar; ertelenen 1,00. */
export function couponPayout(
  stake: number,
  selections: Pick<CouponSelection, "banko" | "odds" | "status">[],
): { guaranteed: number; max: number; payout: number | null; status: Coupon["status"] } {
  const prod = (xs: number[]) => xs.reduce((a, b) => a * b, 1);
  // Kayan nokta: 100 × 2,51 = 250,99999… çıkar; aşağı yuvarlamadan önce küçük pay eklenir.
  const floor = (x: number) => Math.floor(x + 1e-6);
  const bankos = selections.filter((s) => s.banko);
  const extras = selections.filter((s) => !s.banko);
  const guaranteed = floor(stake * prod(bankos.map((s) => s.odds)));
  const max = floor(stake * prod(selections.map((s) => s.odds)));
  if (bankos.some((s) => s.status === "lost"))
    return { guaranteed, max, payout: 0, status: "lost" };
  if (selections.some((s) => s.status === "pending")) {
    return { guaranteed, max, payout: null, status: "open" };
  }
  const odds = (s: (typeof selections)[number]) => (s.status === "won" ? s.odds : 1);
  const payout = floor(stake * prod(bankos.map(odds)) * prod(extras.map(odds)));
  return { guaranteed, max, payout, status: "won" };
}

/** Kupon kurallarını denetler; hata varsa Türkçe neden. */
export function couponProblem(body: PlaceCouponBody, rules: BettingRules): string | null {
  const bankos = body.picks.filter((p) => p.banko).length;
  const extras = body.picks.length - bankos;
  if (bankos < rules.minBankos) return `En az ${rules.minBankos} banko seç.`;
  if (bankos > rules.maxBankos) return `En çok ${rules.maxBankos} banko olur.`;
  if (extras > rules.maxExtras) return `Bankoların yanına en çok ${rules.maxExtras} seçim eklenir.`;
  if (new Set(body.picks.map((p) => p.fixtureId)).size !== body.picks.length) {
    return "Bir kuponda aynı maçtan tek seçim olur.";
  }
  if (body.stake < rules.minStake || body.stake > rules.maxStake) {
    return `Yatırılan jeton ${rules.minStake}–${rules.maxStake} arasında olmalı.`;
  }
  return null;
}
