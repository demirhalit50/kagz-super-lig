import { MatchDetailSchema, type MatchCommentary, type NewsItem } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { fixtures, matchDetail } from "@/mocks/data";
import { MatchReport } from "./MatchReport";
import { keyMoments, reportGoals, xgSeries } from "./report";

afterEach(cleanup);

const played = fixtures.find((f) => f.status === "played")!;
const match = matchDetail(played);

function renderReport(m = match, extra: Partial<Parameters<typeof MatchReport>[0]> = {}) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MatchReport match={m} homeName="Ev" awayName="Dep" {...extra} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Rapor sekmeleri (maç hikayesi, 2026-12-20): Özet, Oyuncular, İstatistik, Analiz. */
const openTab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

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
    expect(screen.getByText("Maçın oyuncusu")).toBeInTheDocument();
    openTab("İstatistik");
    expect(screen.getByText("İsabetli şut")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Birikimli xG/ })).toBeInTheDocument();
    openTab("Oyuncular");
    // Puanlar sahada (ilk 11) ve tam listede (giren yedekler dahil).
    expect(
      within(screen.getByRole("list", { name: "Oyuncu puanları sahada" })).getAllByRole("listitem"),
    ).toHaveLength(22);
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
  });

  it("ofsayt satırı sayı varsa görünür; eski maçlarda (alan yok) gizlenir", () => {
    const stats = { ...match.stats!, offsides: { home: 3, away: 1 } };
    const { unmount } = renderReport({ ...match, stats });
    openTab("İstatistik");
    expect(screen.getByText("Ofsayt")).toBeInTheDocument();
    unmount();
    const { offsides: _, ...old } = stats;
    renderReport({ ...match, stats: old });
    openTab("İstatistik");
    expect(screen.queryByText("Ofsayt")).not.toBeInTheDocument();
  });

  it("puanlar yoksa (sunucu henüz göndermiyor) bilgi notu gösterir", () => {
    renderReport({ ...match, ratings: undefined, playerOfTheMatchId: undefined });
    expect(screen.queryByText("Maçın oyuncusu")).not.toBeInTheDocument();
    openTab("Oyuncular");
    expect(screen.getAllByText(/puanları bu maç için henüz yok/).length).toBeGreaterThan(0);
  });
});

describe("önemli anlar ve maç yorumu (kullanıcı isteği, 2026-12-17)", () => {
  it("goller skorla, kartlar ve devre arası sırayla; değişiklikler ayrı kartta kalır", () => {
    const moments = keyMoments(match);
    const goals = moments.filter((m) => m.kind === "goal");
    expect(goals).toHaveLength(match.fixture.score!.home + match.fixture.score!.away);
    expect(goals.at(-1)!.score).toEqual(match.fixture.score);
    const cards = match.events.filter((e) => e.type === "yellowCard" || e.type === "redCard");
    expect(moments.filter((m) => m.kind === "yellowCard" || m.kind === "redCard")).toHaveLength(
      cards.length,
    );
    expect(moments.filter((m) => m.kind === "halfTime")).toHaveLength(1);
    const times = moments.map((m) => m.t);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(moments.every((m) => m.title !== "?")).toBe(true);
  });

  it("kaçan penaltı bir kez yazılır (büyük fırsat olarak yinelenmez); ikinci sarı kırmızıyı açıklar", () => {
    const base = match.events.find((e) => e.type === "shot")!;
    const t0 = 50 * 60;
    const ev = (seq: number, type: (typeof base)["type"], extra = {}) => ({
      ...base,
      seq,
      t: t0 + seq,
      minute: 50,
      type,
      xg: null,
      ...extra,
    });
    const events = [
      ...match.events.filter((e) => e.t < t0),
      ev(9000, "penalty"),
      ev(9001, "shot", { xg: 0.76, shotKind: "penalty" }),
      ev(9002, "save"),
      ev(9003, "yellowCard"),
      ev(9004, "redCard"),
    ].map((e, i) => ({ ...e, seq: i }));
    const m = { ...match, events };
    const moments = keyMoments(m).filter((x) => x.t >= t0);
    expect(moments.map((x) => x.kind)).toEqual(["penaltyMiss", "yellowCard", "redCard"]);
    expect(moments[0]!.detail).toBe("Penaltı kaçtı: kaleci çıkardı");
    expect(moments[2]!.detail).toBe("İkinci sarıdan kırmızı");
    expect(moments[0]!.title).not.toBe("?");
  });

  it("3D özet ve tüm maç düğmeleri; spiker satırı ilgili anın altında; maçın yorumu", () => {
    const goal = match.events.find((e) => e.type === "goal")!;
    const commentary: MatchCommentary = {
      fixtureId: match.fixture.id,
      status: "ready",
      author: "Spiker Rıza",
      lines: [{ seq: goal.seq, text: "Ağları havalandırdı!" }],
    };
    const story: NewsItem = {
      id: "00000000-0000-4000-8000-0000000000aa",
      kind: "matchReport",
      title: "Ev, Dep karşısında güldü",
      body: "Maç baştan sona tempoluydu.",
      publishedAt: "2026-12-17T20:00:00.000Z",
      author: "Spiker Rıza",
      source: "ai",
      fixtureId: match.fixture.id,
      clubIds: [],
      playerIds: [],
    };
    renderReport(match, { commentary, story, fullMatchHref: "?view=watch" });
    expect(screen.getByRole("link", { name: /Maç özetini izle/ })).toHaveAttribute(
      "href",
      `/matches/${match.fixture.id}/3d?kind=highlights`,
    );
    expect(screen.getByRole("link", { name: /Tüm maçı izle/ })).toHaveAttribute(
      "href",
      "/?view=watch",
    );
    const list = screen.getByRole("list", { name: "Önemli anlar" });
    const goalItem = within(list)
      .getAllByRole("listitem")
      .find((li) => within(li).queryByRole("img", { name: "Gol" }))!;
    expect(goalItem).toHaveTextContent("Spiker Rıza: Ağları havalandırdı!");
    expect(within(list).getByText(/Devre arası/)).toBeInTheDocument();
    const article = screen.getByRole("article", { name: "Maçın yorumu" });
    expect(article).toHaveTextContent("Ev, Dep karşısında güldü");
    expect(article).toHaveTextContent("Spiker Rıza · yapay zeka");
  });

  it("tam maç bağlantısı verilmezse yalnızca 3D özet düğmesi; yorum yoksa bölüm görünmez", () => {
    renderReport(match, { story: null });
    expect(screen.queryByRole("link", { name: /Tüm maçı izle/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Maçın yorumu" })).not.toBeInTheDocument();
  });
});
