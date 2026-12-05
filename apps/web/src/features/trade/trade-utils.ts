import {
  ApiRequestError,
  TRADE_ERROR_CODES,
  TRADE_ERROR_MESSAGES,
  type Trade,
  type TradeErrorCode,
  type TradeSide,
  type TradeStatus,
} from "@kagz/shared";

const isTradeError = (code: string): code is TradeErrorCode =>
  (TRADE_ERROR_CODES as readonly string[]).includes(code);

/** Sunucu hata kodunun Türkçe metni (shared `TRADE_ERROR_MESSAGES`). */
export function tradeErrorText(err: unknown): string {
  if (err instanceof ApiRequestError) {
    if (isTradeError(err.code)) return TRADE_ERROR_MESSAGES[err.code];
    if (err.status === 403) return "Bu işlemi yapamazsın.";
    if (err.status === 404) return "Teklif bulunamadı.";
  }
  return "Yapılamadı. Tekrar dene.";
}

/**
 * Teklif, bakan kulübün gözünden: verdiği ve aldığı oyuncular, ödediği ya da aldığı para, karşı
 * kulüp ve iki tarafın değeri.
 */
export function tradePerspective(trade: Trade, clubId: string) {
  const outgoing = trade.proposerClubId === clubId;
  const mySide: TradeSide = outgoing ? "proposer" : "receiver";
  const money = trade.money;
  return {
    outgoing,
    partnerClubId: outgoing ? trade.receiverClubId : trade.proposerClubId,
    give: outgoing ? trade.proposerPlayers : trade.receiverPlayers,
    get: outgoing ? trade.receiverPlayers : trade.proposerPlayers,
    moneyOut: money && money.payer === mySide ? money.amount : 0,
    moneyIn: money && money.payer !== mySide ? money.amount : 0,
    giveValue: outgoing ? trade.values.proposer : trade.values.receiver,
    getValue: outgoing ? trade.values.receiver : trade.values.proposer,
  };
}

export const STATUS_VARIANT: Record<TradeStatus, "home" | "success" | "danger" | "outline"> = {
  pending: "home",
  accepted: "success",
  rejected: "danger",
  withdrawn: "outline",
  expired: "outline",
  cancelled: "outline",
};
