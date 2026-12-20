import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PINK_KIT, type PlaceTrollBody } from "@kagz/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ClubBadge } from "@/components/ClubBadge";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { recordPurchase } from "@/mocks/betting";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { ageTrolls, setDefense } from "@/mocks/trolls";
import { MarketPage } from "@/pages/MarketPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const FAR = Date.now() + 10 * 24 * 3_600_000;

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
  // Mock bakiye motorun maç sonuçlarına bağlı; troller pahalı olduğu için jeton eklenir (eksi tutarlı
  // "satın alma" = bakiyeye ekleme).
  recordPurchase(mockUser.id, "test-jeton", -5000, Date.now());
});

const other = clubs[1]!.id;
const third = clubs[2]!.id;
const troll = (b: Partial<PlaceTrollBody> & Pick<PlaceTrollBody, "kind">) =>
  api.placeTroll({ body: { targetClubId: other, hours: 24, anonymous: false, ...b } });

describe("kara market: trol (mock)", () => {
  it("pembe forma: jeton düşer, etkin olur; aynı türden ikincisi, kendi kulübü ve kalkan engellenir", async () => {
    const before = (await api.getWallet()).balance;
    const r = await troll({ kind: "pinkKit" });
    expect(r.reflected).toBe(false);
    expect(r.troll).toMatchObject({ status: "active", mine: true, targetClubId: other });
    expect((await api.getWallet()).balance).toBe(before - 700);
    const effects = await api.listActiveTrolls();
    expect(effects).toEqual([expect.objectContaining({ kind: "pinkKit", targetClubId: other })]);
    expect(Object.keys(effects[0]!)).not.toContain("author");

    await expect(troll({ kind: "pinkKit" })).rejects.toMatchObject({ code: "troll_active" });
    await expect(troll({ kind: "pinkKit", targetClubId: mockUser.clubId! })).rejects.toMatchObject({
      code: "own_club",
    });
    await expect(troll({ kind: "managerNickname", text: "Tahta" })).rejects.toMatchObject({
      code: "no_manager",
    });
    await expect(troll({ kind: "stadiumName", text: "amk arena" })).rejects.toMatchObject({
      code: "invalid_troll",
    });
  });

  it("ayna: trol yapana döner, adı hemen açıklanır, ayna tükenir", async () => {
    setDefense(other, "mirror", FAR);
    const r = await troll({ kind: "stadiumName", text: "Kum Havuzu Arena", anonymous: true });
    expect(r.reflected).toBe(true);
    expect(r.troll.targetClubId).toBe(mockUser.clubId);
    const shop = await api.getTrollShop();
    expect(shop.received[0]).toMatchObject({ reflected: true, text: "Kum Havuzu Arena" });
    expect(shop.received[0]!.author?.displayName).toBe(mockUser.displayName);
    // Ayna tükendi: ikinci trol hedefe gider.
    expect((await troll({ kind: "pinkKit" })).reflected).toBe(false);
  });

  it("savunma satın alma (yalnızca ayna; kalkan kaldırıldı)", async () => {
    const shop = await api.buyDefense({ params: { kind: "mirror" } });
    expect(shop.defenses).toEqual({ mirrorUntil: expect.any(String) });
    await expect(api.buyDefense({ params: { kind: "mirror" } })).rejects.toMatchObject({
      code: "defense_active",
    });
  });

  it("yalan haber: önce gerçek gibi, 24 saat sonra damga; anonimse ad yok", async () => {
    await troll({ kind: "fakeNews", templateId: "crisis" });
    await troll({ kind: "fakeNews", templateId: "diet", targetClubId: third, anonymous: true });
    const fakes = async () =>
      (await api.listNews({ query: {} })).items.filter((n) => n.id.startsWith("news-troll-"));
    let items = await fakes();
    expect(items).toHaveLength(2);
    for (const n of items) expect(n.fake).toBeUndefined();
    expect(items.some((n) => n.title.includes("soyunma odasında kriz"))).toBe(true);
    // Yalan haber görünüş trolü değildir: etkin listede yok.
    expect(await api.listActiveTrolls()).toEqual([]);

    ageTrolls(25);
    items = await fakes();
    const named = items.find((n) => n.title.includes("kriz"))!;
    const anon = items.find((n) => n.title.includes("vegan"))!;
    expect(named.fake).toEqual({ authorName: mockUser.displayName });
    expect(anon.fake).toEqual({ authorName: null });
  });

  it("admin trolü kaldırır, işlem kaydına düşer", async () => {
    await troll({ kind: "emblemScribble", anonymous: true });
    const list = await api.adminListTrolls();
    expect(list[0]!.author.displayName).toBe(mockUser.displayName);
    await api.adminRemoveTroll({
      params: { trollId: list[0]!.id },
      body: { reason: "Deneme kaldırma" },
    });
    expect(await api.listActiveTrolls()).toEqual([]);
    const log = (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
    expect(log.action).toBe("troll.remove");
  });
});

const wrap = (ui: React.ReactNode, path = "/") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("trol arayüzü", () => {
  it("trol sekmesinden pembe forma yapılır, listeye düşer", async () => {
    wrap(<MarketPage />, "/market?tab=troll");
    fireEvent.click(await screen.findByRole("tab", { name: "Pembe forma" }, { timeout: 10_000 }));
    await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(2));
    fireEvent.change(screen.getByLabelText("Hedef kulüp"), { target: { value: other } });
    fireEvent.click(screen.getByRole("button", { name: /Trol yap · 700 jeton/ }));
    expect(await screen.findByText(/Trol yapıldı/)).toBeTruthy();
    const sent = screen.getByRole("region", { name: "Yaptıkların" });
    expect(await within(sent).findByText("Pembe forma")).toBeTruthy();
  }, 30_000);

  it("rozet: pembe forma ve karalama görünür", async () => {
    await troll({ kind: "pinkKit" });
    await troll({ kind: "emblemScribble" });
    wrap(<ClubBadge club={clubs[1]!} />);
    expect(await screen.findByRole("img", { name: "Amblem karalanmış" })).toBeTruthy();
    // Arması olmayan kulüp kalkanla görünür: pembe forma trolünde kalkanın zemini pembe.
    const badge = screen.getByRole("img", { name: clubs[1]!.shortName });
    expect(badge.querySelector(`[fill="${PINK_KIT.primary}"]`)).toBeTruthy();
    expect(PINK_KIT.primary).toBe("#ff69b4");
  });
});
