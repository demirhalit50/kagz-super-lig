import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

  it("ceza ver: puan, kupon iptali, duyuru; kendi maçında düğme yok", async () => {
    const { cases } = mockMatchFixingCases(mockUser);
    renderAt(`/admin/match-fixing/${cases[0]!.fixtureId}`);
    fireEvent.click(await screen.findByRole("button", { name: "Ceza ver" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Silinecek puan/), { target: { value: "3" } });
    fireEvent.click(within(dialog).getByLabelText(/kuponlarını iptal/));
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), {
      target: { value: "Kaleye forvet koydu" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cezayı ver" }));
    expect(await screen.findByText(/1 kupon ve 0 canlı bahis iptal edildi/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tamam" }));
    expect(await screen.findByText("Verilen cezalar")).toBeInTheDocument();
    expect(screen.getByText(/3 puan silindi, kuponlar iptal/)).toBeInTheDocument();
    cleanup();

    renderAt(`/admin/match-fixing/${cases[1]!.fixtureId}`);
    expect(await screen.findByText(/Bu senin kulübünün maçı/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ceza ver" })).toBeNull();
  });

  it("menajer listeyi göremez", async () => {
    await api.logout();
    await expect(api.adminListMatchFixing()).rejects.toMatchObject({ status: expect.any(Number) });
  });
});
