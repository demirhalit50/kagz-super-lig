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
vi.mock("./assets", () => ({ loadGoalAssets: vi.fn(async () => ({})) }));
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
  const moments = highlightMoments(events);
  expect(moments.length).toBeGreaterThan(1);
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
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
  expect(trialBoard).toHaveBeenCalledWith(
    expect.anything(),
    expect.any(Array),
    expect.objectContaining({ home, away }),
  );
  expect(view.render.mock.calls[0]![0].movement.frames).toBe(frames);
  fireEvent.click(screen.getByRole("button", { name: "Sonraki an" }));
  await screen.findByText(new RegExp("2/" + moments.length));
  const old = vi.mocked(trialBoard).mock.calls.at(-1)![0];
  context.mockReturnValue({} as ReturnType<HTMLCanvasElement["getContext"]>);
  fireEvent.click(await screen.findByText(/3D’yi yeniden dene/));
  await waitFor(() => expect(createGoalScene).toHaveBeenCalledOnce());
  const current = vi.mocked(createGoalScene).mock.calls[0]![0];
  expect(current).not.toBe(old);
  fireEvent(current, new Event("webglcontextlost"));
  expect(await screen.findByText(/3D’yi yeniden dene/)).toBeInTheDocument();
  expect(screen.getByText(new RegExp("2/" + moments.length))).toBeInTheDocument();
});

it("iki çizim yolu da kullanılamıyorsa açıklama ve yeniden deneme sunar", async () => {
  vi.stubGlobal("ResizeObserver", undefined);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.mocked(trialBoard).mockImplementationOnce(() => {
    throw Error("Canvas unavailable");
  });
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
  fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" }));
  expect(await screen.findByText(/3D’yi yeniden dene/)).toBeInTheDocument();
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
  fireEvent.click(screen.getByRole("button", { name: "Kale arkası" }));
  await waitFor(() => expect(view.render.mock.calls.at(-1)?.[0].mode).toBe("behindGoal"));
  fireEvent.click(screen.getByRole("button", { name: "Sonraki an" }));
  await waitFor(() => expect(createGoalScene).toHaveBeenCalledTimes(2));
  expect(view.dispose).toHaveBeenCalled();
  expect(trialBoard).not.toHaveBeenCalled();
});
