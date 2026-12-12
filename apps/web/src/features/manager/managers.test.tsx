import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { ManagerPage, ManagersPage } from "@/pages/ManagersPage";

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
          <Route path="/managers" element={<ManagersPage />} />
          <Route path="/managers/:userId" element={<ManagerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("menajerler (mock)", () => {
  it("liste galibiyete göre; bot kulüp menajer sayılmaz", async () => {
    const list = await api.listManagers();
    expect(list.length).toBeGreaterThanOrEqual(2);
    const bots = new Set(clubs.filter((c) => c.isBot || !c.ownerName).map((c) => c.id));
    for (const m of list) expect(bots.has(m.manager.clubId!)).toBe(false);
    const wins = list.map((m) => m.record.wins);
    expect([...wins].sort((a, b) => b - a)).toEqual(wins);
  });

  it("ikili geçmiş iki yönde ayna; aynı kişi 400, olmayan 404", async () => {
    const [a, b] = await api.listManagers();
    const ab = await api.getHeadToHead({
      params: { userId: a!.manager.userId, opponentUserId: b!.manager.userId },
    });
    const ba = await api.getHeadToHead({
      params: { userId: b!.manager.userId, opponentUserId: a!.manager.userId },
    });
    expect(ab.record.wins).toBe(ba.record.losses);
    expect(ab.record.goalsFor).toBe(ba.record.goalsAgainst);
    await expect(
      api.getHeadToHead({ params: { userId: mockUser.id, opponentUserId: mockUser.id } }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(api.getManager({ params: { userId: "yok" } })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("Menajer ekranları", () => {
  it("liste satırı menajer sayfasına gider", async () => {
    renderAt("/managers");
    const list = await screen.findByRole("list", { name: "Menajer listesi" });
    const link = within(list).getByRole("link", { name: new RegExp(mockUser.displayName) });
    expect(link).toHaveAttribute("href", `/managers/${mockUser.id}`);
  });

  it("başka menajerin sayfasında özet ve seninle ikili geçmiş", async () => {
    const other = (await api.listManagers()).find((m) => m.manager.userId !== mockUser.id)!;
    renderAt(`/managers/${other.manager.userId}`);
    expect(await screen.findByRole("region", { name: "Menajer özeti" })).toBeInTheDocument();
    expect(await screen.findByText("Seninle ikili geçmiş")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Yönettiği kulüpler" })).toBeInTheDocument();
  });

  it("kendi sayfanda ikili geçmiş yok", async () => {
    renderAt(`/managers/${mockUser.id}`);
    expect(await screen.findByRole("region", { name: "Menajer özeti" })).toBeInTheDocument();
    expect(screen.queryByText("Seninle ikili geçmiş")).not.toBeInTheDocument();
  });

  it("ayın menajeri rozeti başarılarda", async () => {
    renderAt(`/managers/${mockUser.id}`);
    const honours = await screen.findByRole("region", { name: "Başarılar" });
    const item = within(honours)
      .getByText(/Ayın menajeri:/)
      .closest("li")!;
    expect(item).toHaveTextContent(
      /Ayın menajeri: 1 kez · son: \d+\. sezon, 1–4\. haftalar, 10 puan/,
    );
  });
});
