import { SPONSOR_BRANDS } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { setSponsorDeadline } from "@/mocks/sponsor";
import { MatchSponsors } from "./MatchSponsors";
import { SponsorCardInner, targetText } from "./SponsorCard";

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

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <SponsorCardInner clubId={clubId} />
    </QueryClientProvider>,
  );
}

describe("sponsor (mock)", () => {
  it("3 teklif, hedef ilk 11 gücü sırasından; seçimle peşin tutar bütçeye girer", async () => {
    const s = await api.getClubSponsor({ params: { clubId } });
    expect(s.offers.map((o) => o.kind)).toEqual(["fixed", "target", "mixed"]);
    expect(s.chosen).toBeNull();
    expect(s.deadline).not.toBeNull();
    const target = s.offers[1]!;
    expect(target.target?.topN).toBe(Math.max(1, s.strengthRank! - 1));
    expect(SPONSOR_BRANDS).toContain(target.brand);

    const before = (await api.getClubFinance({ params: { clubId } })).summary.budget;
    const chosen = await api.chooseSponsor({ params: { clubId }, body: { kind: "mixed" } });
    expect(chosen.chosen).toMatchObject({ kind: "mixed", upfront: 700_000, auto: false });
    const fin = await api.getClubFinance({ params: { clubId } });
    expect(fin.summary.budget).toBe(before + 700_000);
    expect(fin.transactions.find((t) => t.kind === "sponsor")?.amount).toBe(700_000);
    expect((await api.listSponsors()).find((x) => x.clubId === clubId)?.kind).toBe("mixed");

    await expect(
      api.chooseSponsor({ params: { clubId }, body: { kind: "fixed" } }),
    ).rejects.toMatchObject({ status: 409, code: "sponsor_already_chosen" });
  });

  it("başkasının sponsoru seçilemez; süre bitince kapalı", async () => {
    await expect(api.getClubSponsor({ params: { clubId: other.id } })).rejects.toMatchObject({
      status: 403,
    });
    setSponsorDeadline(Date.now() - 1);
    await expect(
      api.chooseSponsor({ params: { clubId }, body: { kind: "fixed" } }),
    ).rejects.toMatchObject({ status: 409, code: "sponsor_closed" });
  });

  it("ekranda teklif seçilip onaylanır, sonra seçilen sponsor görünür", async () => {
    renderCard();
    const offers = await screen.findAllByRole("button", { pressed: false });
    expect(screen.getByRole("button", { name: "Önce bir teklif seç" })).toBeDisabled();
    fireEvent.click(offers[1]!);
    const confirm = screen.getByRole("button", { name: /ile anlaş$/ });
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByText(/bütçene girdi/)).toBeInTheDocument());
    expect(screen.getByText(/Hedef: ligde ilk/)).toBeInTheDocument();
  });
});

it("hedef metni ve maç ekranındaki sponsor şeridi", () => {
  expect(targetText({ target: null, bonus: 0 })).toBe("Hedef yok, risk yok");
  expect(targetText({ target: { topN: 8 }, bonus: 1_400_000 })).toMatch(/^Hedef: ligde ilk 8/);
  render(
    <MatchSponsors
      home={{ shortName: "BOM", sponsor: { brand: "Ağazade Gazoz" } }}
      away={{ shortName: "KUZ", sponsor: undefined }}
    />,
  );
  expect(screen.getByLabelText("Sponsorlar")).toHaveTextContent("Ağazade Gazoz");
  expect(screen.getByText(/sponsorsuz/)).toBeInTheDocument();
});
