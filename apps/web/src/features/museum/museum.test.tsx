import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { setAwardsRevealed } from "@/mocks/awards";
import { clubs, fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MuseumPage, titleLabel } from "@/pages/MuseumPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const initialStatus = fixtures.map((f) => f.status);
const finishLeague = () => fixtures.forEach((f) => (f.status = "played"));
const restoreLeague = () => fixtures.forEach((f, i) => (f.status = initialStatus[i]!));

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  restoreLeague();
  setAwardsRevealed(false);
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

const get = (clubId: string) => api.getClubMuseum({ params: { clubId } });

describe("kulüp müzesi (mock)", () => {
  it("sezon sürerken: şampiyonluk yok; efsaneler ve rekorlar istatistikten", async () => {
    const m = await get(mockUser.clubId!);
    expect(m.trophies.some((t) => t.kind === "league" || t.kind === "cup")).toBe(false);
    expect(m.trophies.some((t) => t.kind === "award")).toBe(false);
    expect(m.legends.length).toBeGreaterThan(0);
    // En çok maç ve en çok gol listelerinden en fazla 2 × 5 oyuncu (ödül yokken).
    expect(m.legends.length).toBeLessThanOrEqual(2 * m.rules.legendCount);
    const matches = m.legends.map((l) => l.matches);
    expect([...matches].sort((a, b) => b - a)).toEqual(matches);
    for (const l of m.legends) expect(Object.keys(l)).not.toContain("potential");
    const w = m.records.biggestWin;
    if (w) expect(w.goalsFor).toBeGreaterThan(w.goalsAgainst);
    // Haftanın golü kupaları yalnızca bu kulübün oyuncularına ait.
    for (const t of m.trophies.filter((x) => x.kind === "goalOfWeek")) {
      expect(t.goal).not.toBeNull();
    }
  });

  it("sezon bitip ödüller açıklanınca şampiyonluk ve ödüller dolaba girer", async () => {
    finishLeague();
    setAwardsRevealed(true);
    const standings = await api.getStandings({ query: {} });
    const champion = standings.rows[0]?.clubId;
    const awards = await api.getSeasonAwards({ query: {} });
    const all = await Promise.all(clubs.map((c) => get(c.id)));
    const leagueTitles = all.flatMap((m) =>
      m.trophies.filter((t) => t.kind === "league").map(() => m.clubId),
    );
    expect(leagueTitles).toEqual([awards.championClubId]);
    expect(leagueTitles[0]).toBe(champion);
    const awardTrophies = all.flatMap((m) => m.trophies.filter((t) => t.kind === "award"));
    expect(awardTrophies.length).toBe(awards.awards.filter((a) => a.winnerId).length);
    // Ödül kazanan (Çöp hariç) kulübünün efsaneleri arasında.
    for (const m of all) {
      for (const t of m.trophies.filter((x) => x.kind === "award" && x.award !== "flop")) {
        expect(m.legends.find((l) => l.playerId === t.playerId)?.awards).toContain(t.award);
      }
    }
  }, 60_000);

  it("olmayan kulüp 404", async () => {
    await expect(get("club-yok")).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});

describe("Müze ekranı", () => {
  it("başka kulübün müzesi de açılır: üç bölüm", async () => {
    const other = clubs[1]!;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/clubs/${other.id}/museum`]}>
          <Routes>
            <Route path="/clubs/:clubId/museum" element={<MuseumPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Kupa dolabı" })).toBeInTheDocument();
    expect(screen.getByText(`${other.name} müzesi`)).toBeInTheDocument();
    const legends = await screen.findByRole("list", { name: "Efsaneler" });
    expect(within(legends).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Rekorlar" })).toBeInTheDocument();
    expect(screen.getByText("En pahalı transfer")).toBeInTheDocument();
  });
});

describe("şampiyonluk adı", () => {
  it("iki lig oynanan sezonda ligiyle; tek ligde ve kupada eskisi gibi", () => {
    const base = {
      season: 2,
      award: null,
      week: null,
      playerId: null,
      playerName: null,
      goal: null,
    };
    expect(titleLabel({ kind: "league", ...base })).toBe("Lig şampiyonu");
    expect(titleLabel({ kind: "league", ...base, division: "super" })).toBe("Süper Lig şampiyonu");
    expect(titleLabel({ kind: "league", ...base, division: "first" })).toBe("1. Lig şampiyonu");
    expect(titleLabel({ kind: "cup", ...base })).toBe("Kupa şampiyonu");
  });
});
