import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { FixturesPage } from "@/pages/FixturesPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const nameOf = (id: string) => clubs.find((c) => c.id === id)!.name;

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

describe("fikstürde anlık skorlar", () => {
  it("canlı haftanın diğer maçlarında skor ve dakika, maça tıklamadan görünür", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/fixtures"]}>
          <Routes>
            <Route path="/fixtures" element={<FixturesPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // Mock'ta haftanın diğer maçları canlı maçla aynı anda başlamış sayılır.
    const other = fixtures.find(
      (f) => f.round === live.round && f.id !== live.id && f.status !== "cancelled",
    )!;
    const link = await screen.findByRole("link", { name: new RegExp(nameOf(other.homeClubId)) });
    await waitFor(() => expect(link).toHaveTextContent(/\d – \d/), { timeout: 10_000 });
    expect(within(link).getByText(/Canlı/)).toBeInTheDocument();
    // Canlı maçın kartında da skor var (eskiden yalnızca "–").
    const card = screen.getByRole("link", { name: /CANLI/ });
    expect(card).toHaveTextContent(/\d – \d/);
  }, 20_000);
});
