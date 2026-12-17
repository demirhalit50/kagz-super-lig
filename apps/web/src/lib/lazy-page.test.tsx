import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageBoundary } from "@/components/layout/PageBoundary";
import { lazyPage, reloadForNewVersion } from "./lazy-page";

const reload = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  vi.stubGlobal("location", { ...window.location, reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = (path: string, routes: Record<string, React.ReactNode>) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <PageBoundary>
        <Routes>
          {Object.entries(routes).map(([p, el]) => (
            <Route key={p} path={p} element={el} />
          ))}
        </Routes>
      </PageBoundary>
    </MemoryRouter>,
  );

describe("ayrı parça olarak yüklenen sayfa", () => {
  it("parça gelene kadar iskelet, gelince sayfa görünür", async () => {
    let done!: () => void;
    const gate = new Promise<void>((r) => (done = r));
    const Page = lazyPage(async () => {
      await gate;
      return { Demo: () => <p>Sayfa hazır</p> };
    }, "Demo");
    at("/", { "/": <Page /> });
    expect(screen.queryByText("Sayfa hazır")).toBeNull();
    expect(screen.getByLabelText("Yükleniyor")).toBeTruthy();
    done();
    expect(await screen.findByText("Sayfa hazır")).toBeTruthy();
  });

  it("parça inmezse sayfa bir kez yenilenir (yeni sürüm yayınlanmış olabilir)", async () => {
    const Page = lazyPage<"Demo">(() => Promise.reject(new Error("404")), "Demo");
    at("/", { "/": <Page /> });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    // Yenileme sürerken hata ekranı görünmez.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("az önce yenilendiyse yeniden yenilemez; yeniden dene düğmesi çıkar", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(reloadForNewVersion()).toBe(true);
    expect(reloadForNewVersion()).toBe(false);
    const Page = lazyPage<"Demo">(() => Promise.reject(new Error("404")), "Demo");
    at("/", { "/": <Page /> });
    expect(await screen.findByRole("alert")).toHaveTextContent("Sayfa yüklenemedi.");
    expect(reload).toHaveBeenCalledTimes(1);
    screen.getByRole("button", { name: "Yeniden dene" }).click();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("preload parçayı önden ister; hata yutulur", async () => {
    const load = vi.fn(async () => ({ Demo: () => <p>x</p> }));
    lazyPage(load, "Demo").preload();
    expect(load).toHaveBeenCalledTimes(1);
    const bad = lazyPage<"Demo">(() => Promise.reject(new Error("ağ yok")), "Demo");
    expect(() => bad.preload()).not.toThrow();
    await Promise.resolve();
  });
});
