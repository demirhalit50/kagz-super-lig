import { DEFAULT_EMAIL_PREFERENCES, EMAIL_TOPICS, PUSH_TOPICS } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InviteCard } from "@/features/admin/InviteCard";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { ProfilePage } from "@/pages/ProfilePage";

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

function renderWith(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("e-posta (mock)", () => {
  it("Hesabım: tercihler varsayılan açık; kapatılan tür kaydedilir", async () => {
    renderWith(<ProfilePage />);
    expect(await screen.findByRole("heading", { name: "Hesabım" })).toBeTruthy();
    // Telefon bildirimi kartı üstte, e-posta kartı altta: ikisinde de "Duyurular" var.
    await screen.findByRole("heading", { name: "E-posta bildirimleri" });
    const announcement = (await screen.findAllByRole("switch", { name: "Duyurular" })).at(-1)!;
    expect(announcement.getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("switch")).toHaveLength(EMAIL_TOPICS.length + PUSH_TOPICS.length);
    expect(screen.getAllByText(mockUser.email, { exact: false }).length).toBeGreaterThan(0);

    fireEvent.click(announcement);
    await waitFor(() =>
      expect(
        screen.getAllByRole("switch", { name: "Duyurular" }).at(-1)!.getAttribute("aria-checked"),
      ).toBe("false"),
    );
    const saved = await api.getEmailSettings();
    expect(saved.preferences).toEqual({ ...DEFAULT_EMAIL_PREFERENCES, announcement: false });
    expect(screen.getByRole("button", { name: "Çıkış yap" })).toBeTruthy();
  });

  it("davet: 'E-postayla da gönder' seçilirse sonuç gösterilir", async () => {
    renderWith(<InviteCard />);
    fireEvent.change(screen.getByLabelText("E-posta"), { target: { value: "mail@kagz.local" } });
    fireEvent.change(screen.getByLabelText(/^Ad/), { target: { value: "Postacı" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /E-postayla da gönder/ }));
    fireEvent.click(screen.getByRole("button", { name: /Davet bağlantısı oluştur/ }));
    expect(await screen.findByText("Bağlantı e-postayla gönderildi.")).toBeTruthy();
  });
});
