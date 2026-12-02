import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockGuest, mockUser } from "@/mocks/data";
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

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Admin kulüpsüz menajer daveti üretir; kişi şifresini belirler (oturum ona geçer). */
async function newManagerWithoutClub() {
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
  const inv = await api.adminCreateInvite({
    body: { email: "can@kagz.local", displayName: "Can" },
  });
  return inv.token;
}

const body = {
  name: "Anadolu Aslanları",
  shortName: "ANA",
  stadiumName: "Aslan Arena",
  primaryColor: "#C62828",
  secondaryColor: "#FFFFFF",
  kitPattern: "verticalStripes" as const,
};

describe("kulüp kurma (mock API)", () => {
  it("kulüpsüz menajer kulübünü kurar; kadro lig ortalamasına yakın, sonraki sezon katılır", async () => {
    const token = await newManagerWithoutClub();
    await api.acceptInvite({ params: { token }, body: { password: "yenisifre123" } });
    const created = await api.createClub({ body });
    expect(created.club).toMatchObject({
      name: "Anadolu Aslanları",
      shortName: "ANA",
      ownerName: "Can",
      isBot: false,
      kitPattern: "verticalStripes",
    });
    expect(created.club.joinsSeason).toBeGreaterThan(1);
    expect(created.playerCount).toBeGreaterThanOrEqual(18);
    expect((await api.me()).user?.clubId).toBe(created.club.id);

    await expect(api.createClub({ body: { ...body, name: "Başka" } })).rejects.toMatchObject({
      status: 409,
      code: "user_has_club",
    });
  });

  it("aynı ad ya da kısaltma alınamaz; misafir kulüp kuramaz", async () => {
    const token = await newManagerWithoutClub();
    await api.acceptInvite({ params: { token }, body: { password: "yenisifre123" } });
    const taken = (await api.listClubs())[1]!;
    await expect(
      api.createClub({ body: { ...body, shortName: taken.shortName.toLowerCase() } }),
    ).rejects.toMatchObject({ status: 409, code: "club_name_taken" });

    await api.login({ body: { email: mockGuest.email, password: MOCK_PASSWORD } });
    await expect(api.createClub({ body })).rejects.toMatchObject({
      status: 403,
      code: "guest_cannot_own_club",
    });
  });
});

describe("kulüp kurma ekranı", () => {
  it("davetle gelen kulüpsüz menajer kulüp kurma ekranına gider ve kulübünü kurar", async () => {
    const token = await newManagerWithoutClub();
    await api.logout();
    renderAt(`/invite/${token}`);
    fireEvent.change(await screen.findByLabelText(/^(Yeni )?[Şş]ifre$/), {
      target: { value: "yenisifre123" },
    });
    fireEvent.change(screen.getByLabelText("Şifre tekrar"), { target: { value: "yenisifre123" } });
    fireEvent.click(screen.getByRole("button", { name: /Şifremi kaydet/ }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/create-club"));

    fireEvent.change(await screen.findByLabelText("Kulüp adı"), { target: { value: body.name } });
    fireEvent.change(screen.getByLabelText("Kısaltma"), { target: { value: "ana" } });
    fireEvent.change(screen.getByLabelText("Stadyum adı"), { target: { value: body.stadiumName } });
    fireEvent.click(screen.getByRole("button", { name: "Ana renk: #C62828" }));
    fireEvent.click(screen.getByRole("radio", { name: /Çapraz şerit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Kulübü kur/ }));

    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/club"));
    const me = await api.me();
    const club = await api.getClub({ params: { clubId: me.user!.clubId! } });
    expect(club.club).toMatchObject({
      shortName: "ANA",
      primaryColor: "#C62828",
      kitPattern: "sash",
    });
  });

  it("form: kısa kısaltma ve aynı iki renk reddedilir", async () => {
    const token = await newManagerWithoutClub();
    await api.acceptInvite({ params: { token }, body: { password: "yenisifre123" } });
    renderAt("/create-club");
    fireEvent.change(await screen.findByLabelText("Kulüp adı"), { target: { value: body.name } });
    fireEvent.change(screen.getByLabelText("Kısaltma"), { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText("Stadyum adı"), { target: { value: body.stadiumName } });
    fireEvent.click(screen.getByRole("button", { name: /Kulübü kur/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Kısaltma 2–4 harf");

    fireEvent.change(screen.getByLabelText("Kısaltma"), { target: { value: "ANA" } });
    fireEvent.click(screen.getByRole("button", { name: "Ana renk: #FFFFFF" }));
    fireEvent.click(screen.getByRole("button", { name: /Kulübü kur/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("İki renk farklı");
  });
});
