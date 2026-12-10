import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ATTRIBUTE_LABELS, type AttributeKey } from "@kagz/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { mockTrainingReport } from "@/mocks/training-report";
import { focusDescription, focusRates, TrainingPage } from "@/pages/TrainingPage";
import { formatReportDay, TrainingReportCard } from "./TrainingReport";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

function renderPage(ui = <TrainingPage />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("antrenman odağı", () => {
  it("açıklamalar özellik adlarını listeler", () => {
    expect(focusDescription("physical")).toBe("Hız, Kondisyon, Güç, Çeviklik");
    expect(focusDescription("balanced")).toMatch(/eşit/);
  });

  it("çalışma oranı: seçilen grup hızlı, diğerleri yavaş; Dengeli'de hepsi %100", () => {
    const rates = { focus: 1.2, other: 0.93 };
    const percents = (f: Parameters<typeof focusRates>[0]) =>
      focusRates(f, rates).map((r) => `${r.label} %${r.percent}`);
    expect(percents("technical")).toEqual([
      "Teknik %120",
      "Zihinsel %93",
      "Fiziksel %93",
      "Kalecilik %93",
    ]);
    expect(percents("goalkeeping")).toEqual([
      "Teknik %93",
      "Zihinsel %93",
      "Fiziksel %93",
      "Kalecilik %120",
    ]);
    expect(focusRates("balanced", rates).every((r) => r.percent === 100)).toBe(true);
  });

  it("her odak kartında grupların çalışma oranı yazar (ayardan gelen çarpanlarla)", async () => {
    renderPage();
    const technical = await screen.findByRole("radio", { name: "Teknik" });
    expect(within(technical).getByText("%120")).toBeInTheDocument();
    expect(within(technical).getAllByText("%93")).toHaveLength(3);
    const balanced = screen.getByRole("radio", { name: /^Dengeli/ });
    expect(within(balanced).getAllByText("%100")).toHaveLength(4);
    expect(technical).toHaveAccessibleDescription(/Çalışma oranı/);
  });

  it("başta Dengeli seçili; Teknik seçilip kaydedilince şu anki odak olur", async () => {
    renderPage();
    const balanced = await screen.findByRole("radio", { name: /Dengeli/ });
    expect(balanced).toHaveAttribute("aria-checked", "true");
    const save = screen.getByRole("button", { name: /Kaydet/ });
    expect(save).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /Teknik/ }));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Teknik/ })).toHaveTextContent("(şu anki)"),
    );
    expect(save).toBeDisabled();
    expect(screen.getByText(/Son değişiklik/)).toBeInTheDocument();
    expect(await api.getTraining({ params: { clubId: mockUser.clubId! } })).toMatchObject({
      focus: "technical",
    });
  });

  it("başka kulübün antrenmanı görülemez ve değiştirilemez", async () => {
    await expect(api.getTraining({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      api.saveTraining({ params: { clubId: "club-2" }, body: { focus: "mental" } }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("günlük antrenman raporu", () => {
  const clubId = mockUser.clubId!;

  it("gün adıyla yazılır", () => {
    expect(formatReportDay("2026-12-05")).toBe("5 Aralık Cumartesi");
  });

  it("A takım sekmesinde A takımda, PAF sekmesinde PAF'ta gelişenler listelenir", async () => {
    const report = mockTrainingReport(clubId);
    const first = report.players.filter((p) => p.squad === "first");
    const paf = report.players.filter((p) => p.squad === "paf");
    expect(first.length).toBeGreaterThan(0);
    renderPage();
    const section = (await screen.findByRole("heading", { name: "Günlük antrenman raporu" }))
      .parentElement!;
    await within(section).findByText(new RegExp(`${report.trained} oyuncu çalıştı`));
    const links = within(section).getAllByRole("link");
    expect(links).toHaveLength(first.length);
    const top = first[0]!;
    expect(links[0]).toHaveAttribute("href", `/players/${top.playerId}`);
    expect(links[0]).toHaveTextContent(`${top.firstName} ${top.lastName}`);
    const [key, delta] = Object.entries(top.changes)[0]!;
    // Özellik değişimi 100 üzerinden (×5).
    expect(links[0]).toHaveTextContent(`+${delta * 5} ${ATTRIBUTE_LABELS[key as AttributeKey]}`);

    fireEvent.click(screen.getByRole("button", { name: "PAF" }));
    if (paf.length > 0) {
      await waitFor(() => expect(within(section).getAllByRole("link")).toHaveLength(paf.length));
    } else {
      await within(section).findByText(/PAF'ta bugün görünen bir değişim yok/);
    }
  });

  it("ana sayfa kartı gelişen sayısını gösterir ve antrenmana götürür", async () => {
    const report = mockTrainingReport(clubId);
    renderPage(<TrainingReportCard clubId={clubId} />);
    const card = await screen.findByRole("link", { name: "Günlük antrenman raporu" });
    expect(card).toHaveAttribute("href", "/training");
    expect(card).toHaveTextContent(`Bugünkü antrenman: ${report.players.length} oyuncu gelişti`);
  });

  it("başka kulübün raporu görülemez", async () => {
    await expect(api.getTrainingReport({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });
});
