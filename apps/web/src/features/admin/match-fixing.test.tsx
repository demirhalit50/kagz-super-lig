import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { fixtures } from "@/mocks/data";
import { mockCreateClaim, mockMatchFixingCases } from "@/mocks/match-fixing";
import { MatchFixingClaimCard } from "@/features/match/MatchFixingClaim";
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

  it("simülasyon: sıraya alınır, bitince sahadaki ve en iyi 11 karşılaştırılır", async () => {
    const { cases } = mockMatchFixingCases(mockUser);
    renderAt(`/admin/match-fixing/${cases[0]!.fixtureId}`);
    fireEvent.click(await screen.findByRole("button", { name: "Simülasyonu başlat" }));
    expect(await screen.findByText("Sırada")).toBeInTheDocument();
    cleanup();
    // Mock'ta maç günü işi bir sonraki okumada bitirir (gerçekte sayfa 15 sn'de bir yoklar).
    renderAt(`/admin/match-fixing/${cases[0]!.fixtureId}`);
    expect(await screen.findByText(/200 farklı tohumla/)).toBeInTheDocument();
    expect(screen.getAllByText("Sahadaki 11").length).toBeGreaterThan(0);
    expect(screen.getByText(/galibiyet şansı 34 puan daha yüksek/)).toBeInTheDocument();
  });

  it("şike iddiası: menajer maçtan iddia eder, admin karara bağlar", async () => {
    const { cases } = mockMatchFixingCases(mockUser);
    const fixture = fixtures.find((f) => f.id === cases[0]!.fixtureId)!;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MatchFixingClaimCard fixture={fixture} myClubId={mockUser.clubId} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/3 hakkından 3 tanesi kaldı/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Şike iddiasında bulun" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(/herkese açık işlem kaydına/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Neden şike/), {
      target: { value: "Kaleye forvet koydu, bilerek kaybetti" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Adminlere gönder" }));
    expect(await screen.findByText("İnceleniyor")).toBeInTheDocument();
    cleanup();

    renderAt(`/admin/match-fixing/${fixture.id}`);
    expect(await screen.findByText("Şike iddiaları")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Karara bağla" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Yerinde" }));
    fireEvent.change(within(sheet).getByLabelText(/Kısa not/), {
      target: { value: "Haklısın, ceza verildi" },
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Kararı kaydet" }));
    expect(await screen.findByText("Yerinde bulundu")).toBeInTheDocument();
    expect(screen.getByText(/Karar notu: Haklısın/)).toBeInTheDocument();
  });

  it("şike iddiası: menajer kendi maçı için iddiada bulunamaz", async () => {
    const own = fixtures.find(
      (f) =>
        f.status === "played" &&
        (f.competition ?? "league") === "league" &&
        (f.homeClubId === mockUser.clubId || f.awayClubId === mockUser.clubId),
    )!;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MatchFixingClaimCard fixture={own} myClubId={mockUser.clubId} />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(container).toBeEmptyDOMElement();
    expect(mockCreateClaim(own.id, "Kendi maçımda şike vardı, bilerek", mockUser)).toMatchObject({
      ok: false,
      code: "own_match",
    });
  });

  it("menajer listeyi göremez", async () => {
    await api.logout();
    await expect(api.adminListMatchFixing()).rejects.toMatchObject({ status: expect.any(Number) });
  });
});
