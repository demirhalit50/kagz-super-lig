import { describe, expect, it } from "vitest";
import { TransferSchema, TransfersQuerySchema, dealFee } from "./transfers";

describe("son transferler: bedelin oyuncuya ayrılması", () => {
  it("tek oyunculu anlaşmada parayı alan kulüp ödüyorsa bedel oyuncunundur", () => {
    expect(dealFee({ playerCount: 1, money: 250_000, payerClubId: "b", toClubId: "b" })).toEqual({
      fee: 250_000,
      dealMoney: null,
    });
  });
  it("para yoksa bedel 0'dır (bedelsiz satış ya da kiralama)", () => {
    expect(dealFee({ playerCount: 1, money: 0, payerClubId: null, toClubId: "b" })).toEqual({
      fee: 0,
      dealMoney: null,
    });
  });
  it("parayı oyuncuyu veren kulüp ödüyorsa bedel ayrılamaz: para anlaşmada kalır", () => {
    expect(dealFee({ playerCount: 1, money: 50_000, payerClubId: "a", toClubId: "b" })).toEqual({
      fee: null,
      dealMoney: { amount: 50_000, payerClubId: "a" },
    });
  });
  it("çok oyunculu anlaşmada (takas, toplu satış) bedel ayrılamaz", () => {
    expect(dealFee({ playerCount: 2, money: 100_000, payerClubId: "b", toClubId: "b" })).toEqual({
      fee: null,
      dealMoney: { amount: 100_000, payerClubId: "b" },
    });
    expect(dealFee({ playerCount: 3, money: 0, payerClubId: null, toClubId: "b" })).toEqual({
      fee: null,
      dealMoney: null,
    });
  });
});

describe("son transferler: şema", () => {
  const transfer = {
    id: "auction:l1",
    dealId: "auction:l1",
    kind: "auction",
    at: "2027-01-10T12:00:00.000Z",
    season: 2,
    player: { playerId: "p1", name: "Ali Yılmaz", position: "ST", age: 24 },
    source: "league",
    fromClubId: null,
    fromClubName: null,
    toClubId: "c1",
    toClubName: "Kulüp",
    fee: 500_000,
    dealMoney: null,
    valueThen: 400_000,
  };
  it("geçerli satırı kabul eder; fazladan (gizli) alanı reddeder", () => {
    expect(TransferSchema.safeParse(transfer).success).toBe(true);
    expect(TransferSchema.safeParse({ ...transfer, potential: 80 }).success).toBe(false);
    expect(
      TransferSchema.safeParse({ ...transfer, player: { ...transfer.player, potential: 80 } })
        .success,
    ).toBe(false);
  });
  it("sorgu: limit 1–100, offset 0 ve üstü, bilinmeyen alan yok", () => {
    expect(TransfersQuerySchema.parse({ limit: "30", offset: "60" })).toEqual({
      limit: 30,
      offset: 60,
    });
    expect(TransfersQuerySchema.parse({})).toEqual({});
    for (const bad of [{ limit: "0" }, { limit: "101" }, { offset: "-1" }, { page: "2" }]) {
      expect(TransfersQuerySchema.safeParse(bad).success).toBe(false);
    }
  });
});
