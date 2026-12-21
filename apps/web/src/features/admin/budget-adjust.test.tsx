import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { soldMessage } from "@/features/finance/ContractPanel";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";
import { FinancePage } from "@/pages/FinancePage";
import { parseAmount } from "./AdjustBudgetSheet";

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

const ownId = mockUser.clubId!;
const REASON = "Lige satış parası bütçeye geçmedi";
const lastAudit = async () => (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
const budgetOf = async (clubId: string) =>
  (await api.listFinances()).find((f) => f.clubId === clubId)!.budget;

function renderWith(path: string, page: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("bütçe düzeltme yardımcıları", () => {
  it("tutarı noktalı, boşluklu ya da eksi yazılmış hâliyle okur", () => {
    expect(parseAmount("750000")).toBe(750_000);
    expect(parseAmount("1.250.000")).toBe(1_250_000);
    expect(parseAmount("1 250 000")).toBe(1_250_000);
    expect(parseAmount("-500000")).toBe(-500_000);
    expect(parseAmount("1,5")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("lige satış mesajı eksideki bütçeyi söyler", () => {
    expect(soldMessage(500_000, 2_000_000)).toBe(
      `Oyuncu lige satıldı; bütçene ${formatMoney(500_000)} girdi. Bütçen şimdi ${formatMoney(2_000_000)}.`,
    );
    expect(soldMessage(500_000, -1_500_000)).toContain(
      `Bütçen eksideydi, para önce eksiyi kapattı: şimdi ${formatMoney(-1_500_000)}.`,
    );
  });
});

describe("admin bütçe düzeltmesi (mock)", () => {
  it("para ekler ve düşer; bütçe hareketi ve işlem kaydı; sıfır ve kısa gerekçe 400", async () => {
    const start = await budgetOf(ownId);
    const summary = await api.adminAdjustClubBudget({
      params: { clubId: ownId },
      body: { amount: 750_000, reason: REASON },
    });
    expect(summary).toMatchObject({ clubId: ownId, budget: start + 750_000 });
    const d = await api.getClubFinance({ params: { clubId: ownId } });
    expect(d.transactions.find((t) => t.kind === "adminAdjustment")).toMatchObject({
      amount: 750_000,
      description: `Admin düzeltmesi: ${REASON}`,
    });
    expect(await lastAudit()).toMatchObject({
      action: "club.budget",
      target: ownId,
      before: { budget: start },
      after: { budget: start + 750_000, amount: 750_000, reason: REASON },
    });

    await api.adminAdjustClubBudget({
      params: { clubId: ownId },
      body: { amount: -250_000, reason: REASON },
    });
    expect(await budgetOf(ownId)).toBe(start + 500_000);

    for (const body of [
      { amount: 0, reason: REASON },
      { amount: 100, reason: "kısa" },
    ]) {
      await expect(
        api.adminAdjustClubBudget({ params: { clubId: ownId }, body }),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      api.adminAdjustClubBudget({
        params: { clubId: "kulup-yok" },
        body: { amount: 100, reason: REASON },
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("ekranda: düş seçilip tutar ve gerekçe yazılınca bütçeden düşer", async () => {
    renderWith("/admin?tab=players", <AdminPage />);
    const open = await screen.findByRole("button", { name: "Bütçe düzelt" });
    await waitFor(() => expect(open).toBeEnabled());
    fireEvent.click(open);
    const dialog = await screen.findByRole("dialog", { name: "Bütçe düzelt" });
    const submit = within(dialog).getByRole("button", { name: "Para ekle" });
    expect(submit).toBeDisabled();

    fireEvent.click(within(dialog).getByRole("radio", { name: "Düş" }));
    fireEvent.change(within(dialog).getByLabelText(/Tutar/), { target: { value: "1.000.000" } });
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), { target: { value: REASON } });
    const remove = within(dialog).getByRole("button", { name: "Para düş" });
    expect(remove).toBeEnabled();
    fireEvent.click(remove);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await lastAudit()).toMatchObject({
      action: "club.budget",
      after: { amount: -1_000_000, reason: REASON },
    });
  });
});

describe("eksi bütçe", () => {
  it("finans ekranı eksi bütçeyi gizlemez ve açıklar; kullanılabilir sıfırda kalır", async () => {
    const start = await budgetOf(ownId);
    await api.adminAdjustClubBudget({
      params: { clubId: ownId },
      body: { amount: -(start + 1_200_000), reason: REASON },
    });
    const d = await api.getClubFinance({ params: { clubId: ownId } });
    expect(d.summary.budget).toBe(-1_200_000);
    expect(d.available).toBe(0);

    renderWith("/finance", <FinancePage />);
    expect(await screen.findByRole("status")).toHaveTextContent("Bütçen eksi");
    expect(screen.getAllByText(formatMoney(-1_200_000)).length).toBeGreaterThan(0);
  });
});
