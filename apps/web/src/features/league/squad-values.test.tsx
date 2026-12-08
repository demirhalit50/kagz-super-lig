import { SquadValuesSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { clubs, leagueClubIds, MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { mockBasePrice } from "@/mocks/economy";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { squadValues } from "@/mocks/squad-values";
import { FixturesPage } from "@/pages/FixturesPage";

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

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("kadro değerleri (mock)", () => {
  it("şemaya uyar; bütün lig kulüpleri, değere göre sıralı; toplam A takım + PAF", () => {
    const v = squadValues();
    expect(SquadValuesSchema.safeParse(v).success).toBe(true);
    expect(v.clubs).toHaveLength(leagueClubIds().length);
    for (let i = 1; i < v.clubs.length; i++) {
      expect(v.clubs[i - 1]!.totalValue).toBeGreaterThanOrEqual(v.clubs[i]!.totalValue);
    }
    for (const c of v.clubs) {
      expect(c.totalValue).toBe(c.firstValue + c.pafValue);
      const first = playersByClub.get(c.clubId) ?? [];
      expect(c.firstValue).toBe(
        first.reduce((s, p) => s + mockBasePrice(p.currentAbility, p.age), 0),
      );
    }
  });

  it("oyuncu profili ve kadro oyuncunun değerini taşır", async () => {
    const club = clubs[0]!;
    const detail = await api.getClub({ params: { clubId: club.id } });
    const p = detail.players[0]!;
    expect(p.marketValue).toBe(mockBasePrice(p.currentAbility, p.age));
    const profile = await api.getPlayer({ params: { playerId: p.id } });
    expect(profile.player.marketValue).toBe(p.marketValue);
  });

  it("lig sayfasındaki Değerler sekmesi kulüpleri sırayla, kendi kulübü vurgulu gösterir", async () => {
    const v = squadValues();
    render(
      <QueryClientProvider client={qc()}>
        <MemoryRouter initialEntries={["/fixtures"]}>
          <FixturesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Değerler" }));
    const list = await screen.findByRole("list", { name: "Kadro değerleri" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(v.clubs.length);
    const first = v.clubs[0]!;
    const name = clubs.find((c) => c.id === first.clubId)!.name;
    expect(
      within(items[0]!).getByRole("link", {
        name: `1. ${name}, kadro değeri ${formatMoney(first.totalValue)}`,
      }),
    ).toBeTruthy();
    expect(within(items[0]!).getByText(first.topPlayer!.name)).toBeTruthy();
    // Kendi kulübü vurgulu.
    const ownIndex = v.clubs.findIndex((c) => c.clubId === mockUser.clubId);
    expect(ownIndex).toBeGreaterThanOrEqual(0);
    expect(items[ownIndex]!.className).toContain("bg-surface-2");
  });
});
