import { NextOpponentSchema, SquadConditionSchema, type PlayerCondition } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { TacticPage } from "@/pages/TacticPage";
import { PlayerStatusDetail, moraleReasonsText, signed } from "./PlayerStatus";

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
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const ownId = mockUser.clubId!;

describe("oyuncu durumu uçları (mock)", () => {
  it("form ve kondisyon yalnızca sahibine; her oyuncu için bir kayıt", async () => {
    const c = await api.getSquadCondition({ params: { clubId: ownId } });
    expect(SquadConditionSchema.safeParse(c).success).toBe(true);
    expect(c.players.map((p) => p.playerId).sort()).toEqual(
      playersByClub
        .get(ownId)!
        .map((p) => p.id)
        .sort(),
    );
    expect(c.fixtureId).not.toBeNull();
    // Aynı maç için form değişmez.
    expect(await api.getSquadCondition({ params: { clubId: ownId } })).toEqual(c);
    await expect(api.getSquadCondition({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("sıradaki rakip: kendi kulübü değil, 11 kişilik dizilim; roller yok", async () => {
    const next = await api.getNextOpponent({ params: { clubId: ownId } });
    expect(NextOpponentSchema.safeParse(next).success).toBe(true);
    expect(next!.opponentClubId).not.toBe(ownId);
    expect([next!.fixture.homeClubId, next!.fixture.awayClubId]).toContain(ownId);
    expect(next!.lineup!.starters).toHaveLength(11);
    expect(JSON.stringify(next)).not.toMatch(/"role"|instructions/);
    await expect(api.getNextOpponent({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("taktik ekranında durum ve rakip", () => {
  it("rakip kartı açılır; listelerde form ve kondisyon görünür", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <TacticPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // Başlıktaki rakip düğmesi Rakip sekmesini açar; kart orada, ilk 11 açık gelir.
    fireEvent.click(await screen.findByRole("button", { name: /^Sıradaki rakip: / }));
    expect(screen.getByRole("tab", { name: "Rakip" })).toHaveAttribute("aria-selected", "true");
    const card = await screen.findByRole("region", { name: "Sıradaki rakip" });
    expect(card.querySelector("details")).toHaveAttribute("open");
    expect(within(card).getByRole("list", { name: "Rakibin ilk 11'i" }).children).toHaveLength(11);

    fireEvent.click(screen.getByRole("tab", { name: "Dizilim" }));
    const reserves = await screen.findByRole("region", { name: "Kadro dışı" });
    expect((await within(reserves).findAllByLabelText(/^Form: /)).length).toBeGreaterThan(0);
    expect(within(reserves).getAllByLabelText(/^Moral: /).length).toBeGreaterThan(0);
    expect(within(reserves).getAllByLabelText(/^Kondisyon %/).length).toBeGreaterThan(0);
  });
});

describe("oyuncu morali (GAME_DESIGN › Oyuncu morali)", () => {
  it("mock: her oyuncunun seviyesi, etkisi ve son maç nedenleri var", async () => {
    const c = await api.getSquadCondition({ params: { clubId: ownId } });
    const levels = new Set(c.players.map((p) => p.morale.level));
    expect(levels.size).toBeGreaterThan(1);
    for (const p of c.players) expect(p.morale.effect).toBe(p.morale.level * 0.25);
    expect(c.players.some((p) => p.morale.reasons.length > 0)).toBe(true);
  });

  it("nedenler Türkçe ve işaretli yazılır", () => {
    expect(signed(0.5)).toBe("+0,5");
    expect(signed(-1.4)).toBe("−1,4");
    expect(
      moraleReasonsText([
        { kind: "derbyWin", delta: 3 },
        { kind: "started", delta: 0.5 },
        { kind: "settle", delta: -1.4 },
      ]),
    ).toBe("Derbi galibiyeti +3 · İlk 11'de oynadı +0,5 · Normale dönüş −1,4");
  });

  it("oyuncu kartında moral, etkisi ve son maçın nedenleri", () => {
    const status: PlayerCondition = {
      playerId: "p1",
      form: 0,
      condition: 90,
      morale: {
        level: -1,
        effect: -0.25,
        reasons: [
          { kind: "loss", delta: -2 },
          { kind: "wantsPlayingTime", delta: -1.5 },
        ],
      },
    };
    render(<PlayerStatusDetail status={status} />);
    expect(screen.getByLabelText("Moral: Düşük")).toBeTruthy();
    expect(screen.getByText("(−0,25 tüm özellikler)")).toBeTruthy();
    expect(screen.getByText("Son maç: Mağlubiyet −2 · Süre istiyor −1,5")).toBeTruthy();
    cleanup();
    render(
      <PlayerStatusDetail status={{ ...status, morale: { level: 0, effect: 0, reasons: [] } }} />,
    );
    expect(screen.getByText("(etkisiz)")).toBeTruthy();
    expect(screen.getByText("Henüz resmî maç oynamadı.")).toBeTruthy();
  });
});
