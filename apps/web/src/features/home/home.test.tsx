import type { Fixture } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockGuest, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { awardsNotice } from "@/features/awards/AwardsPrompt";
import { goalOfWeekNotice } from "@/features/goal-of-week/GoalOfWeekPrompt";
import { seasonGoalPending } from "@/features/season-goal/SeasonGoal";
import { nextFixtureOf } from "./HomeHub";
import { pendingCount, pendingRoutes, type HomePending } from "./HomeTodos";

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
beforeEach(() => resetMockSession());

function renderHome(path = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const fx = (id: string, status: Fixture["status"], at: string, home = "a", away = "b") =>
  ({ id, homeClubId: home, awayClubId: away, status, scheduledAt: at }) as Fixture;

describe("sıradaki maç seçimi", () => {
  it("oynanmamış ve ertelenmemiş en erken maç", () => {
    const list = [
      fx("1", "played", "2026-01-01T18:00:00Z"),
      fx("2", "postponed", "2026-01-02T18:00:00Z"),
      fx("3", "scheduled", "2026-01-05T18:00:00Z"),
      fx("4", "locked", "2026-01-04T18:00:00Z", "c", "a"),
      fx("5", "scheduled", "2026-01-03T18:00:00Z", "c", "d"),
    ];
    expect(nextFixtureOf(list, "a")?.id).toBe("4");
    expect(nextFixtureOf(list, "z")).toBeUndefined();
  });
});

describe("ana sayfa merkez ekranı", () => {
  it("menajer: maç günü kartı, hazırlık, hızlı erişim ve mini tablo", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    const me = await api.me();
    const club = await api.getClub({ params: { clubId: me.user!.clubId! } });
    renderHome();

    const card = await screen.findByRole(
      "link",
      { name: `${club.club.name}, kulübüm` },
      { timeout: 5000 },
    );
    expect(card).toHaveAttribute("href", "/club");
    expect(await within(card).findByText(/€/)).toBeInTheDocument();

    // Kulüp ve sıradaki maç tek kartta: iki takımın sırası, hazırlık kutuları, taktik düğmesi.
    const hero = screen.getByRole("region", { name: "Maç günü" });
    expect(await within(hero).findAllByText(/\d+\. sıra · \d+ P/)).toHaveLength(2);
    const ready = within(hero).getByRole("list", { name: "Maç hazırlığı" });
    for (const label of ["Taktik", "Eksiğin", "Rakipte eksik"]) {
      expect(within(ready).getByText(label)).toBeInTheDocument();
    }
    const tacticLink = within(hero).getByRole("link", { name: /Taktiği (düzenle|gör)/ });
    expect(tacticLink).toHaveAttribute("href", "/tactic");

    const quick = screen.getByRole("navigation", { name: "Hızlı erişim" });
    for (const label of ["Antrenman", "Finans", "Arma", "İşlem kaydı"]) {
      expect(within(quick).getByRole("link", { name: new RegExp(label) })).toBeInTheDocument();
    }

    const search = within(quick).getByRole("searchbox", { name: "Kısayol ara" });
    fireEvent.change(search, { target: { value: "islem kaydi" } });
    expect(within(quick).getByRole("link", { name: /İşlem kaydı/ })).toBeInTheDocument();
    expect(within(quick).queryByRole("link", { name: /Antrenman/ })).toBeNull();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(within(quick).getByRole("link", { name: /Antrenman/ })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Tüm tablo/ })).toHaveAttribute(
      "href",
      "/fixtures?view=table",
    );
    // Tabloda kendi sıranın çevresi: 5 satır (başlık gizli), biri senin kulübün.
    const table = screen.getByRole("list", { name: "Puan tablosu" });
    const rows = within(table).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(within(table).getByText(club.club.name)).toBeInTheDocument();
    // CI makinesi yavaş: çok sorgulu ekran testi.
  }, 15_000);

  it("misafir: kulüp kartı ve kulübe özel kısayollar yok", async () => {
    await api.login({ body: { email: mockGuest.email, password: MOCK_PASSWORD } });
    renderHome();
    const quick = await screen.findByRole("navigation", { name: "Hızlı erişim" });
    expect(within(quick).queryByRole("link", { name: /Antrenman/ })).not.toBeInTheDocument();
    expect(within(quick).getByRole("link", { name: /Haberler/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Maç günü" })).not.toBeInTheDocument();
  });
});

describe("yapılacaklar ve kısayol grupları", () => {
  const none: HomePending = {
    pressLeft: 0,
    expiring: 0,
    seasonGoal: null,
    goalOfWeek: null,
    awards: null,
    trades: 0,
  };

  it("bekleyen işler sayılır; oy ve hedef bekleyen sayfalar işaretlenir", () => {
    expect(pendingCount(none)).toBe(0);
    const some: HomePending = {
      ...none,
      pressLeft: 2,
      expiring: 3,
      seasonGoal: { reward: 100 },
      goalOfWeek: "oylama açık",
    };
    // Basın toplantısının iki sorusu tek iştir.
    expect(pendingCount(some)).toBe(4);
    expect([...pendingRoutes(some)].sort()).toEqual(["/goal-of-week", "/season-goal"]);
    expect([...pendingRoutes({ ...none, awards: "eksik oy" })]).toEqual(["/awards"]);
  });

  it("haftanın golü, ödüller ve sezon hedefi: bekleyen ile bilgi ayrılır", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    const gow = (await api.getGoalOfWeek()).current;
    const open = goalOfWeekNotice(gow)!;
    expect(open.pending).toBe(gow!.status === "open" && !gow!.myVoteId);
    // Oy verilince iş biter, satır bilgiye döner.
    expect(goalOfWeekNotice({ ...gow!, status: "open", myVoteId: gow!.candidates[0]!.id })).toEqual(
      expect.objectContaining({ pending: false }),
    );
    expect(goalOfWeekNotice({ ...gow!, status: "closed" })!.pending).toBe(false);
    expect(goalOfWeekNotice(undefined)).toBeNull();

    const awards = await api.getSeasonAwards({ query: {} });
    expect(awardsNotice({ ...awards, status: "notStarted" })).toBeNull();
    const voting = awardsNotice({
      ...awards,
      status: "voting",
      awards: awards.awards.map((a) => ({ ...a, myVoteId: null })),
    });
    if (awards.awards.some((a) => a.candidates.length > 0)) expect(voting!.pending).toBe(true);

    const goals = await api.getSeasonGoals({ query: {} });
    const clubId = mockUser.clubId!;
    const picked = goals.goals.some((g) => g.clubId === clubId);
    expect(seasonGoalPending(goals, clubId) !== null).toBe(
      goals.selectionOpen && !!goals.options && !picked,
    );
    expect(seasonGoalPending(goals, null)).toBeNull();
  });

  it("menajer: yapılacaklar listesi; basın toplantısı satırı pencereyi açar", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    renderHome();
    const todos = await screen.findByRole(
      "region",
      { name: /Seni bekleyenler/ },
      { timeout: 5000 },
    );
    const row = await within(todos).findByRole("button", { name: /Basın toplantısı/ });
    expect(row).toHaveAccessibleName(/3 soru bekliyor/);
    // Sorular sayfada değil: yalnızca pencerede.
    expect(screen.queryByRole("button", { name: "Cevabı ver" })).not.toBeInTheDocument();
    expect(
      await within(todos).findByRole("link", { name: /oyuncunun sözleşmesi bitiyor/ }),
    ).toHaveAttribute("href", "/club");

    fireEvent.click(row);
    const dialog = screen.getByRole("dialog", { name: "Basın toplantısı" });
    expect(within(dialog).getAllByRole("button", { name: "Cevabı ver" })).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }, 15_000);

  it("/?press=1 basın toplantısı penceresini açık getirir (taktik ekranındaki özet)", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    renderHome("/?press=1");
    expect(
      await screen.findByRole("dialog", { name: "Basın toplantısı" }, { timeout: 5000 }),
    ).toBeInTheDocument();
  }, 15_000);

  it("kısayollar gruplu: grup düğmesi seçilen grubu gösterir", async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    renderHome();
    const quick = await screen.findByRole("navigation", { name: "Hızlı erişim" });
    const club = await within(quick).findByRole("button", { name: "Kulüp" }, { timeout: 5000 });
    await vi.waitFor(() => expect(club).toHaveAttribute("aria-pressed", "true"));
    const league = within(quick).getByRole("button", { name: /^Lig/ });
    fireEvent.click(league);
    expect(league).toHaveAttribute("aria-pressed", "true");
    expect(club).toHaveAttribute("aria-pressed", "false");
    // Seçili grup görünür, öbürleri telefonda gizlenir (geniş ekranda hepsi açık).
    expect(within(quick).getByRole("region", { name: "Lig" })).not.toHaveClass("hidden");
    expect(within(quick).getByRole("region", { name: "Kulüp" })).toHaveClass("hidden", "md:block");
  }, 15_000);
});

describe("ana sayfa hata durumu", () => {
  it('fikstür yüklenemezse "maç yok" yerine hata gösterir', async () => {
    await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
    server.use(
      http.get("*/api/fixtures", () =>
        HttpResponse.json({ error: { code: "internal", message: "test" } }, { status: 500 }),
      ),
    );
    renderHome();
    expect(await screen.findByText(/Veri yüklenemedi/)).toBeInTheDocument();
    expect(screen.queryByText("Planlanmış maç yok.")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Maç günü" })).not.toBeInTheDocument();
  });
});
