import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { mockLeagueRecords } from "@/mocks/league-records";
import { LeagueRecordsPage } from "@/pages/LeagueRecordsPage";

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

describe("lig rekorları (mock)", () => {
  it("gruplar, değerler ve maç bağlantısı", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/records"]}>
          <Routes>
            <Route path="/records" element={<LeagueRecordsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const { records } = mockLeagueRecords();
    const win = records.find((r) => r.key === "biggestWin")!;
    expect(await screen.findByText("En farklı galibiyet")).toBeInTheDocument();
    expect(screen.getByText(`${win.value} gol fark`)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Transfer" })).toBeInTheDocument();
    expect(screen.getByText(formatMoney(4_200_000))).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: new RegExp(win.detail) })[0]).toHaveAttribute(
      "href",
      `/matches/${win.fixtureId}?view=report`,
    );
  });
});
