import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { mockMatchFixingCases } from "@/mocks/match-fixing";
import { AdminPage } from "@/pages/AdminPage";
import { MatchFixingPage } from "@/pages/MatchFixingPage";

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
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/admin/match-fixing/:fixtureId" element={<MatchFixingPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("şüpheli maçlar (mock)", () => {
  it("Admin › Şike: liste, kırmızı bülten ve kendi maçı işareti", async () => {
    renderAt("/admin?tab=fixing");
    expect(await screen.findByRole("heading", { name: /Şüpheli maçlar/ })).toBeInTheDocument();
    const { cases } = mockMatchFixingCases(mockUser);
    expect(cases).toHaveLength(2);
    const links = await screen.findAllByRole("link", { name: /hafta/ });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", `/admin/match-fixing/${cases[0]!.fixtureId}`);
    expect(screen.getByText(/Kendi maçın: karar veremezsin/)).toBeInTheDocument();
  });

  it("maç sayfası: işaret işaret puan dökümü", async () => {
    const { cases } = mockMatchFixingCases(mockUser);
    renderAt(`/admin/match-fixing/${cases[0]!.fixtureId}`);
    expect(await screen.findByText("Kadro gücü düşüşü")).toBeInTheDocument();
    expect(screen.getByText("Aşırı pasif taktik")).toBeInTheDocument();
    expect(screen.getByText("+16")).toBeInTheDocument();
  });

  it("menajer listeyi göremez", async () => {
    await api.logout();
    await expect(api.adminListMatchFixing()).rejects.toMatchObject({ status: expect.any(Number) });
  });
});
