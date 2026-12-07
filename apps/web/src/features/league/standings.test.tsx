import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { mockDeductions } from "@/mocks/loans";
import { FixturesPage } from "@/pages/FixturesPage";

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

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/fixtures" element={<FixturesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("puan tablosu sekmesi", () => {
  it("fikstürden puan tablosuna geçer, tüm kulüpleri sıralı gösterir", async () => {
    renderAt("/fixtures");
    fireEvent.click(await screen.findByRole("tab", { name: "Puan tablosu" }));
    const table = await screen.findByRole("table", { name: "Puan tablosu" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(clubs.length);
    expect(within(rows[0]!).getAllByRole("cell")[0]).toHaveTextContent("1");
  });

  it("kendi kulübün satırı işaretlenir", async () => {
    renderAt("/fixtures?view=table");
    const table = await screen.findByRole("table", { name: "Puan tablosu" });
    const own = table.querySelector('tr[aria-current="true"]');
    const ownClub = clubs.find((c) => c.id === mockUser.clubId)!;
    expect(own).toHaveTextContent(ownClub.name);
  });

  it("kredi borcu yüzünden puanı silinen kulübün yanında ceza görünür", async () => {
    const [[penalized, points]] = [...mockDeductions()] as [[string, number]];
    renderAt("/fixtures?view=table");
    const table = await screen.findByRole("table", { name: "Puan tablosu" });
    const name = clubs.find((c) => c.id === penalized)!.name;
    const row = within(table)
      .getAllByRole("row")
      .find((r) => r.textContent?.includes(name))!;
    expect(row).toHaveTextContent(`−${points} puan cezası`);
    expect(
      screen.getByText(/kredi borcunu vadesinde ödemeyen kulübün silinen puanı/),
    ).toBeInTheDocument();
  });
});
