import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";
import type { MatchEvent } from "./match";
import { regulationEvents } from "./match-clock";

/**
 * Canlı iddia (GAME_DESIGN › İddia ve kara market). Maç sırasında tekli bahis; oranlar
 * maç öncesinin yaklaşık %60'ı. Maç sunucuda önceden simüle edildiği ve istemci olayları
 * `LIVE_LOOKAHEAD_MATCH_SECONDS` önden aldığı için **oran, o pencerenin sonundaki skora göre**
 * verilir: önden bilinen gol zaten fiyatın içindedir, avantaj sağlamaz.
 */

export const LIVE_MARKETS = ["result", "nextGoal", "totalGoals"] as const;
export const LiveMarketSchema = z.enum(LIVE_MARKETS);
export type LiveMarket = z.infer<typeof LiveMarketSchema>;

export const LIVE_MARKET_LABELS: Record<LiveMarket, string> = {
  result: "Maç sonucu",
  nextGoal: "Sıradaki gol",
  totalGoals: "2,5 alt / üst",
};

export const LIVE_PICKS: Record<LiveMarket, readonly string[]> = {
  result: ["1", "X", "2"],
  nextGoal: ["home", "away", "none"],
  totalGoals: ["under", "over"],
};

export function livePickLabel(market: LiveMarket, pick: string): string {
  if (market === "nextGoal")
    return pick === "home" ? "Ev sahibi" : pick === "away" ? "Deplasman" : "Gol yok";
  if (market === "totalGoals") return pick === "over" ? "Üst" : "Alt";
  return pick;
}

const ScoreSchema = z
  .object({ home: z.number().int().min(0), away: z.number().int().min(0) })
  .strict();

export const LiveBetRulesSchema = z
  .object({
    /** Maç öncesi orana göre çarpan (0,6 = %60). */
    oddsFactor: z.number().min(0.1).max(1),
    /** Bu dakikadan sonra canlı iddia kapanır. */
    closeMinute: z.number().int().min(1).max(90),
    minStake: z.number().int().min(1),
    maxStake: z.number().int().min(1),
  })
  .strict();
export type LiveBetRules = z.infer<typeof LiveBetRulesSchema>;

export const LiveOptionSchema = z
  .object({ pick: z.string(), odds: z.number().min(1), restricted: z.boolean() })
  .strict();

export const LiveFixtureOddsSchema = z
  .object({
    fixtureId: IdSchema,
    homeClubId: IdSchema,
    awayClubId: IdSchema,
    /** Ekrandaki dakika (bahis anı). */
    minute: z.number().int().min(0),
    /** Oranın dayandığı skor (lookahead penceresi dahil). */
    score: ScoreSchema,
    open: z.boolean(),
    ownMatch: z.boolean(),
    /** Sonucu belli olmuş seçenekler listelenmez; seçeneği kalmayan pazar da. */
    markets: z
      .array(z.object({ market: LiveMarketSchema, options: z.array(LiveOptionSchema) }).strict())
      .max(LIVE_MARKETS.length),
  })
  .strict();
export type LiveFixtureOdds = z.infer<typeof LiveFixtureOddsSchema>;

export const LiveBoardSchema = z
  .object({ rules: LiveBetRulesSchema, fixtures: z.array(LiveFixtureOddsSchema).max(20) })
  .strict();
export type LiveBoard = z.infer<typeof LiveBoardSchema>;

/** `odds`: istemcinin gördüğü oran; değiştiyse 409 `odds_changed` (yeni oranla tekrar dene). */
export const PlaceLiveBetBodySchema = z
  .object({
    fixtureId: IdSchema,
    market: LiveMarketSchema,
    pick: z.string().max(8),
    stake: z.number().int().min(1),
    odds: z.number().min(1),
  })
  .strict();
export type PlaceLiveBetBody = z.infer<typeof PlaceLiveBetBodySchema>;

export const LiveBetSchema = z
  .object({
    id: IdSchema,
    fixtureId: IdSchema,
    market: LiveMarketSchema,
    pick: z.string(),
    odds: z.number().min(1),
    stake: z.number().int().min(1),
    placedAt: IsoDateTimeSchema,
    minute: z.number().int().min(0),
    scoreAtBet: ScoreSchema,
    status: z.enum(["open", "won", "lost", "void"]),
    payout: z.number().int().min(0).nullable(),
  })
  .strict();
export type LiveBet = z.infer<typeof LiveBetSchema>;
export const LiveBetsSchema = z.array(LiveBetSchema).max(100);

/** 409 `betting_closed`, `odds_changed`, `insufficient_balance`, `own_match_restricted`; 400 `invalid_bet`. */
export const LIVE_BET_ERROR_CODES = [
  "betting_closed",
  "odds_changed",
  "insufficient_balance",
  "own_match_restricted",
  "invalid_bet",
] as const;

/** Kendi maçında yalnızca kendi lehine: kendi galibiyetin, kendi sıradaki golün. */
export function liveOwnMatchAllowed(market: LiveMarket, pick: string, side: "home" | "away") {
  if (market === "result") return pick === (side === "home" ? "1" : "2");
  if (market === "nextGoal") return pick === side;
  return false;
}

/**
 * Bahsin sonucu. `afterSeconds`: bahsin fiyatlandığı maç saniyesi (lookahead dahil);
 * `nowSeconds`: şu anki maç saniyesi, maç bittiyse `Infinity`. Belli değilse null.
 * Yalnızca normal süre sayılır (ilk `fullTime`'a kadar).
 */
export function liveBetWins(
  market: LiveMarket,
  pick: string,
  events: readonly MatchEvent[],
  afterSeconds: number,
  nowSeconds: number,
): boolean | null {
  // Normal süre golleri (kupa uzatmasındakiler sayılmaz).
  const goals = regulationEvents(events).filter((e) => e.type === "goal");
  const finished = nowSeconds === Infinity;
  if (market === "nextGoal") {
    const next = goals.find((g) => g.t > afterSeconds);
    if (next && next.t <= nowSeconds) return pick === next.side;
    return finished ? pick === "none" : null;
  }
  if (!finished) return null;
  const home = goals.filter((g) => g.side === "home").length;
  const away = goals.length - home;
  if (market === "totalGoals") return home + away > 2.5 === (pick === "over");
  return pick === (home > away ? "1" : home < away ? "2" : "X");
}
