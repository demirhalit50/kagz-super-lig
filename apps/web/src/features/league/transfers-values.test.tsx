import {
  PLAYER_VALUES_PAGE_DEFAULT,
  PlayerValuesPageSchema,
  TRANSFERS_PAGE_DEFAULT,
  TRANSFER_KIND_LABELS,
  TransfersPageSchema,
  type Transfer,
} from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { clubs, leagueClubIds, MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { playerValues, recentTransfers } from "@/mocks/transfers";
import { youthSquad } from "@/mocks/youth";
import { FixturesPage } from "@/pages/FixturesPage";
import { feeLabel, groupDeals } from "./RecentTransfers";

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

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const renderLeague = (entry: string) =>
  render(
    <QueryClientProvider client={qc()}>
      <MemoryRouter initialEntries={[entry]}>
        <FixturesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
/** Bütün sıralama (uç en çok 200 satır döner; sayfa sayfa toplanır). */
const allValues = () => {
  const out = [];
  for (;;) {
    const page = playerValues({ limit: 200, offset: out.length });
    out.push(...page.players);
    if (page.players.length === 0 || out.length >= page.total) return out;
  }
};
const everyone = () =>
  leagueClubIds().reduce(
    (n, id) => n + (playersByClub.get(id)?.length ?? 0) + youthSquad(id, false).players.length,
    0,
  );

describe("oyuncu değer sıralaması (mock uç)", () => {
  it("şemaya uyar; bütün lig oyuncuları değere göre sıralı, sayfa sayfa", async () => {
    const first = await api.getPlayerValues({ query: {} });
    expect(PlayerValuesPageSchema.safeParse(first).success).toBe(true);
    expect(first.total).toBe(everyone());
    expect(first.players).toHaveLength(Math.min(first.total, PLAYER_VALUES_PAGE_DEFAULT));
    expect(first.players.map((p) => p.rank)).toEqual(first.players.map((_, i) => i + 1));
    for (let i = 1; i < first.players.length; i++) {
      expect(first.players[i - 1]!.value).toBeGreaterThanOrEqual(first.players[i]!.value);
    }
    const next = await api.getPlayerValues({ query: { offset: PLAYER_VALUES_PAGE_DEFAULT } });
    expect(next.players[0]!.rank).toBe(PLAYER_VALUES_PAGE_DEFAULT + 1);
  });

  it("mevki ve kulüp süzgeci sırayı değiştirmez; hatalı sorgu 400", async () => {
    const all = allValues();
    const keepers = await api.getPlayerValues({ query: { position: "GK" } });
    expect(keepers.players.length).toBeGreaterThan(0);
    for (const p of keepers.players) {
      expect(p.position).toBe("GK");
      expect(all.find((x) => x.playerId === p.playerId)?.rank).toBe(p.rank);
    }
    const own = await api.getPlayerValues({ query: { clubId: mockUser.clubId! } });
    expect(own.players.every((p) => p.clubId === mockUser.clubId)).toBe(true);
    expect(own.players.some((p) => p.squad === "paf")).toBe(true);
    await expect(api.getPlayerValues({ query: { limit: 0 } })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("son transferler (mock uç)", () => {
  it("şemaya uyar; en yeniden eskiye, sayfa sayfa; kulüp süzgeci", async () => {
    const first = await api.getTransfers({ query: {} });
    expect(TransfersPageSchema.safeParse(first).success).toBe(true);
    expect(first.total).toBeGreaterThan(TRANSFERS_PAGE_DEFAULT);
    expect(first.transfers).toHaveLength(TRANSFERS_PAGE_DEFAULT);
    for (let i = 1; i < first.transfers.length; i++) {
      expect(first.transfers[i - 1]!.at >= first.transfers[i]!.at).toBe(true);
    }
    const rest = await api.getTransfers({ query: { offset: TRANSFERS_PAGE_DEFAULT } });
    expect(rest.transfers).toHaveLength(first.total - TRANSFERS_PAGE_DEFAULT);
    const ids = [...first.transfers, ...rest.transfers].map((t) => t.id);
    expect(new Set(ids).size).toBe(first.total);
    // Her tür örnek veride var.
    const kinds = new Set([...first.transfers, ...rest.transfers].map((t) => t.kind));
    expect([...kinds].sort()).toEqual(["auction", "loan", "sale", "trade"]);

    const own = await api.getTransfers({ query: { clubId: mockUser.clubId!, limit: 100 } });
    expect(own.transfers.length).toBeGreaterThan(0);
    expect(
      own.transfers.every(
        (t) => t.toClubId === mockUser.clubId || t.fromClubId === mockUser.clubId,
      ),
    ).toBe(true);
  });

  it("takasın satırları tek anlaşmada toplanır; bedel etiketi", () => {
    const { transfers } = recentTransfers({ limit: 100 });
    const deals = groupDeals(transfers);
    expect(deals.flat()).toHaveLength(transfers.length);
    const swap = deals.find((d) => d[0]!.kind === "trade")!;
    expect(swap).toHaveLength(2);
    expect(swap[0]!.toClubId).toBe(swap[1]!.fromClubId);
    expect(swap.every((t) => t.fee === null)).toBe(true);

    const row = (kind: Transfer["kind"], fee: number | null) => ({ kind, fee });
    expect(feeLabel(row("auction", 1_250_000))).toBe(formatMoney(1_250_000));
    expect(feeLabel(row("sale", 0))).toBe("Bedelsiz");
    expect(feeLabel(row("loan", 0))).toBe("Bedelsiz kiralık");
    expect(feeLabel(row("trade", null))).toBeNull();
  });
});

describe("lig sayfası › Değerler › Oyuncular ve Transferler", () => {
  it("Oyuncular sekmesi sıralı listeyi gösterir; daha fazla ve mevki süzgeci çalışır", async () => {
    const all = allValues();
    renderLeague("/fixtures?view=values");
    fireEvent.click(await screen.findByRole("tab", { name: "Oyuncular" }));
    const list = await screen.findByRole("list", { name: "Oyuncu değerleri" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(PLAYER_VALUES_PAGE_DEFAULT);
    const top = all[0]!;
    const topClub = clubs.find((c) => c.id === top.clubId)!.name;
    const link = within(list).getByRole("link", {
      name: `1. ${top.name}, ${topClub}, değeri ${formatMoney(top.value)}`,
    });
    expect(link.getAttribute("href")).toBe(`/players/${top.playerId}`);

    fireEvent.click(screen.getByRole("button", { name: "Daha fazla oyuncu" }));
    await screen.findByRole("link", { name: new RegExp(`^${PLAYER_VALUES_PAGE_DEFAULT + 1}\\. `) });
    expect(
      within(screen.getByRole("list", { name: "Oyuncu değerleri" })).getAllByRole("listitem"),
    ).toHaveLength(Math.min(all.length, PLAYER_VALUES_PAGE_DEFAULT * 2));

    // Mevki süzgeci: yalnızca kaleciler, sıra numarası lig sırası olarak kalır.
    const keepers = all.filter((p) => p.position === "GK");
    fireEvent.change(screen.getByLabelText("Mevki"), { target: { value: "GK" } });
    await screen.findByText(`${keepers.length} oyuncudan ${keepers.length} tanesi gösteriliyor.`);
    const items = within(screen.getByRole("list", { name: "Oyuncu değerleri" })).getAllByRole(
      "listitem",
    );
    expect(items).toHaveLength(keepers.length);
    expect(
      within(items[0]!).getByRole("link", { name: new RegExp(`^${keepers[0]!.rank}\\. `) }),
    ).toBeTruthy();
  });

  it("Transferler sekmesi anlaşmaları gösterir; kulüp süzgeci ve daha eski transferler çalışır", async () => {
    const { transfers, total } = recentTransfers({ limit: 100 });
    renderLeague("/fixtures?view=values&list=transfers");
    const list = await screen.findByRole("list", { name: "Son transferler" });
    const shown = transfers.slice(0, TRANSFERS_PAGE_DEFAULT);
    expect(within(list).getAllByRole("listitem")).toHaveLength(groupDeals(shown).length);
    const first = shown[0]!;
    const card = within(list).getAllByRole("listitem")[0]!;
    expect(within(card).getByText(TRANSFER_KIND_LABELS[first.kind])).toBeTruthy();
    expect(within(card).getByRole("link", { name: first.player.name }).getAttribute("href")).toBe(
      `/players/${first.player.playerId}`,
    );
    expect(within(card).getByText(first.toClubName)).toBeTruthy();
    expect(within(card).getByText(`Değeri ${formatMoney(first.valueThen)}`)).toBeTruthy();
    expect(
      screen.getByText(`${total} transferden ${TRANSFERS_PAGE_DEFAULT} tanesi gösteriliyor.`),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Daha eski transferler" }));
    await screen.findByText(`${total} transferden ${total} tanesi gösteriliyor.`);
    expect(screen.queryByRole("button", { name: "Daha eski transferler" })).toBeNull();

    // Kulüp süzgeci: yalnızca o kulübün aldıkları ve verdikleri.
    const own = recentTransfers({ clubId: mockUser.clubId!, limit: 100 });
    fireEvent.change(screen.getByLabelText("Kulüp"), { target: { value: mockUser.clubId! } });
    await screen.findByText(
      `${own.total} transferden ${own.transfers.length} tanesi gösteriliyor.`,
    );
    expect(
      within(screen.getByRole("list", { name: "Son transferler" })).getAllByRole("listitem"),
    ).toHaveLength(groupDeals(own.transfers).length);
  });

  it("parası olan takasta para ve ödeyen kulüp anlaşmanın başında bir kez görünür", async () => {
    const { transfers } = recentTransfers({ limit: 100 });
    const paid = transfers.find((t) => t.dealMoney !== null)!;
    expect(paid).toBeDefined();
    const payer = clubs.find((c) => c.id === paid.dealMoney!.payerClubId)!.name;
    renderLeague("/fixtures?view=values&list=transfers");
    await screen.findByRole("list", { name: "Son transferler" });
    if (transfers.indexOf(paid) >= TRANSFERS_PAGE_DEFAULT) {
      fireEvent.click(screen.getByRole("button", { name: "Daha eski transferler" }));
    }
    const amount = await screen.findByText(formatMoney(paid.dealMoney!.amount), {
      selector: "strong",
    });
    expect(amount.parentElement!.textContent).toContain(`${payer} öder`);
  });
});
