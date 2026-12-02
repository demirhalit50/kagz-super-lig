import { describe, expect, it } from "vitest";
import { matchdayDates } from "./matchdays";

const iso = (dates: Date[]) => dates.map((d) => d.toISOString());

describe("maç günleri", () => {
  it("Salı ve Cuma 21:00 (İstanbul) → 18:00 UTC, sırayla", () => {
    // 2026-12-08 Salı.
    expect(iso(matchdayDates("2026-12-08", "0 21 * * 2,5", "Europe/Istanbul", 5))).toEqual([
      "2026-12-08T18:00:00.000Z",
      "2026-12-11T18:00:00.000Z",
      "2026-12-15T18:00:00.000Z",
      "2026-12-18T18:00:00.000Z",
      "2026-12-22T18:00:00.000Z",
    ]);
  });

  it("başlangıç günü maç günü değilse sonraki maç gününden başlar", () => {
    // 2026-12-09 Çarşamba → ilk maç Cuma.
    expect(iso(matchdayDates("2026-12-09", "0 21 * * 2,5", "Europe/Istanbul", 2))).toEqual([
      "2026-12-11T18:00:00.000Z",
      "2026-12-15T18:00:00.000Z",
    ]);
  });

  it("başlangıç gününün gece yarısındaki maç günü de dahil", () => {
    expect(iso(matchdayDates("2026-12-08", "0 0 * * *", "Europe/Istanbul", 2))).toEqual([
      "2026-12-07T21:00:00.000Z",
      "2026-12-08T21:00:00.000Z",
    ]);
  });

  it("saat dilimi ve yaz saati: yerel saat sabit kalır", () => {
    // Berlin'de yaz saati 2027-03-28'de başlar: Cumartesi 20:00 yerel, UTC'de 19:00 → 18:00.
    expect(iso(matchdayDates("2027-03-20", "0 20 * * 6", "Europe/Berlin", 3))).toEqual([
      "2027-03-20T19:00:00.000Z",
      "2027-03-27T19:00:00.000Z",
      "2027-04-03T18:00:00.000Z",
    ]);
  });

  it("haftada 3 maç günü de desteklenir", () => {
    const d = matchdayDates("2026-12-07", "0 21 * * 1,3,5", "Europe/Istanbul", 22);
    expect(d).toHaveLength(22);
    for (let i = 1; i < d.length; i++) expect(d[i]!.getTime()).toBeGreaterThan(d[i - 1]!.getTime());
  });

  it("devre arası: ilk yarının son maçından en az 4 gün sonra; gerekirse bir maç günü atlanır", () => {
    const cron = "0 21 * * 2,5";
    // Salı başlayan sezonda 3. hafta Salı'ya düşer: Cuma (3 gün sonra) atlanır, sonraki Salı oynanır.
    const tuesday = matchdayDates("2026-12-08", cron, "Europe/Istanbul", 6, {
      afterRound: 3,
      days: 4,
    });
    expect(iso(tuesday)).toEqual([
      "2026-12-08T18:00:00.000Z",
      "2026-12-11T18:00:00.000Z",
      "2026-12-15T18:00:00.000Z",
      "2026-12-22T18:00:00.000Z",
      "2026-12-25T18:00:00.000Z",
      "2026-12-29T18:00:00.000Z",
    ]);
    // Cuma başlayan sezonda 3. hafta Cuma'ya düşer: sonraki Salı zaten 4 gün sonradır, atlama yok.
    const friday = matchdayDates("2026-12-11", cron, "Europe/Istanbul", 4, {
      afterRound: 3,
      days: 4,
    });
    expect(iso(friday)).toEqual(iso(matchdayDates("2026-12-11", cron, "Europe/Istanbul", 4)));
    // Uzun ara: 10 gün.
    const long = matchdayDates("2026-12-08", cron, "Europe/Istanbul", 3, {
      afterRound: 2,
      days: 10,
    });
    expect(iso(long)[2]).toBe("2026-12-22T18:00:00.000Z");
    // Ara 0 gün ya da devre sezonun sonundaysa takvim değişmez.
    expect(
      iso(matchdayDates("2026-12-08", cron, "Europe/Istanbul", 4, { afterRound: 2, days: 0 })),
    ).toEqual(iso(matchdayDates("2026-12-08", cron, "Europe/Istanbul", 4)));
    expect(
      iso(matchdayDates("2026-12-08", cron, "Europe/Istanbul", 4, { afterRound: 4, days: 4 })),
    ).toEqual(iso(matchdayDates("2026-12-08", cron, "Europe/Istanbul", 4)));
  });
});
