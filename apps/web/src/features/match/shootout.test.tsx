import { shootoutView, SHOOTOUT_INTRO_MS, type ShootoutKick } from "@kagz/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { fixtures, LIVE_FIXTURE_ID, matchDetail } from "@/mocks/data";
import { emptyLiveStore, liveShootoutNow } from "./live-store";
import { ShootoutCard, ShootoutScene } from "./Shootout";

afterEach(cleanup);

const kicks: ShootoutKick[] = [
  { side: "home", playerId: "a", scored: true },
  { side: "away", playerId: "b", scored: false },
  { side: "home", playerId: "a", scored: true },
  { side: "away", playerId: "b", scored: false },
  { side: "home", playerId: "a", scored: true },
  { side: "away", playerId: "b", scored: false },
];
const names = new Map([
  ["a", "Ali"],
  ["b", "Veli"],
]);
const scene = (elapsed: number, known = kicks) =>
  render(
    <ShootoutScene
      view={shootoutView(known, elapsed, 2)}
      homeName="Kırmızı"
      awayName="Mavi"
      names={names}
    />,
  );

describe("penaltı atışları sahnesi", () => {
  it("girişte bekler; vuruştan önce sonucu söylemez, sonra söyler; sonda kazananı yazar", () => {
    scene(0);
    expect(screen.getByRole("status")).toHaveTextContent("Penaltılar başlıyor");
    cleanup();
    scene(SHOOTOUT_INTRO_MS + 1000);
    expect(screen.getByRole("status")).toHaveTextContent("Ali (Kırmızı) topun başında");
    expect(screen.queryAllByLabelText("gol")).toHaveLength(0);
    cleanup();
    scene(SHOOTOUT_INTRO_MS + 5000 + 4000);
    expect(screen.getByRole("status")).toHaveTextContent("Veli: kaçtı!");
    expect(screen.getByText("1 – 0")).toBeInTheDocument();
    cleanup();
    scene(SHOOTOUT_INTRO_MS + 6 * 5000 + 500);
    expect(screen.getByRole("status")).toHaveTextContent("Kırmızı penaltılarla kazandı");
  });

  it("canlıda ortak saatten hesaplanır; penaltı yoksa null", () => {
    const state = {
      fixtureId: "m",
      phase: "live" as const,
      serverNow: new Date(0).toISOString(),
      clock: {
        startedAt: new Date(0).toISOString(),
        speedChanges: [{ realMs: 0, speed: 2 as const }],
        endMatchSeconds: 60,
      },
      speed: 2 as const,
      speedRequest: null,
      connected: { home: true, away: true },
      role: "spectator" as const,
      score: { home: 0, away: 0 },
    };
    expect(liveShootoutNow({ ...emptyLiveStore, state }, 20_000)).toBeNull();
    // 60 maç saniyesi 2x'te 10 saniye; giriş 4 saniye.
    const store = { ...emptyLiveStore, state: { ...state, shootout: kicks.slice(0, 1) } };
    expect(liveShootoutNow(store, 10_500)).toMatchObject({ shown: [], current: null });
    expect(liveShootoutNow(store, 14_500)?.current).toEqual(kicks[0]);
  });
});

describe("raporda penaltılar", () => {
  const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
  const base = matchDetail(live);
  const card = (list: ShootoutKick[] | null) =>
    render(
      <ShootoutCard
        match={{
          ...base,
          ...(list ? { shootout: { score: { home: 3, away: 0 }, kicks: list } } : {}),
        }}
        homeName="Kırmızı"
        awayName="Mavi"
      />,
    );

  it("atışları listeler ve baştan oynatır; eski maçta yalnızca skor, penaltısızda hiçbir şey", () => {
    card(kicks);
    expect(screen.getByRole("heading", { name: "Penaltılar 3–0" })).toBeInTheDocument();
    expect(screen.getAllByLabelText("kaçtı")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Atışları izle" }));
    expect(screen.getByRole("status")).toHaveTextContent("Penaltılar başlıyor");
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    card([]);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    expect(card(null).container).toBeEmptyDOMElement();
  });
});
