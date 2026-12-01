import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MarketPage } from "@/pages/MarketPage";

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

describe("kara market: kozmetik (mock)", () => {
  it("satın al: jeton düşer, cüzdana yazılır; ikinci kez alınmaz, yetmeyen jetonla alınmaz", async () => {
    const before = await api.getCosmeticShop();
    expect(before.owned).toEqual([]);
    const after = await api.buyCosmetic({ params: { itemId: "avatar-cap" } });
    expect(after.balance).toBe(before.balance - before.rules.prices.common);
    expect(after.owned).toEqual(["avatar-cap"]);
    const w = await api.getWallet();
    expect(w.balance).toBe(after.balance);
    expect(w.transactions[0]).toMatchObject({ kind: "purchase", refId: "avatar-cap" });
    await expect(api.buyCosmetic({ params: { itemId: "avatar-cap" } })).rejects.toMatchObject({
      status: 409,
      code: "already_owned",
    });
    await expect(api.buyCosmetic({ params: { itemId: "avatar-goat" } })).rejects.toMatchObject({
      status: 409,
      code: "insufficient_balance",
    });
    await expect(api.buyCosmetic({ params: { itemId: "yok" } })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("tak/çıkar: yalnızca sahip olunan, doğru türe; görünüm herkese açık", async () => {
    await expect(api.saveLook({ body: { avatar: "avatar-cap" } })).rejects.toMatchObject({
      status: 409,
      code: "not_owned",
    });
    await api.buyCosmetic({ params: { itemId: "avatar-cap" } });
    await expect(api.saveLook({ body: { frame: "avatar-cap" } })).rejects.toMatchObject({
      status: 400,
      code: "wrong_slot",
    });
    const look = await api.saveLook({ body: { avatar: "avatar-cap" } });
    expect(look.avatar).toBe("avatar-cap");
    const looks = await api.listClubLooks();
    expect(looks.find((l) => l.clubId === mockUser.clubId)?.look.avatar).toBe("avatar-cap");
    expect((await api.saveLook({ body: { avatar: null } })).avatar).toBeNull();
  });

  it("pankart yazısı: küfür reddedilir; admin silebilir ve işlem kaydına düşer", async () => {
    await expect(api.saveLook({ body: { bannerText: "hakem amk" } })).rejects.toMatchObject({
      status: 400,
      code: "banner_text_rejected",
    });
    expect((await api.saveLook({ body: { bannerText: "Şampiyon geri döndü" } })).bannerText).toBe(
      "Şampiyon geri döndü",
    );
    await api.adminClearBanner({
      params: { userId: mockUser.id },
      body: { reason: "Deneme silmesi" },
    });
    const looks = await api.listClubLooks();
    expect(looks[0]!.look.bannerText).toBeNull();
    const log = (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
    expect(log.action).toBe("look.clearBanner");
  });
});

describe("kara market sayfası", () => {
  it("satın al → tak → menajer kartında görünür", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MarketPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const list = await screen.findByRole("list", { name: "Avatar" }, { timeout: 10_000 });
    const cap = within(list).getByText("Kasket").closest("li")!;
    fireEvent.click(within(cap).getByRole("button", { name: /500 jeton/ }));
    fireEvent.click(await within(cap).findByRole("button", { name: "Tak" }));
    expect(await within(cap).findByRole("button", { name: "Çıkar" })).toBeTruthy();
    const card = screen.getByRole("region", { name: "Menajer kartı" });
    expect(within(card).getByRole("img", { name: /Kasket/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Pankart" }));
    fireEvent.change(screen.getByLabelText(/Pankart yazın/), { target: { value: "s i k t i r" } });
    expect(screen.getByRole("alert").textContent).toMatch(/uygunsuz/);
  }, 30_000);
});
