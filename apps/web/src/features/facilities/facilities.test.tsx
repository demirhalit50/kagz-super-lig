import { ClubFacilitiesSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { FacilitiesPage } from "@/pages/FacilitiesPage";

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

const ownId = mockUser.clubId!;
const get = (clubId = ownId) => api.getClubFacilities({ params: { clubId } });
const up = (kind: "stadium" | "academy", clubId = ownId) =>
  api.upgradeFacility({ params: { clubId, kind } });

describe("tesis uçları (mock)", () => {
  it("seviyeler herkese açık; bütçe yalnızca sahibine", async () => {
    const own = await get();
    expect(ClubFacilitiesSchema.safeParse(own).success).toBe(true);
    expect(own.available).not.toBeNull();
    expect(own.academy.levels.map((l) => l.youth!.perSeason)).toEqual([3, 4, 4, 5, 6]);
    // Gençlerin kalitesi seviyeden değil avcıdan gelir (sunucudaki gibi): her seviyede aynı.
    const potentials = new Set(own.academy.levels.map((l) => l.youth!.averagePotential));
    expect(potentials.size).toBe(1);
    expect([...potentials][0]).toBeGreaterThanOrEqual(62);
    expect([...potentials][0]).toBeLessThanOrEqual(75);
    expect((await get("club-2")).available).toBeNull();
    await expect(up("stadium", "club-2")).rejects.toMatchObject({ status: 403 });
  });

  it("yükseltme bedeli peşin düşer; inşaat sürerken ikinci kez başlatılamaz", async () => {
    const before = await get();
    const cost = before.stadium.levels[before.stadium.level]!.upgradeCost;
    const after = await up("stadium");
    expect(after.stadium.level).toBe(before.stadium.level);
    expect(after.stadium.construction!.toLevel).toBe(before.stadium.level + 1);
    expect(after.available).toBe(before.available! - cost);
    const fin = await api.getClubFinance({ params: { clubId: ownId } });
    expect(fin.transactions.some((t) => t.kind === "investment" && t.amount === -cost)).toBe(true);
    await expect(up("stadium")).rejects.toMatchObject({ code: "under_construction" });
    // Altyapı ayrı inşa edilebilir.
    expect((await up("academy")).academy.construction).not.toBeNull();
  });
});

function renderPage(path = "/facilities") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/facilities" element={<FacilitiesPage />} />
          <Route path="/clubs/:clubId/facilities" element={<FacilitiesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("tesis ekranı", () => {
  it("onaydan sonra inşaat başlar ve ilerleme görünür", async () => {
    renderPage();
    const [btn] = await screen.findAllByRole("button", { name: /^Yükselt · / });
    fireEvent.click(btn!);
    const dialog = screen.getByRole("alertdialog", { name: /Stadyum yükseltme onayı/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "İnşaatı başlat" }));
    expect(await screen.findByText(/seviye inşaatı sürüyor/)).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "İnşaat ilerlemesi" })).toBeTruthy();
  });

  it("haritada binaya dokununca o tesisin kazancı ve seviyesi gösterilir", async () => {
    renderPage();
    expect(await screen.findByRole("region", { name: "Stadyum" })).toBeTruthy();
    expect(screen.getByText(/Bilet geliri kapasiteyle orantılı/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Altyapı tesisi, \d\. seviye/ }));
    expect(screen.getByRole("region", { name: "Altyapı tesisi" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Stadyum" })).toBeNull();
    const scout = screen.getByRole("button", { name: "Scout ağı, 1. seviye" });
    fireEvent.click(scout);
    expect(scout).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Haftalık aday sayısı değişmez/)).toBeTruthy();
  });

  it("başka kulüpte yükseltme düğmesi yok", async () => {
    renderPage("/clubs/club-2/facilities");
    const map = await screen.findByRole("group", { name: "Kulüp haritası" });
    expect(within(map).getAllByRole("button")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /^Yükselt/ })).toBeNull();
  });
});
