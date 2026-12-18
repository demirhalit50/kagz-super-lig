import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, within } from "@testing-library/react";
import type { MatchEvent, MatchEventType, MatchLineups, Side } from "@kagz/shared";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixtures, matchDetail, matchReplay } from "@/mocks/data";
import { MatchStage } from "./MatchStage";
import { MOMENT_MS, goalMoment, momentBetween } from "./moments";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Gol ve sarı kart olan ilk oynanmış maç (mock maçlar motorla oynanır; sürüm değişince olaylar değişir).
const fixture = fixtures.find(
  (f) =>
    f.status === "played" &&
    ["goal", "yellowCard"].every((t) => matchDetail(f).events.some((e) => e.type === t)),
)!;
const match = matchDetail(fixture);
const replay = matchReplay(fixture);
const lineups: MatchLineups = match.lineups!;
const home = (slot: number) => lineups.home[slot]!;
const away = (slot: number) => lineups.away[slot]!;

let seq = 0;
function ev(
  type: MatchEventType,
  side: Side | null,
  playerId: string | null,
  extra: Partial<MatchEvent> = {},
): MatchEvent {
  seq += 1;
  return {
    seq,
    t: seq * 10,
    minute: 12,
    type,
    side,
    playerId,
    targetPlayerId: null,
    zone: null,
    xg: null,
    snapshot: { t: seq * 10, ball: [0, 0], home: [], away: [] },
    ...extra,
  };
}

describe("gol kartı", () => {
  it("golü atan, forma numarası, dakika, vuruş tipi ve asist", () => {
    const events = [
      ev("cross", "home", home(7).playerId, { targetPlayerId: home(9).playerId }),
      ev("shot", "home", home(9).playerId, { xg: 0.3, shotKind: "header" }),
      ev("goal", "home", home(9).playerId, {
        targetPlayerId: home(7).playerId,
        minute: 45,
        added: 2,
      }),
    ];
    expect(goalMoment(events, events.length, lineups)).toMatchObject({
      side: "home",
      scorerSide: "home",
      scorer: home(9).name,
      shirtNumber: home(9).shirtNumber,
      minute: "45+2'",
      how: "Kafa golü",
      assist: home(7).name,
      ownGoal: false,
    });
    // Gol henüz açılmadıysa kart yok.
    expect(goalMoment(events, 2, lineups)).toBeNull();
  });

  it("penaltı golü ve kendi kalesine gol", () => {
    const penalty = [
      ev("penalty", "away", away(10).playerId),
      ev("shot", "away", away(10).playerId, { xg: 0.76, shotKind: "penalty" }),
      ev("goal", "away", away(10).playerId),
    ];
    expect(goalMoment(penalty, 3, lineups)).toMatchObject({
      side: "away",
      how: "Penaltıdan",
      assist: null,
    });
    // Kendi kalesine: gol deplasmana yazılır, atan ev sahibinin savunmacısıdır.
    const own = [
      ev("ownGoal", "home", home(3).playerId),
      ev("goal", "away", home(3).playerId, { targetPlayerId: away(8).playerId }),
    ];
    expect(goalMoment(own, 2, lineups)).toMatchObject({
      side: "away",
      scorerSide: "home",
      scorer: home(3).name,
      how: "Kendi kalesine",
      assist: null,
      ownGoal: true,
    });
  });
});

describe("olay anı", () => {
  it("sıradan olaylarda an yok; kart, penaltı, sakatlık, direk ve değişiklikte var", () => {
    const quiet = [ev("pass", "home", home(4).playerId), ev("miss", "home", home(9).playerId)];
    expect(momentBetween(quiet, 0, quiet.length, lineups)).toBeNull();

    const yellow = [
      ev("foul", "away", away(5).playerId),
      ev("yellowCard", "away", away(5).playerId),
    ];
    expect(momentBetween(yellow, 0, 2, lineups)).toMatchObject({
      kind: "yellowCard",
      side: "away",
      title: "Sarı kart",
      player: away(5).name,
    });
    // Yalnızca yeni açılan aralığa bakılır.
    expect(momentBetween(yellow, 0, 1, lineups)).toBeNull();

    const post = [ev("miss", "home", home(10).playerId, { woodwork: "bar" })];
    expect(momentBetween(post, 0, 1, lineups)).toMatchObject({
      kind: "woodwork",
      title: "Üst direk!",
    });

    const bench = lineups.bench!.home[0]!;
    const sub = [ev("substitution", "home", bench.playerId, { targetPlayerId: home(6).playerId })];
    expect(momentBetween(sub, 0, 1, lineups)).toMatchObject({
      kind: "substitution",
      player: bench.name,
      playerOut: home(6).name,
    });

    expect(momentBetween([ev("injury", "home", home(2).playerId)], 0, 1, lineups)?.title).toBe(
      "Sakatlık",
    );
    expect(momentBetween([ev("penalty", "away", away(9).playerId)], 0, 1, lineups)?.title).toBe(
      "Penaltı!",
    );
  });

  it("aynı anda birkaç olay açılırsa en önemlisi; ikinci sarı kırmızı diye yazılır", () => {
    const events = [
      ev("substitution", "home", lineups.bench!.home[1]!.playerId, {
        targetPlayerId: home(8).playerId,
      }),
      ev("yellowCard", "away", away(4).playerId),
      ev("redCard", "away", away(4).playerId),
      ev("yellowCard", "home", home(5).playerId),
    ];
    expect(momentBetween(events, 0, events.length, lineups)).toMatchObject({
      kind: "redCard",
      title: "İkinci sarıdan kırmızı",
      player: away(4).name,
    });
    const direct = [ev("foul", "home", home(5).playerId), ev("redCard", "home", home(5).playerId)];
    expect(momentBetween(direct, 0, 2, lineups)?.title).toBe("Kırmızı kart");
  });
});

describe("sahada gol anı ve olay şeridi", () => {
  function stage(props: { t: number; goalHold?: boolean; playing?: boolean; seekKey?: number }) {
    return (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <MatchStage
            events={match.events}
            lineups={match.lineups}
            frames={replay.frames}
            interval={replay.frameInterval}
            condition={replay.condition}
            t={props.t}
            goalHold={props.goalHold ?? false}
            playing={props.playing ?? false}
            seekKey={props.seekKey ?? 0}
            homeName="Ev"
            awayName="Dep"
            controls={<button type="button">Oynat</button>}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  it("gol duraklamasında gol kartı: atan, numarası ve yeni skor", () => {
    const k = match.events.findIndex((e) => e.type === "goal");
    const goal = match.events[k]!;
    const info = goalMoment(match.events, k + 1, match.lineups)!;
    render(stage({ t: goal.t, goalHold: true, playing: true }));
    const card = document.querySelector<HTMLElement>("[data-goal-moment]")!;
    expect(card).toHaveAttribute("data-goal-moment", goal.side!);
    expect(within(card).getByText("GOL!")).toBeInTheDocument();
    expect(within(card).getByText(info.scorer)).toBeInTheDocument();
    if (info.shirtNumber !== null) {
      expect(within(card).getByText(String(info.shirtNumber))).toBeInTheDocument();
    }
    expect(within(card).getByText(info.minute)).toBeInTheDocument();
    // İlk gol: skor 1 – 0 ya da 0 – 1.
    expect(card.textContent).toContain(goal.side === "home" ? "1 – 0" : "0 – 1");
  });

  it("duraklama yokken gol kartı yok", () => {
    const goal = match.events.find((e) => e.type === "goal")!;
    render(stage({ t: goal.t + 30, playing: true }));
    expect(document.querySelector("[data-goal-moment]")).toBeNull();
  });

  it("maç akarken sarı kart şeridi belirir, birkaç saniye sonra kalkar", () => {
    vi.useFakeTimers();
    const card = match.events.find((e) => e.type === "yellowCard")!;
    // Kartı gören oyuna sonradan girmiş olabilir: adı yedeklerde aranır (şerit de öyle bulur).
    const name = [
      ...lineups.home,
      ...lineups.away,
      ...(lineups.bench?.home ?? []),
      ...(lineups.bench?.away ?? []),
    ].find((p) => p.playerId === card.playerId)!.name;
    const view = render(stage({ t: card.t - 1, playing: true }));
    expect(document.querySelector("[data-moment]")).toBeNull();

    view.rerender(stage({ t: card.t, playing: true }));
    const banner = document.querySelector<HTMLElement>('[data-moment="yellowCard"]')!;
    expect(within(banner).getByText("Sarı kart")).toBeInTheDocument();
    expect(within(banner).getByText(name)).toBeInTheDocument();
    expect(banner.textContent).toContain(card.side === "home" ? "Ev" : "Dep");

    act(() => {
      vi.advanceTimersByTime(MOMENT_MS + 50);
    });
    expect(document.querySelector("[data-moment]")).toBeNull();
  });

  it("zaman çubuğuyla atlanınca ve duraklatılmışken şerit yok", () => {
    const card = match.events.find((e) => e.type === "yellowCard")!;
    // Atlama: saat değişir ama aradaki olay "an" olmaz.
    const view = render(stage({ t: card.t - 1, playing: true }));
    view.rerender(stage({ t: card.t, playing: true, seekKey: 1 }));
    expect(document.querySelector("[data-moment]")).toBeNull();
    view.unmount();

    // Duraklatılmış: kullanıcı saati elle ilerletmiş gibi.
    const paused = render(stage({ t: card.t - 1 }));
    paused.rerender(stage({ t: card.t }));
    expect(document.querySelector("[data-moment]")).toBeNull();
  });
});
