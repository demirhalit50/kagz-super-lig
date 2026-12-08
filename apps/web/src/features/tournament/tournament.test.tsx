import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { resetTournaments, setTournamentEntry, tournamentOverview } from "@/mocks/tournament";
import { MuseumPage } from "@/pages/MuseumPage";
import { TournamentPage } from "@/pages/TournamentPage";
import { checkDraw } from "./Tournament";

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

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/tournament" element={<TournamentPage />} />
          <Route path="/clubs/:clubId/museum" element={<MuseumPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Salı Turnuvası (mock)", () => {
  it("katıl ve vazgeç; başkasının kulübü 403", async () => {
    const clubId = mockUser.clubId!;
    const joined = await api.joinTournament({ params: { clubId } });
    expect(joined.entrants.some((e) => e.clubId === clubId)).toBe(true);
    const again = await api.joinTournament({ params: { clubId } });
    expect(again.entrants.filter((e) => e.clubId === clubId)).toHaveLength(1);
    const left = await api.leaveTournament({ params: { clubId } });
    expect(left.entrants.some((e) => e.clubId === clubId)).toBe(false);
    await expect(api.joinTournament({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("Salı kayıt kapandıktan sonra açık turnuva bir sonraki haftanındır", () => {
    const now = Date.UTC(2026, 11, 8, 17, 30); // Salı, kayıt 17:00'de kapandı
    resetTournaments(now);
    expect(Date.parse(tournamentOverview().current!.entryClosesAt)).toBeGreaterThan(now);
    const clubId = mockUser.clubId!;
    expect(setTournamentEntry(clubId, clubId, true, now).ok).toBe(true);
    resetTournaments();
  });

  it("biten turnuvanın kurası doğrulanır; tohum değişirse tutmaz", async () => {
    const { last } = await api.getTournament();
    const ok = await checkDraw(last!);
    expect(ok).toMatchObject({ seedOk: true, orderOk: true });
    const bad = await checkDraw({ ...last!, seed: "baska" });
    expect(bad?.seedOk).toBe(false);
  });
});

describe("Turnuva ekranı", () => {
  it("katıl düğmesi kaydı açar; son turnuvanın tablosu ve geçmiş görünür", async () => {
    renderAt("/tournament");
    const join = await screen.findByRole("button", { name: "Katıl" });
    fireEvent.click(join);
    expect(await screen.findByRole("button", { name: "Vazgeç" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Kayıtlısın");
    const last = screen.getByRole("region", { name: "Son turnuva" });
    expect(within(last).getByRole("list", { name: "Final" })).toBeInTheDocument();
    expect(within(last).getByText("Şampiyon")).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Geçmiş turnuvalar" })).toBeInTheDocument();
  });

  it("müzede turnuva şampiyonluğu sayacı", async () => {
    const { last } = await api.getTournament();
    renderAt(`/clubs/${last!.championClubId}/museum`);
    expect(await screen.findByText(/Salı Turnuvası şampiyonluğu/)).toBeInTheDocument();
  });
});
