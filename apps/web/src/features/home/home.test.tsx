import type { Fixture } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockGuest, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { nextFixtureOf } from "./HomeHub";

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
beforeEach(() => resetMockSession());

function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const fx = (id: string, status: Fixture["status"], at: string, home = "a", away = "b") =>
  ({ id, homeClubId: home, awayClubId: away, status, scheduledAt: at }) as Fixture;

describe("sıradaki maç seçimi", () => {
  it("oynanmamış ve ertelenmemiş en erken maç", () => {
    const list = [
      fx("1", "played", "2026-01-01T18:00:00Z"),
      fx("2", "postponed", "2026-01-02T18:00:00Z"),
      fx("3", "scheduled", "2026-01-05T18:00:00Z"),
      fx("4", "locked", "2026-01-04T18:00:00Z", "c", "a"),
      fx("5", "scheduled", "2026-01-03T18:00:00Z", "c", "d"),
    ];
    expect(nextFixtureOf(list, "a")?.id).toBe("4");
    expect(nextFixtureOf(list, "z")).toBeUndefined();
  });
});

describe("ana sayfa merkez ekranı", () => {
  it("menajer: kulüp kartı, sıradaki maç, hızlı erişim ve mini tablo", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    const me = await api.me();
    const club = await api.getClub({ params: { clubId: me.user!.clubId! } });
    renderHome();

    const card = await screen.findByRole(
      "link",
      { name: `${club.club.name}, kulübüm` },
      { timeout: 5000 },
    );
    expect(card).toHaveAttribute("href", "/club");
    expect(within(card).getByText("Sıra")).toBeInTheDocument();
    expect(within(card).getByText("Puan")).toBeInTheDocument();
    expect(await within(card).findByText(/€/)).toBeInTheDocument();

    const next = await screen.findByRole("region", { name: "Sıradaki maç" });
    const tacticLink = within(next).getByRole("link", { name: /Taktiği (düzenle|gör)/ });
    expect(tacticLink).toHaveAttribute("href", "/tactic");

    const quick = screen.getByRole("navigation", { name: "Hızlı erişim" });
    for (const label of ["Antrenman", "Finans", "Arma", "İşlem kaydı"]) {
      expect(within(quick).getByRole("link", { name: new RegExp(label) })).toBeInTheDocument();
    }

    expect(await screen.findByRole("link", { name: /Tüm tablo/ })).toHaveAttribute(
      "href",
      "/fixtures?view=table",
    );
    const table = screen.getByRole("table", { name: "Puan tablosu" });
    const rows = within(table).getAllByRole("row");
    // Başlık + en fazla 5 + kendi kulübü.
    expect(rows.length).toBeLessThanOrEqual(7);
    // CI makinesi yavaş: çok sorgulu ekran testi.
  }, 15_000);

  it("misafir: kulüp kartı ve kulübe özel kısayollar yok", async () => {
    await api.login({ body: { email: mockGuest.email, password: MOCK_PASSWORD } });
    renderHome();
    const quick = await screen.findByRole("navigation", { name: "Hızlı erişim" });
    expect(within(quick).queryByRole("link", { name: /Antrenman/ })).not.toBeInTheDocument();
    expect(within(quick).getByRole("link", { name: /Haberler/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sıradaki maç" })).not.toBeInTheDocument();
  });
});

describe("ana sayfa hata durumu", () => {
  it('fikstür yüklenemezse "maç yok" yerine hata gösterir', async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    server.use(
      http.get("*/api/fixtures", () =>
        HttpResponse.json({ error: { code: "internal", message: "test" } }, { status: 500 }),
      ),
    );
    renderHome();
    expect(await screen.findByText(/Veri yüklenemedi/)).toBeInTheDocument();
    expect(screen.queryByText("Planlanmış maç yok.")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sıradaki maç" })).not.toBeInTheDocument();
  });
});
