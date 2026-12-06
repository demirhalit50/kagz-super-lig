import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, fixtures, MOCK_PASSWORD, MOCK_TRADE_PARTNER_ID, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { FriendliesPage } from "@/pages/FriendliesPage";
import { toLocalInput } from "./friendly-utils";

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

const clubId = mockUser.clubId!;
const partnerName = clubs.find((c) => c.id === MOCK_TRADE_PARTNER_ID)!.name;
const HOUR = 3_600_000;

/** İki kulübün maçlarına 2 saatten uzak, 1–7 gün sonraki ilk tam saat. */
function freeSlot(ids: string[]) {
  const busy = fixtures
    .filter((f) => ids.includes(f.homeClubId) || ids.includes(f.awayClubId))
    .map((f) => Date.parse(f.scheduledAt));
  const start = Math.ceil((Date.now() + 24 * HOUR) / HOUR) * HOUR;
  for (let t = start; t < Date.now() + 6 * 24 * HOUR; t += HOUR) {
    if (busy.every((b) => Math.abs(b - t) >= 2 * HOUR)) return t;
  }
  throw new Error("boş saat yok");
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/friendlies" element={<FriendliesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("dostluk maçları", () => {
  it("gelen teklif kabul edilince maç listesine girer", async () => {
    renderAt("/friendlies");
    const incoming = await screen.findByRole("list", { name: "Gelen teklifler" });
    expect(within(incoming).getByText(partnerName)).toBeTruthy();
    fireEvent.click(within(incoming).getByRole("button", { name: "Kabul et" }));
    await waitFor(() => expect(screen.getByText("Bekleyen gelen teklif yok.")).toBeTruthy());
    const matches = screen.getByRole("list", { name: "Dostluk maçları" });
    await waitFor(() =>
      expect(within(matches).getAllByText(partnerName).length).toBeGreaterThan(0),
    );
    expect(within(matches).getAllByText("Kabul edildi").length).toBeGreaterThan(0);
  });

  it("oynanmış dostluk maçı herkese açık listede skoru ve maç bağlantısıyla görünür", async () => {
    renderAt("/friendlies");
    const matches = await screen.findByRole("list", { name: "Dostluk maçları" });
    const link = within(matches).getByRole("link", { name: "Maçı aç" });
    expect(link.getAttribute("href")).toMatch(/^\/matches\//);
  });

  it("teklif gönderilir; kulüp sayfasından gelinen rakip seçili; yakın saat reddedilir", async () => {
    renderAt(`/friendlies?club=${MOCK_TRADE_PARTNER_ID}`);
    const select = (await screen.findByLabelText("Rakip")) as HTMLSelectElement;
    expect(select.value).toBe(MOCK_TRADE_PARTNER_ID);
    const time = screen.getByLabelText(/Başlama saati/);

    fireEvent.change(time, { target: { value: toLocalInput(Date.now() + 2 * 60_000) } });
    fireEvent.click(screen.getByRole("button", { name: "Teklif gönder" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Maç saati çok yakın.");

    fireEvent.change(time, {
      target: { value: toLocalInput(freeSlot([clubId, MOCK_TRADE_PARTNER_ID])) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Teklif gönder" }));
    await screen.findByRole("status");
    const outgoing = await screen.findByRole("list", { name: "Giden teklifler" });
    fireEvent.click(within(outgoing).getByRole("button", { name: "Geri çek" }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "Giden teklifler" })).toBeNull());
    expect(screen.getByRole("list", { name: "Geçmiş teklifler" }).textContent).toContain(
      "Geri çekildi",
    );
  });
});
