import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fixtures, matchDetail, matchReplay } from "@/mocks/data";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { loadGoalAssets } from "../goal3d/assets";
import { createGoalScene } from "../goal3d/scene";
import { MatchStage } from "./MatchStage";
import { MatchPitch3D } from "./MatchPitch3D";

const view = vi.hoisted(() => ({
  render: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  pick: vi.fn(),
  portrait: vi.fn(),
}));
vi.mock("../goal3d/scene", () => ({ createGoalScene: vi.fn(() => view) }));
vi.mock("../goal3d/assets", () => ({ loadGoalAssets: vi.fn(async () => ({})) }));
const fixture = fixtures.find((f) => f.status === "played")!;
const { lineups } = matchDetail(fixture);
const frame = matchReplay(fixture).frames[0]!;
const props = {
  frame,
  frames: [frame],
  interval: 0.5,
  t: 0,
  events: [],
  swapped: false,
  initial: lineups,
  lineups,
  carrier: null,
  sentOff: new Set<string>(),
  onPick: vi.fn(),
  onFail: vi.fn(),
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("WebGL yoksa 2D sahaya dönülmesini ister", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  render(<MatchPitch3D {...props} />);
  await waitFor(() => expect(props.onFail).toHaveBeenCalledOnce());
  expect(view.render).not.toHaveBeenCalled();
});

it.each([4, 6, 8])(
  "masaüstünde bildirilen %i işlemci iş parçacığına göre saha açar",
  async (cores) => {
    vi.spyOn(navigator, "hardwareConcurrency", "get").mockReturnValue(cores);
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue({} as ReturnType<HTMLCanvasElement["getContext"]>);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    render(<MatchPitch3D {...props} />);
    await waitFor(() => expect(view.render).toHaveBeenCalled());
    expect(context).toHaveBeenCalledWith("webgl2", { antialias: true });
    expect(createGoalScene).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ lowPower: cores <= 6 }),
      expect.anything(),
    );
  },
);

it("saat, kamera, taraf değişimi ve kartları aynı sahneye aktarır", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const { rerender, unmount } = render(<MatchPitch3D {...props} />);
  await waitFor(() => expect(view.render).toHaveBeenCalled());
  const sentOff = new Set([lineups!.home[2]!.playerId]);
  rerender(
    <MatchPitch3D
      {...props}
      t={0.1}
      sentOff={sentOff}
      frames={props.frames.map((f) => ({ ...f, ballHeight: 13 }))}
    />,
  );
  expect(view.render).toHaveBeenLastCalledWith(
    expect.objectContaining({
      snap: false,
      t: 0.1,
      ballHeight: 1.3,
      live: expect.objectContaining({ sentOff }),
    }),
  );
  fireEvent.click(screen.getByText("Geniş"));
  expect(view.render).toHaveBeenLastCalledWith(
    expect.objectContaining({ mode: "wide", snap: false, cameraCut: true, t: 0.1 }),
  );
  expect(screen.queryByLabelText("Taktik radar")).toBeNull();
  rerender(<MatchPitch3D {...props} t={0.2} swapped />);
  expect(view.render).toHaveBeenLastCalledWith(expect.objectContaining({ snap: true, t: 0.2 }));
  const canvas = screen.getByLabelText("3D maç sahası");
  view.pick.mockReturnValue({ side: "home", slot: 1 });
  fireEvent.click(canvas);
  expect(props.onPick).toHaveBeenCalledWith({ side: "home", slot: 1 });
  view.portrait.mockReturnValueOnce("data:image/png;base64,AAAA");
  fireEvent.click(canvas);
  expect(view.portrait).toHaveBeenLastCalledWith("home", 1);
  expect(props.onPick).toHaveBeenLastCalledWith(
    { side: "home", slot: 1 },
    "data:image/png;base64,AAAA",
  );
  expect(view.dispose).not.toHaveBeenCalled();
  fireEvent(canvas, new Event("webglcontextlost"));
  await waitFor(() => expect(props.onFail).toHaveBeenCalledOnce());
  unmount();
  expect(view.dispose).toHaveBeenCalledOnce();
});

it("ilk konumla 3D açılır, maç saati korunarak geçiş yapılır ve bağlam kaybında 2D devam eder", async () => {
  vi.stubGlobal("WebGL2RenderingContext", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    {} as ReturnType<HTMLCanvasElement["getContext"]>,
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const stage = (frames: typeof props.frames, t: number) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MatchStage
          frames={frames}
          t={t}
          interval={0.5}
          events={[]}
          lineups={lineups}
          goalHold={false}
          controls={null}
          homeName="Ev"
          awayName="Dep"
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(stage([], 0));
  expect(screen.queryByLabelText("3D maç sahası")).toBeNull();
  rerender(stage([frame], 12));
  await screen.findByText("Yayın");
  expect(view.render).toHaveBeenLastCalledWith(expect.objectContaining({ t: 12 }));
  fireEvent.click(screen.getByRole("button", { name: "2D Saha" }));
  expect(screen.queryByLabelText("3D maç sahası")).toBeNull();
  rerender(stage([frame], 19));
  fireEvent.click(screen.getByRole("button", { name: "3D Saha" }));
  await screen.findByText("Yayın");
  expect(view.render).toHaveBeenLastCalledWith(expect.objectContaining({ t: 19 }));
  fireEvent(screen.getByLabelText("3D maç sahası"), new Event("webglcontextlost"));
  expect(await screen.findByText(/Maç 2D sahada devam ediyor/)).toBeInTheDocument();
  expect(screen.queryByLabelText("3D maç sahası")).toBeNull();
});

it("WebGL açılmadığında tam maç, kayıt saatini ve 3D kamerayı işlemcide korur", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((type: string) =>
    type === "2d" ? ({} as ReturnType<HTMLCanvasElement["getContext"]>) : null,
  );
  vi.mocked(loadGoalAssets).mockResolvedValueOnce({ player: {} } as Awaited<
    ReturnType<typeof loadGoalAssets>
  >);
  const { frames, frameInterval } = matchReplay(fixture);
  const { events } = matchDetail(fixture);
  const t = events.find((e) => e.type === "goal")?.t ?? 60;
  render(
    <MatchPitch3D {...props} frames={frames} interval={frameInterval} events={events} t={t} />,
  );
  await waitFor(() => expect(view.render).toHaveBeenCalled());
  expect(createGoalScene).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ continuous: true, lowPower: true }),
    expect.anything(),
    expect.any(Function),
  );
  expect(view.render.mock.calls[0]![0].movement.frames).toBe(frames);
  expect(view.render.mock.calls[0]![0].t).toBe(t);
  fireEvent.click(screen.getByText("Tribün"));
  expect(view.render.mock.calls.at(-1)![0].mode).toBe("stand");
  expect(props.onFail).not.toHaveBeenCalled();
});
