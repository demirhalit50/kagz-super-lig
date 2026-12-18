import { decorPlaceLevel, openDecorPlaces } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MarketPage } from "@/pages/MarketPage";
import { StadiumDecorPage } from "@/pages/StadiumDecorPage";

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

const renderPage = (ui: React.ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("stadyum süsleri (mock)", () => {
  it("kaydet, kilitli yer, satın alma ve admin silme", async () => {
    const status = await api.getStadiumDecor();
    expect(status.owned).toEqual(["decor-banner-basic"]);
    const open = openDecorPlaces(status.rights);
    expect(open).toContain("endBanner1");

    const saved = await api.saveStadiumDecor({
      body: { decor: { endBanner1: { itemId: "decor-banner-basic", text: "  Haydi  " } } },
    });
    expect(saved.decor.endBanner1).toEqual({ itemId: "decor-banner-basic", text: "Haydi" });
    await expect(
      api.saveStadiumDecor({
        body: { decor: { endBanner1: { itemId: "decor-banner-flag", text: null } } },
      }),
    ).rejects.toMatchObject({ status: 409, code: "not_owned" });
    if (!open.includes("endBanner2")) {
      await expect(
        api.saveStadiumDecor({
          body: { decor: { endBanner2: { itemId: "decor-banner-basic", text: "a" } } },
        }),
      ).rejects.toMatchObject({ status: 409, code: "place_locked" });
    }

    const after = await api.buyCosmetic({ params: { itemId: "decor-banner-stripes" } });
    expect(after.balance).toBe(status.balance - status.rules.prices.common);
    expect((await api.getStadiumDecor()).owned).toContain("decor-banner-stripes");

    await api.adminClearDecor({
      params: { clubId: mockUser.clubId! },
      body: { target: "endBanner1", reason: "Deneme silmesi" },
    });
    expect((await api.getStadiumDecor()).decor.endBanner1?.text).toBeNull();
    const log = (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
    expect(log.action).toBe("club.decor.clear");
  });

  it("süsleme ekranı: pankart seç, yaz, kaydet; kilitli yerde açılış seviyesi", async () => {
    const status = await api.getStadiumDecor();
    renderPage(<StadiumDecorPage />);
    const select = await screen.findByLabelText("Kale arkası pankartı", undefined, {
      timeout: 10_000,
    });
    fireEvent.change(select, { target: { value: "decor-banner-basic" } });
    fireEvent.change(screen.getByPlaceholderText("Şampiyon geri döndü!"), {
      target: { value: "Bu sene bizim" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Süsleri kaydet" }));
    await waitFor(async () =>
      expect((await api.getStadiumDecor()).decor.endBanner1?.text).toBe("Bu sene bizim"),
    );
    if (status.level < 5) {
      const level = decorPlaceLevel(status.rules.rightsTable, "endBanner2");
      expect(screen.getAllByText(`Stadyum ${level}. seviyede açılır`).length).toBeGreaterThan(0);
    }
  }, 30_000);

  it("kara market › Stadyum: süs alınır, sende olarak görünür", async () => {
    renderPage(<MarketPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Stadyum" }, { timeout: 10_000 }));
    const list = await screen.findByRole("list", { name: "Pankart" }, { timeout: 10_000 });
    const card = within(list).getByText("Çubuklu bez").closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: /500 jeton/ }));
    expect(await within(card).findByRole("link", { name: /Sende/ })).toBeTruthy();
  }, 30_000);
});
