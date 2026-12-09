import type { MatchEvent, MatchEventType } from "@kagz/shared";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSoundEngine } from "@/lib/audio/engine";
import { useEventCues } from "./hooks";

function ev(type: MatchEventType, t: number): MatchEvent {
  return {
    seq: 0,
    t,
    minute: Math.floor(t / 60),
    type,
    side: "home",
    playerId: null,
    targetPlayerId: null,
    zone: null,
    xg: null,
  } as MatchEvent;
}

const events = [ev("kickoff", 0), ev("pass", 3), ev("foul", 8), ev("goal", 30)];

describe("2D maç ekranı sesleri", () => {
  let cue: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    const engine = resetSoundEngine();
    cue = vi.fn();
    engine.cue = cue;
  });

  it("oynat'a basınca 0. saniyedeki başlama düdüğü, ilerledikçe yeni olaylar", () => {
    const { rerender } = renderHook(
      (p: { count: number; t: number; playing: boolean }) =>
        useEventCues(events, p.count, p.t, p.playing),
      { initialProps: { count: 1, t: 0, playing: false } },
    );
    expect(cue).not.toHaveBeenCalled();
    rerender({ count: 1, t: 0, playing: true });
    expect(cue.mock.calls).toEqual([["whistleStart"]]);
    rerender({ count: 2, t: 4, playing: true });
    rerender({ count: 3, t: 9, playing: true });
    expect(cue.mock.calls.at(-1)).toEqual(["whistleShort"]);
    rerender({ count: 4, t: 30, playing: true });
    expect(cue.mock.calls.at(-1)).toEqual(["goal"]);
    expect(cue).toHaveBeenCalledTimes(3);
  });

  it("duraklatılmışken zaman çubuğuyla atlanınca sessiz", () => {
    const { rerender } = renderHook(
      (p: { count: number; t: number; playing: boolean }) =>
        useEventCues(events, p.count, p.t, p.playing),
      { initialProps: { count: 1, t: 1, playing: false } },
    );
    rerender({ count: 4, t: 31, playing: false });
    rerender({ count: 4, t: 31, playing: true });
    expect(cue).not.toHaveBeenCalled();
  });
});
