import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, fixtures, matchDetail, matchReplay, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MatchStage } from "./MatchStage";
import { PICK_RADIUS, nearestPlayer } from "./Pitch";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const fixture = fixtures.find((f) => f.status === "played")!;
const match = matchDetail(fixture);
const replay = matchReplay(fixture);

function renderStage(events = match.events) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <MatchStage
          events={events}
          lineups={match.lineups}
          frames={replay.frames}
          interval={replay.frameInterval}
          condition={replay.condition}
          t={30}
          goalHold={false}
          homeName="Ev"
          awayName="Dep"
          controls={null}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("maçta oyuncuya dokununca özellikleri", () => {
  it("dokunulan oyuncunun kartı açılır; özellikler profilden gelir; tekrar dokununca kapanır", async () => {
    renderStage();
    const target = match.lineups!.away[9]!;
    const dot = screen.getByRole("button", { name: `${target.shirtNumber} ${target.name}` });
    fireEvent.click(dot);
    const card = screen.getByRole("dialog", { name: `${target.name} özellikleri` });
    expect(dot).toHaveAttribute("aria-pressed", "true");
    expect(within(card).getByText(/Kon\./)).toBeInTheDocument();
    expect(await within(card).findByText("MY")).toBeInTheDocument();
    expect(within(card).getAllByRole("definition")).toHaveLength(4);
    expect(within(card).getByRole("link", { name: `${target.name} profili` })).toHaveAttribute(
      "href",
      `/players/${target.playerId}`,
    );

    fireEvent.click(dot);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("başka oyuncuya geçer; Kapat düğmesiyle kapanır", () => {
    renderStage();
    const [a, b] = [match.lineups!.home[4]!, match.lineups!.home[10]!];
    fireEvent.click(screen.getByRole("button", { name: `${a.shirtNumber} ${a.name}` }));
    fireEvent.click(screen.getByRole("button", { name: `${b.shirtNumber} ${b.name}` }));
    expect(screen.getByRole("dialog", { name: `${b.name} özellikleri` })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("kırmızı kart gören oyuncu", () => {
  it("seçilemez, açık kartı kapanır; Kadrolar panelinde görünmez", () => {
    const target = match.lineups!.home[5]!;
    const red = {
      ...match.events[0]!,
      seq: -1,
      t: 20,
      minute: 0,
      type: "redCard" as const,
      side: "home" as const,
      playerId: target.playerId,
      targetPlayerId: null,
    };
    // Kırmızı kart 20. saniyede: 30. saniyede oyuncu kenara yürüyor, soluk ve seçilemez.
    const events = [
      ...match.events.filter((e) => e.t < 20),
      red,
      ...match.events.filter((e) => e.t >= 20),
    ];
    renderStage(events);
    const name = `${target.shirtNumber} ${target.name}`;
    expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Kadrolar" }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).queryByText(target.name)).toBeNull();
    expect(within(panel).getByText(match.lineups!.home[4]!.name)).toBeInTheDocument();
  });

  it("kenar çizgisine varınca sahadan kalkar", () => {
    const frame = {
      t: 0,
      ball: [500, 340] as [number, number],
      home: [100, 100, 525, 5, ...Array<number>(18).fill(300)],
      away: Array<number>(22).fill(800),
    };
    const isOff = (side: "home" | "away", slot: number) => side === "home" && slot === 1;
    expect(nearestPlayer(frame, 525, 5, PICK_RADIUS, isOff)).toBeNull();
    expect(nearestPlayer(frame, 525, 5)).toEqual({ side: "home", slot: 1 });
  });
});

describe("dokunuşun en yakın oyuncuya gitmesi", () => {
  const frame = {
    t: 0,
    ball: [500, 340] as [number, number],
    home: [100, 100, 300, 300, ...Array<number>(18).fill(0)],
    away: [350, 300, ...Array<number>(20).fill(1000)],
  };
  it("alan içinde en yakın oyuncu; alan dışında kimse", () => {
    expect(nearestPlayer(frame, 110, 95)).toEqual({ side: "home", slot: 0 });
    // İki oyuncunun alanı çakışıyor: daha yakın olan.
    expect(nearestPlayer(frame, 330, 300)).toEqual({ side: "away", slot: 0 });
    expect(nearestPlayer(frame, 315, 300)).toEqual({ side: "home", slot: 1 });
    expect(nearestPlayer(frame, 100, 100 + PICK_RADIUS + 1)).toBeNull();
  });
});
