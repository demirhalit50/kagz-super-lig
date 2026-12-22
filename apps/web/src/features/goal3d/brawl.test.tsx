import {
  formatMatchMinute,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
} from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { describeEvent } from "@/features/match/commentary";
import { MatchReport } from "@/features/match/MatchReport";
import { api } from "@/lib/api";
import { fixtures, getResult, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { Goal3DPage } from "@/pages/Goal3DPage";
import {
  BRAWL_AFTER_SECONDS,
  BRAWL_BEFORE_SECONDS,
  brawl3dLink,
  brawlActions,
  brawlCaptions,
  brawlClip,
  starterSentOffDirectly,
} from "./brawl";
import { clipMatchTime, clipRealDuration, KNOCKDOWN, KNOCKDOWN_SECONDS } from "./clip";
import { shovePose, shotWeights } from "./players";
import { FOUL_LEAD } from "./staging";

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
  minute: Math.floor(t / 60) + 1,
  type,
  side: "home",
  playerId: null,
  targetPlayerId: null,
  zone: null,
  xg: null,
  snapshot: frame,
  ...extra,
});
const entry = (side: "h" | "a", slot: number) => ({
  slot,
  playerId: `${side}${slot}`,
  shirtNumber: slot + 1,
  name: `${side === "h" ? "Ev" : "Dep"} ${slot}`,
  position: "CM" as const,
});
const lineups: MatchLineups = {
  home: Array.from({ length: 11 }, (_, i) => entry("h", i)),
  away: Array.from({ length: 11 }, (_, i) => entry("a", i)),
};

describe("3D kavga tekrarı", () => {
  seq = 0;
  // 100. sn: h5, a7'ye faul yapar ve sarı görür; a7 kavgayı başlatır; 125. sn kartlar.
  const events = [
    ev(0, "kickoff"),
    ev(96, "pass", { side: "away", playerId: "a7" }),
    ev(100, "foul", { playerId: "h5", targetPlayerId: "a7" }),
    ev(100, "yellowCard", { playerId: "h5" }),
    ev(100, "brawl", { side: "away", playerId: "a7", targetPlayerId: "h5" }),
    ev(125, "yellowCard", { side: "away", playerId: "a7" }),
    ev(125, "yellowCard", { playerId: "h5" }),
    ev(125, "redCard", { playerId: "h5" }),
    ev(125, "yellowCard", { side: "away", playerId: "a3" }),
    ev(150, "freeKick", { side: "away", playerId: "a2" }),
    ev(170, "yellowCard", { playerId: "h9" }),
  ];

  it("faulden 3 sn önce başlar, kartlardan 2 sn sonra biter; ağır çekim yok", () => {
    const c = brawlClip(events, 100)!;
    expect(c.brawl.type).toBe("brawl");
    expect(c.foulT).toBe(100);
    expect(c.start).toBe(100 - BRAWL_BEFORE_SECONDS);
    expect(c.cardsT).toBe(125);
    expect(c.end).toBe(125 + BRAWL_AFTER_SECONDS);
    expect(c.slowFrom).toBe(c.end);
    expect(clipRealDuration(c)).toBe(30);
    expect(clipMatchTime(c, 10)).toBe(107);
    // Kavganın kartları: aynı andaki dört kart (sonraki sarı sayılmaz).
    expect(c.cards.map((e) => `${e.type}:${e.playerId}`)).toEqual([
      "yellowCard:a7",
      "yellowCard:h5",
      "redCard:h5",
      "yellowCard:a3",
    ]);
    expect(
      brawlClip(
        events.filter((e) => e.type !== "brawl"),
        100,
      ),
    ).toBeNull();
  });

  it("karışanlar aralıklarla iter; karşısındaki ortada, üçüncü kişi sonlara doğru düşer", () => {
    const c = brawlClip(events, 100)!;
    const acts = brawlActions(events, lineups, c);
    expect(acts).toEqual(brawlActions(events, lineups, c));
    // Faulde kayma ve düşme (gol tekrarıyla aynı).
    expect(acts).toContainEqual(expect.objectContaining({ side: "home", slot: 5, kind: "tackle" }));
    expect(acts).toContainEqual({
      t: 100 - FOUL_LEAD,
      side: "away",
      slot: 7,
      kind: "fall",
    });
    const shoves = acts.filter((a) => a.kind === "shove");
    const who = new Set(shoves.map((a) => `${a.side}${a.slot}`));
    expect(who).toEqual(new Set(["away7", "home5", "away3"]));
    for (const a of shoves) {
      expect(a.t).toBeGreaterThanOrEqual(101.5);
      expect(a.t).toBeLessThan(125 - 1.2);
    }
    // Karşısındaki (h5) kavganın ortasında, üçüncü kişi (a3) sonlara doğru yere düşer.
    expect(acts).toContainEqual({ t: 100 + 25 * 0.45, side: "home", slot: 5, kind: "fall" });
    expect(acts).toContainEqual({ t: 100 + 25 * 0.7, side: "away", slot: 3, kind: "fall" });
    // Düşerken itmez.
    const fall = 100 + 25 * 0.45;
    expect(
      shoves.some((a) => a.side === "home" && a.slot === 5 && a.t > fall - 0.8 && a.t < fall + 1.5),
    ).toBe(false);
    // Sıralı.
    expect(acts.map((a) => a.t)).toEqual([...acts.map((a) => a.t)].sort((x, y) => x - y));
  });

  it("başlatan sarı ya da ikinci sarı gördüyse yumruk yok", () => {
    const c = brawlClip(events, 100)!;
    expect(starterSentOffDirectly(c)).toBe(false);
    const acts = brawlActions(events, lineups, c);
    expect(acts.some((a) => a.kind === "punch" || a.kind === "knockdown")).toBe(false);
    // İkinci sarı: motor önce sarıyı, sonra kırmızıyı yazar.
    const second = [...events];
    second.splice(6, 0, ev(125, "redCard", { side: "away", playerId: "a7" }));
    expect(starterSentOffDirectly(brawlClip(second, 100)!)).toBe(false);
  });

  it("başlatan doğrudan kırmızı gördüyse ortada tek yumruk; yiyen yere yığılır, yatıp kalkar", () => {
    const direct = events.map((e) =>
      e.t === 125 && e.type === "yellowCard" && e.playerId === "a7"
        ? { ...e, type: "redCard" as const }
        : e,
    );
    const c = brawlClip(direct, 100)!;
    expect(starterSentOffDirectly(c)).toBe(true);
    const acts = brawlActions(direct, lineups, c);
    expect(acts).toEqual(brawlActions(direct, lineups, c));
    const hit = 100 + 25 * 0.45;
    const punches = acts.filter((a) => a.kind === "punch");
    expect(punches).toHaveLength(1);
    expect(punches[0]!.side).toBe("away");
    expect(punches[0]!.slot).toBe(7);
    expect(punches[0]!.t).toBeCloseTo(hit - 0.3);
    // Yumruğu yiyen (h5) düşmek yerine yere yığılır; o arada itmez.
    expect(acts).toContainEqual({ t: hit, side: "home", slot: 5, kind: "knockdown" });
    expect(acts).not.toContainEqual(
      expect.objectContaining({ side: "home", slot: 5, kind: "fall", t: hit }),
    );
    expect(
      acts.some(
        (a) =>
          a.kind === "shove" &&
          a.side === "home" &&
          a.slot === 5 &&
          a.t > hit - 0.8 &&
          a.t < hit + KNOCKDOWN_SECONDS,
      ),
    ).toBe(false);
    // Başlatan yumruk anında itmez; üçüncü kişi yine sonlara doğru düşer.
    expect(
      acts.some(
        (a) => a.kind === "shove" && a.side === "away" && a.slot === 7 && Math.abs(a.t - hit) < 0.8,
      ),
    ).toBe(false);
    expect(acts).toContainEqual({ t: 100 + 25 * 0.7, side: "away", slot: 3, kind: "fall" });
  });

  it("yere yığılma: önce yığılma, yerde yatış, sonra kalkışa geçiş; başta ve sonda koşuya karışır", () => {
    expect(shotWeights("knockdown", 0)).toEqual([]);
    expect(shotWeights("knockdown", 1)).toEqual([{ clip: "knockdown", weight: 1, time: 1 }]);
    // Yerde yatarken yığılma animasyonu son karesinde kalır.
    expect(shotWeights("knockdown", KNOCKDOWN.fall + 0.5)).toEqual([
      { clip: "knockdown", weight: 1, time: KNOCKDOWN.fall + 0.5 },
    ]);
    const getUp = KNOCKDOWN.fall + KNOCKDOWN.lie;
    const mid = shotWeights("knockdown", getUp + 0.125);
    expect(mid.map((w) => w.clip)).toEqual(["knockdown", "getup"]);
    expect(mid[1]!.time).toBeCloseTo(0.125);
    expect(mid[0]!.weight + mid[1]!.weight).toBeCloseTo(1);
    expect(shotWeights("knockdown", getUp + 1)).toEqual([{ clip: "getup", weight: 1, time: 1 }]);
    expect(shotWeights("punch", 0.3)).toEqual([{ clip: "punch", weight: 1, time: 0.3 }]);
    expect(shotWeights("shove", 0.3)).toEqual([]);
  });

  it("ekranda kavganın tarafları ve kartlar yazar", () => {
    const c = brawlClip(events, 100)!;
    const name = (id: string | null) => id ?? "?";
    expect(brawlCaptions(c, name)).toEqual([
      { t: 100, text: "Kavga! a7 – h5", tone: "brawl" },
      { t: 125, text: "a7", tone: "yellow" },
      { t: 125, text: "h5", tone: "yellow" },
      { t: 125, text: "h5", tone: "red" },
      { t: 125, text: "a3", tone: "yellow" },
    ]);
  });

  it("itme pozu: başta ve sonda sıfır, ortada kollar öne", () => {
    expect(shovePose(0)).toEqual({ arm: 0, elbow: 0, lean: 0 });
    expect(shovePose(1).arm).toBeCloseTo(0);
    expect(shovePose(0.35).arm).toBeGreaterThan(1);
  });

  it("spiker kavgayı anlatır", () => {
    const e = events.find((x) => x.type === "brawl")!;
    const text = describeEvent(
      e,
      (id) => (id === "a7" ? "Ali" : "Veli"),
      () => "",
    );
    expect(text).toBe(
      "KAVGA! Ali ile Veli birbirine girdi, iki takımın oyuncuları olay yerinde itişiyor!",
    );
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

/** Mock'ta kavga çıkan ilk oynanmış maç (mock bütün eşleşmeleri gergin sayar). */
const brawlFixture = () => {
  const f = fixtures.find(
    (x) => x.status === "played" && getResult(x).events.some((e) => e.type === "brawl"),
  );
  if (!f) throw new Error("mock'ta kavgalı maç yok");
  return { f, brawl: getResult(f).events.find((e) => e.type === "brawl")! };
};

describe("kavga ekranları", () => {
  it("maç raporunda kavga kartı: kim kiminle, kartlar, 2D ve 3D izle", async () => {
    const { f, brawl } = brawlFixture();
    const match = await api.getMatch({ params: { fixtureId: f.id } });
    render(
      <MemoryRouter>
        <MatchReport match={match} homeName="Ev" awayName="Dep" />
      </MemoryRouter>,
    );
    const heading = screen.getByRole("heading", { name: /Kavga/ });
    const card = heading.parentElement!;
    // Eklenen sürede "45+2'" yazar (kavga mock maçta uzatmaya denk gelebilir).
    expect(heading).toHaveTextContent(formatMatchMinute(brawl));
    expect(card).toHaveTextContent("birbirine girdi");
    const cards = within(card).getByRole("list", { name: "Kavganın kartları" });
    expect(within(cards).getAllByRole("listitem").length).toBeGreaterThanOrEqual(2);
    expect(within(card).getByRole("link", { name: /Kavgayı 3D izle/ })).toHaveAttribute(
      "href",
      brawl3dLink(f.id, brawl.t),
    );
    expect(within(card).getByRole("link", { name: /Kavgayı izle/ })).toHaveAttribute(
      "href",
      `/matches/${f.id}?t=${Math.max(0, Math.floor(brawl.t) - 5)}`,
    );
  }, 30_000);

  it("3D sayfası kind=brawl ile kavgayı açar; WebGL yoksa açıklama", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { f, brawl } = brawlFixture();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[brawl3dLink(f.id, brawl.t)]}>
          <Routes>
            <Route path="/matches/:fixtureId/3d" element={<Goal3DPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("alert", {}, { timeout: 15_000 })).toHaveTextContent(
      "Kavgayı 2D tekrardan izleyebilirsin",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      `Kavga, ${formatMatchMinute(brawl)}`,
    );
  }, 30_000);
});
