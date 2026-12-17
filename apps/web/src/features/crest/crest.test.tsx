import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { bytesToBase64, checkCrestImage, readPngSize } from "@/lib/png";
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
function fakePng(width: number, height: number, extra = 0): Uint8Array {
  const b = new Uint8Array(33 + extra);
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

describe("PNG kontrolü", () => {
  it("imza, ölçü ve boyut", () => {
    expect(readPngSize(fakePng(512, 512))).toEqual({ width: 512, height: 512 });
    expect(checkCrestImage(fakePng(512, 512))).toBeNull();
    expect(checkCrestImage(fakePng(256, 256))).toBe("wrong_size");
    expect(checkCrestImage(fakePng(512, 512, 400 * 1024))).toBe("too_big");
    expect(checkCrestImage(new TextEncoder().encode("<svg></svg> uzun bir metin dosyası"))).toBe(
      "not_png",
    );
  });
});

describe("kulüp arması (mock API)", () => {
  it("ilk seçim hakkı harcamaz; sezonda bir değişiklikten sonra kilitlenir", async () => {
    await login();
    expect(await api.getCrestStatus()).toMatchObject({ crest: null, canChange: true });
    const first = await api.setClubCrest({
      body: { kind: "template", shape: "shield", symbol: "star" },
    });
    expect(first).toMatchObject({ canChange: true, nextChangeSeason: null });

    const second = await api.setClubCrest({
      body: { kind: "image", pngBase64: bytesToBase64(fakePng(512, 512)) },
    });
    expect(second.crest?.kind).toBe("image");
    expect(second.canChange).toBe(false);
    expect(second.nextChangeSeason).toBeGreaterThan(0);

    await expect(
      api.setClubCrest({ body: { kind: "template", shape: "round", symbol: "ball" } }),
    ).rejects.toMatchObject({ status: 409, code: "crest_change_limit" });

    const me = await api.me();
    const club = await api.getClub({ params: { clubId: me.user!.clubId! } });
    expect(club.club.crest?.kind).toBe("image");
  });

  it("kurala uymayan PNG reddedilir; admin kaldırınca yeniden seçilebilir", async () => {
    await login();
    await expect(
      api.setClubCrest({ body: { kind: "image", pngBase64: bytesToBase64(fakePng(100, 100)) } }),
    ).rejects.toMatchObject({ status: 400, code: "bad_crest_image" });

    await api.setClubCrest({ body: { kind: "template", shape: "shield", symbol: "star" } });
    await api.setClubCrest({
      body: { kind: "image", pngBase64: bytesToBase64(fakePng(512, 512)) },
    });
    await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
    const clubId = (await api.me()).user!.clubId!;
    await api.adminRemoveCrest({ params: { clubId }, body: { reason: "Uygunsuz görsel" } });
    expect(await api.getCrestStatus()).toMatchObject({ crest: null, canChange: true });
    const log = await api.getAuditLog({ query: {} });
    expect(log.entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(["club.crest", "club.crest.remove"]),
    );
  });
});

describe("arma sayfası", () => {
  it("şablon seçilip kaydedilir ve kulüp rozetinde görünür", async () => {
    await login();
    renderAt("/club/crest");
    expect(await screen.findByRole("heading", { name: "Kulüp arması" })).toBeInTheDocument();
    expect(screen.getByText(/Henüz arman yok/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Altıgen" }));
    fireEvent.click(screen.getByRole("radio", { name: "Taç" }));
    fireEvent.click(screen.getByRole("button", { name: /Armayı kaydet/ }));
    expect(await screen.findByText("Arma kaydedildi.")).toBeInTheDocument();

    const status = await api.getCrestStatus();
    expect(status.crest).toEqual({ kind: "template", shape: "hexagon", symbol: "crown" });
  });

  it("yükleme sekmesi istemi gösterir; PNG olmayan dosyada uyarı verir", async () => {
    await login();
    renderAt("/club/crest");
    fireEvent.click(await screen.findByRole("radio", { name: "Kendi tasarımım" }));
    const prompt = screen.getByLabelText<HTMLTextAreaElement>(/hazır istem/);
    expect(prompt.value).toContain("512×512");

    const file = new File(["merhaba"], "arma.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/PNG dosyası seç/), { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Dosya PNG değil.");
    expect(screen.queryByRole("button", { name: /Armayı yükle/ })).not.toBeInTheDocument();
  });

  it("kulüp sayfasında arma bağlantısı ve armalı rozet", async () => {
    await login();
    await api.setClubCrest({ body: { kind: "template", shape: "round", symbol: "bolt" } });
    renderAt("/club?bolum=kulup");
    const link = await screen.findByRole("link", { name: /Kulüp arması/ });
    expect(link).toHaveAttribute("href", "/club/crest");
    await waitFor(() => {
      const main = screen.getByRole("main");
      expect(within(main).getAllByRole("img", { name: "BOM" }).length).toBeGreaterThan(0);
    });
  });
});
