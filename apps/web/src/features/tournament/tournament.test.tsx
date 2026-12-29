import type { Tournament, TournamentTie } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { sha256Hex } from "@/mocks/sha256";
import {
  drawSeedOf,
  resetTournaments,
  setTournamentEntry,
  tournamentOverview,
} from "@/mocks/tournament";
import { MuseumPage } from "@/pages/MuseumPage";
import { TournamentPage } from "@/pages/TournamentPage";
import { Bracket, checkDraw } from "./Tournament";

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

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/tournament" element={<TournamentPage />} />
          <Route path="/clubs/:clubId/museum" element={<MuseumPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Salı Turnuvası (mock)", () => {
  it("katıl ve vazgeç; başkasının kulübü 403", async () => {
    const clubId = mockUser.clubId!;
    const joined = await api.joinTournament({ params: { clubId } });
    expect(joined.entrants.some((e) => e.clubId === clubId)).toBe(true);
    const again = await api.joinTournament({ params: { clubId } });
    expect(again.entrants.filter((e) => e.clubId === clubId)).toHaveLength(1);
    const left = await api.leaveTournament({ params: { clubId } });
    expect(left.entrants.some((e) => e.clubId === clubId)).toBe(false);
    await expect(api.joinTournament({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("Salı kayıt kapandıktan sonra açık turnuva bir sonraki haftanındır", () => {
    const now = Date.UTC(2026, 11, 8, 17, 30); // Salı, kayıt 17:00'de kapandı
    resetTournaments(now);
    expect(Date.parse(tournamentOverview().current!.entryClosesAt)).toBeGreaterThan(now);
    const clubId = mockUser.clubId!;
    expect(setTournamentEntry(clubId, clubId, true, now).ok).toBe(true);
    resetTournaments();
  });

  it("biten turnuvanın kurası doğrulanır; tohum değişirse tutmaz", async () => {
    const { last } = await api.getTournament();
    const ok = await checkDraw(last!);
    expect(ok).toMatchObject({ seedOk: true, orderOk: true });
    const bad = await checkDraw({ ...last!, seed: "baska" });
    expect(bad?.seedOk).toBe(false);
  });
});

describe("Turnuva ekranı", () => {
  it("katıl düğmesi kaydı açar; son turnuvanın tablosu ve geçmiş görünür", async () => {
    renderAt("/tournament");
    const join = await screen.findByRole("button", { name: "Katıl" });
    fireEvent.click(join);
    expect(await screen.findByRole("button", { name: "Vazgeç" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Kayıtlısın");
    const last = screen.getByRole("region", { name: "Son turnuva" });
    expect(within(last).getByRole("list", { name: "Final" })).toBeInTheDocument();
    expect(within(last).getByText("Şampiyon")).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Geçmiş turnuvalar" })).toBeInTheDocument();
  });

  it("müzede turnuva şampiyonluğu sayacı", async () => {
    const { last } = await api.getTournament();
    renderAt(`/clubs/${last!.championClubId}/museum`);
    expect(await screen.findByText(/Salı Turnuvası şampiyonluğu/)).toBeInTheDocument();
  });
});

describe("Tek sayıda katılım", () => {
  const byKey = (ids: string[], seed: string) =>
    [...ids].sort((a, b) => (sha256Hex(`${seed}:${a}`) < sha256Hex(`${seed}:${b}`) ? -1 : 1));
  const byId = new Map(clubs.map((c) => [c.id, c]));
  const nameOf = (id: string) => byId.get(id)!.shortName;
  /** Kurası gerçek tarifle çekilmiş turnuva: 5 kulüp; `bot` verilirse çeyrek finalde bot da var. */
  const five = (bot: string | null): Tournament & { odds: string[] } => {
    const startsAt = "2026-12-29T18:00:00.000Z";
    const seed = "tek-sayi";
    const entrants = clubs.slice(0, 5).map((c) => c.id);
    const drawSeed = drawSeedOf(startsAt, entrants, seed);
    const order = byKey(entrants, `${drawSeed}:bracket`);
    const tie = (
      round: TournamentTie["round"],
      slot: number,
      home: string,
      away: string,
    ): TournamentTie => ({
      id: `${round}-${slot}`,
      round,
      slot,
      fixtureId: `f-${round}-${slot}`,
      homeClubId: home,
      awayClubId: away,
      scheduledAt: startsAt,
      status: "played",
      score: { home: 1, away: 0 },
      penalties: null,
      winnerClubId: home,
    });
    const last = order[4]!;
    const quarters = [
      tie("quarterFinal", 0, order[0]!, order[1]!),
      tie("quarterFinal", 1, order[2]!, order[3]!),
      ...(bot ? [tie("quarterFinal", 2, last, bot)] : []),
    ];
    // Yarı final: tek kalan, çeyrek finalde tek kalmamış iki kulüpten biri (tek bot kullanıldı).
    const semiOdd = byKey([order[0]!, order[2]!], `${drawSeed}:odd:1`)[0]!;
    const [a, b] = [order[0]!, order[2]!, last].filter((id) => id !== semiOdd);
    return {
      id: "t-5",
      season: 1,
      status: "drawn",
      cancelReason: null,
      entryClosesAt: startsAt,
      startsAt,
      entrants: entrants.map((clubId) => ({ clubId, joinedAt: startsAt, selected: true })),
      size: 8,
      participantClubIds: order,
      ties: [...quarters, tie("semiFinal", 0, a!, b!)],
      championClubId: null,
      runnerUpClubId: null,
      seedHash: sha256Hex(seed),
      seed,
      odds: [last, semiOdd],
    };
  };
  const show = (t: Tournament) =>
    render(
      <MemoryRouter>
        <Bracket tournament={t} clubs={byId} />
      </MemoryRouter>,
    );
  const items = (round: string) =>
    within(screen.getByRole("list", { name: round })).getAllByRole("listitem");

  it("bot yoksa tek kalan bay geçer; oluşan turda boş yer görünmez", () => {
    const t = five(null);
    show(t);
    const quarter = items("Çeyrek final");
    expect(quarter).toHaveLength(3);
    expect(quarter[2]).toHaveTextContent(nameOf(t.odds[0]!));
    expect(quarter[2]).toHaveTextContent("Bay geçti");
    const semi = items("Yarı final");
    expect(semi).toHaveLength(2);
    expect(semi[1]).toHaveTextContent(nameOf(t.odds[1]!));
    expect(semi[1]).toHaveTextContent("Bay geçti");
    expect(items("Final").map((x) => x.textContent)).toEqual(["Bekleniyor"]);
    expect(screen.queryByText("Bot")).toBeNull();
  });

  it("bot varsa tek kalan botla oynar ve bot işaretlenir", () => {
    const bot = clubs[6]!.id;
    show(five(bot));
    const quarter = items("Çeyrek final");
    expect(quarter).toHaveLength(3);
    expect(quarter[2]).toHaveTextContent(nameOf(bot));
    expect(within(quarter[2]!).getByText("Bot")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Çeyrek final" })).queryByText(/Bay/),
    ).toBeNull();
  });

  it("tek kalan tarayıcıda tohumdan doğrulanır; başkası konursa tutmaz", async () => {
    for (const t of [five(null), five(clubs[6]!.id)]) {
      expect(await checkDraw(t)).toMatchObject({ seedOk: true, orderOk: true, oddOk: true });
      // Yarı finalde tek kalan başkasıyla değiştirilirse.
      const [semi] = t.ties.slice(-1);
      const swap = semi!.homeClubId === t.odds[0] ? "awayClubId" : "homeClubId";
      const forged = { ...t, ties: [...t.ties.slice(0, -1), { ...semi!, [swap]: t.odds[1]! }] };
      expect((await checkDraw(forged))!.oddOk).toBe(false);
    }
    // Çift sayıda kulüpte tek kalan yok.
    const { last } = await api.getTournament();
    expect((await checkDraw(last!))!.oddOk).toBeNull();
  });
});
