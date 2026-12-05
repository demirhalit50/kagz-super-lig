import { describe, expect, it } from "vitest";
import { daysBetween, localDay, localHour } from "./local-time";

describe("lig saat dilimi", () => {
  it("gün ve saat İstanbul'a göre", () => {
    // 21:30 UTC = 00:30 İstanbul (ertesi gün).
    const at = new Date("2026-12-05T21:30:00Z");
    expect(localDay(at, "Europe/Istanbul")).toBe("2026-12-06");
    expect(localHour(at, "Europe/Istanbul")).toBe(0);
    expect(localDay(at, "UTC")).toBe("2026-12-05");
    expect(localHour(at, "UTC")).toBe(21);
  });

  it("gün farkı", () => {
    expect(daysBetween("2026-12-05", "2026-12-05")).toBe(0);
    expect(daysBetween("2026-12-05", "2027-01-04")).toBe(30);
    expect(daysBetween("2026-12-06", "2026-12-05")).toBe(-1);
  });
});
