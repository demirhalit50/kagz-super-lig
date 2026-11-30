import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { safeNext } from "./RequireAuth";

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
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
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

const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("E-posta"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Şifre"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: /Giriş yap/ }));
};

describe("giriş", () => {
  it("giriş yapmamış kullanıcı giriş ekranına, açmak istediği sayfa hatırlanarak yönlenir", async () => {
    renderAt("/fixtures");
    expect(await screen.findByRole("button", { name: /Giriş yap/ })).toBeInTheDocument();
    expect(screen.getByTestId("where").textContent).toBe("/login?next=%2Ffixtures");
  });

  it("boş form ve yanlış şifrede Türkçe hata gösterir", async () => {
    renderAt("/login");
    await screen.findByRole("button", { name: /Giriş yap/ });
    fireEvent.click(screen.getByRole("button", { name: /Giriş yap/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("E-posta ve şifreyi doldur.");

    fill(mockUser.email, "yanlis-sifre");
    expect(await screen.findByText("E-posta ya da şifre hatalı.")).toBeInTheDocument();
  });

  it("doğru bilgilerle girip istenen sayfaya döner; çıkışta tekrar giriş ekranına gider", async () => {
    renderAt("/login?next=%2Ffixtures");
    await screen.findByRole("button", { name: /Giriş yap/ });
    fill(mockUser.email.toUpperCase(), MOCK_PASSWORD);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/fixtures"));

    fireEvent.click(screen.getAllByRole("button", { name: "Çıkış yap" })[0]!);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/login"));
  });

  it("şifre göster/gizle düğmesi alan türünü değiştirir", async () => {
    renderAt("/login");
    const input = await screen.findByLabelText("Şifre");
    expect(input).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Şifreyi göster" }));
    expect(input).toHaveAttribute("type", "text");
  });
});

describe("safeNext", () => {
  it("yalnızca uygulama içi yollara izin verir", () => {
    expect(safeNext("/club")).toBe("/club");
    expect(safeNext(null)).toBe("/");
    expect(safeNext("//evil.com")).toBe("/");
    expect(safeNext("https://evil.com")).toBe("/");
    expect(safeNext("/login?next=/x")).toBe("/");
  });
});
