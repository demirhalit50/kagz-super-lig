import { DEFAULT_INSTRUCTIONS, type Tactic } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { ClubPage } from "@/pages/ClubPage";
import { fullName } from "./player-utils";
import { groupSquad, squadSizeStatus } from "./squad-groups";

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

const squad = playersByClub.get("club-1")!;

function tacticFor(players = squad): Tactic {
  return {
    formation: "4-3-3",
    lineup: players.slice(0, 11).map((p, slot) => ({
      slot,
      playerId: p.id,
      role: slot === 0 ? "goalkeeper" : "boxToBox",
    })),
    bench: players.slice(11, 16).map((p) => p.id),
    instructions: DEFAULT_INSTRUCTIONS,
  };
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/club" element={<ClubPage />} />
          <Route path="/clubs/:clubId" element={<ClubPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("kadro ekranı", () => {
  it("taktik yoksa düz liste ve bilgi notu gösterir, kadro sayısını yazar", async () => {
    renderAt("/club");
    expect(await screen.findByText(/Henüz taktik kaydetmedin/)).toBeInTheDocument();
    expect(screen.getByText("20 / 25")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "İlk 11" })).not.toBeInTheDocument();
  });

  it("kayıtlı taktiğe göre ilk 11, yedekler ve kadro dışı olarak gruplar", async () => {
    await api.saveTactic({ params: { clubId: "club-1" }, body: tacticFor() });
    renderAt("/club");
    const cards = await screen.findByTestId("squad-cards");
    const starters = within(cards).getByRole("region", { name: "İlk 11" });
    expect(within(starters).getAllByRole("article")).toHaveLength(11);
    expect(within(starters).getByText("4-3-3")).toBeInTheDocument();
    expect(within(starters).getByText("Kaleci")).toBeInTheDocument();
    const bench = within(cards).getByRole("region", { name: "Yedekler" });
    expect(within(bench).getAllByRole("article")).toHaveLength(5);
    expect(within(bench).getByText("5 / 7")).toBeInTheDocument();
    const reserves = within(cards).getByRole("region", { name: "Kadro dışı" });
    expect(within(reserves).getAllByRole("article")).toHaveLength(4);
  });

  it("oyuncuya dokununca oyuncu kartı açılır, Esc ile kapanır", async () => {
    renderAt("/club");
    const cards = await screen.findByTestId("squad-cards");
    const p = squad[0]!;
    fireEvent.click(within(cards).getByRole("button", { name: fullName(p) }));

    const dialog = screen.getByRole("dialog", { name: fullName(p) });
    expect(within(dialog).getByRole("region", { name: "Teknik" })).toBeInTheDocument();
    expect(within(dialog).getByRole("region", { name: "Kalecilik" })).toBeInTheDocument();
    expect(
      within(dialog).getByText(`${p.potentialRange.min}–${p.potentialRange.max}`),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Taktikte değiştir" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("başka kulüpte taktik istenmez, düz liste gösterilir", async () => {
    renderAt("/clubs/club-2");
    const cards = await screen.findByTestId("squad-cards");
    expect(within(cards).getAllByRole("article")).toHaveLength(20);
    expect(screen.queryByText(/Henüz taktik kaydetmedin/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("groupSquad", () => {
  it("kadroda olmayan oyuncuyu içeren eski taktiği yok sayar", () => {
    expect(groupSquad(squad.slice(1), tacticFor())).toBeNull();
    expect(groupSquad(squad, null)).toBeNull();
  });

  it("kadro sınırlarını değerlendirir", () => {
    expect(squadSizeStatus(17)).toBe("short");
    expect(squadSizeStatus(18)).toBe("ok");
    expect(squadSizeStatus(25)).toBe("ok");
    expect(squadSizeStatus(26)).toBe("over");
  });
});
