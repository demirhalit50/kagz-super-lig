import { YOUTH_MAX_AGE } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { ContractPanelInner, ExpiringContractsWarning } from "./ContractPanel";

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
const other = clubs.find((c) => c.id !== clubId)!;
const wages = async () => (await api.getClubFinance({ params: { clubId } })).wages;

function renderWith(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("sözleşme ve satış (mock)", () => {
  it("son sezondaki oyuncu yenilenir; maaş ve süre güncellenir, ikinci kez yenilenmez", async () => {
    const w = (await wages()).find((x) => x.contractSeasonsLeft === 1)!;
    expect(w.renewal).not.toBeNull();
    const r = await api.renewContract({ params: { clubId, playerId: w.playerId } });
    expect(r.wage.salary).toBe(w.renewal!.salary);
    expect(r.wage.contractSeasonsLeft).toBe(1 + w.renewal!.seasons);
    expect(r.wage.renewal).toBeNull();
    await expect(
      api.renewContract({ params: { clubId, playerId: w.playerId } }),
    ).rejects.toMatchObject({ status: 409, code: "not_renewable" });
  });

  it("serbest bırakınca tazminat bütçeden düşer ve oyuncu kadrodan çıkar", async () => {
    const before = await api.getClubFinance({ params: { clubId } });
    const w = before.wages[0]!;
    const r = await api.releasePlayer({ params: { clubId, playerId: w.playerId } });
    expect(r.compensation).toBe(w.releaseCost);
    expect(r.summary.budget).toBe(before.summary.budget - w.releaseCost!);
    expect((await wages()).some((x) => x.playerId === w.playerId)).toBe(false);
    const club = await api.getClub({ params: { clubId } });
    expect(club.players.some((p) => p.id === w.playerId)).toBe(false);
  });

  it("havuza konan oyuncu açık artırmada görünür, bırakılamaz; açık dönemde geri alınamaz", async () => {
    const w = (await wages())[1]!;
    const { lot } = await api.listPlayer({ params: { clubId, playerId: w.playerId } });
    expect(lot.sellerClubId).toBe(clubId);
    expect((await api.getAuction()).lots.some((l) => l.player.id === w.playerId)).toBe(true);
    expect((await wages()).find((x) => x.playerId === w.playerId)?.listed).toBe(true);
    await expect(
      api.listPlayer({ params: { clubId, playerId: w.playerId } }),
    ).rejects.toMatchObject({ code: "already_listed" });
    await expect(
      api.releasePlayer({ params: { clubId, playerId: w.playerId } }),
    ).rejects.toMatchObject({ code: "player_listed" });
    await expect(
      api.unlistPlayer({ params: { clubId, playerId: w.playerId } }),
    ).rejects.toMatchObject({ code: "listing_started" });
  });

  it("kadro 18'in altına inmez; başkasının oyuncusuna dokunulamaz", async () => {
    const squad = playersByClub.get(clubId)!;
    for (const p of squad.slice(0, squad.length - 18)) {
      await api.releasePlayer({ params: { clubId, playerId: p.id } });
    }
    const last = playersByClub.get(clubId)![0]!;
    await expect(
      api.releasePlayer({ params: { clubId, playerId: last.id } }),
    ).rejects.toMatchObject({ code: "squad_too_small" });
    await expect(api.listPlayer({ params: { clubId, playerId: last.id } })).rejects.toMatchObject({
      code: "squad_too_small",
    });

    const theirs = playersByClub.get(other.id)![0]!;
    await expect(
      api.releasePlayer({ params: { clubId: other.id, playerId: theirs.id } }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      api.renewContract({ params: { clubId, playerId: theirs.id } }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("panel: yenile seçilince yeni maaş yazılır, onaylayınca yenilenir", async () => {
    const w = (await wages()).find((x) => x.contractSeasonsLeft === 1)!;
    renderWith(<ContractPanelInner clubId={clubId} playerId={w.playerId} />);
    expect(await screen.findByText("Sözleşme bitiyor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sözleşmeyi yenile" }));
    expect(screen.getByText(/Yeni maaş/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText("Sözleşme yenilendi.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Sözleşme bitiyor")).toBeNull());
  });

  it("panel: havuza koyunca serbest bırakma ve geri alma (açık dönemde) gizlenir", async () => {
    const w = (await wages())[2]!;
    renderWith(<ContractPanelInner clubId={clubId} playerId={w.playerId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Transfer havuzuna koy" }));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText("Transfer havuzunda")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Serbest bırak" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Havuzdan geri al" })).toBeNull();
  });

  it("lige direkt satış: fiyat bütçeye girer, oyuncu kadrodan çıkar; havuzdaki satılamaz", async () => {
    const before = await api.getClubFinance({ params: { clubId } });
    const [w, listed] = before.wages as [(typeof before.wages)[0], (typeof before.wages)[0]];
    expect(w.quickSalePrice).toBeGreaterThan(0);
    const r = await api.sellPlayer({ params: { clubId, playerId: w.playerId } });
    expect(r.price).toBe(w.quickSalePrice);
    expect(r.summary.budget).toBe(before.summary.budget + w.quickSalePrice!);
    expect((await wages()).some((x) => x.playerId === w.playerId)).toBe(false);
    const tx = (await api.getClubFinance({ params: { clubId } })).transactions[0]!;
    expect(tx).toMatchObject({ kind: "transferSale", amount: w.quickSalePrice });

    await api.listPlayer({ params: { clubId, playerId: listed.playerId } });
    expect((await wages()).find((x) => x.playerId === listed.playerId)?.quickSalePrice).toBe(
      undefined,
    );
    await expect(
      api.sellPlayer({ params: { clubId, playerId: listed.playerId } }),
    ).rejects.toMatchObject({ code: "player_listed" });
    const theirs = playersByClub.get(other.id)![0]!;
    await expect(
      api.sellPlayer({ params: { clubId: other.id, playerId: theirs.id } }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("panel: lige sat seçilince fiyat yazılır, onaylayınca satış sonucu kalır", async () => {
    const w = (await wages())[3]!;
    renderWith(<ContractPanelInner clubId={clubId} playerId={w.playerId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Lige sat" }));
    expect(screen.getByText(/Oyuncu hemen lige satılır/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(await screen.findByText(/Oyuncu lige satıldı; bütçene/)).toBeTruthy();
    expect((await wages()).some((x) => x.playerId === w.playerId)).toBe(false);
  });

  it("dolgu genç A takımda da 21'i geçmeden lige satılamaz; panel nedenini yazar", async () => {
    const filler = (await api.getYouthSquad({ params: { clubId } })).players.find(
      (y) => y.isFiller && y.player.age <= YOUTH_MAX_AGE,
    )!;
    const playerId = filler.player.id;
    await api.moveSquadPlayer({ params: { clubId, playerId }, body: { to: "first" } });
    const w = (await wages()).find((x) => x.playerId === playerId)!;
    expect(w.youthFiller).toBe(true);
    expect(w.quickSalePrice).toBeUndefined();
    await expect(api.sellPlayer({ params: { clubId, playerId } })).rejects.toMatchObject({
      status: 409,
      code: "youth_filler",
    });

    renderWith(<ContractPanelInner clubId={clubId} playerId={playerId} />);
    expect(await screen.findByText("Dolgu genç")).toBeTruthy();
    expect(screen.getByText(/21 yaşını geçmeden lige satılamaz/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Lige sat" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Serbest bırak" }));
    expect(screen.getByText(/dolgu genç havuza düşmez/)).toBeTruthy();
  });

  it("kulüp uyarısı sözleşmesi biten oyuncuları listeler", async () => {
    const expiring = (await wages()).filter((x) => x.contractSeasonsLeft === 1);
    renderWith(<ExpiringContractsWarning clubId={clubId} />);
    expect(
      await screen.findByText(`${expiring.length} oyuncunun sözleşmesi bu sezon bitiyor`),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: expiring[0]!.name })).toBeTruthy();
  });
});
