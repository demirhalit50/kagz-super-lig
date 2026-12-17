import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, useLocation } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { isFeatureReady } from "@/lib/features";
import { mockUser } from "@/mocks/data";
import { handlers, lastMockPasswordResetToken, resetMockSession } from "@/mocks/handlers";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  vi.spyOn(console, "info").mockImplementation(() => {});
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => resetMockSession());

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const NEW_PASSWORD = "yeni-test-sifresi";

describe("şifremi unuttum (mock)", () => {
  it("sunucu hazır: gerçek sunucuda da giriş ekranında bağlantı görünür", () => {
    expect(isFeatureReady("passwordReset", "real")).toBe(true);
    expect(isFeatureReady("passwordReset", "mock")).toBe(true);
  });

  it("giriş ekranından e-posta formuna; kayıtsız e-postada da aynı cevap", async () => {
    renderAt("/login");
    fireEvent.click(await screen.findByRole("link", { name: "Şifremi unuttum" }));
    // Sayfa ayrı parça olarak yüklenir: adres, parça gelince değişir.
    await vi.waitFor(() =>
      expect(screen.getByTestId("where")).toHaveTextContent("/forgot-password"),
    );
    fireEvent.change(await screen.findByLabelText("E-posta"), {
      target: { value: "kimse@ornek.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Bağlantı gönder/ }));
    expect(await screen.findByText(/Bu adres ligde kayıtlıysa/)).toBeInTheDocument();
    expect(lastMockPasswordResetToken()).toBeNull();
  });

  it("bağlantıyla yeni şifre: şifreler aynı olmalı; kaydedince oturum açılır, bağlantı harcanır", async () => {
    await api.requestPasswordReset({ body: { email: mockUser.email } });
    const token = lastMockPasswordResetToken()!;
    renderAt(`/reset-password/${token}`);
    expect(await screen.findByText(mockUser.email)).toBeInTheDocument();
    const save = screen.getByRole("button", { name: /Şifremi kaydet/ });

    fireEvent.change(screen.getByLabelText("Yeni şifre"), { target: { value: NEW_PASSWORD } });
    fireEvent.change(screen.getByLabelText("Şifre tekrar"), { target: { value: "baska-sifre" } });
    fireEvent.click(save);
    expect(await screen.findByText("Şifreler aynı değil.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Şifre tekrar"), { target: { value: NEW_PASSWORD } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/$/));

    await api.logout();
    await expect(
      api.login({ body: { email: mockUser.email, password: NEW_PASSWORD } }),
    ).resolves.toMatchObject({ user: { email: mockUser.email } });
    await expect(api.getPasswordReset({ params: { token } })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("kullanılmış ya da geçersiz bağlantıda yeni bağlantı istenir", async () => {
    renderAt("/reset-password/gecersiz-baglanti-000001");
    expect(await screen.findByText(/geçersiz ya da daha önce kullanılmış/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Yeni bağlantı iste" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });
});
