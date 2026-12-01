import type { DivisionMap } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SeasonDivisions } from "@/features/admin/SeasonDivisions";
import { api } from "@/lib/api";
import { clubs, leagueClubIds, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { setMockDivisions } from "@/mocks/divisions";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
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
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
});

/** Lig kulüplerinin ilk 7'si Süper Lig, kalanı 1. Lig (büyüklükler bilerek farklı). */
const split = (): DivisionMap =>
  Object.fromEntries(leagueClubIds().map((id, i) => [id, i < 7 ? "super" : "first"]));

const nameOf = (id: string) => clubs.find((c) => c.id === id)!.name;

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe("iki lig (mock)", () => {
  it("varsayılan tek lig: alan yok, tek tablo", async () => {
    const s = await api.getLeagueStructure({ query: {} });
    expect(s.divisions).toHaveLength(1);
    expect((await api.listClubs()).every((c) => c.division === undefined)).toBe(true);
    const st = await api.getStandings({ query: {} });
    expect(st.division).toBeUndefined();
    expect(st.rows).toHaveLength(leagueClubIds().length);
    expect((await api.adminGetSeasonPlan()).basis).toBe("standings");
  });

  it("iki lig açıkken tablolar, fikstür ve kulüpler lige göre ayrılır", async () => {
    const map = split();
    setMockDivisions(map);
    const s = await api.getLeagueStructure({ query: {} });
    expect(s.divisions.map((d) => d.clubIds.length)).toEqual([7, leagueClubIds().length - 7]);
    const first = await api.getStandings({ query: { division: "first" } });
    expect(first.division).toBe("first");
    expect(first.rows.every((r) => map[r.clubId] === "first")).toBe(true);
    const fx = await api.listFixtures({ query: { division: "super" } });
    expect(fx.length).toBeGreaterThan(0);
    expect(fx.every((f) => map[f.homeClubId] === "super" && map[f.awayClubId] === "super")).toBe(
      true,
    );
    const club = (await api.listClubs()).find((c) => c.id === leagueClubIds()[0]);
    expect(club?.division).toBe("super");
    expect((await api.adminGetSeasonPlan()).basis).toBe("moves");
  });

  it("yeni sezon: geçersiz dağılım 400", async () => {
    const divisions = split();
    for (const id of Object.keys(divisions)) divisions[id] = "super";
    await expect(
      api.adminStartSeason({ body: { startsOn: "2027-08-01", divisions } }),
    ).rejects.toMatchObject({ code: "invalid_divisions" });
  });
});

const renderTable = () =>
  render(
    <QueryClientProvider client={qc()}>
      <MemoryRouter initialEntries={["/fixtures?view=table"]}>
        <FixturesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("puan tablosu ekranı", () => {
  it("tek ligde lig sekmesi yok", async () => {
    renderTable();
    await screen.findByRole("table");
    expect(screen.queryByRole("tablist", { name: "Lig seç" })).toBeNull();
  });

  it("iki ligde sekmeler, bölgeler ve 1. Lig tablosu", async () => {
    const map = split();
    setMockDivisions(map);
    renderTable();
    const tabs = await screen.findByRole("tablist", { name: "Lig seç" });
    // Kendi kulübü (ilk lig kulübü) Süper Lig'de: varsayılan Süper Lig.
    expect(within(tabs).getByRole("tab", { name: "Süper Lig" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByText("1. Lig'e düşer")).toBeInTheDocument();
    fireEvent.click(within(tabs).getByRole("tab", { name: "1. Lig" }));
    expect(await screen.findByText("Süper Lig'e çıkar")).toBeInTheDocument();
    const firstClub = Object.keys(map).find((id) => map[id] === "first")!;
    expect(await screen.findByText(nameOf(firstClub))).toBeInTheDocument();
    const superClub = Object.keys(map).find((id) => map[id] === "super")!;
    expect(screen.queryByText(nameOf(superClub))).toBeNull();
  });
});

function FormHarness() {
  const [two, setTwo] = useState(false);
  const [value, setValue] = useState<DivisionMap | null>(null);
  return <SeasonDivisions two={two} onTwoChange={setTwo} value={value} onChange={setValue} />;
}

describe("yeni sezon formu", () => {
  it("iki lig seçilince öneriyle dolar; dağılım değiştirilir, geçersizse uyarır", async () => {
    render(
      <QueryClientProvider client={qc()}>
        <FormHarness />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "İki lig" }));
    const half = Math.ceil(leagueClubIds().length / 2);
    expect(await screen.findByText(new RegExp(`^Süper Lig: ${half} ·`))).toBeInTheDocument();
    // Süper Lig'i 1 kulübe indir: uyarı çıkar.
    const groups = screen.getAllByRole("group", { name: / ligi$/ });
    let supers = half;
    for (const g of groups) {
      const btn = within(g).getByRole("button", { name: "1. Lig" });
      if (btn.getAttribute("aria-pressed") === "false" && supers > 1) {
        fireEvent.click(btn);
        supers -= 1;
      }
    }
    expect(await screen.findByRole("alert")).toHaveTextContent("Süper Lig'de en az 2 kulüp");
  });
});
