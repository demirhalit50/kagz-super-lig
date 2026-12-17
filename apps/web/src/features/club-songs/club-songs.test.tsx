import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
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
  // jsdom ses çalmaz: önizleme yalnızca durum olarak denenir.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => resetMockSession());

/** MPEG-1 Layer III, 44,1 kHz, 128 kbit/sn kareleri (başlık + sıfır; yalnızca okunur). */
function fakeMp3(seconds: number): Uint8Array<ArrayBuffer> {
  const length = 417;
  const frames = Math.ceil((seconds * 44100) / 1152);
  const out = new Uint8Array(frames * length);
  for (let f = 0; f < frames; f++) out.set([0xff, 0xfb, 0x90, 0x44], f * length);
  return out;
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
const ownId = mockUser.clubId!;

describe("marş ve gol müziği uçları (mock)", () => {
  it("hazır parça seçilir, tür karışmaz, yükleme denetlenir, admin kaldırır", async () => {
    await login();
    expect(await api.getClubSongs({ params: { clubId: ownId } })).toEqual({
      clubId: ownId,
      anthem: null,
      goal: null,
    });
    // Diğer kulüpler hazır parça seçmiş başlar (maçta duyulsun diye).
    const other = await api.getClubSongs({ params: { clubId: "club-2" } });
    expect(other.anthem?.source).toBe("preset");

    await api.setClubSong({
      params: { kind: "anthem" },
      body: { source: "preset", presetId: "hero" },
    });
    await expect(
      api.setClubSong({ params: { kind: "goal" }, body: { source: "preset", presetId: "hero" } }),
    ).rejects.toMatchObject({ status: 400, code: "bad_club_song" });
    await expect(
      api.setClubSong({
        params: { kind: "goal" },
        body: { source: "upload", mp3Base64: bytesToBase64(fakeMp3(17)) },
      }),
    ).rejects.toMatchObject({ message: "Gol müziği en fazla 15 saniye olabilir" });
    const up = await api.setClubSong({
      params: { kind: "goal" },
      body: { source: "upload", mp3Base64: bytesToBase64(fakeMp3(5)) },
    });
    expect(up.goal?.source).toBe("upload");

    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    await expect(
      api.adminRemoveClubSong({
        params: { clubId: ownId, kind: "anthem" },
        body: { reason: "Uygunsuz" },
      }),
    ).rejects.toMatchObject({ status: 404 });
    await api.adminRemoveClubSong({
      params: { clubId: ownId, kind: "goal" },
      body: { reason: "Uygunsuz müzik" },
    });
    expect(await api.getClubSongs({ params: { clubId: ownId } })).toMatchObject({
      anthem: { source: "preset", presetId: "hero" },
      goal: null,
    });
    const log = await api.getAuditLog({ query: {} });
    expect(log.entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(["club.song", "club.song.remove"]),
    );
  });
});

describe("marş ve gol müziği sayfası", () => {
  it("hazır listeden dinlenir ve seçilir; kaldırılır", async () => {
    await login();
    renderAt("/club/songs");
    expect(await screen.findByRole("heading", { name: "Marş ve gol müziği" })).toBeInTheDocument();
    expect(screen.getByText("seçilmedi")).toBeInTheDocument();

    const listen = screen.getByRole("button", { name: "Dinle: Kahraman" });
    fireEvent.click(listen);
    expect(screen.getByRole("button", { name: "Durdur: Kahraman" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Durdur: Kahraman" }));
    expect(screen.getByRole("button", { name: "Dinle: Kahraman" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Seç: Kahraman" }));
    expect(await screen.findByText("Marş: Kahraman")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Hazır marş listesi" });
    expect(within(list).getByText("Seçili")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Marş kaldır" }));
    expect(await screen.findByText("Marş kaldırıldı.")).toBeInTheDocument();
    expect((await api.getClubSongs({ params: { clubId: ownId } })).anthem).toBeNull();
  });

  it("gol müziği yüklenir; kurala uymayan dosyada uyarı", async () => {
    await login();
    renderAt("/club/songs");
    fireEvent.click(await screen.findByRole("radio", { name: "Gol müziği" }));
    expect(screen.getByRole("list", { name: "Hazır gol müziği listesi" })).toBeInTheDocument();

    const input = screen.getByLabelText("Gol müziği için MP3 dosyası");
    fireEvent.change(input, {
      target: { files: [new File(["merhaba"], "gol.mp3", { type: "audio/mpeg" })] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Dosya MP3 değil ya da bozuk.");

    fireEvent.change(input, {
      target: { files: [new File([fakeMp3(18)], "uzun.mp3", { type: "audio/mpeg" })] },
    });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("en fazla 15 saniye"));

    fireEvent.change(input, {
      target: { files: [new File([fakeMp3(6)], "gol.mp3", { type: "audio/mpeg" })] },
    });
    expect(await screen.findByText(/6 sn · \d+ KB/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Yükle$/ }));
    expect(await screen.findByText("Gol müziği yüklendi.")).toBeInTheDocument();
    expect(screen.getByText("Yüklenen dosya")).toBeInTheDocument();
  });

  it("kulüp sayfasında bağlantı ve dinleme; admin yüklenen dosyayı kaldırır", async () => {
    await login();
    await api.setClubSong({
      params: { kind: "anthem" },
      body: { source: "upload", mp3Base64: bytesToBase64(fakeMp3(4)) },
    });
    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    renderAt("/club?bolum=kulup");
    const link = await screen.findByRole("link", { name: /Marş ve gol müziği/ });
    expect(link).toHaveAttribute("href", "/club/songs");
    const card = await screen.findByRole("region", { name: "Marş ve gol müziği" });
    expect(within(card).getByRole("button", { name: "Dinle: Marş, Yüklenen dosya" })).toBeTruthy();

    fireEvent.change(within(card).getByLabelText(/Yüklenen marş dosyasını kaldır/), {
      target: { value: "Uygunsuz müzik" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Marş dosyasını kaldır" }));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Marş ve gol müziği" })).toBeNull(),
    );
  });
});
