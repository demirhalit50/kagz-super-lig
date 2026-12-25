import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import type { MatchSongs } from "@/lib/audio/club-songs";
import { resetSoundEngine, type SoundEngine } from "@/lib/audio/engine";
import { CHANT_AWAY, CHANT_FIRST, CHANT_GAP, useCrowdChants } from "./hooks";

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

it("maç oynarken stat ev sahibinin marşını söyler; dörtte biri deplasmanın, kısık", () => {
  renderHook(() => useCrowdChants(songs("/h.mp3", "/a.mp3"), true));
  vi.advanceTimersByTime((CHANT_FIRST - 1) * 1000);
  expect(played()).toEqual([]);
  vi.advanceTimersByTime(2000);
  expect(played()).toEqual(["/h.mp3"]);
  for (let i = 0; i < 12; i++) vi.advanceTimersByTime(CHANT_GAP[1] * 1000);
  const guest = chant.mock.calls.filter(([url]) => url === "/a.mp3");
  expect(guest.length / played().length).toBeGreaterThan(0.15);
  expect(guest.length / played().length).toBeLessThan(0.35);
  expect(guest.every(([, level]) => level === CHANT_AWAY)).toBe(true);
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
  expect(played()).toEqual(["/h.mp3", "/h.mp3"]);
  rerender({ on: false });
  vi.advanceTimersByTime(600_000);
  expect(chant).toHaveBeenCalledTimes(2);
});
