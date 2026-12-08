import {
  LiveScoutSchema,
  TEAM_INSTRUCTION_REVEAL_ORDER,
  adviceReadMinute,
  type LiveScout,
} from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { analystOf } from "@/mocks/analyst";
import {
  fixtures,
  getResult,
  LIVE_FIXTURE_ID,
  matchTactic,
  MOCK_PASSWORD,
  mockUser,
  resetLiveOrders,
} from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { readOpponent, readingAdvice, revealedInstructions, type Advisor } from "./live-advisor";
import { LiveAdvice } from "./LiveAdvice";

/** Maç içi danışman (mock): analistin rakipte gördükleri ve okuma kartı. */

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const side = live.homeClubId === mockUser.clubId ? "home" : "away";
const opponentClubId = side === "home" ? live.awayClubId : live.homeClubId;

beforeAll(async () => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
  resetMockSession();
  resetLiveOrders();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  resetMockSession();
  resetLiveOrders();
  server.close();
  vi.unstubAllGlobals();
});

const getScout = async (): Promise<LiveScout> =>
  LiveScoutSchema.parse(await api.getLiveScout({ params: { fixtureId: LIVE_FIXTURE_ID } }));

describe("maç içi danışman (mock)", () => {
  it("analist rakibin talimatlarını Gözlem'i kadar görür", async () => {
    const s = await getScout();
    expect(s.rules.readMinuteBest).toBe(15);
    const analyst = analystOf(mockUser.clubId!)!;
    expect(s.scout?.analystId).toBe(analyst.id);
    const count = Math.min(6, Math.floor(analyst.attributes.observation / 4));
    expect(Object.keys(s.scout!.revealed.instructions)).toEqual(
      TEAM_INSTRUCTION_REVEAL_ORDER.slice(0, count),
    );
    const opponent = matchTactic(opponentClubId);
    for (const [k, v] of Object.entries(s.scout!.revealed.instructions)) {
      expect(v).toBe(opponent.instructions[k as keyof typeof opponent.instructions]);
    }
    // Kendi oyuncularımızın rolü yok.
    const own = new Set(matchTactic(mockUser.clubId!).lineup.map((x) => x.playerId));
    expect(s.scout!.revealed.roles.some((r) => own.has(r.playerId))).toBe(false);
  });

  it("okuma dakikasında kart çıkar; somutsa uygulanabilir", async () => {
    const [coach, analyst, scout, status] = await Promise.all([
      api.getClubCoach({ params: { clubId: mockUser.clubId! } }),
      api.getClubAnalyst({ params: { clubId: mockUser.clubId! } }),
      getScout(),
      api.getLiveTactic({ params: { fixtureId: LIVE_FIXTURE_ID } }),
    ]);
    const advisors: Advisor[] = [
      ...(coach.coach
        ? [
            {
              role: "Antrenör" as const,
              name: coach.coach.lastName,
              rating: coach.coach.attributes.tacticalKnowledge,
            },
          ]
        : []),
      ...(analyst.analyst
        ? [
            {
              role: "Analist" as const,
              name: analyst.analyst.lastName,
              rating: analyst.analyst.attributes.matchReading,
            },
          ]
        : []),
    ];
    const advisor = advisors.sort((a, b) => b.rating - a.rating)[0]!;
    const minute = adviceReadMinute(advisor.rating, scout.rules);
    const result = getResult(live);
    const expected = readingAdvice({
      read: readOpponent(result.events, side, minute * 60),
      minutes: minute,
      revealed: revealedInstructions(scout.scout?.revealed),
      current: status.instructions,
      advisor,
      rules: scout.rules,
      playerName: () => null,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveAdvice
          fixtureId={LIVE_FIXTURE_ID}
          side={side}
          events={result.events}
          matchSeconds={minute * 60 + 30}
          lineups={result.lineups}
          condition={[]}
        />
      </QueryClientProvider>,
    );
    if (!expected) {
      // Zayıf danışman belirgin bir şey görmediyse susar.
      expect(screen.queryByRole("status")).toBeNull();
      return;
    }
    const card = await screen.findByRole("status", { name: "Öneri: Rakibi okudum" });
    expect(card.textContent).toContain(`${advisor.role} ${advisor.name}`);
    if (Object.keys(scout.scout?.revealed.instructions ?? {}).length > 0) {
      expect(card.textContent).toContain("Analistin gördüğü");
    }
    if (Object.keys(expected.change).length > 0) {
      fireEvent.click(await screen.findByRole("button", { name: "Uygula" }));
      expect(await screen.findByText(/Gönderildi/)).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "Öneriyi kapat" }));
    expect(screen.queryByRole("status", { name: "Öneri: Rakibi okudum" })).toBeNull();
  });
});
