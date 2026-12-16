import type { MatchEvent, MatchLineups } from "@kagz/shared";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sentOffIds, withoutSentOff } from "./replay";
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
