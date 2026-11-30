import { describe, expect, it } from "vitest";
import { AuditEntrySchema, AuditLogPageSchema, findForbiddenAuditKey } from "./audit";

const entry = {
  id: 1,
  createdAt: "2026-11-30T21:00:00+03:00",
  actor: { userId: "u-1", displayName: "Halit" },
  action: "settings.update",
  target: "auction.minIncrement",
  before: { value: 5 },
  after: { value: 10 },
};

describe("işlem kaydı şeması", () => {
  it("normal kaydı kabul eder", () => {
    expect(AuditLogPageSchema.safeParse({ entries: [entry], nextCursor: null }).success).toBe(true);
  });

  it("gizli oyuncu değerini, e-postayı ve davet kodunu reddeder (iç içe olsa da)", () => {
    for (const after of [
      { player: { potential: 80 } },
      [{ growthRate: 1.1 }],
      { email: "a@b.c" },
      { invite: { token: "x" } },
    ]) {
      expect(AuditEntrySchema.safeParse({ ...entry, after }).success).toBe(false);
    }
  });

  it("aktörde e-posta alanına izin vermez", () => {
    const actor = { ...entry.actor, email: "a@b.c" };
    expect(AuditEntrySchema.safeParse({ ...entry, actor }).success).toBe(false);
  });

  it("yasak anahtar yoksa null döner", () => {
    expect(findForbiddenAuditKey({ a: [1, { b: null }] })).toBeNull();
  });
});
