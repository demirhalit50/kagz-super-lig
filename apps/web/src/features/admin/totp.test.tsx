import { ApiRequestError } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, mockTotpReset, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";
import { groupSecret, handleTotpRequired } from "./TotpGate";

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

const renderAdmin = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <AdminPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("admin iki faktörlü doğrulama (mock)", () => {
  it("girişte doğrulanmamış; yanlış kod reddedilir, doğru kod oturumu açar, çıkışta düşer", async () => {
    expect((await api.me()).user?.totp).toEqual({ enabled: true, verified: false });
    await expect(api.adminTotpVerify({ body: { code: "000000" } })).rejects.toMatchObject({
      code: "invalid_totp",
    });
    const { user } = await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    expect(user.totp).toEqual({ enabled: true, verified: true });
    await api.logout();
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    expect((await api.me()).user?.totp?.verified).toBe(false);
  });

  it("üst üste 5 yanlış koddan sonra 429", async () => {
    for (let i = 0; i < 5; i++) {
      await expect(api.adminTotpVerify({ body: { code: "000000" } })).rejects.toBeTruthy();
    }
    await expect(api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } })).rejects.toMatchObject({
      code: "too_many_attempts",
    });
  });

  it("kurulum: başlatmadan tamamlanamaz; tamamlanınca işlem kaydına düşer", async () => {
    mockTotpReset(mockUser.id);
    await expect(api.adminTotpEnable({ body: { code: MOCK_TOTP_CODE } })).rejects.toMatchObject({
      code: "totp_setup_missing",
    });
    const info = await api.adminTotpSetup();
    expect(info.otpauthUrl).toContain(`secret=${info.secret}`);
    await api.adminTotpEnable({ body: { code: MOCK_TOTP_CODE } });
    const [last] = (await api.getAuditLog({ query: { limit: 1 } })).entries;
    expect(last?.action).toBe("totp.enable");
  });

  it("'kod gerekli' hatası kullanıcıyı tazeletir", () => {
    const qc = new QueryClient();
    qc.setQueryData(["me"], { user: mockUser });
    handleTotpRequired(qc, new ApiRequestError(403, "forbidden", "x"));
    expect(qc.getQueryState(["me"])?.isInvalidated).toBe(false);
    handleTotpRequired(qc, new ApiRequestError(403, "totp_required", "x"));
    expect(qc.getQueryState(["me"])?.isInvalidated).toBe(true);
  });

  it("anahtar dörtlü gruplara bölünür", () => {
    expect(groupSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP");
  });
});

describe("admin paneli kod ekranı", () => {
  it("kod girilmeden panel açılmaz; yanlış kodda uyarı, doğru kodda panel", async () => {
    renderAdmin();
    const input = await screen.findByLabelText("6 haneli kod");
    expect(screen.queryByRole("tablist", { name: "Admin" })).toBeNull();
    fireEvent.change(input, { target: { value: "00a0000" } });
    expect((input as HTMLInputElement).value).toBe("000000");
    fireEvent.click(screen.getByRole("button", { name: "Doğrula" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Kod yanlış");
    fireEvent.change(input, { target: { value: MOCK_TOTP_CODE } });
    fireEvent.click(screen.getByRole("button", { name: "Doğrula" }));
    expect(await screen.findByRole("tablist", { name: "Admin" })).toBeInTheDocument();
  });

  it("ilk kurulum: anahtar ve uygulama bağlantısı gösterilir, ilk kodla panel açılır", async () => {
    mockTotpReset(mockUser.id);
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: /Kurulumu başlat/ }));
    const secret = await screen.findByLabelText("Kurulum anahtarı");
    expect(secret.textContent).toMatch(/^[A-Z2-7]{4}( [A-Z2-7]{1,4})+$/);
    expect(screen.getByRole("link", { name: /Uygulamada aç/ }).getAttribute("href")).toMatch(
      /^otpauth:\/\/totp\//,
    );
    fireEvent.change(screen.getByLabelText(/6 haneli kod/), {
      target: { value: MOCK_TOTP_CODE },
    });
    fireEvent.click(screen.getByRole("button", { name: "Kurulumu tamamla" }));
    expect(await screen.findByRole("tablist", { name: "Admin" })).toBeInTheDocument();
  });
});
