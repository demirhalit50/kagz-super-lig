import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { istanbulDate } from "@/mocks/live";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { formatMatchday, MatchdaySpeedCard, watchTime } from "./MatchdaySpeedAdmin";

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

const lastAudit = async () => (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;

it("gün adı İstanbul'a göre, süre hıza göre", () => {
  expect(formatMatchday("2026-12-05")).toBe("5 Aralık Cumartesi");
  expect(watchTime(1)).toBe("33 dk");
  expect(watchTime(15)).toBe("2 dk");
  expect(watchTime(60)).toBe("30 sn");
});

describe("maç günü hızı (admin ekranı)", () => {
  it("canlı maçın gününü 15x yapar, işlem kaydına yazar; aynı hız kayıt yazmaz", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MatchdaySpeedCard />
      </QueryClientProvider>,
    );
    const liveDay = istanbulDate(fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!.scheduledAt);
    fireEvent.click(await screen.findByRole("button", { name: /Tüm günler/ }));
    const group = await screen.findByRole("radiogroup", {
      name: `${formatMatchday(liveDay)} hızı`,
    });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((b) => b.textContent),
    ).toEqual(["1x", "2x", "3x", "5x", "15x", "30x", "60x"]);
    expect(within(group).getByRole("radio", { name: "1x" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getAllByText(/canlı/).length).toBeGreaterThan(0);
    fireEvent.click(within(group).getByRole("radio", { name: "15x" }));
    await waitFor(() =>
      expect(within(group).getByRole("radio", { name: "15x" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
    expect(await lastAudit()).toMatchObject({
      action: "matchday.speed",
      before: { speed: 1 },
      after: { speed: 15, liveFixtures: 1 },
    });
  });

  it("Salı Turnuvası 2x başlar, panelden değişir ve işlem kaydına yazılır", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MatchdaySpeedCard />
      </QueryClientProvider>,
    );
    const group = await screen.findByRole("radiogroup", { name: "Salı Turnuvası hızı" });
    const option = (name: string) => within(group).getByRole("radio", { name });
    expect(option("2x")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(option("5x"));
    await waitFor(() => expect(option("5x")).toHaveAttribute("aria-checked", "true"));
    expect(await lastAudit()).toMatchObject({
      action: "tournament.speed",
      before: { speed: 2 },
      after: { speed: 5 },
    });
    expect((await api.getTournament()).rules.speed).toBe(5);
  });
});
