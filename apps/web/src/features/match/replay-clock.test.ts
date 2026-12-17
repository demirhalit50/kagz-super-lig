import type { MatchEvent, MatchLineups } from "@kagz/shared";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  bookedIds,
  computePressure,
  cornerBusy,
  frameTime,
  mirrorFrame,
  sentOffIds,
  sidesSwapped,
  withoutSentOff,
} from "./replay";
import { useReplayClock } from "./useReplayClock";

describe("tekrarın başlangıç anı (?t=)", () => {
  it("tekrar verisi gelmeden 90:00'a kırpılan başlangıç, süre uzayınca uygulanır (90+ golü)", () => {
    const { result, rerender } = renderHook(({ d }) => useReplayClock(d, [], 5751), {
      initialProps: { d: 5400 },
    });
    expect(result.current.t).toBe(5400);
    rerender({ d: 5880 });
    expect(result.current.t).toBe(5751);
  });

  it("kullanıcı bu arada saati değiştirdiyse başlangıca atlanmaz", () => {
    const { result, rerender } = renderHook(({ d }) => useReplayClock(d, [], 5751), {
      initialProps: { d: 5400 },
    });
    act(() => result.current.setT(100));
    rerender({ d: 5880 });
    expect(result.current.t).toBe(100);
  });

  it("süre başlangıca yetmezse sonuna gider, uzayınca yine başlangıca", () => {
    const { result, rerender } = renderHook(({ d }) => useReplayClock(d, [], 5751), {
      initialProps: { d: 5400 },
    });
    rerender({ d: 5600 });
    expect(result.current.t).toBe(5600);
    rerender({ d: 5880 });
    expect(result.current.t).toBe(5751);
  });
});

describe("kırmızı kart gören oyuncular", () => {
  const ev = (type: MatchEvent["type"], playerId: string | null) =>
    ({ type, playerId }) as MatchEvent;
  const events = [ev("pass", "a"), ev("redCard", "b"), ev("yellowCard", "c"), ev("redCard", "d")];
  const entry = (playerId: string, slot: number) => ({
    playerId,
    name: playerId,
    position: "CM",
    slot,
  });

  it("yalnızca açılmış olaylardaki kırmızı kartlar sayılır", () => {
    expect([...sentOffIds(events, 2)]).toEqual(["b"]);
    expect([...sentOffIds(events, 4)]).toEqual(["b", "d"]);
    expect(sentOffIds(events, 1).size).toBe(0);
  });

  it("sahadakilerden çıkarılır; yuvalar korunur", () => {
    const lineups = {
      home: [entry("a", 0), entry("b", 1)],
      away: [entry("d", 0), entry("e", 1)],
    } as unknown as MatchLineups;
    const out = withoutSentOff(lineups, new Set(["b", "d"]))!;
    expect(out.home.map((p) => [p.playerId, p.slot])).toEqual([["a", 0]]);
    expect(out.away.map((p) => [p.playerId, p.slot])).toEqual([["e", 1]]);
    expect(withoutSentOff(lineups, new Set())).toBe(lineups);
  });
});

describe("devre arasında yer değiştirme", () => {
  const periods = { firstHalfEnd: 2820, secondHalfEnd: 5700 };
  it("ikinci yarıda takımlar yer değiştirir, kupa uzatmasında ilk yarıdaki yerlerine döner", () => {
    expect(sidesSwapped(2820, periods)).toBe(false);
    expect(sidesSwapped(2821, periods)).toBe(true);
    expect(sidesSwapped(5700, periods)).toBe(true);
    expect(sidesSwapped(5701, periods)).toBe(false);
    expect(sidesSwapped(4000, { firstHalfEnd: null, secondHalfEnd: null })).toBe(false);
  });

  it("sol alt köşede top ya da oyuncu varken maskot şeffaflaşır", () => {
    const base = {
      t: 0,
      ball: [525, 340] as [number, number],
      home: Array.from({ length: 22 }, () => 500),
      away: Array.from({ length: 22 }, () => 500),
    };
    expect(cornerBusy(null)).toBe(false);
    expect(cornerBusy(base)).toBe(false);
    expect(cornerBusy({ ...base, ball: [20, 660] })).toBe(true);
    const away = [...base.away];
    away[6] = 50;
    away[7] = 640;
    expect(cornerBusy({ ...base, away })).toBe(true);
    // Öbür köşeler maskotun altında değil.
    expect(cornerBusy({ ...base, ball: [1030, 660] })).toBe(false);
    expect(cornerBusy({ ...base, ball: [20, 20] })).toBe(false);
  });

  it("devre sınırında ara kare çizilmez: doğrudan santra dizilişi", () => {
    expect(frameTime(2820, periods)).toBe(2820);
    expect(frameTime(2820.2, periods)).toBe(2820.5);
    expect(frameTime(2820.5, periods)).toBe(2820.5);
    expect(frameTime(5700.3, periods)).toBe(5700.5);
    expect(frameTime(3000.2, periods)).toBe(3000.2);
    expect(frameTime(10, { firstHalfEnd: null, secondHalfEnd: null })).toBe(10);
  });

  it("konum örneği sahanın ortasına göre 180° döner", () => {
    const f = {
      t: 3,
      ball: [100, 50] as [number, number],
      ballHeight: 20,
      home: Array.from({ length: 22 }, (_, i) => (i % 2 ? 60 : 200)),
      away: Array.from({ length: 22 }, (_, i) => (i % 2 ? 600 : 900)),
    };
    const m = mirrorFrame(f);
    expect(m.ball).toEqual([950, 630]);
    expect(m.ballHeight).toBe(20);
    expect(m.home.slice(0, 2)).toEqual([850, 620]);
    expect(m.away.slice(0, 2)).toEqual([150, 80]);
    expect(mirrorFrame(m)).toEqual(f);
  });
});

describe("baskı grafiği maç saatine göre", () => {
  const e = (t: number, type: MatchEvent["type"], extra: Partial<MatchEvent> = {}) =>
    ({ t, type, side: "home", snapshot: { ball: [900, 340] }, ...extra }) as MatchEvent;
  it("ilk yarının eklenen süresi 40–45 dilimine, ikinci yarının başı 45–50 dilimine yazılır", () => {
    const events = [
      e(2700, "addedTime", { side: null, added: 3 }),
      e(2800, "shot"), // 45+2: ilk yarı
      e(2880, "halfTime", { side: null }),
      e(2900, "shot"), // ikinci yarının 1. dakikası
    ];
    const s = computePressure(events);
    expect(s[8]!.home).toBe(3);
    expect(s[9]!.home).toBe(3);
    expect(s).toHaveLength(10);
  });
});

describe("sarı kart", () => {
  it("yalnızca açılmış olaylardaki sarı kartlar", () => {
    const events = [
      { type: "yellowCard", playerId: "a" },
      { type: "redCard", playerId: "b" },
      { type: "yellowCard", playerId: "c" },
    ] as MatchEvent[];
    expect([...bookedIds(events, 2)]).toEqual(["a"]);
    expect([...bookedIds(events, 3)]).toEqual(["a", "c"]);
  });
});
