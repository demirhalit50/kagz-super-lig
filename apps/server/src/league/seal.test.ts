import { describe, expect, it } from "vitest";
import { addDays, canonicalJson, leafHash, localDayHour, sealHash } from "./seal";

describe("günün mührü (saf)", () => {
  it("kayıt özeti anahtar sırasından bağımsız", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: null, c: "x" }] })).toBe(
      '{"a":[2,{"c":"x","d":null}],"b":1}',
    );
    expect(leafHash({ a: 1, b: 2 })).toBe(leafHash({ b: 2, a: 1 }));
    expect(leafHash({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("mühür önceki mühre, güne ve kayıtların sırasına bağlı", () => {
    const leaves = [
      { kind: "match" as const, ref: "m", hash: leafHash({ x: 1 }) },
      { kind: "budget" as const, ref: "1", hash: leafHash({ x: 2 }) },
    ];
    const first = sealHash(null, "2026-12-06", leaves);
    expect(first).toBe(sealHash(null, "2026-12-06", leaves));
    expect(first).not.toBe(sealHash(null, "2026-12-07", leaves));
    expect(first).not.toBe(sealHash(null, "2026-12-06", [...leaves].reverse()));
    expect(sealHash(first, "2026-12-07", [])).not.toBe(sealHash(null, "2026-12-07", []));
  });

  it("gün ve saat lig saat dilimiyle", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    // 22:30 UTC İstanbul'da ertesi gün 01:30.
    expect(localDayHour(new Date("2026-12-06T22:30:00Z"), "Europe/Istanbul")).toEqual({
      day: "2026-12-07",
      hour: 1,
    });
  });
});
