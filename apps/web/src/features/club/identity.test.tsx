import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";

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

import { setMockResetInterim } from "@/mocks/divisions";
import { within, waitFor } from "@testing-library/react";

describe("ara dönemde kulüp kimliği (mock API)", () => {
  it("ara dönem değilse kilitli; ara dönemde değişir, yalnızca değişen alanlar kayda düşer", async () => {
    await login();
    expect(await api.getClubIdentity()).toMatchObject({ canChange: false });
    await expect(
      api.updateClubIdentity({ body: { stadiumName: "Yeni Arena" } }),
    ).rejects.toMatchObject({ code: "identity_locked" });

    setMockResetInterim(true);
    expect((await api.getLeagueStructure({ query: {} })).paused).toBe(true);
    const res = await api.updateClubIdentity({
      body: { shortName: "abc", stadiumName: "Yeni Arena" },
    });
    expect(res).toMatchObject({
      canChange: true,
      identity: { shortName: "ABC", stadiumName: "Yeni Arena" },
    });
    await expect(
      api.updateClubIdentity({ body: { stadiumName: "Yeni Arena" } }),
    ).rejects.toMatchObject({ code: "no_changes" });
    const other = clubs.find((c) => c.id !== mockUser.clubId)!;
    await expect(api.updateClubIdentity({ body: { name: other.name } })).rejects.toMatchObject({
      code: "club_name_taken",
    });
  });

  it("ara dönemde arma ve maskot sezonluk hakkı harcamaz", async () => {
    await login();
    setMockResetInterim(true);
    await api.setClubMascot({ body: { kind: "template", animal: "lion" } });
    const second = await api.setClubMascot({ body: { kind: "template", animal: "bear" } });
    expect(second).toMatchObject({ canChange: true });
  });

  it("ekran: ara dönem bandı, kimlik sayfası kaydeder", async () => {
    await login();
    setMockResetInterim(true);
    renderAt("/");
    const band = await screen.findByRole("status", { name: "Lig ara dönemde" });
    expect(within(band).getByRole("link", { name: "Kulüp kimliği" })).toBeTruthy();
    cleanup();

    renderAt("/club/identity");
    const stadium = await screen.findByLabelText("Stadyum adı");
    expect(await screen.findByText(/Lig ara dönemde: adı/)).toBeTruthy();
    fireEvent.change(stadium, { target: { value: "Ara Dönem Arena" } });
    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    expect(await screen.findByText("Kaydedildi.")).toBeTruthy();
    await waitFor(() =>
      expect(clubs.find((c) => c.id === mockUser.clubId)?.stadiumName).toBe("Ara Dönem Arena"),
    );
  });

  it("ekran: ara dönem değilse form kilitli ve bant yok", async () => {
    await login();
    renderAt("/club/identity");
    const save = await screen.findByRole("button", { name: /Kaydet/ });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("status", { name: "Lig ara dönemde" })).toBeNull();
  });
});
