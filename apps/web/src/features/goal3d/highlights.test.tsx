import type { MatchEvent, PositionFrame } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchReport } from "@/features/match/MatchReport";
import { api } from "@/lib/api";
import { fixtures, getResult, matchDetail, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { Goal3DPage } from "@/pages/Goal3DPage";
import {
  ACTION_LEAD,
  alignActions,
  CLIP_AFTER_SECONDS,
  CLIP_BEFORE_SECONDS,
  chanceClip,
  clipActions,
} from "./clip";
import {
  BIG_CHANCE_MAX,
  BIG_CHANCE_MIN_XG,
  highlightMoments,
  highlights3dLink,
  momentLabel,
} from "./highlights";

const frame: PositionFrame = {
  t: 0,
  ball: [0, 0],
  home: Array(22).fill(0),
  away: Array(22).fill(0),
};
let seq = 0;
const ev = (t: number, type: MatchEvent["type"], extra: Partial<MatchEvent> = {}): MatchEvent => ({
  seq: seq++,
  t,
  minute: Math.floor(t / 60),
  type,
  side: "home",
  playerId: "p9",
  targetPlayerId: null,
  zone: null,
  xg: null,
  snapshot: frame,
  ...extra,
});

describe("3D maç özeti anları", () => {
  seq = 0;
  const events = [
    ev(0, "kickoff"),
    ev(300, "shot", { xg: 0.45 }),
    ev(301, "save", { side: "away", playerId: "gk" }),
    ev(600, "shot", { xg: 0.3 }),
    ev(601, "goal", { difficulty: 50 }),
    ev(640, "kickoff", { side: "away" }),
    ev(900, "shot", { side: "away", playerId: "a7", xg: 0.1 }),
    ev(901, "miss", { side: "away", playerId: "a7" }),
    ev(1200, "foul", { side: "away", playerId: "a4", targetPlayerId: "p9" }),
    ev(1205, "brawl", { side: "away", playerId: "a4", targetPlayerId: "p9" }),
    ev(1500, "shot", { side: "away", playerId: "a9", xg: BIG_CHANCE_MIN_XG }),
    ev(1501, "block", { playerId: "p4" }),
    ev(1800, "ownGoal", { side: "away", playerId: "a5" }),
    ev(1801, "goal", { playerId: "a5" }),
  ];

  it("goller, kavga ve büyük fırsatlar maç saatine göre; küçük fırsat ve gole dönen şut girmez", () => {
    const m = highlightMoments(events);
    expect(m.map((x) => [x.kind, x.t])).toEqual([
      ["chance", 300],
      ["goal", 601],
      ["brawl", 1205],
      ["chance", 1500],
      ["goal", 1801],
    ]);
    expect(m[0]).toMatchObject({ outcome: "save", xg: 0.45, playerId: "p9" });
    expect(m[1]).toMatchObject({ score: { home: 1, away: 0 } });
    expect(m[3]).toMatchObject({ side: "away", outcome: "block" });
    expect(m[4]).toMatchObject({ ownGoal: true, score: { home: 2, away: 0 } });
  });

  it("geniş özette düşük xG kurtarışları ve direkler kaybolmaz, tüm şutlar golü iki kez saymaz", () => {
    const fixture = [
      ev(2, "shot", { xg: 0.05 }),
      ev(3, "save"),
      ev(10, "shot", { xg: 0.03 }),
      ev(11, "miss", { woodwork: "bar" }),
      ev(20, "shot", { xg: 0.1, snapshot: { ...frame, ball: [590, 308] } }),
      ev(21, "goal"),
      ev(30, "brawl"),
      ...[0.01, 0.03, 0.04, 0.02].flatMap((xg, i) => [
        ev(40 + i * 5, "shot", { xg }),
        ev(41 + i * 5, "miss"),
      ]),
      ev(60, "shot", { xg: null, side: "away" }),
      ev(61, "block"),
    ];
    const wide = highlightMoments(fixture, "extended");
    expect(wide.map((m) => m.t)).toEqual([2, 10, 21, 30, 45, 50, 60]);
    expect(wide[2]!.distance).toBeCloseTo(46.11, 2);
    const all = highlightMoments(fixture, "all");
    expect(all.map((m) => m.t)).toEqual([2, 10, 21, 40, 45, 50, 55, 60]);
    expect(momentLabel(all.at(-1)!, () => "Ali")).toContain("savunma engelledi");
    expect(highlightMoments(fixture).map((m) => m.t)).toEqual([10, 21, 30]);
  });

  it("en çok 3 büyük fırsat: xG'si en yüksekler, sırası maç saatine göre", () => {
    const many = [0.25, 0.6, 0.22, 0.5, 0.4].flatMap((xg, i) => [
      ev(100 + i * 100, "shot", { xg }),
      ev(101 + i * 100, "miss"),
    ]);
    const m = highlightMoments(many);
    expect(m).toHaveLength(BIG_CHANCE_MAX);
    expect(m.map((x) => x.xg)).toEqual([0.6, 0.5, 0.4]);
  });

  it("direkten dönen şut xG'si küçük olsa da fırsattır ve öne alınır; yazısı direği söyler", () => {
    const many = [0.6, 0.5, 0.4, 0.05].flatMap((xg, i) => [
      ev(100 + i * 100, "shot", { xg }),
      ev(101 + i * 100, "miss", xg === 0.05 ? { woodwork: "bar" } : {}),
    ]);
    const m = highlightMoments(many);
    expect(m.map((x) => x.xg)).toEqual([0.6, 0.5, 0.05]);
    expect(m[2]).toMatchObject({ outcome: "miss", woodwork: "bar" });
    expect(momentLabel(m[2]!, () => "Ali Yılmaz")).toBe(
      "6' Büyük fırsat: Ali Yılmaz (xG 0,05), üst direkten döndü",
    );
    expect(momentLabel({ ...m[2]!, woodwork: "post" }, () => "Ali Yılmaz")).toContain(
      "direkten döndü",
    );
  });

  it("yazılar: gol skorla, fırsat xG ve sonuçla, kavga başlatanla", () => {
    const names = new Map([
      ["p9", "Ali Yılmaz"],
      ["a4", "Can Er"],
      ["a5", "Efe Su"],
    ]);
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? "?") : "?");
    const [chance, goal, brawl, , own] = highlightMoments(events);
    expect(momentLabel(goal!, nameOf)).toBe("10' Gol: Ali Yılmaz (1-0)");
    expect(momentLabel(chance!, nameOf)).toBe(
      "5' Büyük fırsat: Ali Yılmaz (xG 0,45), kaleci çıkardı",
    );
    expect(momentLabel(brawl!, nameOf)).toBe("20' Kavga: Can Er başlattı");
    expect(momentLabel(own!, nameOf)).toBe("30' Gol: Efe Su (k.k.) (2-0)");
  });

  it("direkten dönen şutta kaleci kayıtlı temas yönüne uzanır, topa kurtarış eklenmez", () => {
    const trace = [900, 900, 900, 960, 1050, 1062, 1062].map((x, i) => ({
      t: i / 2,
      home: [20, 340, 900, 324, ...Array(18).fill(200)],
      away: [1030, 340, ...Array(20).fill(500)],
      ball: [x, [324, 324, 324, 316, 303, 272, 272][i]!] as [number, number],
      ballHeight: i === 4 ? 8 : 0,
    }));
    const original = JSON.stringify(trace);
    const moves = alignActions(
      [
        {
          kind: "strike",
          t: 1 - ACTION_LEAD.strike,
          slot: 1,
          side: "home",
          variant: 7,
          target: { time: 2.35, miss: true, woodwork: true, height: 1.8 },
        },
      ],
      trace,
      0.5,
    );
    const dive = moves.find((a) => a.nearMiss);
    expect(dive).toMatchObject({
      kind: "dive",
      side: "away",
      slot: 0,
      reach: { side: -1 },
      missMove: "stretch",
    });
    expect(dive!.t + ACTION_LEAD.dive).toBeCloseTo(2);
    expect(dive!.shotSeq).toBeUndefined();
    expect(JSON.stringify(trace)).toBe(original);
  });

  it("fırsat tekrarı: şutun sonucundan 12 sn önce başlar, 2 sn sonra biter; kaleci uçar, sevinç yok", () => {
    const c = chanceClip(events, 300)!;
    expect(c.goal.type).toBe("shot");
    expect(c.start).toBe(301 - CLIP_BEFORE_SECONDS);
    expect(c.end).toBe(301 + CLIP_AFTER_SECONDS);
    expect(c.goalX).toBe(1050);
    const kinds = clipActions(events, null, c).map((a) => a.kind);
    expect(kinds).not.toContain("celebrate");
  });
});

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

describe("3D maç özeti sayfası", () => {
  const played = fixtures.find(
    (f) =>
      f.status === "played" && getResult(f).events.filter((e) => e.type === "goal").length >= 2,
  )!;

  it("maç raporunda 'Maç özetini izle' (3D) bağlantısı ve an sayısı", () => {
    const match = matchDetail(played);
    const count = highlightMoments(match.events, "extended").length;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <MatchReport match={match} homeName="Ev" awayName="Dep" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const link = screen.getByRole("link", { name: /Maç özetini izle/ });
    expect(link).toHaveAttribute("href", highlights3dLink(played.id));
    expect(link).toHaveTextContent(`(${count} an)`);
  });

  it("anlar arasında önceki / sonraki ile gezilir; WebGL yoksa açıklama", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const moments = highlightMoments(getResult(played).events, "extended");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[highlights3dLink(played.id)]}>
          <Routes>
            <Route path="/matches/:fixtureId/3d" element={<Goal3DPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("alert", {}, { timeout: 15_000 })).toHaveTextContent(
      "3D çizemiyor",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Maç özeti");
    expect(screen.getAllByRole("link", { name: /Maç raporu/ })[0]).toHaveAttribute(
      "href",
      `/matches/${played.id}?view=report`,
    );
    expect(screen.getByText(`1/${moments.length} ·`, { exact: false })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Önceki an" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Sonraki an" }));
    expect(screen.getByText(`2/${moments.length} ·`, { exact: false })).toBeTruthy();
    expect(screen.getByText(new RegExp(`^${moments[1]!.minute}' `))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Önceki an" }));
    expect(screen.getByText(`1/${moments.length} ·`, { exact: false })).toBeTruthy();
  }, 30_000);
});
