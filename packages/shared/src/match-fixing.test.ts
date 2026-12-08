import { describe, expect, it } from "vitest";
import { contract } from "./contract";
import {
  MATCH_FIXING_SIGNALS,
  MATCH_FIXING_SIGNAL_LABELS,
  MatchFixingClaimBodySchema,
  MatchFixingPenaltyBodySchema,
} from "./match-fixing";
import { WalletSchema } from "./betting";

describe("şike sözleşmesi", () => {
  it("her işaretin etiketi var", () => {
    for (const s of MATCH_FIXING_SIGNALS) expect(MATCH_FIXING_SIGNAL_LABELS[s]).toBeTruthy();
  });

  it("iddia gerekçesi 10–300 karakter", () => {
    expect(MatchFixingClaimBodySchema.safeParse({ reason: "kısa" }).success).toBe(false);
    expect(MatchFixingClaimBodySchema.safeParse({ reason: "Bilerek kaybetti gibi" }).success).toBe(
      true,
    );
  });

  it("ceza gövdesi sınırları", () => {
    const base = {
      clubId: "c1",
      reason: "Şike kanıtlandı",
      points: 3,
      fine: 1_000_000,
      cancelBets: true,
      morale: false,
      announce: true,
    };
    expect(MatchFixingPenaltyBodySchema.safeParse(base).success).toBe(true);
    expect(MatchFixingPenaltyBodySchema.safeParse({ ...base, points: 31 }).success).toBe(false);
    expect(MatchFixingPenaltyBodySchema.safeParse({ ...base, fine: -1 }).success).toBe(false);
  });

  it("cüzdan eksi olabilir (kupon iptali)", () => {
    expect(WalletSchema.safeParse({ balance: -250, transactions: [] }).success).toBe(true);
  });

  it("uçlar sözleşmede", () => {
    expect(contract.adminPenalizeMatchFixing.path).toBe("/admin/match-fixing/:fixtureId/penalty");
    expect(contract.createMatchFixingClaim.access).toBe("user");
  });
});
