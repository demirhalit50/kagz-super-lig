import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockGuest, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";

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

const loginGuest = () => api.login({ body: { email: mockGuest.email, password: MOCK_PASSWORD } });

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("misafir (mock API)", () => {
  it("favori takımın galibiyet ve beraberliğinde jeton alır; favori sonradan değişir", async () => {
    await loginGuest();
    const before = await api.getWallet();
    const rewards = before.transactions.filter(
      (t) => t.kind === "matchWin" || t.kind === "matchDraw",
    );
    expect(rewards.length).toBeGreaterThan(0);
    const fixtures = await api.listFixtures({ query: {} });
    // Lig maçları (kupa maçları fikstür listesinde yok) favori takımın maçlarıdır. Mock sonuçları
    // motordan gelir; ödüllerin hepsi kupadan olabilir, bu yüzden lig ödülü sayısı aranmaz.
    const league = rewards.map((t) => fixtures.find((x) => x.id === t.refId)).filter((f) => !!f);
    for (const f of league) expect([f.homeClubId, f.awayClubId]).toContain("club-3");

    // Yeni favori yalnızca bundan sonraki maçlarda sayılır: oynanmış maçların ödülü değişmez.
    const { user } = await api.setFavoriteClub({ body: { clubId: "club-5" } });
    expect(user).toMatchObject({ role: "guest", clubId: null, favoriteClubId: "club-5" });
    expect((await api.getWallet()).balance).toBe(before.balance);
    await expect(api.setFavoriteClub({ body: { clubId: "yok" } })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("trol yapamaz, kulüp eşyası alamaz; kişisel eşya alır", async () => {
    await loginGuest();
    await expect(
      api.placeTroll({
        body: {
          kind: "stadiumName",
          targetClubId: "club-2",
          hours: 24,
          anonymous: false,
          text: "x",
        },
      }),
    ).rejects.toMatchObject({ status: 403, code: "club_required" });
    await expect(api.buyCosmetic({ params: { itemId: "emblem-star" } })).rejects.toMatchObject({
      status: 409,
      code: "club_required",
    });
    const shop = await api.buyCosmetic({ params: { itemId: "avatar-cap" } });
    expect(shop.owned).toContain("avatar-cap");
  });

  it("menajer favori seçemez", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    await expect(api.setFavoriteClub({ body: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
      code: "guest_only",
    });
  });

  it("misafir daveti: kulüple birlikte verilemez; kabul edince misafir olur", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    await expect(
      api.adminCreateInvite({
        body: { email: "a@kagz.local", displayName: "Ali", role: "guest", clubId: "club-2" },
      }),
    ).rejects.toMatchObject({ status: 400, code: "guest_no_club" });
    await expect(
      api.adminCreateInvite({ body: { email: mockUser.email, role: "guest" } }),
    ).rejects.toMatchObject({ status: 409, code: "user_is_admin" });

    const inv = await api.adminCreateInvite({
      body: { email: "ali@kagz.local", displayName: "Ali", role: "guest" },
    });
    expect(inv.role).toBe("guest");
    expect((await api.getInvite({ params: { token: inv.token } })).role).toBe("guest");
    const { user } = await api.acceptInvite({
      params: { token: inv.token },
      body: { password: "yenisifre123" },
    });
    expect(user).toMatchObject({ role: "guest", clubId: null, favoriteClubId: null });

    // Sonradan kulüplü davetle menajer olur; favorisi silinir.
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    const promote = await api.adminCreateInvite({
      body: { email: "ali@kagz.local", clubId: "club-4" },
    });
    const after = await api.acceptInvite({
      params: { token: promote.token },
      body: { password: "yenisifre456" },
    });
    expect(after.user).toMatchObject({ role: "player", clubId: "club-4" });
    expect(after.user).not.toHaveProperty("favoriteClubId");
  });
});

describe("misafir ekranları", () => {
  it("menüde kulüp sayfaları yok; ana sayfada favori takım seçilir", async () => {
    await loginGuest();
    renderAt("/");
    const card = await screen.findByRole("region", { name: "Favori takımın" });
    const menu = screen.getAllByRole("navigation", { name: "Ana menü" })[0]!;
    expect(within(menu).queryByText("Taktik")).not.toBeInTheDocument();
    expect(within(menu).getByText("İddia")).toBeInTheDocument();

    const select = within(card).getByLabelText("Favori takım") as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    fireEvent.change(select, { target: { value: "club-6" } });
    await waitFor(async () => expect((await api.me()).user?.favoriteClubId).toBe("club-6"));
    await waitFor(() => expect(select.value).toBe("club-6"));
  });

  it("taktik sayfasında misafir uyarısı", async () => {
    await loginGuest();
    renderAt("/tactic");
    expect(await screen.findByText(/Misafirler takım yönetemez/)).toBeInTheDocument();
  });

  it("admin davet kartında misafir seçilince kulüp seçimi gizlenir", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    renderAt("/admin?tab=invite");
    await screen.findByRole("heading", { name: "Tek kişilik davet" });
    expect(screen.getByLabelText(/^Kulüp/)).toBeInTheDocument();
    const kind = screen.getByRole("radiogroup", { name: "Hesap türü" });
    fireEvent.click(within(kind).getByRole("radio", { name: "Misafir" }));
    expect(screen.queryByLabelText(/^Kulüp/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("E-posta"), { target: { value: "ece@kagz.local" } });
    fireEvent.change(screen.getByLabelText(/^Ad(\s|$)/), { target: { value: "Ece" } });
    fireEvent.click(screen.getByRole("button", { name: /Davet bağlantısı oluştur/ }));
    const link = await screen.findByLabelText("Bağlantı");
    expect(within(link.parentElement!).getByText("Misafir")).toBeInTheDocument();
  });
});
