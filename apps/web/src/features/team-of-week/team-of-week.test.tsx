import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { mockTeamOfWeek } from "@/mocks/team-of-week";
import { TeamOfWeekPage } from "@/pages/TeamOfWeekPage";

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
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

describe("haftanın 11'i (mock)", () => {
  it("son biten hafta: 4-4-2, hat başlıkları, oyuncu bağlantıları", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/team-of-week"]}>
          <Routes>
            <Route path="/team-of-week" element={<TeamOfWeekPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const { weeks } = mockTeamOfWeek();
    expect(weeks.length).toBeGreaterThan(0);
    const week = weeks[0]!;
    expect(week.picks.map((p) => p.line)).toEqual([
      "GK",
      "DEF",
      "DEF",
      "DEF",
      "DEF",
      "MID",
      "MID",
      "MID",
      "MID",
      "FWD",
      "FWD",
    ]);
    const gk = await screen.findByRole("region", { name: "Kaleci" });
    // Bağlantı satırın tamamını kaplar (44 px dokunma alanı): adı oyuncu adıyla başlar; maç
    // bağlantısı ayrıdır.
    const links = within(gk).getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveTextContent(week.picks[0]!.playerName);
    expect(links[0]).toHaveAttribute("href", `/players/${week.picks[0]!.playerId}`);
    expect(links[1]).toHaveAccessibleName(`${week.picks[0]!.playerName}: maç raporu`);
    expect(
      within(screen.getByRole("region", { name: "Savunma" })).getAllByRole("listitem"),
    ).toHaveLength(4);
    expect(screen.getByRole("combobox", { name: "Hafta" })).toBeInTheDocument();
  });

  it("oyuncu sayacı", async () => {
    const pick = mockTeamOfWeek().weeks[0]!.picks[0]!;
    const r = await api.getPlayerTeamOfWeekCount({ params: { playerId: pick.playerId } });
    expect(r.count).toBeGreaterThanOrEqual(1);
  });
});
