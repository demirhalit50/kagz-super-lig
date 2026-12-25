import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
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

describe("kulüp maskotu ve sloganı (mock API)", () => {
  it("maskot: ilk seçim ücretsiz, sonra sezonda bir kez; slogan istendiği an değişir", async () => {
    await login();
    expect(await api.getMascotStatus()).toMatchObject({ mascot: null, canChange: true });
    await api.setClubMascot({ body: { kind: "template", animal: "lion", name: "Aslan Ali" } });
    const second = await api.setClubMascot({ body: { kind: "template", animal: "bear" } });
    expect(second).toMatchObject({ mascot: { animal: "bear" }, canChange: false });
    await expect(
      api.setClubMascot({ body: { kind: "template", animal: "fox" } }),
    ).rejects.toMatchObject({ status: 409, code: "mascot_change_limit" });

    expect(await api.setClubSlogan({ body: { slogan: "Ya hep ya hiç" } })).toEqual({
      slogan: "Ya hep ya hiç",
    });
    expect(await api.setClubSlogan({ body: { slogan: "" } })).toEqual({ slogan: null });
    const club = await api.getClub({ params: { clubId: mockUser.clubId! } });
    expect(club.club.mascot).toEqual({ kind: "template", animal: "bear" });
    expect(club.club.slogan).toBeUndefined();
  });

  it("maskot sayfası: hayvan ve ad seçilip kaydedilir", async () => {
    await login();
    renderAt("/club/mascot");
    fireEvent.click(await screen.findByRole("radio", { name: "Kartal" }));
    fireEvent.change(screen.getByLabelText(/Maskotun adı/), { target: { value: "Kartal Kerem" } });
    fireEvent.click(screen.getByRole("button", { name: /Maskotu kaydet/ }));
    expect(await screen.findByText("Maskot kaydedildi.")).toBeInTheDocument();
    expect((await api.getMascotStatus()).mascot).toEqual({
      kind: "template",
      animal: "eagle",
      name: "Kartal Kerem",
    });
  });

  it("kulüp sayfası: başka kulübün maskotu ve sloganı görünür; menajer sloganını yazar", async () => {
    await login();
    const other = clubs.find((c) => c.id !== mockUser.clubId && c.slogan)!;
    renderAt(`/clubs/${other.id}?bolum=kulup`);
    expect(await screen.findByText(`“${other.slogan}”`)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sloganı düzenle" })).not.toBeInTheDocument();
    cleanup();

    renderAt("/club?bolum=kulup");
    fireEvent.click(await screen.findByRole("button", { name: "Sloganı düzenle" }));
    fireEvent.change(screen.getByLabelText("Slogan"), { target: { value: "Durmak yok" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect(await screen.findByText("“Durmak yok”")).toBeInTheDocument();
  });
});
