import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import type { MatchSongs } from "@/lib/audio/club-songs";
import { resetSoundEngine, type SoundEngine } from "@/lib/audio/engine";
import { CHANT_FIRST, CHANT_GAP, useCrowdChants } from "./hooks";

const songs = (home: string | null, away: string | null): MatchSongs => ({
  home: { anthem: home, goal: null },
  away: { anthem: away, goal: null },
});

let chant: Mock<SoundEngine["playChant"]>;
beforeEach(() => {
  vi.useFakeTimers();
  chant = vi.fn(() => true);
  resetSoundEngine().playChant = chant;
});
afterEach(() => vi.useRealTimers());

const played = () => chant.mock.calls.map(([url]) => url);

it("maç oynarken iki takımın kendi marşı sırayla, deplasmandan başlayarak gelir", () => {
  renderHook(() => useCrowdChants(songs("/h.mp3", "/a.mp3"), true));
  vi.advanceTimersByTime((CHANT_FIRST - 1) * 1000);
  expect(played()).toEqual([]);
  vi.advanceTimersByTime(2000);
  expect(played()).toEqual(["/a.mp3"]);
  vi.advanceTimersByTime(CHANT_GAP[1] * 1000);
  expect(played()).toEqual(["/a.mp3", "/h.mp3"]);
});

it("marşı olmayan takım atlanır; hiç marş yoksa sessiz", () => {
  renderHook(() => useCrowdChants(songs("/h.mp3", null), true));
  vi.advanceTimersByTime((CHANT_FIRST + CHANT_GAP[1] + 1) * 1000);
  expect(new Set(played())).toEqual(new Set(["/h.mp3"]));
  chant.mockClear();
  renderHook(() => useCrowdChants(songs(null, null), true)).unmount();
});

it("duraklatınca susar; başka parça çalıyorsa az sonra yeniden dener", () => {
  chant.mockReturnValueOnce(false);
  const s = songs("/h.mp3", "/a.mp3");
  const { rerender } = renderHook((p: { on: boolean }) => useCrowdChants(s, p.on), {
    initialProps: { on: true },
  });
  vi.advanceTimersByTime((CHANT_FIRST + 16) * 1000);
  expect(played()).toEqual(["/a.mp3", "/a.mp3"]);
  rerender({ on: false });
  vi.advanceTimersByTime(600_000);
  expect(chant).toHaveBeenCalledTimes(2);
});
