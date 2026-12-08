import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { SeasonGoalPage } from "@/pages/SeasonGoalPage";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const initialStatus = fixtures.map((f) => f.status);
const openSelection = () => fixtures.forEach((f) => (f.status = "scheduled"));
const restore = () => fixtures.forEach((f, i) => (f.status = initialStatus[i]!));

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  restore();
});
afterAll(() => {
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/season-goal" element={<SeasonGoalPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("sezon hedefi (mock)", () => {
  it("seçim kapalıyken seçmek 409 selection_closed", async () => {
    const data = await api.getSeasonGoals({ query: {} });
    if (data.selectionOpen) openSelection();
    else
      await expect(
        api.setSeasonGoal({ params: { clubId: mockUser.clubId! }, body: { kind: "cup" } }),
      ).rejects.toMatchObject({ status: 409, code: "selection_closed" });
  });

  it("başkasının kulübüne hedef seçilemez (403)", async () => {
    openSelection();
    await expect(
      api.setSeasonGoal({ params: { clubId: "club-2" }, body: { kind: "cup" } }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("Sezon hedefi ekranı", () => {
  it("seçim açıkken üç seçenek; seçince işaretlenir ve ligin hedeflerine girer", async () => {
    openSelection();
    renderAt("/season-goal");
    const pick = await screen.findByRole("region", { name: "Hedefini seç" });
    const buttons = within(pick).getAllByRole("button", { name: "Bu hedefi seç" });
    expect(buttons).toHaveLength(3);
    fireEvent.click(buttons[0]!);
    expect(await within(pick).findByText("Seçtiğin hedef")).toBeInTheDocument();
    const all = screen.getByRole("region", { name: "Ligin hedefleri" });
    expect(
      await within(all).findByRole("link", { name: new RegExp(mockUser.displayName) }),
    ).toBeInTheDocument();
  });

  it("seçim kapanınca hedefin ve ilerlemesi görünür", async () => {
    openSelection();
    await api.setSeasonGoal({ params: { clubId: mockUser.clubId! }, body: { kind: "youth" } });
    restore();
    fixtures[0]!.status = "played";
    renderAt("/season-goal");
    const mine = await screen.findByRole("region", { name: "Hedefin" });
    expect(within(mine).getByText("Gençlik")).toBeInTheDocument();
    expect(within(mine).getByText(/dakika$/)).toBeInTheDocument();
  });
});
