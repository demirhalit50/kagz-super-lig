import { MatchCommentarySchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { MatchStage } from "./MatchStage";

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

const playedId = fixtures.find((f) => f.status === "played")!.id;

describe("yapay zeka anlatımı uçları (mock)", () => {
  it("oynanmış maçta hazır; satırlar maçın olaylarına bağlı", async () => {
    const c = await api.getMatchCommentary({ params: { fixtureId: playedId } });
    expect(MatchCommentarySchema.safeParse(c).success).toBe(true);
    expect(c.status).toBe("ready");
    const match = await api.getMatch({ params: { fixtureId: playedId } });
    const seqs = new Set(match.events.map((e) => e.seq));
    expect(c.lines.length).toBeGreaterThan(0);
    expect(c.lines.every((l) => seqs.has(l.seq))).toBe(true);
  });

  it("canlı ve oynanmamış maçta bekliyor, satır yok (sonuç sızmaz)", async () => {
    const live = await api.getMatchCommentary({ params: { fixtureId: LIVE_FIXTURE_ID } });
    expect(live).toMatchObject({ status: "pending", lines: [] });
    const later = fixtures.find((f) => f.status === "scheduled")!;
    expect(await api.getMatchCommentary({ params: { fixtureId: later.id } })).toMatchObject({
      status: "pending",
      lines: [],
    });
  });
});

describe("maç ekranında spiker anlatımı", () => {
  it("spiker satırı gösterilir; kısa anlatıma geçilebilir", async () => {
    const match = await api.getMatch({ params: { fixtureId: playedId } });
    const goal = match.events.find((e) => e.type === "fullTime")!;
    const lines = new Map([[goal.seq, "Ve maç bitti! Test spikeri konuştu."]]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MatchStage
          events={match.events}
          lineups={match.lineups}
          frames={[]}
          interval={0.5}
          t={goal.t + 1}
          goalHold={false}
          homeName="Ev"
          awayName="Dep"
          controls={null}
          aiCommentary={{ author: "Spiker Rıza", lines }}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("tab", { name: "Yayın" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Anlatım" }));
    expect(screen.getByText("Ve maç bitti! Test spikeri konuştu.")).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "Anlatım türü" });
    fireEvent.click(within(group).getByRole("radio", { name: "Kısa anlatım" }));
    expect(screen.queryByText("Ve maç bitti! Test spikeri konuştu.")).toBeNull();
    expect(screen.getByText("Maç sona erdi.")).toBeTruthy();
  });
});
