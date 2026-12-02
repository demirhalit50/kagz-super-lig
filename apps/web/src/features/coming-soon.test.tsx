import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { FEATURES } from "@/lib/features";
import { MOCK_PASSWORD, mockGuest, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";

// Gerçek sunucu modu taklit edilir: hazır olmayan özellikler "Yakında" görünmeli.
vi.mock("@/lib/api-mode", () => ({ API_MODE: "real" }));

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

// Örnek: ödül töreni, trol ve canlı iddia (sunucuları henüz yok). Hazır olunca başka bir örnek seçilmeli.
describe.runIf(!FEATURES.awards.ready && !FEATURES.trolls.ready && !FEATURES.liveBetting.ready)(
  "gerçek modda hazır olmayan özellik",
  () => {
    it("sayfa yerine Yakında kartı; hazır sayfada hazır olmayan bölüm Yakında", async () => {
      await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
      renderAt("/awards");
      expect(await screen.findByRole("heading", { name: "Ödül töreni" })).toBeInTheDocument();
      expect(screen.getByText("Ödül töreni: yakında")).toBeInTheDocument();
      cleanup();
      renderAt("/market?tab=troll");
      expect(await screen.findByRole("heading", { name: "Kara market" })).toBeInTheDocument();
      expect(await screen.findByText("Trol: yakında")).toBeInTheDocument();
    });

    it("menüde hazır özellikte Yakında rozeti yok", async () => {
      await api.login({ body: { email: mockGuest.email, password: MOCK_PASSWORD } });
      renderAt("/");
      const menu = await screen.findByRole("navigation", { name: "Ana menü" });
      const link = within(menu).getByRole("link", { name: /Kara market/ });
      expect(link).not.toHaveTextContent("Yakında");
    });

    it("ana sayfa, taktik ve fikstür hazır olmayan bölümlerle de açılır", async () => {
      await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
      for (const [path, heading] of [
        ["/fixtures", "Fikstür"],
        ["/tactic", "Taktik"],
      ] as const) {
        renderAt(path);
        expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
        cleanup();
      }
      renderAt("/");
      expect(await screen.findAllByRole("heading")).not.toHaveLength(0);
      expect(screen.queryByText(/Veri yüklenemedi/)).not.toBeInTheDocument();
    });

    it("hazır olmayan uca istek gitmez, Yakında hatası döner", async () => {
      await expect(api.getLiveBoard()).rejects.toMatchObject({ status: 404, code: "coming_soon" });
    });
  },
);
