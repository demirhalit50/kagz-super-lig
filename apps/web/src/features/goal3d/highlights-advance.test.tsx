import type { MatchEvent, PositionFrame } from "@kagz/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Highlights3D } from "./Highlights3D";

// Gerçek oynatıcı WebGL ister; burada yalnızca "bitti" düğmesi olan sahte oynatıcı.
vi.mock("./Goal3DViewer", () => {
  const Fake = ({ onEnd }: { onEnd?: () => void }) => (
    <button type="button" onClick={onEnd}>
      Tekrar bitti
    </button>
  );
  return { Goal3DViewer: Fake, Chance3DViewer: Fake, Brawl3DViewer: Fake };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const frame: PositionFrame = {
  t: 0,
  ball: [0, 0],
  home: Array(22).fill(0),
  away: Array(22).fill(0),
};
let seq = 0;
const ev = (t: number, type: MatchEvent["type"], extra: Partial<MatchEvent> = {}): MatchEvent => ({
  seq: seq++,
  t,
  minute: Math.floor(t / 60),
  type,
  side: "home",
  playerId: "p9",
  targetPlayerId: null,
  zone: null,
  xg: null,
  snapshot: frame,
  ...extra,
});

describe("3D maç özeti akışı", () => {
  const events = [
    ev(0, "kickoff"),
    ev(600, "shot", { xg: 0.3 }),
    ev(601, "goal"),
    ev(1200, "shot", { xg: 0.4 }),
    ev(1201, "save", { side: "away" }),
  ];
  const props = {
    events,
    frames: [frame],
    frameInterval: 0.5,
    lineups: null,
    home: { primary: "#111111", secondary: "#ffffff" },
    away: { primary: "#eeeeee", secondary: "#000000" },
  };

  it("an bitince kısa aradan sonra sıradaki başlar; sonuncudan sonra baştan izlenir", () => {
    vi.useFakeTimers();
    render(<Highlights3D {...props} />);
    expect(screen.getByText("1/2 ·", { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tekrar bitti" }));
    // Ara bitmeden geçmez.
    expect(screen.getByText("1/2 ·", { exact: false })).toBeTruthy();
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getByText("2/2 ·", { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tekrar bitti" }));
    expect(screen.getByText(/Özet bitti/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Özeti baştan izle" }));
    expect(screen.getByText("1/2 ·", { exact: false })).toBeTruthy();
  });

  it("elle geçince bekleyen otomatik geçiş iptal olur", () => {
    vi.useFakeTimers();
    render(<Highlights3D {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Tekrar bitti" }));
    fireEvent.click(screen.getByRole("button", { name: "Sonraki an" }));
    fireEvent.click(screen.getByRole("button", { name: "Önceki an" }));
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getByText("1/2 ·", { exact: false })).toBeTruthy();
  });

  it("özetlenecek an yoksa açıklama", () => {
    render(<Highlights3D {...props} events={[ev(0, "kickoff")]} />);
    expect(screen.getByText(/özetlenecek gol ya da büyük fırsat yok/)).toBeTruthy();
  });
});
