import {
  FORMATION_LAYOUTS,
  LiveTacticStatusSchema,
  POSITION_LABELS,
  type LiveTacticStatus,
  type PlayerPublic,
} from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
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
import { LiveSubBoard } from "./LiveSubBoard";
import {
  buildChange,
  draftFromStatus,
  effectLabel,
  LiveTacticPanel,
  LiveTacticProvider,
} from "./LiveTactic";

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
    expect(before).toMatchObject({ open: true, windows: { used: 0, total: null } });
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
    // İkinci yarının eklenen süresi: emir dakikası 90'dan sonra da sayar.
    expect(effectLabel(89)).toBe("90. dakikada");
    expect(effectLabel(90)).toBe("90+1. dakikada");
    expect(effectLabel(93)).toBe("90+4. dakikada");
    // Kupa uzatması: eklenen süre 5 ise emir dakikası 95 uzatmanın ilk dakikasıdır.
    expect(effectLabel(94, 5)).toBe("90+5. dakikada");
    expect(effectLabel(95, 5)).toBe("91. dakikada");
    expect(effectLabel(110, 5)).toBe("106. dakikada");
  });

  it("sol pano kondisyonu gösterir: sahadakiler o anki, yedekler maça giriş; %85 altı sarı", async () => {
    const s = await status();
    expect(s.condition).toBeDefined();
    // Sunucunun verdiği değerler (biri yorgun) panoda görünür.
    const tired = s.lineup.find((x) => x.slot === 9)!.playerId;
    const fresh = s.lineup.find((x) => x.slot === 0)!.playerId;
    const benchId = s.bench[0]!;
    const condition = { ...s.condition, [tired]: 48, [fresh]: 91, [benchId]: 77 };
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () =>
        HttpResponse.json({ ...s, condition }),
      ),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveSubBoard arrangement="column" />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const pitch = await screen.findByRole("region", { name: "Sahadakiler" });
    const bench = screen.getByRole("region", { name: "Yedekler" });
    const name = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    const tiredButton = within(pitch).getByRole("button", {
      name: new RegExp(`${name(tired)}, kondisyon %48`),
    });
    expect(within(tiredButton).getByText("%48")).toHaveClass("text-warning");
    const freshButton = within(pitch).getByRole("button", {
      name: new RegExp(`${name(fresh)}, kondisyon %91`),
    });
    expect(within(freshButton).getByText("%91")).not.toHaveClass("text-warning");
    const benchButton = within(bench).getByRole("button", { name: new RegExp(name(benchId)) });
    expect(within(benchButton).getByText("Kondisyon %77")).toBeInTheDocument();
    // 60–85 arası da sarı: oyuncu 85'in altında güç kaybetmeye başlar.
    expect(within(benchButton).getByText("%77")).toHaveClass("text-warning");
    // Her sahadaki ve yedek oyuncunun kondisyonu var.
    expect(within(pitch).getAllByText(/^%\d+$/)).toHaveLength(s.lineup.length);
    expect(within(bench).getAllByText(/^%\d+$/)).toHaveLength(s.bench.length);
  });

  it("sol pano sahadakilerin maç puanını gösterir; puanı olmayanda ve yedeklerde etiket yok", async () => {
    const s = await status();
    const good = s.lineup.find((x) => x.slot === 9)!.playerId;
    const poor = s.lineup.find((x) => x.slot === 4)!.playerId;
    const ok = s.lineup.find((x) => x.slot === 6)!.playerId;
    const none = s.lineup.find((x) => x.slot === 0)!.playerId;
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () =>
        HttpResponse.json({ ...s, rating: { [good]: 7.4, [poor]: 5.6, [ok]: 6.3 } }),
      ),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveSubBoard arrangement="column" />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const pitch = await screen.findByRole("region", { name: "Sahadakiler" });
    const bench = screen.getByRole("region", { name: "Yedekler" });
    const name = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    // Puan düğmenin adında ve etiketinde; renkler rapordaki gibi (7+ yeşil, 6 altı kırmızı).
    const goodButton = within(pitch).getByRole("button", {
      name: new RegExp(`${name(good)}, kondisyon %\\d+, maç puanı 7\\.4$`),
    });
    expect(within(goodButton).getByText("7.4")).toHaveClass("bg-success");
    const poorButton = within(pitch).getByRole("button", {
      name: new RegExp(`${name(poor)}.*, maç puanı 5\\.6$`),
    });
    expect(within(poorButton).getByText("5.6")).toHaveClass("bg-danger");
    const okButton = within(pitch).getByRole("button", { name: new RegExp(`${name(ok)}.*6\\.3$`) });
    expect(within(okButton).getByText("6.3")).not.toHaveClass("bg-success", "bg-danger");
    // 10 dakikadan az oynayan: etiket yok, adında da geçmez.
    const noneButton = within(pitch).getByRole("button", { name: new RegExp(name(none)) });
    expect(noneButton).not.toHaveAccessibleName(/maç puanı/);
    expect(within(pitch).getAllByText(/^\d\.\d$/)).toHaveLength(3);
    expect(within(pitch).getByText("Ondalıklı sayı = maç puanı")).toBeInTheDocument();
    // Yedekler oynamadı: puan yok.
    expect(within(bench).queryByText(/^\d\.\d$/)).not.toBeInTheDocument();
  });

  it("sol pano: eski sunucu puan göndermezse puan etiketi ve açıklaması yok", async () => {
    const { rating: _rating, ...old } = await status();
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () => HttpResponse.json(old)),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveSubBoard arrangement="column" />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const pitch = await screen.findByRole("region", { name: "Sahadakiler" });
    expect(within(pitch).queryByText("Ondalıklı sayı = maç puanı")).not.toBeInTheDocument();
    expect(within(pitch).queryByText(/^\d\.\d$/)).not.toBeInTheDocument();
    expect(within(pitch).getAllByText(/^%\d+$/)).toHaveLength(old.lineup.length);
  });

  it("Taktik penceresi rollerde kondisyonu gösterir; %85 altı sarı", async () => {
    const s = await status();
    const tired = s.lineup.find((x) => x.slot === 9)!.playerId;
    const fresh = s.lineup.find((x) => x.slot === 0)!.playerId;
    const condition = { ...s.condition, [tired]: 52, [fresh]: 88 };
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () =>
        HttpResponse.json({ ...s, condition }),
      ),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveTacticPanel fixtureId={LIVE_FIXTURE_ID} players={players} />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const name = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    const roleItem = async (id: string) =>
      (await screen.findByRole("radiogroup", { name: new RegExp(`${name(id)}: rol`) })).closest(
        "li",
      )!;
    const tiredItem = await roleItem(tired);
    expect(within(tiredItem).getByText("Kondisyon %52")).toBeInTheDocument();
    expect(within(tiredItem).getByText("%52").parentElement).toHaveClass("text-warning");
    const freshItem = await roleItem(fresh);
    expect(within(freshItem).getByText("%88").parentElement).not.toHaveClass("text-warning");
    expect(screen.getByText("% = oyuncunun şu anki kondisyonu.")).toBeInTheDocument();
  });

  it("durum o ana kadarki maç puanını verir: ilk 10 dakikada yok, sonra sahadaki herkeste", async () => {
    // Mock maç sayfa açılmadan 1 dakika önce başladı: henüz kimse 10 dakika oynamadı.
    const early = await status();
    expect(early.rating).toEqual({});
    // 10 dakika sonra (1x'te yaklaşık 30. maç dakikası) ilk 11'in hepsinin puanı var.
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 10 * 60_000);
    try {
      const s = await status();
      const starters = new Set(getResult(live).lineups[s.side].map((p) => p.playerId));
      const onPitch = s.lineup.map((x) => x.playerId).filter((id) => starters.has(id));
      expect(onPitch.length).toBeGreaterThan(0);
      for (const id of onPitch) {
        expect(s.rating?.[id]).toBeGreaterThanOrEqual(1);
        expect(s.rating?.[id]).toBeLessThanOrEqual(10);
      }
      // Yalnızca kendi takımı: rakibin oyuncuları listede yok.
      const other = s.side === "home" ? "away" : "home";
      for (const p of getResult(live).lineups[other])
        expect(s.rating?.[p.playerId]).toBeUndefined();
    } finally {
      clock.mockRestore();
    }
  });

  it("Taktik penceresi rollerde maç puanını gösterir; puanı olmayanda tire", async () => {
    const s = await status();
    const good = s.lineup.find((x) => x.slot === 9)!.playerId;
    const poor = s.lineup.find((x) => x.slot === 4)!.playerId;
    const none = s.lineup.find((x) => x.slot === 0)!.playerId;
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () =>
        HttpResponse.json({ ...s, rating: { [good]: 7.4, [poor]: 5.6 } }),
      ),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveTacticPanel fixtureId={LIVE_FIXTURE_ID} players={players} />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const name = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    const roleItem = async (id: string) =>
      (await screen.findByRole("radiogroup", { name: new RegExp(`${name(id)}: rol`) })).closest(
        "li",
      )!;
    // Puan rozeti "Puanlar" panelindeki renklerle: 7+ yeşil, 6 altı kırmızı.
    const goodBadge = within(await roleItem(good)).getByLabelText("Maç puanı 7.4");
    expect(goodBadge).toHaveTextContent("7.4");
    expect(goodBadge).toHaveClass("text-success");
    expect(within(await roleItem(poor)).getByLabelText("Maç puanı 5.6")).toHaveClass("text-danger");
    // Kondisyon aynı satırda durmaya devam eder.
    expect(within(await roleItem(good)).getByText(/^Kondisyon %\d+$/)).toBeInTheDocument();
    // 10 dakikadan az oynayan: tire.
    expect(within(await roleItem(none)).getByText("Henüz maç puanı yok")).toBeInTheDocument();
    expect(screen.getAllByText("Henüz maç puanı yok")).toHaveLength(s.lineup.length - 2);
    expect(
      screen.getByText(
        "Ondalıklı sayı = o ana kadarki maç puanı; 10 dakikadan az oynayanın puanı yok.",
      ),
    ).toBeInTheDocument();
  });

  it("eski sunucu puan göndermezse Taktik penceresinde puan sütunu ve açıklaması yok", async () => {
    const { rating: _rating, ...old } = await status();
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () => HttpResponse.json(old)),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveTacticPanel fixtureId={LIVE_FIXTURE_ID} players={players} />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("% = oyuncunun şu anki kondisyonu.")).toBeInTheDocument();
    expect(screen.queryByText("Henüz maç puanı yok")).not.toBeInTheDocument();
    expect(screen.queryByText(/Ondalıklı sayı/)).not.toBeInTheDocument();
  });

  it("sol pano: sahadaki oyuncu ve yedek seçilip değiştirilir, Taktik penceresi aynı taslağı görür", async () => {
    const s = await status();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveSubBoard arrangement="column" />
          <LiveTacticPanel fixtureId={LIVE_FIXTURE_ID} players={players} />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const pitch = await screen.findByRole("region", { name: "Sahadakiler" });
    const bench = screen.getByRole("region", { name: "Yedekler" });
    expect(screen.getAllByRole("button", { name: "Değişiklik yok" })[0]).toBeDisabled();
    // Pencere sınırı yok; oyuncu değişikliği kalan hak olarak yazılır ("0/5" değil).
    expect(screen.getAllByText(/Taktik değişikliği sınırsız/).length).toBeGreaterThan(0);
    const left = s.substitutions.max - s.substitutions.used;
    expect(
      screen.getAllByText((_, el) =>
        new RegExp(`^Kalan oyuncu değişikliği:? ${left} ?/ ?${s.substitutions.max}$`).test(
          el?.textContent?.trim() ?? "",
        ),
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/Kalan değişiklik penceresi/)).toBeNull();

    const full = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    const out = s.lineup.find((x) => x.slot === 9)!.playerId;
    const incoming = s.bench[0]!;
    expect(within(pitch).getAllByRole("button")).toHaveLength(s.lineup.length);
    expect(within(bench).getAllByRole("button")).toHaveLength(s.bench.length);

    const pick = () => {
      fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(out)) }));
      fireEvent.click(within(bench).getByRole("button", { name: new RegExp(full(incoming)) }));
    };
    pick();
    // Giren oyuncu sahada çıkanın yerinde, yedeklerden düştü; sıra iki yerde de görünür.
    expect(
      within(pitch).getByRole("button", { name: new RegExp(`${full(incoming)}, oyuna girecek`) }),
    ).toBeDisabled();
    expect(within(bench).queryByRole("button", { name: new RegExp(full(incoming)) })).toBeNull();
    expect(screen.getAllByRole("list", { name: "Sıradaki değişiklikler" })).toHaveLength(2);

    // Geri alınır, yeniden yapılır.
    fireEvent.click(screen.getAllByRole("button", { name: /^Geri al/ })[0]!);
    expect(screen.queryByRole("list", { name: "Sıradaki değişiklikler" })).toBeNull();
    expect(within(bench).getByRole("button", { name: new RegExp(full(incoming)) })).toBeEnabled();
    pick();

    fireEvent.click(screen.getAllByRole("button", { name: "Değişikliği gönder" })[0]!);
    expect((await screen.findAllByText(/devreye girecek/)).length).toBeGreaterThan(0);
    const after = await status();
    expect(after.pending?.change?.substitutions).toEqual([
      { outPlayerId: out, inPlayerId: incoming },
    ]);
    // Bekleyen değişiklik varken seçim kapalı.
    expect(within(bench).getAllByRole("button")[0]).toBeDisabled();
  });

  it("diziliş aynı panodan tek dokunuşla değişir; araya kırmızı kart girince hazırlık silinmez", async () => {
    const s = await status();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveSubBoard arrangement="column" />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const strip = await screen.findByRole("group", { name: "Diziliş" });
    const target = s.formation === "4-3-3" ? "4-4-2" : "4-3-3";
    expect(within(strip).getByRole("button", { name: s.formation })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const full = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    const pitch = screen.getByRole("region", { name: "Sahadakiler" });
    const bench = screen.getByRole("region", { name: "Yedekler" });
    const out = s.lineup.find((x) => x.slot === 9)!.playerId;
    const incoming = s.bench[0]!;
    // Önce yedek, sonra çıkacak oyuncu: sıra önemli değil.
    fireEvent.click(within(bench).getByRole("button", { name: new RegExp(full(incoming)) }));
    fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(out)) }));
    fireEvent.click(within(strip).getByRole("button", { name: target }));
    expect(within(pitch).getByText(target)).toBeInTheDocument();

    const sent = s.lineup.find((x) => x.slot === 4)!.playerId;
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () =>
        HttpResponse.json({
          ...s,
          lineup: s.lineup.filter((x) => x.playerId !== sent),
          sentOff: [sent],
        }),
      ),
    );
    await act(() => qc.invalidateQueries());
    expect(await within(pitch).findByRole("button", { name: /yuvası: boş/ })).toBeInTheDocument();
    expect(within(strip).getByRole("button", { name: target })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(pitch).getByRole("button", { name: new RegExp(`${full(incoming)}, oyuna girecek`) }),
    ).toBeInTheDocument();
  });

  it("sol pano: kırmızı kartla boşalan yuvaya ve başka oyuncunun yerine taşınır (hak harcamadan)", async () => {
    const s = await status();
    // 4. yuvadaki oyuncu atıldı, değişiklik hakkı da bitti.
    const sent = s.lineup.find((x) => x.slot === 4)!.playerId;
    const red: LiveTacticStatus = {
      ...s,
      lineup: s.lineup.filter((x) => x.playerId !== sent),
      sentOff: [sent],
      substitutions: { ...s.substitutions, used: s.substitutions.max },
    };
    server.use(
      http.get(`/api/matches/${LIVE_FIXTURE_ID}/live/tactic`, () => HttpResponse.json(red)),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LiveTacticProvider fixtureId={LIVE_FIXTURE_ID} players={players}>
          <LiveSubBoard arrangement="column" />
        </LiveTacticProvider>
      </QueryClientProvider>,
    );
    const pitch = await screen.findByRole("region", { name: "Sahadakiler" });
    const full = (id: string) => {
      const p = players.find((x) => x.id === id)!;
      return `${p.firstName} ${p.lastName}`;
    };
    const empty = () => within(pitch).getByRole("button", { name: /yuvası: boş/ });
    expect(empty()).toBeDisabled();
    const mover = s.lineup.find((x) => x.slot === 7)!.playerId;
    fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(mover)) }));
    expect(empty()).toBeEnabled();
    fireEvent.click(empty());
    // Oyuncu boş yuvaya geçti; boşluk onun eski yerine kaydı. Gönderilecek bir değişiklik var.
    const layout = FORMATION_LAYOUTS[s.formation];
    expect(
      within(pitch).getByRole("button", {
        name: new RegExp(`^${POSITION_LABELS[layout[4]!.position]}: ${full(mover)}`),
      }),
    ).toBeInTheDocument();
    expect(empty()).toHaveAccessibleName(
      new RegExp(`^${POSITION_LABELS[layout[7]!.position]} yuvası: boş`),
    );
    expect(screen.queryByRole("button", { name: "Değişiklik yok" })).toBeNull();

    // İki saha oyuncusu yer değiştirir; kaleci kalede kalır.
    const a = s.lineup.find((x) => x.slot === 9)!.playerId;
    const b = s.lineup.find((x) => x.slot === 2)!.playerId;
    const keeper = s.lineup.find((x) => x.slot === 0)!.playerId;
    fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(a)) }));
    fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(b)) }));
    expect(
      within(pitch).getByRole("button", {
        name: new RegExp(`^${POSITION_LABELS[layout[2]!.position]}: ${full(a)}`),
      }),
    ).toBeInTheDocument();
    fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(a)) }));
    fireEvent.click(within(pitch).getByRole("button", { name: new RegExp(full(keeper)) }));
    expect(
      within(pitch).getByRole("button", {
        name: new RegExp(`^${POSITION_LABELS[layout[0]!.position]}: ${full(keeper)}`),
      }),
    ).toBeInTheDocument();
  });
});
