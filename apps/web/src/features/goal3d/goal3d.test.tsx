import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { goal3dLink } from "@/features/goal-of-week/GoalOfWeek";
import { api } from "@/lib/api";
import { fixtures, getResult, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { Goal3DPage } from "@/pages/Goal3DPage";
import { keeperKits } from "./players";
import {
  ACTION_LEAD,
  ballHeight,
  clipActions,
  CLIP_BEFORE_SECONDS,
  clipMatchTime,
  clipRealDuration,
  goalClip,
  SET_PIECE_LEAD_SECONDS,
  SLOW_WINDOW_SECONDS,
} from "./clip";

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

describe("3D tekrar zamanlaması", () => {
  seq = 0;
  const events = [
    ev(0, "kickoff"),
    ev(100, "pass"),
    ev(110, "cross"),
    ev(112, "shot", { xg: 0.3 }),
    ev(113, "goal", { difficulty: 90 }),
    ev(130, "kickoff", { side: "away" }),
    ev(135, "shot", { side: "away", xg: 0.5 }),
    ev(136, "goal", { side: "away", difficulty: 10 }),
  ];

  it("golden 12 sn önce başlar, son 3 sn ağır çekim", () => {
    const c = goalClip(events, 113)!;
    expect(c.goal.t).toBe(113);
    expect(c.start).toBe(113 - CLIP_BEFORE_SECONDS);
    expect(c.slowFrom).toBe(113 - SLOW_WINDOW_SECONDS);
    expect(c.side).toBe("home");
    expect(c.goalX).toBe(1050);
    // 9 sn normal + (3 + 2) sn yarım hızda + 3 sn sevinç normal hızda = 22 sn
    expect(c.slowTo).toBe(115);
    expect(c.end).toBe(118);
    expect(clipRealDuration(c)).toBeCloseTo(22);
    expect(clipMatchTime(c, 0)).toBe(c.start);
    expect(clipMatchTime(c, 9)).toBe(110);
    expect(clipMatchTime(c, 11)).toBe(111);
    expect(clipMatchTime(c, 19)).toBe(115);
    expect(clipMatchTime(c, 20.5)).toBe(116.5);
    expect(clipMatchTime(c, 100)).toBe(c.end);
  });

  it("tekrar önceki golün başlama vuruşundan geriye gitmez; deplasman sola hücum eder", () => {
    const c = goalClip(events, 136)!;
    expect(c.start).toBe(130);
    expect(c.goalX).toBe(0);
  });

  it("top yüksekliği: orta havada, pas yerde, zor gol köşeye", () => {
    expect(ballHeight(events, 105)).toBe(0);
    expect(ballHeight(events, 111)).toBeCloseTo(4); // ortanın tepesi
    expect(ballHeight(events, 112.999)).toBeGreaterThan(2);
    expect(ballHeight(events, 112.999)).toBeLessThanOrEqual(2.2);
    // Kolay gol alçaktan girer.
    expect(ballHeight(events, 135.999)).toBeLessThan(0.6);
  });

  it("korner golü: bekleyişte top yerde, tekrar vuruştan 2,5 sn önce başlar", () => {
    // fx-5'teki gibi: korner 2126,5'te yerine konur, orta ve şut 2148,9'da, gol 2149,9'da.
    const corner = [
      ev(2000, "kickoff"),
      ev(2126.5, "corner"),
      ev(2148.9, "cross"),
      ev(2148.9, "shot", { xg: 0.2 }),
      ev(2149.9, "goal", { difficulty: 50 }),
    ];
    expect(ballHeight(corner, 2140)).toBe(0);
    expect(ballHeight(corner, 2148.9 - 0.75)).toBeCloseTo(5); // uçuşun tepesi
    const c = goalClip(corner, 2149.9)!;
    expect(c.start).toBeCloseTo(2148.9 - SET_PIECE_LEAD_SECONDS);
    expect(c.slowFrom).toBeCloseTo(2149.9 - SLOW_WINDOW_SECONDS);
    // Pencere dışındaki eski korner tekrarı kısaltmaz.
    expect(goalClip(events, 113)!.start).toBe(113 - CLIP_BEFORE_SECONDS);
  });

  it("oyuncu hareketleri: vuruş, kafa, kaleci, faul, sevinç", () => {
    const lineups = {
      home: [
        { slot: 0, playerId: "h0" },
        { slot: 9, playerId: "p9" },
        { slot: 7, playerId: "h7" },
      ],
      away: [
        { slot: 0, playerId: "a0" },
        { slot: 4, playerId: "a4" },
      ],
    } as unknown as MatchLineups;
    const list = [
      ev(2000, "kickoff"),
      ev(2140, "foul", { side: "away", playerId: "a4", targetPlayerId: "h7" }),
      ev(2141, "freeKick", { playerId: "h7" }),
      ev(2148.9, "shot", { xg: 0.2 }),
      ev(2149.9, "goal", { difficulty: 50 }),
    ];
    const c = goalClip(list, 2149.9)!;
    const acts = clipActions(list, lineups, c);
    const find = (kind: string) => acts.find((a) => a.kind === kind);
    // Faul pencere dışında (tekrar serbest vuruştan 2,5 sn önce başlar).
    expect(find("trip")).toBeUndefined();
    // Serbest vuruş: tam vuruş; bekleyişte savunan kaleci talimat verir.
    expect(find("kickLong")).toMatchObject({ side: "home", slot: 7 });
    expect(find("kickLong")!.t).toBeCloseTo(2148.9 - 1.5 - ACTION_LEAD.kickLong);
    expect(find("keeperDirect")).toMatchObject({ side: "away", slot: 0, t: 2141 });
    // Havadan gelen topa şut: kafa. Golde kaleci uçup kaçırır.
    expect(find("header")).toMatchObject({ side: "home", slot: 9 });
    expect(find("concede")).toMatchObject({ side: "away", slot: 0 });
    expect(find("celebrate")).toMatchObject({ side: "home", slot: 9 });
    expect(acts.map((a) => a.t)).toEqual([...acts.map((a) => a.t)].sort((a, b) => a - b));

    const wide = { ...c, start: 2139 };
    const all = clipActions(list, lineups, wide);
    expect(all.find((a) => a.kind === "trip")).toMatchObject({ side: "home", slot: 7 });
    expect(all.find((a) => a.kind === "tackle")).toMatchObject({ side: "away", slot: 4 });
  });

  it("kaleci forması iki takımdan ve birbirinden ayrı", () => {
    const k = keeperKits(
      { primary: "#22c55e", secondary: "#ffffff" },
      { primary: "#facc15", secondary: "#000000" },
    );
    expect(k.home.primary).not.toBe(k.away.primary);
    for (const c of [k.home.primary, k.away.primary]) {
      expect(["#22c55e", "#facc15"]).not.toContain(c);
    }
  });

  it("deterministik: aynı girdi aynı yükseklik", () => {
    expect(ballHeight(events, 112.5)).toBe(ballHeight(events, 112.5));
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

describe("3D tekrar sayfası", () => {
  it("bağlantı golün saatiyle açılır; WebGL yoksa açıklama ve 2D'ye dönüş", async () => {
    // jsdom canvas çizemez (WebGL yok); uyarı yazmasın diye null döndür.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const f = fixtures.find(
      (x) => x.status === "played" && getResult(x).events.some((e) => e.type === "goal"),
    )!;
    const goal = getResult(f).events.find((e) => e.type === "goal")!;
    const link = goal3dLink({ fixtureId: f.id, t: goal.t });
    expect(link).toBe(`/matches/${f.id}/3d?t=${goal.t}`);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[link]}>
          <Routes>
            <Route path="/matches/:fixtureId/3d" element={<Goal3DPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // jsdom WebGL çizemez: açıklama çıkar.
    expect(await screen.findByRole("alert", {}, { timeout: 15_000 })).toHaveTextContent(
      "3D çizemiyor",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${goal.minute}'`);
    expect(screen.getAllByRole("link", { name: /Tam maç/ })[0]).toHaveAttribute(
      "href",
      `/matches/${f.id}?t=${Math.max(0, Math.floor(goal.t) - 12)}`,
    );
  }, 30_000);
});
