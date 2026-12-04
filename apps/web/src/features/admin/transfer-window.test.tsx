import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { setLotEndsAt } from "@/mocks/auction";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";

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

const reason = "test gerekçesi";
const lastAudit = async () => (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;

function renderAdmin() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/admin"]}>
        <AdminPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("transfer dönemini aç / kapat (mock)", () => {
  it("açıkken açma 409; erken kapatınca yeni dalga yok, ikinci kapatma 409; sonra yeniden açılır", async () => {
    await expect(api.adminOpenTransferWindow({ body: { reason } })).rejects.toMatchObject({
      status: 409,
      code: "auction_open",
    });

    const closed = await api.adminCloseTransferWindow({ body: { reason } });
    expect(closed.closedEarlyAt).toBeDefined();
    expect(closed.waves).toMatchObject({ current: { number: 1 }, nextOpensAt: null });
    expect(await lastAudit()).toMatchObject({ action: "auction.close", after: { reason } });
    await expect(api.adminCloseTransferWindow({ body: { reason } })).rejects.toMatchObject({
      status: 409,
      code: "no_open_auction",
    });
    // Açık dalganın oyuncuları süresini doldurur.
    expect((await api.getAuction()).auction!.status).toBe("open");
  });

  it("kapanmış dönem yeniden açılınca ilk dalga o an çıkar", async () => {
    const { lots } = await api.getAuction();
    for (const l of lots) setLotEndsAt(l.id, Date.now() - 1);
    await api.adminCloseTransferWindow({ body: { reason } }).catch(() => undefined);
    const after = await api.getAuction();
    expect(after.auction!.status).toBe("closed");
    const opened = await api.adminOpenTransferWindow({ body: { reason } });
    expect(opened).toMatchObject({ status: "open", waves: { current: { number: 1 } } });
    expect(Date.now() - Date.parse(opened.startsAt)).toBeLessThan(60_000);
    expect(await lastAudit()).toMatchObject({ action: "auction.open" });
  });

  it("ekranda erken kapatma gerekçe ister", async () => {
    renderAdmin();
    fireEvent.click(await screen.findByRole("button", { name: /Dönemi erken kapat/ }));
    const dialog = await screen.findByRole("dialog", { name: "Transfer dönemini kapat" });
    const submit = within(dialog).getByRole("button", { name: "Dönemi kapat" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: reason } });
    fireEvent.click(submit);
    expect(await screen.findByText(/Dönem erken kapatıldı: yeni dalga/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Dönemi erken kapat/ })).toBeNull(),
    );
  });
});
