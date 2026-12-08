import { TRADE_MAX_VALUE_GAP, tradeValueGapOk, type PlayerPublic } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { adminCloseWindow } from "@/mocks/auction";
import { clubs, MOCK_PASSWORD, MOCK_TRADE_PARTNER_ID, mockUser, playersByClub } from "@/mocks/data";
import { addTransaction, listedPlayers, mockBasePrice } from "@/mocks/economy";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { acceptTrade } from "@/mocks/trades";
import { PlayerPage } from "@/pages/PlayerPage";
import { TradePage } from "@/pages/TradePage";
import { tradePerspective } from "./trade-utils";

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

const clubId = mockUser.clubId!;
const partnerId = MOCK_TRADE_PARTNER_ID;
const bot = clubs.find((c) => c.isBot)!;
const price = (p: PlayerPublic) => mockBasePrice(p.currentAbility, p.age);
const squad = (id: string) => playersByClub.get(id)!;
const name = (p: PlayerPublic) => `${p.firstName} ${p.lastName}`;

/** Kulübün kadrosundan değeri verilen oyuncuya en yakın oyuncu. */
const closestTo = (target: PlayerPublic, inClub: string) =>
  [...squad(inClub)].sort(
    (a, b) => Math.abs(price(a) - price(target)) - Math.abs(price(b) - price(target)),
  )[0]!;

/** Karşı kulübün bir oyuncusu ve kendi kadrondan değeri ona en yakın oyuncu. */
function fairPair(index = 5) {
  const theirs = squad(partnerId)[index]!;
  const mine = closestTo(theirs, clubId);
  expect(tradeValueGapOk(price(mine), price(theirs), TRADE_MAX_VALUE_GAP)).toBe(true);
  return { mine, theirs };
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/trades" element={<TradePage />} />
          <Route path="/players/:playerId" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("takas (mock)", () => {
  it("tahta: iki A takımı, karşı kulübün maaşı gizli; bot kulüp ve kendi kulübün olmaz", async () => {
    const board = await api.getTradeBoard({ params: { clubId, partnerClubId: partnerId } });
    expect(board.window.open).toBe(true);
    expect(board.own.players).toHaveLength(squad(clubId).length);
    expect(board.own.players.every((p) => p.salary !== null)).toBe(true);
    expect(board.partner.players.every((p) => p.salary === null)).toBe(true);
    for (const partnerClubId of [bot.id, clubId]) {
      await expect(api.getTradeBoard({ params: { clubId, partnerClubId } })).rejects.toMatchObject({
        status: 409,
        code: "invalid_partner",
      });
    }
    await expect(api.listClubTrades({ params: { clubId: partnerId } })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("gönderme kuralları; geçerli teklif bekler, geri çekilir", async () => {
    const { mine, theirs } = fairPair();
    const send = (body: Partial<Parameters<typeof api.proposeTrade>[0]["body"]>) =>
      api.proposeTrade({
        params: { clubId },
        body: {
          receiverClubId: partnerId,
          offeredPlayerIds: [mine.id],
          requestedPlayerIds: [theirs.id],
          ...body,
        },
      });
    await expect(send({ offeredPlayerIds: [] })).rejects.toMatchObject({ code: "value_gap" });
    await expect(send({ receiverClubId: bot.id })).rejects.toMatchObject({
      code: "invalid_partner",
    });
    await expect(send({ requestedPlayerIds: [squad(bot.id)[0]!.id] })).rejects.toMatchObject({
      code: "player_unavailable",
    });
    await expect(send({ offeredPlayerIds: [], requestedPlayerIds: [] })).rejects.toMatchObject({
      status: 400,
    });
    listedPlayers.add(mine.id);
    await expect(send({})).rejects.toMatchObject({ code: "player_listed" });
    listedPlayers.delete(mine.id);

    const trade = await send({});
    expect(trade).toMatchObject({ status: "pending", proposerClubId: clubId });
    expect(trade.values).toEqual({ proposer: price(mine), receiver: price(theirs) });
    const p = tradePerspective(trade, clubId);
    expect(p.give.map((x) => x.player.id)).toEqual([mine.id]);
    expect(p.get[0]).toMatchObject({ basePrice: price(theirs) });
    expect(p.get[0]!.salary).toBeGreaterThan(0);

    const withdrawn = await api.withdrawTrade({ params: { clubId, tradeId: trade.id } });
    expect(withdrawn.status).toBe("withdrawn");
    await expect(
      api.withdrawTrade({ params: { clubId, tradeId: trade.id } }),
    ).rejects.toMatchObject({ code: "not_pending" });
  });

  it("gelen teklif kabul: oyuncular yer değiştirir, haber düşer, oyuncunun diğer teklifi düşer", async () => {
    const { trades } = await api.listClubTrades({ params: { clubId } });
    const incoming = trades.find((t) => t.receiverClubId === clubId && t.status === "pending")!;
    expect(incoming).toBeTruthy();
    const myPlayer = incoming.receiverPlayers[0]!.player;
    const theirPlayer = incoming.proposerPlayers[0]!.player;
    // Aynı oyuncuyu içeren kendi teklifim: kabulden sonra düşer.
    const rival = await api.proposeTrade({
      params: { clubId },
      body: {
        receiverClubId: partnerId,
        offeredPlayerIds: [myPlayer.id],
        requestedPlayerIds: [theirPlayer.id],
      },
    });
    await expect(api.acceptTrade({ params: { clubId, tradeId: rival.id } })).rejects.toMatchObject({
      status: 403,
    });

    const accepted = await api.acceptTrade({ params: { clubId, tradeId: incoming.id } });
    expect(accepted.status).toBe("accepted");
    expect(squad(clubId).some((p) => p.id === theirPlayer.id)).toBe(true);
    expect(squad(partnerId).some((p) => p.id === myPlayer.id)).toBe(true);
    const shirts = squad(clubId)
      .map((p) => p.shirtNumber)
      .filter((n) => n !== null);
    expect(new Set(shirts).size).toBe(shirts.length);

    const after = await api.listClubTrades({ params: { clubId } });
    expect(after.trades.find((t) => t.id === rival.id)?.status).toBe("cancelled");
    const news = await api.listNews({ query: { kind: "headline" } });
    expect(news.items[0]).toMatchObject({ title: expect.stringContaining("Takas:") });
    expect(news.items[0]!.playerIds).toEqual(expect.arrayContaining([myPlayer.id, theirPlayer.id]));
  });

  it("doğrudan satış: para kabulde kesintisiz geçer", async () => {
    const theirs = squad(partnerId)[3]!;
    const amount = price(theirs);
    const before = (await api.getClubFinance({ params: { clubId } })).summary.budget;
    const trade = await api.proposeTrade({
      params: { clubId },
      body: {
        receiverClubId: partnerId,
        offeredPlayerIds: [],
        requestedPlayerIds: [theirs.id],
        money: { amount, payer: "proposer" },
      },
    });
    expect(trade.values).toEqual({ proposer: amount, receiver: amount });
    const r = acceptTrade(partnerId, trade.id);
    expect(r.ok).toBe(true);
    const fin = await api.getClubFinance({ params: { clubId } });
    expect(fin.summary.budget).toBe(before - amount);
    expect(fin.transactions.find((t) => t.kind === "transferPurchase")?.amount).toBe(-amount);
    // Bütçe eriyince aynı türden teklif gönderilemez.
    addTransaction(clubId, {
      id: "test-drain",
      at: new Date().toISOString(),
      kind: "investment",
      amount: -fin.summary.budget,
      description: "Test",
    });
    const next = squad(partnerId)[4]!;
    await expect(
      api.proposeTrade({
        params: { clubId },
        body: {
          receiverClubId: partnerId,
          offeredPlayerIds: [],
          requestedPlayerIds: [next.id],
          money: { amount: price(next), payer: "proposer" },
        },
      }),
    ).rejects.toMatchObject({ code: "insufficient_funds" });
  });

  it("dönem kapanınca açık teklifler düşer, yeni teklif gönderilemez", async () => {
    expect(adminCloseWindow().ok).toBe(true);
    const { trades, window } = await api.listClubTrades({ params: { clubId } });
    expect(window).toEqual({ open: false, endsAt: null });
    expect(trades.every((t) => t.status === "expired")).toBe(true);
    const { mine, theirs } = fairPair();
    await expect(
      api.proposeTrade({
        params: { clubId },
        body: {
          receiverClubId: partnerId,
          offeredPlayerIds: [mine.id],
          requestedPlayerIds: [theirs.id],
        },
      }),
    ).rejects.toMatchObject({ code: "window_closed" });
  });
});

describe("takas ekranı", () => {
  it("oyuncu sayfasından gelince oyuncu seçili; değer dengelenince teklif gönderilir", async () => {
    const { mine, theirs } = fairPair();
    renderAt(`/trades?club=${partnerId}&player=${theirs.id}`);
    const send = await screen.findByRole("button", { name: "Teklifi gönder" });
    const wanted = await screen.findByRole("list", { name: /^İstediklerin/ });
    expect(within(wanted).getByRole("button", { name: new RegExp(name(theirs)) })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(send).toBeDisabled();
    expect(screen.getByText("Küçük taraf büyüğün en az %70'i olmalı.")).toBeInTheDocument();

    const give = screen.getByRole("list", { name: "Vereceklerin" });
    fireEvent.click(within(give).getByRole("button", { name: new RegExp(name(mine)) }));
    expect(screen.getByText(/Değerler dengeli/)).toBeInTheDocument();
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);

    expect(await screen.findByRole("status")).toHaveTextContent("Teklif gönderildi");
    const outgoing = await screen.findByRole("list", { name: "Giden teklifler" });
    expect(within(outgoing).getByText(name(theirs))).toBeInTheDocument();
    expect(within(outgoing).getByRole("button", { name: "Geri çek" })).toBeInTheDocument();
  });

  it("gelen teklif iki adımda kabul edilir ve geçmişe düşer", async () => {
    renderAt("/trades");
    const incoming = await screen.findByRole("list", { name: "Gelen teklifler" });
    // İlk kart takas teklifi (en yeni); altında tohumlanan kiralama teklifi.
    const card = incoming.children[0] as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Kabul et" }));
    expect(within(card).getByText(/takas hemen gerçekleşir/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Evet, kabul et" }));
    const history = await screen.findByRole("list", { name: "Geçmiş teklifler" });
    expect(within(history).getByText("Kabul edildi")).toBeInTheDocument();
    const left = screen.getByRole("list", { name: "Gelen teklifler" });
    expect(left.children).toHaveLength(1);
    expect(within(left).getByText("Kiralık")).toBeInTheDocument();
  });

  it("gelen kiralama kabul edilince süren kiralamalarda ve kadroda Kiralık etiketiyle", async () => {
    const before = await api.listClubTrades({ params: { clubId } });
    const loan = before.trades.find((t) => t.kind === "loan" && t.status === "pending")!;
    const player = loan.proposerPlayers[0]!.player;
    renderAt("/trades");
    const incoming = await screen.findByRole("list", { name: "Gelen teklifler" });
    const card = incoming.children[1] as HTMLElement;
    expect(within(card).getByText("Kiralık")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Kabul et" }));
    expect(within(card).getByText(/sezon sonuna kadar/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Evet, kabul et" }));
    const loans = await screen.findByRole("list", { name: "Süren kiralamalar" });
    expect(within(loans).getByText(name(player))).toBeInTheDocument();
    const after = await api.getClub({ params: { clubId } });
    const moved = after.players.find((p) => p.id === player.id)!;
    expect(moved.loan).toEqual({ fromClubId: partnerId, untilSeason: 1 });
    // Kiralık oyuncu takasa konamaz.
    await expect(
      api.proposeTrade({
        params: { clubId },
        body: { receiverClubId: partnerId, offeredPlayerIds: [player.id], requestedPlayerIds: [] },
      }),
    ).rejects.toMatchObject({ code: "player_on_loan" });
  });

  it("kiralık teklif: yaşı büyük oyuncu reddedilir, genç oyuncu gönderilir", async () => {
    const old = squad(partnerId).find((p) => p.age > 23)!;
    await expect(
      api.proposeTrade({
        params: { clubId },
        body: {
          kind: "loan",
          receiverClubId: partnerId,
          offeredPlayerIds: [],
          requestedPlayerIds: [old.id],
        },
      }),
    ).rejects.toMatchObject({ code: "loan_too_old" });
    renderAt(`/trades?club=${partnerId}`);
    fireEvent.click(await screen.findByRole("button", { name: "Kiralık" }));
    const pick = await screen.findByRole("list", { name: /Kiralamak istediklerin/ });
    fireEvent.click(within(pick).getAllByRole("button")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Kiralama teklifini gönder" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Teklif gönderildi");
    const after = await api.listClubTrades({ params: { clubId } });
    expect(after.trades.some((t) => t.kind === "loan" && t.proposerClubId === clubId)).toBe(true);
  });

  it("dönem kapalıyken gönder düğmesi kapalı", async () => {
    adminCloseWindow();
    renderAt("/trades");
    expect(await screen.findByRole("button", { name: "Teklifi gönder" })).toBeDisabled();
    expect(
      screen.getByText("Takas yalnızca transfer dönemi açıkken gönderilir."),
    ).toBeInTheDocument();
  });

  it("oyuncu sayfası: menajerli kulübün oyuncusunda takas bağlantısı var, bot kulüpte yok", async () => {
    const theirs = squad(partnerId)[0]!;
    renderAt(`/players/${theirs.id}`);
    const link = await screen.findByRole("link", { name: "Takas teklif et" });
    expect(link).toHaveAttribute("href", `/trades?club=${partnerId}&player=${theirs.id}`);
    cleanup();
    renderAt(`/players/${squad(bot.id)[0]!.id}`);
    await screen.findByText(name(squad(bot.id)[0]!), { exact: false });
    expect(screen.queryByRole("link", { name: "Takas teklif et" })).toBeNull();
  });
});
