import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import {
  DEMO_EXPIRED_TOKEN,
  DEMO_INVITE_TOKEN,
  handlers,
  MOCK_TOTP_CODE,
  resetMockSession,
} from "@/mocks/handlers";

// İstemci "/api" gibi göreli adres kullanır; Node fetch'i mutlak adres ister.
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

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname}</output>;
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

const setPasswords = (a: string, b: string) => {
  fireEvent.change(screen.getByLabelText(/^(Yeni )?[Şş]ifre$/), { target: { value: a } });
  fireEvent.change(screen.getByLabelText("Şifre tekrar"), { target: { value: b } });
  fireEvent.click(screen.getByRole("button", { name: /Şifremi kaydet/ }));
};

describe("şifreni belirle", () => {
  it("geçerli bağlantıda kişiyi karşılar, kısa ve eşleşmeyen şifreyi reddeder", async () => {
    renderAt(`/invite/${DEMO_INVITE_TOKEN}`);
    expect(await screen.findByText("Merhaba Yeni Üye")).toBeInTheDocument();

    setPasswords("kisa", "kisa");
    expect(screen.getByRole("alert")).toHaveTextContent("en az 8 karakter");

    setPasswords("uzunsifre1", "uzunsifre2");
    expect(screen.getByRole("alert")).toHaveTextContent("Şifreler aynı değil.");
  });

  it("şifreyi kaydedince giriş yapmış olarak ana sayfaya gider, bağlantı bir daha açılmaz", async () => {
    renderAt(`/invite/${DEMO_INVITE_TOKEN}`);
    await screen.findByText("Merhaba Yeni Üye");
    setPasswords("yenisifre123", "yenisifre123");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/"));
    cleanup();

    renderAt(`/invite/${DEMO_INVITE_TOKEN}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("daha önce kullanılmış");
  });

  it("süresi dolmuş bağlantıda açık bir mesaj gösterir", async () => {
    renderAt(`/invite/${DEMO_EXPIRED_TOKEN}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("süresi dolmuş");
    expect(screen.queryByRole("button", { name: /Şifremi kaydet/ })).not.toBeInTheDocument();
  });
});

describe("admin davet kartı", () => {
  async function loginAsAdminAt(path: string) {
    renderAt(`/login?next=${encodeURIComponent(path)}`);
    fireEvent.change(await screen.findByLabelText("E-posta"), {
      target: { value: mockUser.email },
    });
    fireEvent.change(screen.getByLabelText("Şifre"), { target: { value: MOCK_PASSWORD } });
    fireEvent.click(screen.getByRole("button", { name: /Giriş yap/ }));
    // Admin paneli önce iki faktörlü kodu ister.
    fireEvent.change(await screen.findByLabelText("6 haneli kod"), {
      target: { value: MOCK_TOTP_CODE },
    });
    fireEvent.click(screen.getByRole("button", { name: "Doğrula" }));
    await screen.findByRole("heading", { name: "Davet bağlantısı" });
  }

  it("kayıtsız e-postada ad ister, adla yeni hesap bağlantısı üretir ve bağlantı çalışır", async () => {
    await loginAsAdminAt("/admin?tab=invite");
    fireEvent.change(screen.getByLabelText("E-posta"), { target: { value: "Ayse@Kagz.local" } });
    fireEvent.click(screen.getByRole("button", { name: /Davet bağlantısı oluştur/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ad da yaz");

    fireEvent.change(screen.getByLabelText(/^Ad(\s|$)/), { target: { value: "Ayşe" } });
    fireEvent.click(screen.getByRole("button", { name: /Davet bağlantısı oluştur/ }));
    expect(await screen.findByText("Yeni hesap")).toBeInTheDocument();
    const url = (screen.getByLabelText("Bağlantı") as HTMLInputElement).value;
    expect(url).toMatch(/\/invite\/[A-Za-z0-9_-]{16,}$/);

    cleanup();
    renderAt(new URL(url).pathname);
    expect(await screen.findByText("Merhaba Ayşe")).toBeInTheDocument();
    expect(screen.getByText("ayse@kagz.local")).toBeInTheDocument();
  });

  it("kayıtlı e-postada şifre yenileme bağlantısı üretir", async () => {
    await loginAsAdminAt("/admin?tab=invite");
    fireEvent.change(screen.getByLabelText("E-posta"), { target: { value: mockUser.email } });
    fireEvent.click(screen.getByRole("button", { name: /Davet bağlantısı oluştur/ }));
    expect(await screen.findByText("Şifre yenileme")).toBeInTheDocument();
  });
});
