import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { resetSoundEngine } from "@/lib/audio/engine";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AccountMenu } from "./AccountMenu";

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
  localStorage.clear();
  resetSoundEngine();
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

function renderMenu() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route path="/" element={<AccountMenu displayName="Halit" />} />
          <Route path="/login" element={<p>Giriş ekranı</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("hesap menüsü (telefon başlığı)", () => {
  it("hesap, ses, kılavuz ve çıkış tek pencerede", () => {
    renderMenu();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hesap menüsü" }));
    const dialog = screen.getByRole("dialog", { name: "Halit" });
    expect(within(dialog).getByRole("link", { name: /Hesabım/ })).toHaveAttribute(
      "href",
      "/profile",
    );
    expect(within(dialog).getByRole("link", { name: /Nasıl oynanır/ })).toHaveAttribute(
      "href",
      "/how-to-play",
    );
    expect(within(dialog).getByRole("button", { name: /Ses.*Kapalı/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Çıkış yap" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Ses satırı ses ayar penceresini açar; ses buradan açılır", () => {
    renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Hesap menüsü" }));
    fireEvent.click(screen.getByRole("button", { name: /Ses.*Kapalı/ }));
    const sound = screen.getByRole("dialog", { name: "Ses" });
    const master = within(sound).getByRole("switch", { name: "Ses" });
    expect(master).toHaveAttribute("aria-checked", "false");
    fireEvent.click(master);
    expect(master).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(sound).getByRole("button", { name: "Kapat" }));
    fireEvent.click(screen.getByRole("button", { name: "Hesap menüsü" }));
    expect(screen.getByRole("button", { name: /Ses.*Açık/ })).toBeInTheDocument();
  });

  it("çıkış yapınca giriş ekranına döner", async () => {
    renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Hesap menüsü" }));
    fireEvent.click(screen.getByRole("button", { name: "Çıkış yap" }));
    expect(await screen.findByText("Giriş ekranı")).toBeInTheDocument();
    await waitFor(async () => expect((await api.me()).user).toBeNull());
  });
});
