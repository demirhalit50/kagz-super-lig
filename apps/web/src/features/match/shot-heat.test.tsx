import { PITCH_LENGTH, type MatchEvent, type PositionFrame } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { fixtures, matchDetail, matchReplay } from "@/mocks/data";
import { MatchReport } from "./MatchReport";
import { HEAT_COLS, HEAT_ROWS, heatGrid, pitchSpells } from "./heatmap";
import { shotContacts } from "./shot-contacts";
import { shotDistance, reportShots, shotOutcomeLabel } from "./report";

afterEach(cleanup);

const played = fixtures.find((f) => f.status === "played")!;
const match = matchDetail(played);
const replay = matchReplay(played);

/** Şut haritası "İstatistik", ısı haritası "Analiz" sekmesinde (maç hikayesi, 2026-12-20). */
const openTab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

function renderReport(props: Partial<Parameters<typeof MatchReport>[0]> = {}) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MatchReport match={match} homeName="Ev" awayName="Dep" replay={replay} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("şut haritası", () => {
  it("her şut bir kez, sonuçları gollerle ve istatistikle tutarlı", () => {
    const shots = reportShots(match);
    expect(shots.filter((s) => s.side === "home")).toHaveLength(match.stats!.shots.home);
    expect(shots.filter((s) => s.side === "away")).toHaveLength(match.stats!.shots.away);
    const goals = match.events.filter(
      (e, i) => e.type === "goal" && match.events[i - 1]?.type === "shot",
    ).length;
    expect(shots.filter((s) => s.outcome === "goal")).toHaveLength(goals);
    expect(shots.every((s) => s.name !== "?" && s.xg > 0)).toBe(true);
  });

  it("şutun yeri olay anındaki top; ev sahibi sağdaki kaleye çoğunlukla rakip yarıdan", () => {
    const shots = reportShots(match);
    const first = match.events.find((e) => e.type === "shot")!;
    expect([shots[0]!.x, shots[0]!.y]).toEqual(first.snapshot.ball);
    const home = shots.filter((s) => s.side === "home");
    if (home.length > 0) {
      const inAttackingHalf = home.filter((s) => s.x > PITCH_LENGTH / 2).length;
      expect(inAttackingHalf / home.length).toBeGreaterThan(0.5);
    }
  });

  it("sonuç olayı yoksa auta sayılır", () => {
    const shot = match.events.find((e) => e.type === "shot")!;
    const events: MatchEvent[] = [shot, { ...shot, seq: shot.seq + 1, type: "corner", xg: null }];
    expect(reportShots({ ...match, events })[0]!.outcome).toBe("miss");
  });

  it("direkten dönen şut ayrı yazılır", () => {
    const shot = match.events.find((e) => e.type === "shot")!;
    const miss = (woodwork?: "post" | "bar"): MatchEvent => ({
      ...shot,
      seq: shot.seq + 1,
      type: "miss",
      xg: null,
      ...(woodwork ? { woodwork } : {}),
    });
    const [bar] = reportShots({ ...match, events: [shot, miss("bar")] });
    expect(bar).toMatchObject({ outcome: "miss", woodwork: "bar" });
    expect(shotOutcomeLabel(bar!)).toBe("Üst direkten döndü");
    const [plain] = reportShots({ ...match, events: [shot, miss()] });
    expect(plain!.woodwork).toBeUndefined();
    expect(shotOutcomeLabel(plain!)).toBe("Auta");

    renderReport({ match: { ...match, events: [shot, miss("post")] } });
    openTab("İstatistik");
    expect(screen.getByRole("button", { name: /Direkten döndü$/ })).toBeInTheDocument();
    expect(screen.getByText("Direkten döndü")).toBeInTheDocument();
  });

  it("dokununca ayrıntı yazar, tekrar dokununca kapanır", () => {
    renderReport();
    openTab("İstatistik");
    const buttons = screen.getAllByRole("button", { name: /xG \d\.\d\d/ });
    expect(buttons).toHaveLength(reportShots(match).length);
    expect(screen.getByText("Ayrıntı için bir şuta dokun.")).toBeInTheDocument();
    fireEvent.click(buttons[0]!);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Ayrıntı için bir şuta dokun.")).toBeNull();
    fireEvent.click(buttons[0]!);
    expect(screen.getByText("Ayrıntı için bir şuta dokun.")).toBeInTheDocument();
  });
});

describe("ısı haritası", () => {
  const lineups = match.lineups!;

  it("ilk on bir baştan sahada; oyuna giren çıkanın yuvasını alır", () => {
    const spells = pitchSpells(lineups, match.events);
    for (const p of lineups.home) {
      expect(spells.get(p.playerId)?.spells[0]).toMatchObject({ slot: p.slot, from: 0 });
    }
    const out = lineups.home[5]!;
    const sub = lineups.bench!.home[0]!;
    const e: MatchEvent = {
      ...match.events[0]!,
      t: 3000,
      minute: 50,
      type: "substitution",
      side: "home",
      playerId: sub.playerId,
      targetPlayerId: out.playerId,
    };
    const withSub = pitchSpells(lineups, [e]);
    expect(withSub.get(out.playerId)!.spells).toEqual([{ slot: out.slot, from: 0, to: 3000 }]);
    expect(withSub.get(sub.playerId)!.spells).toEqual([
      { slot: out.slot, from: 3000, to: Infinity },
    ]);
    const red = { ...e, type: "redCard" as const, playerId: sub.playerId, t: 4000 };
    expect(pitchSpells(lineups, [e, red]).get(sub.playerId)!.spells[0]!.to).toBe(4000);
  });

  it("yalnızca sahada kalınan örnekler sayılır; en yoğun hücre 1", () => {
    const frame = (t: number, x: number): PositionFrame => ({
      t,
      ball: [525, 340],
      home: Array.from({ length: 22 }, (_, i) => (i % 2 ? 340 : x)),
      away: Array.from({ length: 22 }, () => 100),
    });
    const frames = [frame(0, 100), frame(1, 100), frame(2, 900), frame(3, 900), frame(4, 900)];
    const grid = heatGrid(frames, "home", [{ slot: 3, from: 0, to: 3 }]);
    expect(grid.samples).toBe(3);
    expect(grid.cells).toHaveLength(HEAT_COLS * HEAT_ROWS);
    expect(Math.max(...grid.cells)).toBe(1);
    const row = Math.floor((340 / 680) * HEAT_ROWS);
    const at = (x: number) => grid.cells[row * HEAT_COLS + Math.floor((x / 1050) * HEAT_COLS)]!;
    expect(at(100)).toBe(1);
    expect(at(900)).toBeLessThan(1);
    expect(at(900)).toBeGreaterThan(0);
  });

  it("oyuncu seçilir; konum verisi yokken bilgi notu", () => {
    renderReport();
    openTab("Analiz");
    const select = screen.getByRole("combobox", { name: "Oyuncu" }) as HTMLSelectElement;
    expect(select.value).toBe(match.playerOfTheMatchId);
    const target = lineups.away[9]!;
    fireEvent.change(select, { target: { value: target.playerId } });
    expect(
      screen.getByRole("img", { name: new RegExp(`${target.name} ısı haritası`) }),
    ).toBeTruthy();
    cleanup();

    renderReport({ replay: undefined, replayLoading: true });
    openTab("Analiz");
    expect(screen.getByText("Konum verisi yükleniyor…")).toBeInTheDocument();
  });
});

describe("Vuruş konumu", () => {
  it("olay kaydını değiştirmeden 3D vuruşu kullanır ve iki kalede mesafeyi aynı okur", () => {
    const e = match.events.find((e) => e.type === "shot")!;
    const raw = JSON.stringify(e);
    for (const side of ["home", "away"] as const) {
      const x = side === "home" ? 940 : 110;
      const [s] = reportShots(
        { ...match, events: [{ ...e, side }] },
        new Map([[e.seq, { x, y: 340, t: e.t }]]),
      );
      expect(shotDistance(s!)).toBe(11);
      expect(s!.eventBall).toEqual(e.snapshot.ball);
      expect(s!.xg).toBe(e.xg);
    }
    expect(JSON.stringify(e)).toBe(raw);
  });
  it("eksik tekrarda konum uydurmaz", () => {
    expect(shotContacts({ ...match, frames: [], frameInterval: 0.5 }).size).toBe(0);
    expect(reportShots(match, new Map())).toEqual(reportShots(match));
  });
  it("örtüşen işaretlerde sırayla gezilir, seçilen atağın 5 saniye öncesine bağlanır", () => {
    renderReport({ fullMatchHref: "?view=watch", replay: undefined });
    openTab("İstatistik");
    fireEvent.click(screen.getByRole("button", { name: /Sonraki şut/ }));
    const list = reportShots(match);
    expect(screen.getByRole("link", { name: "Atağı izle" }).getAttribute("href")).toContain(
      "t=" + Math.max(0, Math.floor(list[0]!.t - 5)),
    );
    fireEvent.click(screen.getByRole("button", { name: /Önceki şut/ }));
    expect(screen.getByText(list.length + " / " + list.length)).toBeInTheDocument();
  });
});
