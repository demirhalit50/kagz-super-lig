import { useRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { PositionFrame } from "@kagz/shared";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixtures, matchDetail, matchReplay } from "@/mocks/data";
import { enterLandscape } from "./landscape";
import { MatchStage } from "./MatchStage";
import { ballTrail, mirrorTrail } from "./replay";
import { useStageFullscreen } from "./useStageFullscreen";
import { dotScale, stageLayout, type StageLayout } from "./stage-layout";

const layout = vi.hoisted(() => ({ current: { mode: "tall" } as StageLayout }));
vi.mock("./useStageLayout", () => ({ useStageLayout: () => layout.current }));

afterEach(() => {
  cleanup();
  layout.current = { mode: "tall" };
  vi.unstubAllGlobals();
});

describe("maç sahnesinin düzeni (saha telefonda ekranı doldurur)", () => {
  it("masaüstünde ve ölçüm yokken bugünkü düzen", () => {
    expect(stageLayout(780, 640, false)).toEqual({ mode: "tall" });
    // Telefon sahnesi ama yüksek (ör. dar masaüstü penceresi): skor üstte kalır.
    expect(stageLayout(700, 584, true)).toEqual({ mode: "tall" });
    expect(stageLayout(0, 0, true)).toEqual({ mode: "tall" });
  });

  it("geniş telefonda saha bütün yüksekliği alır, paneller yanda kalır", () => {
    // 844×390 telefon: sahnenin iç boyutu (kenar boşluğu ve geri düğmesi düşülmüş).
    const l = stageLayout(776, 374, true);
    expect(l.mode).toBe("docked");
    // Eski düzende saha 378 px genişti.
    expect(l.mode === "docked" && l.pitchWidth).toBeGreaterThan(470);
  });

  it("dar telefonda (ör. iPhone'da Safari) paneller çekmeceye geçer, saha küçülmez", () => {
    const narrow = stageLayout(632, 374, true);
    const wide = stageLayout(776, 374, true);
    expect(narrow.mode).toBe("drawer");
    expect(narrow.mode === "drawer" && wide.mode === "docked" && narrow.pitchWidth).toBe(
      wide.mode === "docked" ? wide.pitchWidth : -1,
    );
    // Çok dar sahnede sağdaki sütuna yer kalır.
    const tiny = stageLayout(520, 344, true);
    expect(tiny.mode === "drawer" && tiny.pitchWidth).toBeLessThanOrEqual(520 - 96 - 8);
  });

  it("oyuncu yuvarlağı küçük sahada büyür, büyük sahada aynı kalır", () => {
    expect(dotScale(null)).toBe(1);
    expect(dotScale(900)).toBe(1);
    // 487 px genişlikte yuvarlak ekranda yaklaşık 20 px çapında.
    const k = dotScale(487);
    expect(k).toBeGreaterThan(1.2);
    expect(2 * 17 * k * (487 / 1090)).toBeCloseTo(20, 0);
    // Çok küçük sahada üst sınır: yuvarlaklar birbirini örtmesin.
    expect(dotScale(200)).toBeCloseTo(24 / 17);
  });
});

describe("topun izi", () => {
  const frame = (t: number, x: number, y = 300): PositionFrame => ({
    t,
    ball: [x, y],
    home: [],
    away: [],
  });

  it("son saniyelerin yolunu en yeni nokta başta verir", () => {
    const frames = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => frame(i * 0.5, 100 + i * 40));
    const trail = ballTrail(frames, 4, 0.5);
    expect(trail[0]).toEqual([420, 300]);
    expect(trail).toHaveLength(7);
    expect(trail[6]).toEqual([180, 300]);
    // İkinci yarıda saha gibi iz de aynalanır.
    expect(mirrorTrail([[100, 200]])).toEqual([[950, 480]]);
  });

  it("top duruyorsa ya da veri yoksa iz yok; ışınlanmada iz kesilir", () => {
    expect(ballTrail([], 3, 0.5)).toEqual([]);
    const still = [0, 1, 2, 3, 4, 5, 6].map((i) => frame(i * 0.5, 500));
    expect(ballTrail(still, 3, 0.5)).toEqual([]);
    // Santra: top kaleden orta noktaya sıçrar; iz sıçramayı çizmez.
    const jump = [
      frame(0, 1040),
      frame(0.5, 1045),
      frame(1, 525, 340),
      frame(1.5, 500, 340),
      frame(2, 470, 340),
    ];
    const trail = ballTrail(jump, 2, 0.5);
    expect(trail).toEqual([
      [470, 340],
      [500, 340],
      [525, 340],
    ]);
  });
});

describe("çekmece düzeni", () => {
  const fixture = fixtures.find((f) => f.status === "played")!;
  const match = matchDetail(fixture);
  const replay = matchReplay(fixture);

  function renderStage() {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <MatchStage
            events={match.events}
            lineups={match.lineups}
            frames={replay.frames}
            interval={replay.frameInterval}
            condition={replay.condition}
            t={600}
            goalHold={false}
            homeName="Ev"
            awayName="Dep"
            controls={<button type="button">Oynat</button>}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("panel kapalı başlar; düğmesine basınca açılır, Kapat ve Escape ile kapanır", () => {
    layout.current = { mode: "drawer", pitchWidth: 487 };
    renderStage();
    // Sağdaki dar sütun: skor, son olay ve panel düğmeleri; panelin kendisi kapalı.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anlatımı aç" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Oynat" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "İstatistik" }));
    const drawer = screen.getByRole("dialog", { name: "Maç panelleri" });
    expect(within(drawer).getByRole("tab", { name: "İstatistik" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(drawer).getByText("Topa sahip olma")).toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog", { name: "Maç panelleri" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Anlatımı aç" }));
    expect(
      within(screen.getByRole("dialog", { name: "Maç panelleri" })).getByRole("tab", {
        name: "Anlatım",
      }),
    ).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Maç panelleri" })).not.toBeInTheDocument();
  });

  it("geniş telefonda paneller yanda açık durur, skor sahanın üstündeki yayın bandındadır", () => {
    layout.current = { mode: "docked", pitchWidth: 487 };
    renderStage();
    expect(screen.getByRole("tablist", { name: "Maç panelleri" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Anlatımı aç" })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Ev \d+, Dep \d+, /)).toBeInTheDocument();
  });
});

describe("yatay kilit tutmazsa", () => {
  function stub(lock: () => Promise<void>, portrait: boolean) {
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("orientation: portrait") ? portrait : true,
    }));
    vi.stubGlobal("screen", { orientation: { lock } });
    const el = document.createElement("div");
    let full: Element | null = null;
    el.requestFullscreen = vi.fn(async () => {
      full = el;
    });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => full });
    const exit = vi.fn(async () => {
      full = null;
    });
    document.exitFullscreen = exit;
    return { el, exit };
  }

  it("dik telefonda tam ekrandan çıkılır (CSS döndürmesi tam ekranda çalışmaz)", async () => {
    const { el, exit } = stub(() => Promise.reject(new Error("NotSupportedError")), true);
    await enterLandscape(el);
    expect(el.requestFullscreen).toHaveBeenCalled();
    expect(exit).toHaveBeenCalled();
  });

  it("kilit tutarsa ya da ekran zaten yataysa tam ekran kalır", async () => {
    const locked = stub(() => Promise.resolve(), true);
    await enterLandscape(locked.el);
    expect(locked.exit).not.toHaveBeenCalled();
    const wide = stub(() => Promise.reject(new Error("NotSupportedError")), false);
    await enterLandscape(wide.el);
    expect(wide.exit).not.toHaveBeenCalled();
  });
});

describe("bilgisayarda tam ekran", () => {
  function Stage() {
    const ref = useRef<HTMLDivElement>(null);
    const { full, toggle } = useStageFullscreen(ref);
    return (
      <div ref={ref}>
        <button onClick={() => void toggle()}>{full ? "çık" : "gir"}</button>
      </div>
    );
  }
  const filled = () => document.documentElement.classList.contains("stage-full");

  it("düğme sahneyi pencereye yayar; tekrar basınca, Esc'le ve sayfadan çıkınca eski hâline döner", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => null });
    const view = render(<Stage />);
    fireEvent.click(screen.getByText("gir"));
    expect(await screen.findByText("çık")).toBeInTheDocument();
    expect(filled()).toBe(true);
    fireEvent.click(screen.getByText("çık"));
    expect(await screen.findByText("gir")).toBeInTheDocument();
    expect(filled()).toBe(false);

    fireEvent.click(screen.getByText("gir"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(await screen.findByText("gir")).toBeInTheDocument();
    expect(filled()).toBe(false);

    fireEvent.click(screen.getByText("gir"));
    view.unmount();
    expect(filled()).toBe(false);
  });
});
