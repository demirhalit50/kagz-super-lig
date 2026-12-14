import { LiveRoundSchema, type LiveRound } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { LiveRoundPanel } from "./LiveRoundPanel";
import { MatchStage } from "./MatchStage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const ROUND_PATH = `/api/matches/${LIVE_FIXTURE_ID}/live/round`;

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

function renderPanel(goals = 0) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (g: number) => (
    <QueryClientProvider client={qc}>
      <LiveRoundPanel fixtureId={LIVE_FIXTURE_ID} goals={g} />
    </QueryClientProvider>
  );
  const r = render(view(goals));
  return { ...r, setGoals: (g: number) => r.rerender(view(g)) };
}

const nameOf = (id: string) => clubs.find((c) => c.id === id)!.name;

describe("canlı maçta diğer maçlar ve canlı puan durumu", () => {
  it("mock: haftanın maçları (izlenen başta) ve 12 kulüplük canlı tablo", async () => {
    const round = LiveRoundSchema.parse(
      await api.getLiveRound({ params: { fixtureId: LIVE_FIXTURE_ID } }),
    );
    const sameRound = fixtures.filter((f) => f.round === live.round);
    expect(round.matches).toHaveLength(sameRound.length);
    expect(round.matches[0]!.fixtureId).toBe(LIVE_FIXTURE_ID);
    expect(round.standings?.rows).toHaveLength(12);

    renderPanel();
    const list = await screen.findByRole("region", { name: "Maçlar" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(sameRound.length);
    expect(items[0]).toHaveAttribute("aria-current", "true");
    expect(items[0]).toHaveTextContent(nameOf(live.homeClubId));
    const table = screen.getByRole("table", { name: "Canlı puan durumu" });
    expect(within(table).getAllByRole("row")).toHaveLength(13);
  });

  it("dakika, maç sonu, başlamadı; sıra okları ve canlı işareti", async () => {
    const [a, b, c, d, e, f] = clubs.map((x) => x.id);
    const row = (clubId: string, position: number, previousPosition: number, live: boolean) => ({
      position,
      clubId,
      played: 3,
      won: 1,
      drawn: 1,
      lost: 1,
      goalsFor: 4,
      goalsAgainst: 4,
      goalDifference: 0,
      points: 10 - position,
      form: [],
      previousPosition,
      live,
    });
    const body: LiveRound = {
      fixtureId: LIVE_FIXTURE_ID,
      competition: "league",
      matches: [
        {
          fixtureId: LIVE_FIXTURE_ID,
          homeClubId: a!,
          awayClubId: b!,
          phase: "live",
          clock: { minute: 45, added: 2 },
          score: { home: 2, away: 1 },
        },
        {
          fixtureId: "fx-x",
          homeClubId: c!,
          awayClubId: d!,
          phase: "finished",
          score: { home: 0, away: 3 },
        },
        {
          fixtureId: "fx-y",
          homeClubId: e!,
          awayClubId: f!,
          phase: "waiting",
          score: { home: 0, away: 0 },
        },
      ],
      standings: {
        rows: [row(a!, 1, 3, true), row(c!, 2, 1, false), row(b!, 3, 2, true)],
      },
    };
    server.use(http.get(ROUND_PATH, () => HttpResponse.json(body)));
    renderPanel();
    const list = await screen.findByRole("region", { name: "Maçlar" });
    const [first, second, third] = within(list).getAllByRole("listitem");
    expect(first).toHaveTextContent("45+2'");
    expect(within(first!).getByText("45+2. dakika:")).toBeInTheDocument();
    expect(first).toHaveTextContent(`${nameOf(a!)}2${nameOf(b!)}1`);
    expect(second).toHaveTextContent("MS");
    expect(third).toHaveTextContent("Başlamadı");

    const table = screen.getByRole("table", { name: "Canlı puan durumu" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByText(", 2 sıra yükseldi")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("maçı sürüyor")).toBeInTheDocument();
    expect(within(rows[1]!).getByText(", 1 sıra düştü")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText("maçı sürüyor")).toBeNull();
    expect(within(rows[2]!).getByText(", 1 sıra düştü")).toBeInTheDocument();
    // Kendi kulübü vurgulu.
    const own = rows.find((r) => r.getAttribute("aria-current") === "true");
    expect(own).toHaveTextContent(nameOf(mockUser.clubId!));
  });

  it("kendi maçında gol olunca hemen yenilenir", async () => {
    let calls = 0;
    // Sayıp mock'un kendi işleyicisine devreder (yanıt dönmeyen işleyici sıradakine bırakır).
    server.use(
      http.get(ROUND_PATH, () => {
        calls++;
        return undefined;
      }),
    );
    const { setGoals } = renderPanel(0);
    await screen.findByRole("region", { name: "Maçlar" });
    expect(calls).toBe(1);
    setGoals(1);
    await waitFor(() => expect(calls).toBe(2), { timeout: 4_000 });
  });

  it("maç ekranında 'Skorlar' sekmesi açılır", async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MatchStage
          events={[]}
          lineups={null}
          frames={[]}
          interval={0.5}
          t={0}
          goalHold={false}
          homeName="Ev"
          awayName="Dep"
          controls={null}
          extraPanel={{
            label: "Skorlar",
            content: <LiveRoundPanel fixtureId={LIVE_FIXTURE_ID} goals={0} />,
          }}
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("region", { name: "Maçlar" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Skorlar" }));
    expect(await screen.findByRole("region", { name: "Maçlar" })).toBeInTheDocument();
  });
});
