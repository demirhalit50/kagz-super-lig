import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);

/** jsdom'da EventSource yok; canlı yayın bu testte gerekmiyor. */
class SilentEventSource {
  onmessage: unknown = null;
  onerror: unknown = null;
  onopen: unknown = null;
  addEventListener() {}
  removeEventListener() {}
  close() {}
}

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  vi.stubGlobal("EventSource", SilentEventSource);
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

describe("maç ekranında canlı taktik ve iddia düğmeleri (mock)", () => {
  it("canlı maçta düğmeler hem telefon sütununda hem geniş ekran kontrol satırında, yazılı", async () => {
    const { container } = renderAt(`/matches/${LIVE_FIXTURE_ID}`);
    const tactic = await screen.findAllByRole("button", { name: "Canlı taktik" });
    expect(tactic).toHaveLength(2);
    for (const b of tactic) expect(b).toHaveTextContent("Taktik");
    expect(tactic.some((b) => b.closest(".landscape-stage-back"))).toBe(true);
    expect(tactic.some((b) => b.closest(".landscape-stage-wide"))).toBe(true);

    const bet = screen.getAllByRole("button", { name: "Canlı iddia" });
    expect(bet).toHaveLength(2);
    for (const b of bet) expect(b).toHaveTextContent("İddia");
    expect(container.querySelector(".landscape-stage-wide")).not.toBeNull();

    // Oyuncu değişikliği: geniş ekranda sahnenin solunda saha ve yedekler, telefonda sütunda düğme.
    const bench = await screen.findByRole("button", { name: "Yedek kulübesi" });
    expect(bench).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("complementary", { name: "Oyuncu değişikliği" })).toBeNull();
    fireEvent.click(bench);
    expect(bench).toHaveAttribute("aria-expanded", "true");
    const side = await screen.findByRole("complementary", { name: "Oyuncu değişikliği" });
    expect(side).toHaveClass("landscape-stage-wide");
    expect(await within(side).findByRole("region", { name: "Sahadakiler" })).toBeInTheDocument();
    expect(within(side).getByRole("region", { name: "Yedekler" })).toBeInTheDocument();
    fireEvent.click(bench);
    expect(side).not.toBeVisible();
    const subButtons = await screen.findAllByRole("button", { name: "Oyuncu değişikliği" });
    expect(subButtons).toHaveLength(2);
    expect(subButtons.some((b) => b.closest(".landscape-stage-wide"))).toBe(true);
    const subButton = subButtons.find((b) => b.closest(".landscape-stage-back"))!;
    fireEvent.click(subButton);
    const drawer = screen.getByRole("dialog", { name: "Oyuncu değişikliği" });
    expect(within(drawer).getByRole("region", { name: "Sahadakiler" })).toBeInTheDocument();
  });

  it("maç öncesinde menajere taktiği nereden değiştireceği söylenir", async () => {
    const upcoming = fixtures.find(
      (f) =>
        f.status === "scheduled" &&
        (f.homeClubId === mockUser.clubId || f.awayClubId === mockUser.clubId),
    )!;
    renderAt(`/matches/${upcoming.id}`);
    expect(
      await screen.findByText(/Maç başlayınca buradan taktik değiştirebilirsin/),
    ).toBeInTheDocument();
  });

  it("başkalarının maçında bilgi notu çıkmaz", async () => {
    const other = fixtures.find(
      (f) =>
        f.status === "scheduled" &&
        f.homeClubId !== mockUser.clubId &&
        f.awayClubId !== mockUser.clubId,
    )!;
    renderAt(`/matches/${other.id}`);
    expect(await screen.findByRole("region", { name: "Maç önü" })).toBeInTheDocument();
    expect(screen.queryByText(/Maç başlayınca buradan taktik/)).toBeNull();
  });
});
