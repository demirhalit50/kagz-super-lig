import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MatchVerificationPanel, verifyMatch } from "./MatchVerification";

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

const played = () => fixtures.find((f) => f.status === "played")!;
const fetchV = (id: string) => api.getMatchVerification({ params: { fixtureId: id } });

describe("maç doğrulama", () => {
  it("oynanmış mock maçı dört denetimden geçer (form yoksa denetlenmez)", async () => {
    const f = played();
    const r = await verifyMatch(await fetchV(f.id), f.seedHash);
    expect(r).toMatchObject({ seed: true, input: true, forms: null, replay: true });
  }, 30_000);

  it("değiştirilen seed özeti, girdi ve sonuç yakalanır", async () => {
    const f = played();
    const v = await fetchV(f.id);
    expect((await verifyMatch(v, "0".repeat(64))).seed).toBe(false);
    const tampered = structuredClone(v);
    tampered.input.home.players[0]!.attributes.technical.shooting = 20;
    expect((await verifyMatch(tampered, f.seedHash)).input).toBe(false);
    const wrongScore = { ...structuredClone(v), score: { home: 9, away: 9 } };
    expect((await verifyMatch(wrongScore, f.seedHash)).replay).toBe(false);
  }, 60_000);

  it("oynanmamış maçta 409", async () => {
    const f = fixtures.find((x) => x.status === "scheduled")!;
    await expect(fetchV(f.id)).rejects.toMatchObject({ code: "match_not_played" });
  });

  it("ekranda: düğmeyle doğrulanır, sonuç yazıyla gösterilir", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MatchVerificationPanel fixture={played()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Maçı doğrula/ }));
    expect(await screen.findByText("Maç doğrulandı.", {}, { timeout: 20_000 })).toBeTruthy();
    expect(screen.getByText(/aynı sonuç çıktı/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /paketini indir/ })).toBeTruthy();
  }, 30_000);
});
