import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MatchEvent, MatchLineups } from "@kagz/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, fixtures, matchDetail, matchReplay, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { liveRatingRows } from "./LiveRatingsPanel";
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

const fixture = fixtures.find((f) => f.status === "played")!;
const match = matchDetail(fixture);
const replay = matchReplay(fixture);
const lineups = match.lineups!;
const end = match.events.at(-1)!.t;

function renderStage(t: number) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <MatchStage
          events={match.events}
          lineups={lineups}
          frames={replay.frames}
          interval={replay.frameInterval}
          condition={replay.condition}
          t={t}
          goalHold={false}
          homeName="Ev"
          awayName="Dep"
          controls={null}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Puanlar" }));
}

describe("canlı puan paneli", () => {
  it("ilk 10 dakikada kimsenin puanı yok; ilk 11'in hepsi listelenir", () => {
    renderStage(5 * 60);
    for (const [side, name] of [
      ["home", "Ev"],
      ["away", "Dep"],
    ] as const) {
      const list = screen.getByRole("region", { name: `${name} puanlar` });
      for (const p of lineups[side]) {
        expect(within(list).getByLabelText(`${p.name} henüz puan yok`)).toBeInTheDocument();
      }
    }
  });

  it("maç sonunda puanlar maç raporundakiyle aynı", () => {
    renderStage(end);
    for (const side of ["home", "away"] as const) {
      const list = screen.getByRole("region", {
        name: `${side === "home" ? "Ev" : "Dep"} puanlar`,
      });
      for (const r of match.ratings![side]) {
        const name = [...lineups[side], ...(lineups.bench?.[side] ?? [])].find(
          (p) => p.playerId === r.playerId,
        )!.name;
        expect(
          within(list).getByLabelText(`${name} puanı ${r.rating.toFixed(1)}`),
        ).toBeInTheDocument();
      }
    }
  });

  it("dokunulan oyuncunun kartında o ana kadarki maç puanı", () => {
    renderStage(end - 1);
    // Maç motordan gelir: değiştirilen ya da atılan oyuncu sahada çizilmez, kalanlardan biri seçilir.
    const stayed = new Set(
      liveRatingRows("home", lineups, match.events, match.ratings!)
        .filter((r) => r.inMinute === undefined && r.outMinute === undefined)
        .map((r) => r.playerId),
    );
    const target = lineups.home.filter((p) => stayed.has(p.playerId)).at(-1)!;
    fireEvent.click(screen.getByRole("button", { name: `${target.shirtNumber} ${target.name}` }));
    const card = screen.getByRole("dialog", { name: `${target.name} özellikleri` });
    const rating = match.ratings!.home.find((r) => r.playerId === target.playerId)!.rating;
    expect(within(card).getByLabelText(`Maç puanı ${rating.toFixed(1)}`)).toBeInTheDocument();
  });
});

describe("canlı puan satırları", () => {
  const entry = (i: number, position: string) => ({
    playerId: `p${i}`,
    shirtNumber: i,
    name: `Oyuncu ${i}`,
    position,
  });
  const small: MatchLineups = {
    home: [
      { slot: 0, ...entry(1, "GK") },
      { slot: 1, ...entry(2, "CB") },
      { slot: 2, ...entry(3, "ST") },
    ],
    away: [{ slot: 0, ...entry(11, "GK") }],
    bench: { home: [entry(12, "CF")], away: [] },
  };
  const ev = (seq: number, minute: number, rest: Partial<MatchEvent>): MatchEvent =>
    ({
      seq,
      t: minute * 60,
      minute,
      side: "home",
      playerId: null,
      targetPlayerId: null,
      ...rest,
    }) as MatchEvent;

  it("oyuna giren yedek ilk 11'den sonra, çıkan ve atılan işaretli; puanı olmayan boş", () => {
    const events = [
      ev(1, 30, { type: "redCard", playerId: "p2" }),
      ev(2, 60, { type: "substitution", playerId: "p12", targetPlayerId: "p3" }),
    ];
    const rows = liveRatingRows("home", small, events, {
      home: [
        { playerId: "p1", rating: 6.4 },
        { playerId: "p3", rating: 7.1 },
      ],
      away: [],
    });
    expect(rows.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p12"]);
    expect(rows[1]).toMatchObject({ outMinute: 30, sentOff: true, rating: undefined });
    expect(rows[2]).toMatchObject({ outMinute: 60, sentOff: false, rating: 7.1 });
    // Yedek çıkan oyuncunun mevkisinde oynar.
    expect(rows[3]).toMatchObject({ inMinute: 60, position: "ST", name: "Oyuncu 12" });
  });
});
