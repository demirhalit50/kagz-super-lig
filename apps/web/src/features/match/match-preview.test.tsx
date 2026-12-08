import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FixtureOdds } from "@kagz/shared";
import { App } from "@/App";
import { api } from "@/lib/api";
import { fixtures, MOCK_PASSWORD, MOCK_TRADE_PARTNER_ID, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { resultChances } from "./MatchPreview";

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

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("maç önü (mock)", () => {
  it("oranlar, form, muhtemel 11'ler ve eksikler; takım sekmesi değişir", async () => {
    const board = await api.getBettingBoard();
    const odds = board.fixtures[0]!;
    renderAt(`/matches/${odds.fixtureId}`);

    expect(await screen.findByRole("region", { name: "Maç önü" })).toBeInTheDocument();
    const oddsCard = await screen.findByRole("region", { name: "Oranlar" });
    const chances = resultChances(odds);
    expect(
      within(oddsCard).getByRole("img", { name: new RegExp(`%${chances.home},`) }),
    ).toBeInTheDocument();
    expect(within(oddsCard).getByRole("link", { name: /İddia oyna/ })).toHaveAttribute(
      "href",
      "/betting",
    );
    expect(await screen.findByRole("region", { name: "Form" })).toBeInTheDocument();

    const lineups = await screen.findByRole("region", { name: "Muhtemel 11'ler" });
    const players = await within(lineups).findAllByRole("listitem");
    expect(players).toHaveLength(11);
    expect(players[0]).toHaveAttribute("href", expect.stringMatching(/^\/players\//));
    const homeIds = players.map((p) => p.getAttribute("href"));

    const [homeTab, awayTab] = within(lineups).getAllByRole("tab");
    expect(homeTab).toHaveAttribute("aria-selected", "true");
    fireEvent.click(awayTab!);
    expect(awayTab).toHaveAttribute("aria-selected", "true");
    const away = within(lineups)
      .getAllByRole("listitem")
      .map((p) => p.getAttribute("href"));
    expect(away).toHaveLength(11);
    expect(away.some((h) => homeIds.includes(h))).toBe(false);

    expect(await screen.findByRole("region", { name: "Eksikler" })).toBeInTheDocument();
  });

  it("iki menajerli maçta ikili geçmiş görünür; botlu maçta görünmez", async () => {
    const managed = fixtures.find(
      (f) =>
        f.status === "scheduled" &&
        [f.homeClubId, f.awayClubId].sort().join() ===
          [mockUser.clubId!, MOCK_TRADE_PARTNER_ID].sort().join(),
    )!;
    renderAt(`/matches/${managed.id}`);
    const h2h = await screen.findByRole("region", { name: "İkili geçmiş" });
    expect(h2h).toHaveTextContent(mockUser.displayName);
    cleanup();

    const bots = fixtures.find(
      (f) =>
        f.status === "scheduled" &&
        ![f.homeClubId, f.awayClubId].some(
          (c) => c === mockUser.clubId || c === MOCK_TRADE_PARTNER_ID,
        ),
    )!;
    renderAt(`/matches/${bots.id}`);
    await screen.findByRole("region", { name: "Muhtemel 11'ler" });
    expect(screen.queryByRole("region", { name: "İkili geçmiş" })).not.toBeInTheDocument();
  });

  it("kazanma ihtimali orandan hesaplanır ve toplamı 100", () => {
    const odds = {
      markets: [
        {
          market: "result",
          options: [
            { pick: "1", playerName: null, odds: 2, restricted: false },
            { pick: "X", playerName: null, odds: 4, restricted: false },
            { pick: "2", playerName: null, odds: 4, restricted: false },
          ],
        },
      ],
    } as unknown as FixtureOdds;
    expect(resultChances(odds)).toEqual({ home: 50, draw: 25, away: 25 });
    expect(resultChances({ markets: [] } as unknown as FixtureOdds)).toEqual({
      home: 0,
      draw: 0,
      away: 0,
    });
  });
});
