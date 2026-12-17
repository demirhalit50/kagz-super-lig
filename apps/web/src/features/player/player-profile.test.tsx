import { SECRET_PLAYER_FIELDS } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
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

  it("kendi oyuncun: sözleşme özeti üstte, özellikler ortada, işlemler en altta", async () => {
    const p = veteran();
    renderProfile(p.id);
    const summary = await screen.findByRole("link", { name: /^Sözleşme.*\/sezon/ });
    expect(summary).toHaveAttribute("href", "#sozlesme");
    const attributes = screen.getByText("Özellikler");
    const panel = await screen.findByText("Sözleşme ve satış");
    const follows = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(summary, attributes)).toBe(true);
    expect(follows(attributes, panel)).toBe(true);
    expect(panel.closest("#sozlesme")).not.toBeNull();

    // Geri alınamayan işlem öbür düğmelerle aynı ızgarada durmaz.
    const release = await screen.findByRole("button", { name: "Serbest bırak" });
    const safe = screen.getByRole("button", { name: "Lige sat" });
    expect(release.parentElement).not.toBe(safe.parentElement);
    expect(follows(safe, release)).toBe(true);
  });

  it("başka kulübün oyuncusunda sözleşme özeti ve paneli yok", async () => {
    const other = playersByClub.get("club-2")![0]!;
    renderProfile(other.id);
    expect(
      await screen.findByRole("heading", { name: `${other.firstName} ${other.lastName}` }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Sözleşme.*\/sezon/ })).toBeNull();
    expect(screen.queryByText("Sözleşme ve satış")).toBeNull();
  });
});
