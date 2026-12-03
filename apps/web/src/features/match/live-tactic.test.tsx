import { LiveTacticStatusSchema, type LiveTacticStatus, type PlayerPublic } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import {
  fixtures,
  getResult,
  LIVE_FIXTURE_ID,
  MOCK_PASSWORD,
  mockUser,
  resetLiveOrders,
} from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { buildChange, draftFromStatus, effectLabel, LiveTacticPanel } from "./LiveTactic";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
let players: PlayerPublic[] = [];

beforeAll(async () => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
  players = (await api.getClub({ params: { clubId: mockUser.clubId! } })).players;
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  resetMockSession();
  resetLiveOrders();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetLiveOrders();
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const status = async (): Promise<LiveTacticStatus> =>
  LiveTacticStatusSchema.parse(await api.getLiveTactic({ params: { fixtureId: LIVE_FIXTURE_ID } }));

describe("canlı taktik (mock)", () => {
  it("menajer durumu görür; değişiklik maçı emrin dakikasından sonra değiştirir", async () => {
    const before = await status();
    expect(before).toMatchObject({ open: true, windows: { used: 0, total: 3 } });
    const old = getResult(live).events;
    const out = before.lineup.find((s) => s.slot === 9)!.playerId;
    const incoming = before.bench[0]!;
    const after = await api.liveTactic({
      params: { fixtureId: LIVE_FIXTURE_ID },
      body: {
        substitutions: [{ outPlayerId: out, inPlayerId: incoming }],
        instructions: { ...before.instructions, mentality: 5 },
      },
    });
    expect(after).toMatchObject({ open: false, closedReason: "pending" });
    expect(after.pending?.minute).toBe(before.nextMinute);
    const at = before.nextMinute * 60;
    const now = getResult(live).events;
    const strip = (e: (typeof old)[number]) => ({ ...e, snapshot: null });
    expect(now.filter((e) => e.t < at).map(strip)).toEqual(old.filter((e) => e.t < at).map(strip));
    const sub = now.find((e) => e.type === "substitution" && e.playerId === incoming);
    expect(sub?.targetPlayerId).toBe(out);
    // Bekleyen değişiklik varken yenisi reddedilir.
    await expect(
      api.liveTactic({
        params: { fixtureId: LIVE_FIXTURE_ID },
        body: { instructions: before.instructions },
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("gönderilecek değişiklik yalnızca değişenleri içerir", async () => {
    const s = await status();
    const draft = draftFromStatus(s);
    expect(buildChange(s, draft, [])).toBeNull();
    const out = s.lineup.find((x) => x.slot === 9)!.playerId;
    const sub = { outPlayerId: out, inPlayerId: s.bench[0]! };
    const subbed = {
      ...draft,
      slots: draft.slots.map((id) => (id === out ? sub.inPlayerId : id)),
    };
    // Giren çıkanın yerine geçer: diziliş gönderilmez.
    expect(buildChange(s, subbed, [sub])).toEqual({ substitutions: [sub] });
    const mentality = s.instructions.mentality === 5 ? 4 : 5;
    const ins = {
      ...draft,
      rest: { ...draft.rest, instructions: { ...s.instructions, mentality } },
    };
    expect(buildChange(s, ins, [])).toEqual({ instructions: ins.rest.instructions });
    expect(effectLabel(45)).toBe("devre arasında");
    expect(effectLabel(12)).toBe("13. dakikada");
  });

  it("panel: oyuncu değişikliği ve talimat seçilip gönderilir", async () => {
    const s = await status();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticPanel fixtureId={LIVE_FIXTURE_ID} players={players} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Kalan değişiklik penceresi/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Değişiklik yok" })).toBeDisabled();

    const out = s.lineup.find((x) => x.slot === 9)!.playerId;
    fireEvent.change(screen.getByLabelText("Çıkan"), { target: { value: out } });
    fireEvent.change(screen.getByLabelText("Giren"), { target: { value: s.bench[0] } });
    fireEvent.click(screen.getByRole("button", { name: "Değişikliği ekle" }));
    const subs = screen.getByRole("region", { name: "Oyuncu değişikliği" });
    expect(within(subs).getByText(/↑/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Değişikliği gönder" }));
    expect(await screen.findByText(/devreye girecek/)).toBeInTheDocument();
    const after = await status();
    expect(after.pending?.change.substitutions).toEqual([
      { outPlayerId: out, inPlayerId: s.bench[0] },
    ]);
  });
});
