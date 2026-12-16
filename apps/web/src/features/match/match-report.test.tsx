import { MatchDetailSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { fixtures, matchDetail } from "@/mocks/data";
import { MatchReport } from "./MatchReport";
import { reportGoals, xgSeries } from "./report";

afterEach(cleanup);

const played = fixtures.find((f) => f.status === "played")!;
const match = matchDetail(played);

function renderReport(m = match) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MatchReport match={m} homeName="Ev" awayName="Dep" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("maç raporu yardımcıları", () => {
  it("gol listesi skorla tutarlı", () => {
    const goals = reportGoals(match);
    expect(goals.filter((g) => g.side === "home")).toHaveLength(match.fixture.score!.home);
    expect(goals.filter((g) => g.side === "away")).toHaveLength(match.fixture.score!.away);
    expect(goals.every((g) => g.name !== "?")).toBe(true);
  });

  it("kendi kalesine gol işaretlenir ve listede (k.k.) yazar", () => {
    const i = match.events.findIndex((e) => e.type === "goal");
    const goal = match.events[i]!;
    const events = [...match.events];
    events.splice(i, 0, { ...goal, type: "ownGoal", side: goal.side === "home" ? "away" : "home" });
    const m = { ...match, events };
    const goals = reportGoals(m);
    expect(goals[0]!.ownGoal).toBe(true);
    expect(goals.slice(1).every((g) => !g.ownGoal)).toBe(true);
    renderReport(m);
    expect(screen.getByRole("list", { name: "Goller" })).toHaveTextContent("(k.k.)");
  });

  it("eklenen sürede atılan gol 45+2' diye yazar", () => {
    const i = match.events.findIndex((e) => e.type === "goal");
    const events = match.events.map((e, k) => (k === i ? { ...e, minute: 45, added: 2 } : e));
    const m = { ...match, events };
    expect(reportGoals(m)[0]).toMatchObject({ minute: 45, added: 2 });
    renderReport(m);
    expect(screen.getByRole("list", { name: "Goller" })).toHaveTextContent("45+2'");
  });

  it("birikimli xG 0'dan başlar, azalmaz ve istatistikle aynı yerde biter", () => {
    const s = xgSeries(match.events);
    expect(s[0]).toEqual({ t: 0, minute: 0, home: 0, away: 0 });
    for (let i = 1; i < s.length; i++) {
      expect(s[i]!.home).toBeGreaterThanOrEqual(s[i - 1]!.home);
      expect(s[i]!.minute).toBeGreaterThanOrEqual(s[i - 1]!.minute);
      expect(s[i]!.t).toBeGreaterThanOrEqual(s[i - 1]!.t);
    }
    expect(s.at(-1)!.home).toBeCloseTo(match.stats!.xg.home, 1);
    expect(s.at(-1)!.away).toBeCloseTo(match.stats!.xg.away, 1);
  });

  it("mock maç detayı puanlarla birlikte şemadan geçer", () => {
    expect(MatchDetailSchema.safeParse(match).success).toBe(true);
    // Motorun puanları: ilk 11 ve en az 10 dakika oynayan yedekler.
    expect(match.ratings!.home.length).toBeGreaterThanOrEqual(11);
    expect(match.playerOfTheMatchId).toBeTruthy();
  });
});

describe("maç raporu ekranı", () => {
  it("skor, istatistik, xG grafiği, oyuncu puanları (giren yedekler dahil) ve maçın oyuncusu", () => {
    renderReport();
    const { home, away } = match.fixture.score!;
    expect(screen.getByLabelText(`Skor ${home} – ${away}`)).toBeInTheDocument();
    expect(screen.getByText("İsabetli şut")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Birikimli xG/ })).toBeInTheDocument();
    const lists = screen.getAllByRole("list", { name: /oyuncu puanları/ });
    const subs = (side: "home" | "away") =>
      match.events.filter((e) => e.type === "substitution" && e.side === side).length;
    expect(lists.map((l) => within(l).getAllByRole("listitem").length)).toEqual([
      11 + subs("home"),
      11 + subs("away"),
    ]);
    if (subs("home") + subs("away") > 0) {
      expect(screen.getByText("Oyuncu değişiklikleri")).toBeInTheDocument();
    }
    expect(screen.getByText("Maçın oyuncusu")).toBeInTheDocument();
  });

  it("ofsayt satırı sayı varsa görünür; eski maçlarda (alan yok) gizlenir", () => {
    const stats = { ...match.stats!, offsides: { home: 3, away: 1 } };
    const { unmount } = renderReport({ ...match, stats });
    expect(screen.getByText("Ofsayt")).toBeInTheDocument();
    unmount();
    const { offsides: _, ...old } = stats;
    renderReport({ ...match, stats: old });
    expect(screen.queryByText("Ofsayt")).not.toBeInTheDocument();
  });

  it("puanlar yoksa (sunucu henüz göndermiyor) bilgi notu gösterir", () => {
    renderReport({ ...match, ratings: undefined, playerOfTheMatchId: undefined });
    expect(screen.getByText(/puanları bu maç için henüz yok/)).toBeInTheDocument();
  });
});
