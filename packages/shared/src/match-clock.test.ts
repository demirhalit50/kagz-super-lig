import { describe, expect, it } from "vitest";
import type { MatchEvent } from "./match";
import {
  HALF_SECONDS,
  expectedRegulationEnd,
  formatMatchMinute,
  matchClock,
  matchPeriods,
  regulationEvents,
} from "./match-clock";

/** GAME_DESIGN › Uzatma dakikaları: geçen süre → ekrandaki saat. */
const ev = (type: MatchEvent["type"], t: number, added?: number) => ({ type, t, added });
const show = (t: number, events: ReturnType<typeof ev>[]) =>
  formatMatchMinute(matchClock(t, matchPeriods(events)));

describe("maç saati", () => {
  // İlk yarıya 2, ikinci yarıya 4 dakika eklendi.
  const full = [
    ev("addedTime", 2703.4, 2),
    ev("halfTime", 2820, 2),
    ev("addedTime", 5521, 4),
    ev("fullTime", 5760, 4),
  ];

  it("devre sınırları duyurudan ve devre düdüğünden çıkar", () => {
    expect(matchPeriods(full)).toEqual({ firstHalfEnd: 2820, secondHalfEnd: 5760 });
    // Canlı yayında olaylar açıldıkça dolar.
    expect(matchPeriods([])).toEqual({ firstHalfEnd: null, secondHalfEnd: null });
    expect(matchPeriods(full.slice(0, 1))).toEqual({ firstHalfEnd: 2820, secondHalfEnd: null });
    expect(matchPeriods(full.slice(0, 2))).toEqual({ firstHalfEnd: 2820, secondHalfEnd: null });
  });

  it("eski maçta (duyuru yok) devreler 45:00 ve 90:00'da biter", () => {
    const old = [ev("halfTime", 2700), ev("fullTime", 5400)];
    expect(matchPeriods(old)).toEqual({ firstHalfEnd: 2700, secondHalfEnd: 5400 });
    expect(show(2700, old)).toBe("45'");
    expect(show(2701, old)).toBe("46'");
    expect(show(5400, old)).toBe("90'");
    // Kupa uzatması 90:00'dan devam eder.
    expect(show(5401, old)).toBe("91'");
    expect(show(7200, old)).toBe("120'");
  });

  it("ilk yarı: 1'den 45'e, sonra 45+1, 45+2; devre düdüğünde eklenen toplam süre", () => {
    expect(show(0, full)).toBe("1'");
    expect(show(59.9, full)).toBe("1'");
    expect(show(60.5, full)).toBe("2'");
    expect(show(2699, full)).toBe("45'");
    expect(show(2700, full)).toBe("45'");
    expect(show(2700.5, full)).toBe("45+1'");
    expect(show(2760.5, full)).toBe("45+2'");
    expect(show(2820, full)).toBe("45+2'");
  });

  it("ikinci yarı 45:00'ten devam eder; sonunda 90+x", () => {
    expect(show(2820.5, full)).toBe("46'");
    expect(matchClock(2820, matchPeriods(full)).seconds).toBe(2820);
    expect(matchClock(2880, matchPeriods(full)).seconds).toBe(HALF_SECONDS + 60);
    expect(show(2820 + 2700, full)).toBe("90'");
    expect(show(2820 + 2700 + 1, full)).toBe("90+1'");
    expect(show(5760, full)).toBe("90+4'");
  });

  it("kupa uzatması ikinci yarının eklenen süresinden sonra 90:00'dan başlar, eklenen süresi yok", () => {
    const cup = [...full.slice(0, 3), ev("fullTime", 5760 + 1800)];
    expect(show(5760.5, cup)).toBe("91'");
    expect(show(5760 + 900, cup)).toBe("105'");
    expect(show(5760 + 1800, cup)).toBe("120'");
    expect(matchClock(5760 + 1800, matchPeriods(cup)).added).toBeUndefined();
  });

  it("canlıda duyuru açılmadan saat 45'i geçerse eklenen süre sayılır", () => {
    expect(show(2702, [])).toBe("45+1'");
    // Devre düdüğü görülmeden ikinci yarıya geçilmez.
    expect(show(2815, full.slice(0, 1))).toBe("45+2'");
  });

  it("dakika yazımı: olaylarda da aynı", () => {
    expect(formatMatchMinute({ minute: 37 })).toBe("37'");
    expect(formatMatchMinute({ minute: 45, added: 2 })).toBe("45+2'");
    expect(formatMatchMinute({ minute: 90, added: undefined })).toBe("90'");
  });
});

describe("normal süre", () => {
  // Kupa maçı: ilk yarıya 2, ikinci yarıya 4 dakika eklendi, ardından 30 dakika uzatma.
  const cup = [
    ev("addedTime", 2700, 2),
    ev("halfTime", 2820),
    ev("goal", 5000),
    ev("addedTime", 5520, 4),
    ev("goal", 5700), // 90+3: normal süre
    ev("goal", 6000), // uzatma: sayılmaz
    ev("fullTime", 7560),
  ];

  it("kupa uzatmasındaki olaylar normal süreye girmez", () => {
    const kept = regulationEvents(cup);
    expect(kept.filter((e) => e.type === "goal").map((e) => e.t)).toEqual([5000, 5700]);
    expect(kept.some((e) => e.type === "fullTime")).toBe(false);
  });

  it("beklenen bitiş: duyurulan eklenen süre bilinir, duyurulmayan ortalamayla tahmin edilir", () => {
    expect(expectedRegulationEnd(cup, 1000)).toBe(2 * HALF_SECONDS + 7 * 60);
    expect(expectedRegulationEnd(cup, 3000)).toBe(2820 + HALF_SECONDS + 5 * 60);
    expect(expectedRegulationEnd(cup, 5600)).toBe(2820 + HALF_SECONDS + 4 * 60);
  });
});
