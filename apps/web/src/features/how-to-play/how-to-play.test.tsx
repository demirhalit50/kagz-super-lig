import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockGuest, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { tourSteps } from "./HowToPlay";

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
/** Bellek içi depo (Node 25'in kendi localStorage'ı jsdom'unkini gölgeliyor). */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

beforeEach(() => {
  resetMockSession();
  vi.stubGlobal("localStorage", memoryStorage());
});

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

const loginManager = () => api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });

describe("nasıl oynanır turu", () => {
  it("içerik: menajerde taktik kilidi var; takım ve hafta sayısı yazılmaz", () => {
    const manager = tourSteps(false);
    const guest = tourSteps(true);
    expect(manager.map((s) => s.key)).toEqual([
      "start",
      "matchdays",
      "tactic",
      "development",
      "transfer",
    ]);
    expect(guest.map((s) => s.key)).not.toContain("tactic");
    const text = [...manager, ...guest].flatMap((s) => s.points).join(" ");
    expect(text).toContain("maç başlayana kadar değiştirebilirsin");
    expect(text).not.toMatch(/\b(12|22) (takım|hafta)/);
  });

  it("ilk girişte açılır, adım adım ilerler; kapatınca bir daha açılmaz", async () => {
    await loginManager();
    renderAt("/");
    const dialog = await screen.findByRole("dialog", { name: "Kulübünü sen yönetirsin" });
    expect(within(dialog).getByText("Nasıl oynanır · 1/5")).toBeInTheDocument();

    for (const title of ["Maç günleri", "Taktik", "Gelişim", "Transfer: açık artırma"]) {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /İleri/ }));
      expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: "Başlayalım" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    cleanup();
    renderAt("/");
    expect(await screen.findByRole("heading", { name: /Hoş geldin/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Atla ile kapanır; üstteki ? düğmesi tur sayfasını açar", async () => {
    await loginManager();
    renderAt("/");
    fireEvent.click(await screen.findByRole("button", { name: "Atla" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const help = screen.getAllByRole("link", { name: "Nasıl oynanır" })[0]!;
    expect(help).toHaveAttribute("href", "/how-to-play");
    cleanup();
    renderAt("/how-to-play");
    expect(await screen.findByRole("heading", { name: "Nasıl oynanır" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "3. Taktik" })).toBeInTheDocument();
  });

  it("misafire farklı ilk adım, taktik adımı yok", async () => {
    await api.login({ body: { email: mockGuest.email, password: MOCK_PASSWORD } });
    renderAt("/");
    const dialog = await screen.findByRole("dialog", { name: "Misafir olarak izlersin" });
    expect(within(dialog).getByText("Nasıl oynanır · 1/4")).toBeInTheDocument();
  });
});
