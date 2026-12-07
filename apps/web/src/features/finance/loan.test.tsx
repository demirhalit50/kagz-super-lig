import type { Loan } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MOCK_LOAN_TERMS, setMockLoan } from "@/mocks/loans";
import { LoanCard, planText, repayOptions } from "./LoanCard";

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

const clubId = mockUser.clubId!;
const other = clubs.find((c) => c.id !== clubId)!;

const loan = (over: Partial<Loan> = {}): Loan => ({
  id: "00000000-0000-4000-8000-000000000099",
  plan: "installments",
  principal: 2_000_000,
  totalDue: 2_200_000,
  remaining: 1_540_000,
  overdue: 220_000,
  installment: 220_000,
  matchesPlayed: 3,
  dueAfterMatches: 10,
  penalties: 0,
  transferBan: true,
  takenAt: new Date().toISOString(),
  ...over,
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <LoanCard clubId={clubId} />
    </QueryClientProvider>,
  );
}

describe("kredi (mock)", () => {
  it("çekince para bütçeye girer; tek kredi; ödemeler kalan borçtan ve bütçeden fazla olamaz", async () => {
    const before = (await api.getClubFinance({ params: { clubId } })).summary.budget;
    const state = await api.getClubLoan({ params: { clubId } });
    expect(state).toMatchObject({ loan: null, terms: MOCK_LOAN_TERMS });
    await expect(
      api.takeLoan({ params: { clubId }, body: { amount: 700_000, plan: "lumpSum" } }),
    ).rejects.toMatchObject({ status: 409, code: "invalid_amount" });

    const taken = await api.takeLoan({
      params: { clubId },
      body: { amount: 2_000_000, plan: "installments" },
    });
    expect(taken.loan).toMatchObject({ totalDue: 2_200_000, installment: 220_000 });
    const fin = await api.getClubFinance({ params: { clubId } });
    expect(fin.summary.budget).toBe(before + 2_000_000);
    expect(fin.transactions.find((t) => t.kind === "loan")?.amount).toBe(2_000_000);
    await expect(
      api.takeLoan({ params: { clubId }, body: { amount: 500_000, plan: "lumpSum" } }),
    ).rejects.toMatchObject({ status: 409, code: "loan_active" });

    await expect(
      api.repayLoan({ params: { clubId }, body: { amount: 2_200_001 } }),
    ).rejects.toMatchObject({ code: "invalid_amount" });
    const paid = await api.repayLoan({ params: { clubId }, body: { amount: 2_200_000 } });
    expect(paid.loan).toBeNull();
    expect((await api.getClubFinance({ params: { clubId } })).summary.budget).toBe(
      before - 200_000,
    );
    await expect(api.repayLoan({ params: { clubId }, body: { amount: 1 } })).rejects.toMatchObject({
      code: "no_loan",
    });
  });

  it("başkasının kredisi görülmez", async () => {
    await expect(api.getClubLoan({ params: { clubId: other.id } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("transfer yasağında teklif ve takas reddedilir", async () => {
    setMockLoan(clubId, loan());
    const { lots } = await api.getAuction();
    const lot = lots.find((l) => l.status === "open" && l.sellerClubId !== clubId);
    if (lot) {
      await expect(
        api.placeBid({ params: { lotId: lot.id }, body: { amount: lot.minNextBid } }),
      ).rejects.toMatchObject({ status: 409, code: "transfer_ban" });
    }
    await expect(
      api.proposeTrade({
        params: { clubId },
        body: {
          receiverClubId: other.id,
          offeredPlayerIds: ["00000000-0000-4000-8000-000000000001"],
          requestedPlayerIds: [],
        },
      }),
    ).rejects.toMatchObject({ status: 409, code: "transfer_ban", details: { clubId } });
  });

  it("ekranda tutar ve plan seçilip kredi çekilir, sonra tamamı ödenir", async () => {
    renderCard();
    const take = await screen.findByRole("button", { name: "Önce bir plan seç" });
    expect(take).toBeDisabled();
    expect(screen.getByRole("button", { name: "Tutarı azalt" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Tutarı artır" }));
    expect(screen.getByText("Geri ödeyeceğin: €1,1 mn")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Vade sonunda tek seferde/ }));
    fireEvent.click(screen.getByRole("button", { name: "€1 mn kredi çek" }));

    expect(await screen.findByText("Kalan borç")).toBeInTheDocument();
    expect(screen.getByText("0/10")).toBeInTheDocument();
    expect(screen.queryByText("Transfer yasağı")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tamamını öde/ }));
    expect(await screen.findByRole("button", { name: "Önce bir plan seç" })).toBeInTheDocument();
  });

  it("gecikme ve ceza varken uyarılar ve yasak görünür", async () => {
    setMockLoan(clubId, loan({ penalties: 1, dueAfterMatches: 15, matchesPlayed: 11 }));
    renderCard();
    expect(await screen.findByText("Transfer yasağı")).toBeInTheDocument();
    expect(screen.getByText(/Gecikmiş taksit: €220 bin/)).toBeInTheDocument();
    expect(
      screen.getByText(/1 kez puan cezası aldın.*4 maç sonra yeniden 3 puan/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Transfer yasağın var/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Gecikmeyi öde/ }));
    await waitFor(() => expect(screen.queryByText(/Gecikmiş taksit/)).not.toBeInTheDocument());
    // Ceza alındığı için borç bitene kadar yasak sürer.
    expect(screen.getByText("Transfer yasağı")).toBeInTheDocument();
  });
});

describe("kredi yardımcıları", () => {
  it("plan açıklaması", () => {
    expect(planText("installments", 5_000_000, MOCK_LOAN_TERMS)).toBe(
      "Her maçtan sonra €550 bin kesilir (10 taksit).",
    );
    expect(planText("lumpSum", 5_000_000, MOCK_LOAN_TERMS)).toBe(
      "10. maçtan sonra €5,5 mn tek seferde çekilir.",
    );
  });

  it("erken ödeme seçenekleri tekrarsız", () => {
    expect(repayOptions(loan(), 10_000_000).map((o) => [o.label, o.amount])).toEqual([
      ["Gecikmeyi öde", 220_000],
      ["Tamamını öde", 1_540_000],
    ]);
    expect(
      repayOptions(loan({ plan: "lumpSum", overdue: 0, installment: 0 }), 500_000).map(
        (o) => o.label,
      ),
    ).toEqual(["Bütçen kadar öde", "Tamamını öde"]);
  });
});
