import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";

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

const played = fixtures.find((f) => f.status === "played")!;

describe("oynanmış maç sayfası (kullanıcı isteği, 2026-12-17)", () => {
  it("rapor açılır: önemli anlar, puanlar, istatistikler, maçın yorumu; 3D özet ve tüm maç", async () => {
    renderAt(`/matches/${played.id}`);
    expect(
      await screen.findByRole("list", { name: "Önemli anlar" }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("article", { name: "Maçın yorumu" }, { timeout: 10_000 }),
    ).toHaveTextContent("yapay zeka");
    // Puanlar "Oyuncular", istatistikler "İstatistik" sekmesinde (maç hikayesi, 2026-12-20).
    fireEvent.click(screen.getByRole("tab", { name: "Oyuncular" }));
    expect(screen.getAllByRole("list", { name: /oyuncu puanları/ })).toHaveLength(2);
    fireEvent.click(screen.getByRole("tab", { name: "İstatistik" }));
    expect(screen.getByText("İstatistikler")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Özet" }));
    expect(screen.getByRole("link", { name: /Maç özetini izle/ })).toHaveAttribute(
      "href",
      `/matches/${played.id}/3d?kind=highlights`,
    );
    const full = screen.getByRole("link", { name: /Tüm maçı izle/ });
    expect(full).toHaveAttribute("href", `/matches/${played.id}?view=watch`);

    fireEvent.click(full);
    expect(
      await screen.findByRole("link", { name: /Maç raporuna dön/ }, { timeout: 10_000 }),
    ).toHaveAttribute("href", `/matches/${played.id}?view=report`);
    expect(screen.queryByRole("list", { name: "Önemli anlar" })).not.toBeInTheDocument();
  });

  it("belli bir saniyeden açılan tekrar bağlantısı (`?t=`, haftanın golü) tam maçı açar", async () => {
    renderAt(`/matches/${played.id}?t=600`);
    expect(
      await screen.findByRole("link", { name: /Maç raporuna dön/ }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Önemli anlar" })).not.toBeInTheDocument();
  });
});
