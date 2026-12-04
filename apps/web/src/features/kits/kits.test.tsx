import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { clubKits, defaultClubKits, type MatchLineups } from "@kagz/shared";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { Pitch, WornKitsContext } from "@/features/match/Pitch";
import { api } from "@/lib/api";
import { bytesToBase64 } from "@/lib/png";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";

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

/** Yalnızca imza + IHDR ölçüleri olan sahte PNG (içerik çözülmez). */
function fakePng(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const login = () => api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
const myClub = async () =>
  (await api.getClub({ params: { clubId: (await api.me()).user!.clubId! } })).club;

const template = {
  pattern: "plain",
  sleeveColor: "#FFFFFF",
  collar: "v",
  numberColor: "#000000",
} as const;

describe("kulüp formaları (mock API)", () => {
  it("ilk tasarım hak harcamaz; ikinci değişiklikten sonra şablon kilitlenir, görsel serbest", async () => {
    await login();
    const club = await myClub();
    const start = await api.getKitStatus();
    expect(start.canChange).toBe(true);
    expect(start.kits).toEqual(defaultClubKits(club));

    const away = { ...template, base: "#FFFFFF", patternColor: "#000000" };
    expect(await api.setClubKits({ body: { home: template, away } })).toMatchObject({
      canChange: true,
    });
    const second = await api.setClubKits({ body: { home: { ...template, collar: "polo" }, away } });
    expect(second.canChange).toBe(false);
    expect(second.kits.home).toMatchObject({ collar: "polo", base: club.primaryColor });
    await expect(api.setClubKits({ body: { home: template, away } })).rejects.toMatchObject({
      status: 409,
      code: "kit_change_limit",
    });

    // Görsel hak harcamaz, şablon kilitliyken de yüklenir.
    const png = bytesToBase64(fakePng(512, 512));
    const up = await api.setKitImage({ params: { kind: "away" }, body: { pngBase64: png } });
    expect(up.kits.away.imageUrl).toContain("data:image/png");
    await expect(
      api.setKitImage({
        params: { kind: "home" },
        body: { pngBase64: bytesToBase64(fakePng(64, 64)) },
      }),
    ).rejects.toMatchObject({ status: 400, code: "bad_kit_image" });

    // Admin kaldırınca bir sonraki şablon değişikliği hak harcamaz.
    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    await api.adminRemoveKitImage({
      params: { clubId: club.id, kind: "away" },
      body: { reason: "Uygunsuz görsel" },
    });
    const after = await api.getKitStatus();
    expect(after.kits.away.imageUrl).toBeUndefined();
    expect(after.canChange).toBe(true);
    const log = await api.getAuditLog({ query: {} });
    expect(log.entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(["club.kits", "club.kit.image", "club.kit.image.remove"]),
    );
  });

  it("deplasman zemini iç sahaya çok yakınsa reddedilir", async () => {
    await login();
    const club = await myClub();
    await expect(
      api.setClubKits({
        body: {
          home: template,
          away: { ...template, base: club.primaryColor, patternColor: "#000000" },
        },
      }),
    ).rejects.toMatchObject({ status: 400, code: "kit_too_close" });
  });

  it("maç ayrıntısında giyilen formalar gelir", async () => {
    await login();
    const fixtures = await api.listFixtures({ query: {} });
    const f = fixtures[0]!;
    const detail = await api.getMatch({ params: { fixtureId: f.id } });
    const clubs = await api.listClubs();
    const home = clubs.find((c) => c.id === f.homeClubId)!;
    expect(detail.kits?.home).toEqual(clubKits(home).home);
    expect(detail.kits?.away.base).toMatch(/^#/);
  });
});

describe("forma sayfası", () => {
  it("yaka seçilip iki forma kaydedilir", async () => {
    await login();
    renderAt("/club/kits");
    expect(await screen.findByRole("heading", { name: "Formalar" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "V yaka" }));
    fireEvent.click(screen.getByRole("radio", { name: "Dikey çizgili" }));
    fireEvent.click(screen.getByRole("button", { name: /İki formayı kaydet/ }));
    expect(await screen.findByText("Formalar kaydedildi.")).toBeInTheDocument();
    const s = await api.getKitStatus();
    expect(s.kits.home).toMatchObject({ collar: "v", pattern: "verticalStripes" });
  });

  it("deplasmanda iç sahaya yakın zemin uyarı verir ve kaydı kapatır; istem gösterilir", async () => {
    await login();
    const club = await myClub();
    renderAt("/club/kits");
    fireEvent.click(await screen.findByRole("radio", { name: /Deplasman/ }));
    fireEvent.change(screen.getByLabelText("Zemin rengi: başka renk"), {
      target: { value: club.primaryColor.toLowerCase() },
    });
    expect(await screen.findByText(/çok yakın/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /İki formayı kaydet/ })).toBeDisabled();
    const prompt = screen.getByLabelText<HTMLTextAreaElement>(/hazır istem/);
    expect(prompt.value).toContain("deplasman");
    expect(prompt.value).toContain("512×512");
  });

  it("kulüp sayfasında iki formanın vitrini ve forma bağlantısı", async () => {
    await login();
    renderAt("/club");
    const showcase = await screen.findByRole("region", { name: "Formalar" });
    expect(within(showcase).getByRole("img", { name: "İç saha forması" })).toBeInTheDocument();
    expect(within(showcase).getByRole("img", { name: "Deplasman forması" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("link", { name: /Formalar/ })).toHaveAttribute("href", "/club/kits"),
    );
  });
});

describe("2D maçta giyilen forma", () => {
  it("oyuncular zemin renginde, numaralar numara renginde", () => {
    const kits = defaultClubKits({ primaryColor: "#C62828", secondaryColor: "#FFFFFF" });
    const lineup = Array.from({ length: 11 }, (_, i) => ({
      slot: i,
      playerId: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`,
      name: `O${i}`,
      position: "CM",
      shirtNumber: i + 1,
    }));
    const coords = Array.from({ length: 22 }, (_, i) => i * 10);
    const { container } = render(
      <WornKitsContext.Provider value={{ home: kits.home, away: kits.away }}>
        <Pitch
          frame={{ t: 0, home: coords, away: coords, ball: [0, 0] }}
          lineups={{ home: lineup, away: lineup } as unknown as MatchLineups}
        />
      </WornKitsContext.Provider>,
    );
    const fills = [...container.querySelectorAll("circle[r='17']")].map((c) =>
      c.getAttribute("fill"),
    );
    expect(fills.slice(0, 11).every((f) => f === "#C62828")).toBe(true);
    expect(fills.slice(11).every((f) => f === kits.away.base)).toBe(true);
    const numbers = [...container.querySelectorAll("text")].map((t) => t.getAttribute("fill"));
    expect(numbers).toContain(kits.away.numberColor);
  });
});
