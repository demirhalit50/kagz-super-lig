import type { MatchEvent, MatchEventType, Side } from "@kagz/shared";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { resetSoundEngine, type SoundEngine } from "@/lib/audio/engine";
import type { MatchSongs } from "@/lib/audio/club-songs";
import { useEventCues } from "./hooks";

function ev(type: MatchEventType, t: number, side: Side | null = "home"): MatchEvent {
  return {
    seq: 0,
    t,
    minute: Math.floor(t / 60),
    type,
    side,
    playerId: null,
    targetPlayerId: null,
    zone: null,
    xg: null,
  } as MatchEvent;
}

const events = [ev("kickoff", 0), ev("pass", 3), ev("foul", 8), ev("goal", 30)];

describe("2D maç ekranı sesleri", () => {
  let cue: Mock<SoundEngine["cue"]>;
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

  it("oynarken zaman çubuğuyla ileri atlanınca aradaki olaylar seslendirilmez", () => {
    const { rerender } = renderHook(
      (p: { count: number; t: number; seek: number }) =>
        useEventCues(events, p.count, p.t, true, null, p.seek),
      { initialProps: { count: 2, t: 4, seek: 0 } },
    );
    cue.mockClear();
    rerender({ count: 4, t: 31, seek: 1 });
    expect(cue).not.toHaveBeenCalled();
  });

  describe("kulüp marşı ve gol müziği", () => {
    const songs: MatchSongs = {
      home: { anthem: "/h-anthem.mp3", goal: "/h-goal.mp3" },
      away: { anthem: "/a-anthem.mp3", goal: "/a-goal.mp3" },
    };
    const match = [
      ev("kickoff", 0),
      ev("pass", 3),
      ev("goal", 30, "away"),
      ev("kickoff", 40),
      ev("fullTime", 5400, null),
    ];
    let play: Mock<SoundEngine["playClubSong"]>;
    let stop: Mock<SoundEngine["stopClubSong"]>;
    beforeEach(() => {
      const engine = resetSoundEngine();
      engine.cue = vi.fn();
      play = vi.fn();
      stop = vi.fn();
      engine.playClubSong = play;
      engine.stopClubSong = stop;
    });
    const render = (initial: { count: number; t: number; playing: boolean }) =>
      renderHook(
        (p: { count: number; t: number; playing: boolean }) =>
          useEventCues(match, p.count, p.t, p.playing, songs),
        { initialProps: initial },
      );

    it("başta ev sahibinin marşı, golde golü atanın gol müziği, sonda kazananın marşı", () => {
      const { rerender } = render({ count: 1, t: 0, playing: false });
      rerender({ count: 1, t: 0, playing: true });
      expect(play.mock.calls).toEqual([["/h-anthem.mp3"]]);
      rerender({ count: 3, t: 30, playing: true });
      expect(play.mock.calls.at(-1)).toEqual(["/a-goal.mp3"]);
      rerender({ count: 4, t: 40, playing: true });
      expect(play).toHaveBeenCalledTimes(2);
      rerender({ count: 5, t: 5400, playing: true });
      expect(play.mock.calls.at(-1)).toEqual(["/a-anthem.mp3"]);
      // Maç bitince saat durur: kazananın marşı sürer.
      rerender({ count: 5, t: 5400, playing: false });
      expect(stop).not.toHaveBeenCalled();
    });

    it("duraklatınca ve zaman çubuğuyla atlayınca çalan parça söner", () => {
      // Başlama vuruşundan sonra açıldı: marş çalmaz.
      const { rerender } = render({ count: 1, t: 2, playing: true });
      rerender({ count: 2, t: 4, playing: true });
      rerender({ count: 2, t: 5, playing: false });
      expect(stop).toHaveBeenCalledTimes(1);
      rerender({ count: 2, t: 5, playing: true });
      rerender({ count: 1, t: 1, playing: true });
      expect(stop).toHaveBeenCalledTimes(2);
      expect(play).not.toHaveBeenCalled();
    });
  });
});
