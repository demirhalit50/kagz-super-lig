import { FORMATION_LAYOUTS, type Formation } from "@kagz/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { clubs, fixtures, getResult } from "@/mocks/data";
import { openingData, MatchOpening, pitchPlaces } from "./MatchOpening";

const fixture = fixtures.find((f) => f.status === "played")!;
const home = clubs.find((c) => c.id === fixture.homeClubId)!,
  away = clubs.find((c) => c.id === fixture.awayClubId)!;
const lineup = getResult(fixture).lineups!;
const data = openingData(fixture, home, away, null, lineup)!;
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("tüm formasyonlarda on bir ayrı yuva var, kaleci geride", () => {
  for (const formation of Object.keys(FORMATION_LAYOUTS) as Formation[]) {
    const positions = pitchPlaces(formation);
    expect(positions.size).toBe(11);
    expect(new Set([...positions.values()].map((v) => v.top + ":" + v.left)).size).toBe(11);
    for (const v of positions.values()) {
      expect(parseFloat(v.left)).toBeGreaterThan(0);
      expect(parseFloat(v.left)).toBeLessThan(100);
      expect(parseFloat(v.top)).toBeLessThanOrEqual(parseFloat(positions.get(0)!.top));
    }
  }
});
it("eksik, tekrarlı ya da yanlış maça ait kadroyla açılış başlatmaz", () => {
  expect(openingData(fixture, home, away, null, null)).toBeNull();
  expect(openingData(fixture, away, home, null, lineup)).toBeNull();
  expect(
    openingData(fixture, home, away, null, { ...lineup, home: lineup.home.slice(1) }),
  ).toBeNull();
  expect(
    openingData(fixture, home, away, null, {
      ...lineup,
      away: lineup.away.map(() => lineup.away[0]!),
    }),
  ).toBeNull();
  expect(openingData({ ...fixture, forfeit: true }, home, away, null, lineup)).toBeNull();
});
it("takımlar, ev sahibi ve deplasman sırayla gelir, tahminle kesin kadro ayrılır", () => {
  vi.useFakeTimers();
  const finish = vi.fn();
  render(<MatchOpening data={{ ...data, probable: { home: true } }} onFinish={finish} />);
  expect(screen.getByText(home.name)).toBeVisible();
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByText(/Muhtemel 11/)).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(11);
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByText("Deplasman · İlk 11")).toBeVisible();
  expect(screen.getByText(lineup.away[0]!.name)).toBeVisible();
  act(() => vi.advanceTimersByTime(5000));
  expect(finish).toHaveBeenCalledTimes(1);
});
it("beklet, geri, ileri ve atla saatleri çakıştırmaz", () => {
  vi.useFakeTimers();
  const finish = vi.fn();
  render(<MatchOpening data={data} onFinish={finish} />);
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("Tanıtımı beklet");
  act(() => vi.advanceTimersByTime(14000));
  expect(screen.queryByRole("list")).toBeNull();
  click("Sonraki ekran");
  click("Sonraki ekran");
  click("Önceki ekran");
  expect(screen.getByText("Ev sahibi · İlk 11")).toBeVisible();
  click("Tanıtıma devam et");
  click("Atla");
  act(() => vi.advanceTimersByTime(18000));
  expect(finish).toHaveBeenCalledTimes(1);
});

it("yürüyüş hazırsa ilk 11'lerden sonra görünür ve bekletilince santra başlamaz", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("WebGL2RenderingContext", class {});
  const renderFrame = vi.fn();
  vi.doMock("../goal3d/entrance", () => ({ prepareEntrance: async () => renderFrame }));
  try {
    const done = vi.fn();
    render(<MatchOpening data={data} onFinish={done} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
      await vi.dynamicImportSettled();
    });
    act(() => vi.advanceTimersByTime(1800));
    act(() => vi.advanceTimersByTime(5000));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("Sahaya çıkış")).toBeVisible();
    expect(renderFrame).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tanıtımı beklet" }));
    act(() => vi.advanceTimersByTime(9000));
    expect(done).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tanıtıma devam et" }));
    act(() => vi.advanceTimersByTime(7000));
    expect(done).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.doUnmock("../goal3d/entrance");
  }
});
