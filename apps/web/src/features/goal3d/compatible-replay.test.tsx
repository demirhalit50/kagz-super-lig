import { matchPeriods } from "@kagz/shared";
import { sidesSwapped } from "../match/replay";
import { motionWindow } from "./motion";
import { Goal3DViewer } from "./Goal3DViewer";
import { goalClip } from "./clip";
import { loadGoalAssets } from "./assets";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { fixtures, matchDetail, matchReplay } from "@/mocks/data";
import { Highlights3D } from "./Highlights3D";
import { trialBoard } from "./trial-board";
import { createGoalScene } from "./scene";
import { highlightMoments } from "./highlights";

const view = vi.hoisted(() => ({
  render: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  pick: vi.fn(),
}));
vi.mock("./trial-board", () => ({ trialBoard: vi.fn(() => view) }));
vi.mock("./scene", () => ({ createGoalScene: vi.fn(() => view) }));
vi.mock("./assets", () => ({ loadGoalAssets: vi.fn(async () => ({ player: {} })) }));
vi.mock("./kit-ready", () => ({ prepareKits: vi.fn(async () => {}) }));
vi.mock("@/hooks/queries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/queries")>()),
  useSponsors: () => new Map(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("WebGL kapalıysa özeti durdurmaz, sıradaki ana geçer ve yeni tuvalde 3D'yi yeniden açar", async () => {
  const fixture = fixtures.find((f) => f.status === "played")!;
  const { events, lineups } = matchDetail(fixture);
  const { frames, frameInterval } = matchReplay(fixture);
  const moments = highlightMoments(events, "extended");
  expect(moments.length).toBeGreaterThan(1);
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation((type: string) =>
      type === "2d" ? ({} as ReturnType<HTMLCanvasElement["getContext"]>) : null,
    );
  vi.stubGlobal("ResizeObserver", undefined);
  const home = { primary: "#123455", secondary: "#ffffff" },
    away = { primary: "#ab1234", secondary: "#ffffff" };
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}
      >
        <Highlights3D {...{ home, away, events, lineups, frames, frameInterval }} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(view.render).toHaveBeenCalled());
  expect(trialBoard).not.toHaveBeenCalled();
  expect(view.render.mock.calls[0]![0].movement.frames).toBe(frames);
  fireEvent.click(screen.getByRole("button", { name: "Sonraki an" }));
  await screen.findByText(new RegExp("2/" + moments.length));
  const retry = await screen.findByText(/WebGL dene/);
  const old = vi.mocked(createGoalScene).mock.calls.at(-1)![0];
  context.mockReturnValue({} as ReturnType<HTMLCanvasElement["getContext"]>);
  fireEvent.click(retry);
  await waitFor(() => expect(createGoalScene).toHaveBeenCalledTimes(3));
  const current = vi.mocked(createGoalScene).mock.calls.at(-1)![0];
  expect(current).not.toBe(old);
  expect(await screen.findByText("WebGL 2")).toBeInTheDocument();
  fireEvent(current, new Event("webglcontextlost"));
  expect(await screen.findByText("WebGL 2 · Hafif")).toBeInTheDocument();
  const recovered = vi.mocked(createGoalScene).mock.calls.at(-1)!;
  expect(recovered[0]).not.toBe(current);
  expect(recovered[1].lowPower).toBe(true);
  expect(recovered[3]).toBeUndefined();
  fireEvent(recovered[0], new Event("webglcontextlost"));
  expect(await screen.findByText(/WebGL dene/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Neden?"));
  expect(screen.getByText("WebGL bağlantısı kesildi.")).toBeInTheDocument();
  expect(trialBoard).not.toHaveBeenCalled();
  expect(screen.getByText(new RegExp("2/" + moments.length))).toBeInTheDocument();
});

it("iki çizim yolu da kullanılamıyorsa açıklama ve yeniden deneme sunar", async () => {
  vi.stubGlobal("ResizeObserver", undefined);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

  const fixture = fixtures.find((f) => f.status === "played")!;
  const { events, lineups } = matchDetail(fixture);
  const { frames, frameInterval } = matchReplay(fixture);
  const home = { primary: "#123455", secondary: "#ffffff" },
    away = { primary: "#ab1234", secondary: "#ffffff" };
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}
      >
        <Highlights3D {...{ home, away, events, lineups, frames, frameInterval }} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("3D çizemiyor");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((type: string) =>
    type === "2d" ? ({} as ReturnType<HTMLCanvasElement["getContext"]>) : null,
  );
  fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
  expect(await screen.findByText(/WebGL dene/)).toBeInTheDocument();
});

it("WebGL olmadan aynı saha ve animasyonlarla 3D oynatır, kamera ve sonraki an çalışır", async () => {
  const fixture = fixtures.find((f) => f.status === "played")!;
  const { events, lineups } = matchDetail(fixture);
  const { frames, frameInterval } = matchReplay(fixture);
  const home = { primary: "#193baa", secondary: "#ffcb11" },
    away = { primary: "#ededed", secondary: "#071628" };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((type: string) =>
    type === "2d" ? ({} as ReturnType<HTMLCanvasElement["getContext"]>) : null,
  );
  const assets = { player: {} } as Awaited<ReturnType<typeof loadGoalAssets>>;
  vi.mocked(loadGoalAssets).mockResolvedValueOnce(assets).mockResolvedValueOnce(assets);
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}
      >
        <Highlights3D {...{ home, away, events, lineups, frames, frameInterval }} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(view.render).toHaveBeenCalled());
  expect(createGoalScene).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ home, away }),
    assets,
    expect.any(Function),
  );
  expect(view.render.mock.calls[0]![0].movement.frames).toBe(frames);
  expect(view.render.mock.calls[0]![0].walkout).toBe(0);
  expect(view.render.mock.calls[0]![0].live.lineups).toBe(lineups);
  fireEvent.click(screen.getByRole("button", { name: "Girişi geç" }));
  await waitFor(() => expect(view.render.mock.calls.at(-1)?.[0].walkout).toBeUndefined());
  fireEvent.click(screen.getByRole("button", { name: "Kale arkası" }));
  await waitFor(() => expect(view.render.mock.calls.at(-1)?.[0].mode).toBe("behindGoal"));
  fireEvent.click(screen.getByRole("button", { name: "Sonraki an" }));
  await waitFor(() => expect(createGoalScene).toHaveBeenCalledTimes(2));
  expect(view.dispose).toHaveBeenCalled();
  expect(trialBoard).not.toHaveBeenCalled();
});

it("ikinci yarıda tam maçın aynı saniyedeki kadrosunu, kale yönünü ve konumlarını kullanır", async () => {
  const f = fixtures.find(
    (x) =>
      x.status === "played" &&
      matchDetail(x).events.some((e) => e.type === "goal" && e.minute > 50),
  )!;
  const { events, lineups } = matchDetail(f);
  const goal = events.find((e) => e.type === "goal" && e.minute > 50)!;
  const { frames, frameInterval } = matchReplay(f);
  const kit = { primary: "#445522", secondary: "#eeeeee" };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  const wrapper = (source: typeof frames) => (
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}
      >
        <Goal3DViewer
          home={kit}
          away={kit}
          goalT={goal.t}
          frames={source}
          {...{ frameInterval, events, lineups }}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const { rerender } = render(wrapper(frames.slice(0, 5)));
  expect(await screen.findByRole("alert")).toHaveTextContent("maç kaydı eksik");
  expect(createGoalScene).not.toHaveBeenCalled();
  rerender(wrapper(frames));
  await waitFor(() => expect(view.render).toHaveBeenCalled());
  const state = view.render.mock.calls[0]![0];
  const periods = matchPeriods(events);
  const t = goalClip(events, goal.t)!.start;
  expect(sidesSwapped(t, periods)).toBe(true);
  const plan = motionWindow(events, lineups, frames, frameInterval, Math.floor(t), true);
  const frame = plan.frameAt(t, periods)!;
  expect(state.t).toBe(t);
  expect(state.swapped).toBe(true);
  expect(state.frame).toEqual(frame);
  expect(state.ballHeight).toBe(plan.height(t, frame));
  expect(state.live.lineups).toBeTruthy();
  expect(state.movement.frames).toBe(frames);
  expect(vi.mocked(createGoalScene).mock.calls[0]![1].continuous).toBe(true);
  expect(trialBoard).not.toHaveBeenCalled();
});
