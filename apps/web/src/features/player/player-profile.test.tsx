import { SECRET_PLAYER_FIELDS } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { PlayerPage } from "@/pages/PlayerPage";
import { abilityDomain } from "./AbilityChart";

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

function renderProfile(playerId: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/players/${playerId}`]}>
        <Routes>
          <Route path="/players/:playerId" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Kadrodaki en yaşlı oyuncu: grafikte birden çok sezon olur. */
const veteran = () => [...playersByClub.get("club-1")!].sort((a, b) => b.age - a.age)[0]!;

describe("oyuncu profili", () => {
  it("grafik ölçeği veriyi 10'un katlarıyla sarar", () => {
    expect(abilityDomain([52, 61])).toEqual([40, 70]);
    expect(abilityDomain([98])).toEqual([90, 100]);
    expect(abilityDomain([3])).toEqual([0, 10]);
  });

  it("uç gizli değer göndermez; geçmiş eskiden yeniye, son nokta güncel MY", async () => {
    const p = veteran();
    const { player, history } = await api.getPlayer({ params: { playerId: p.id } });
    for (const k of SECRET_PLAYER_FIELDS) expect(player).not.toHaveProperty(k);
    expect(history.length).toBeGreaterThan(1);
    expect(history.map((h) => h.season)).toEqual([...history.map((h) => h.season)].sort());
    expect(history.at(-1)).toMatchObject({ currentAbility: p.currentAbility, age: p.age });
    await expect(api.getPlayer({ params: { playerId: "yok" } })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("profil sayfası kulübü, potansiyeli ve dokunulan sezonun değerini gösterir", async () => {
    const p = veteran();
    renderProfile(p.id);
    expect(
      await screen.findByRole("heading", { name: `${p.firstName} ${p.lastName}` }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Boğaziçi Martıları/ })).toHaveAttribute(
      "href",
      "/clubs/club-1",
    );
    expect(screen.getByText(`${p.potentialRange.min}–${p.potentialRange.max}`)).toBeInTheDocument();

    const chart = screen.getByRole("group", { name: "Sezon sezon MY grafiği" });
    const seasons = within(chart).getAllByRole("button");
    expect(seasons.at(-1)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(seasons[0]!);
    expect(seasons[0]).toHaveAttribute("aria-pressed", "true");
    const { history } = await api.getPlayer({ params: { playerId: p.id } });
    // MY sayısı renkli ayrı bir öğede; altyazının tüm metnine bakılır.
    expect(chart.closest("figure")?.querySelector("figcaption")).toHaveTextContent(
      `${history[0]!.season}. sezon · ${history[0]!.age} yaş · MY ${history[0]!.currentAbility}`,
    );
  });
});
