import { describe, expect, it } from "vitest";
import {
  ProposeTradeBodySchema,
  TRADE_ERROR_CODES,
  TRADE_ERROR_MESSAGES,
  TRADE_KINDS,
  TRADE_KIND_LABELS,
  TRADE_MAX_VALUE_GAP,
  TRADE_STATUSES,
  TRADE_STATUS_LABELS,
  loanBorrowerSide,
  tradeSideValue,
  tradeValueGapOk,
} from "./trade";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("takas sözleşmesi", () => {
  it("değer: verilen oyuncuların taban fiyatı + o tarafın verdiği para", () => {
    const money = { amount: 2_000_000, payer: "proposer" as const };
    expect(tradeSideValue("proposer", [1_000_000, 500_000], money)).toBe(3_500_000);
    expect(tradeSideValue("receiver", [4_000_000], money)).toBe(4_000_000);
    expect(tradeSideValue("receiver", [], null)).toBe(0);
  });

  it("adalet sınırı: küçük değer büyüğün en az %70'i", () => {
    expect(tradeValueGapOk(7_000_000, 10_000_000, TRADE_MAX_VALUE_GAP)).toBe(true);
    expect(tradeValueGapOk(10_000_000, 7_000_000, TRADE_MAX_VALUE_GAP)).toBe(true);
    expect(tradeValueGapOk(6_999_999, 10_000_000, TRADE_MAX_VALUE_GAP)).toBe(false);
    // Hediye (karşılıksız oyuncu) ve boş teklif geçmez.
    expect(tradeValueGapOk(0, 3_000_000, TRADE_MAX_VALUE_GAP)).toBe(false);
    expect(tradeValueGapOk(0, 0, TRADE_MAX_VALUE_GAP)).toBe(false);
  });

  it("gövde: en az bir oyuncu, oyuncu bir kez, para pozitif", () => {
    const base = { receiverClubId: id(1), offeredPlayerIds: [id(2)], requestedPlayerIds: [id(3)] };
    expect(ProposeTradeBodySchema.safeParse(base).success).toBe(true);
    // Doğrudan satış: yalnızca para verip oyuncu istemek.
    expect(
      ProposeTradeBodySchema.safeParse({
        ...base,
        offeredPlayerIds: [],
        money: { amount: 1_000_000, payer: "proposer" },
      }).success,
    ).toBe(true);
    expect(
      ProposeTradeBodySchema.safeParse({ ...base, offeredPlayerIds: [], requestedPlayerIds: [] })
        .success,
    ).toBe(false);
    expect(ProposeTradeBodySchema.safeParse({ ...base, requestedPlayerIds: [id(2)] }).success).toBe(
      false,
    );
    expect(
      ProposeTradeBodySchema.safeParse({ ...base, money: { amount: 0, payer: "receiver" } })
        .success,
    ).toBe(false);
    expect(ProposeTradeBodySchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });

  it("kiralama gövdesi: oyuncular tek yönde, bedeli kiralayan öder", () => {
    const lend = {
      receiverClubId: id(1),
      kind: "loan" as const,
      offeredPlayerIds: [id(2)],
      requestedPlayerIds: [],
    };
    const borrow = { ...lend, offeredPlayerIds: [], requestedPlayerIds: [id(3)] };
    const ok = (body: unknown) => ProposeTradeBodySchema.safeParse(body).success;
    expect(ok(lend)).toBe(true);
    expect(ok(borrow)).toBe(true);
    expect(ok({ ...lend, requestedPlayerIds: [id(3)] })).toBe(false);
    // Kiraya verirken kiralayan karşı taraftır; isterken gönderendir.
    expect(loanBorrowerSide(lend)).toBe("receiver");
    expect(loanBorrowerSide(borrow)).toBe("proposer");
    expect(ok({ ...lend, money: { amount: 100_000, payer: "receiver" } })).toBe(true);
    expect(ok({ ...lend, money: { amount: 100_000, payer: "proposer" } })).toBe(false);
    expect(ok({ ...borrow, money: { amount: 100_000, payer: "proposer" } })).toBe(true);
    expect(ok({ ...borrow, money: { amount: 100_000, payer: "receiver" } })).toBe(false);
    // Tür verilmezse takastır: iki yönlü teklif ve iki tarafın da para vermesi serbest.
    const trade = { ...lend, kind: undefined, requestedPlayerIds: [id(3)] };
    expect(ok({ ...trade, money: { amount: 100_000, payer: "proposer" } })).toBe(true);
    expect(ok({ ...lend, kind: "gift" })).toBe(false);
  });

  it("her durumun, türün ve hata kodunun Türkçe metni var", () => {
    for (const s of TRADE_STATUSES) expect(TRADE_STATUS_LABELS[s]).toBeTruthy();
    for (const k of TRADE_KINDS) expect(TRADE_KIND_LABELS[k]).toBeTruthy();
    for (const c of TRADE_ERROR_CODES) expect(TRADE_ERROR_MESSAGES[c]).toBeTruthy();
  });
});
