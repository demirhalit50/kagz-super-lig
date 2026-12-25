import { HARD_SHOT_KMH, type ShotReading } from "@kagz/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShotStrip } from "./ShotStrip";
import { SHOT_STRIP_MS, useShotStrip } from "./useShotStrip";

const reading = (outcomeSeq: number, extra: Partial<ShotReading> = {}): ShotReading => ({
  shotSeq: outcomeSeq - 1,
  outcomeSeq,
  t: outcomeSeq,
  outcome: "goal",
  side: "home",
  playerId: "p",
  kind: "foot",
  kmh: 104,
  meters: 22,
  ...extra,
});
const READINGS = new Map([
  [2, reading(2)],
  [5, reading(5, { outcome: "save", kmh: HARD_SHOT_KMH - 1 })],
  [8, reading(8, { outcome: "save", kmh: HARD_SHOT_KMH })],
  [11, reading(11, { kind: "header", kmh: null, meters: 9 })],
]);

function Probe(p: { count: number; playing?: boolean; hold?: boolean; seekKey?: number }) {
  const strip = useShotStrip(
    READINGS,
    (i) => i,
    p.count,
    p.playing ?? true,
    p.hold ?? false,
    p.seekKey ?? 0,
  );
  return strip ? <ShotStrip shot={strip} player="Ali Demir" /> : null;
}
const text = () => document.querySelector("[data-shot-strip]")?.textContent ?? null;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("şut hızı şeridi", () => {
  it("gol açılmadan çıkmaz; gol kartı kalkınca çıkar, 3 sn sonra kalkar", () => {
    const v = render(<Probe count={1} />);
    v.rerender(<Probe count={2} />);
    expect(text()).toBeNull();
    v.rerender(<Probe count={3} hold />);
    act(() => void vi.advanceTimersByTime(SHOT_STRIP_MS * 2));
    expect(text()).toBeNull();
    v.rerender(<Probe count={3} />);
    expect(text()).toBe("104 km/sa · 22 mAli Demir");
    act(() => void vi.advanceTimersByTime(SHOT_STRIP_MS + 10));
    expect(text()).toBeNull();
  });

  it("yalnızca sert kurtarışta; kafa golünde mesafe", () => {
    const v = render(<Probe count={5} />);
    v.rerender(<Probe count={6} />);
    expect(text()).toBeNull();
    v.rerender(<Probe count={9} />);
    expect(text()).toContain("100 km/sa");
    v.rerender(<Probe count={12} />);
    expect(text()).toBe("Kafa · 9 mAli Demir");
  });

  it("atlanınca açık şerit kapanır; geri sarıp yeniden oynatınca yine çıkar", () => {
    const v = render(<Probe count={2} />);
    v.rerender(<Probe count={3} />);
    expect(text()).not.toBeNull();
    v.rerender(<Probe count={1} seekKey={1} />);
    expect(text()).toBeNull();
    v.rerender(<Probe count={3} seekKey={1} />);
    expect(text()).toContain("104 km/sa");
    v.rerender(<Probe count={9} seekKey={2} />);
    expect(text()).toBeNull();
  });

  it("duraklatılmışken çıkmaz", () => {
    const v = render(<Probe count={2} playing={false} />);
    v.rerender(<Probe count={3} playing={false} />);
    expect(text()).toBeNull();
  });
});
