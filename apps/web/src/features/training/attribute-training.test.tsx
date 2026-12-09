import { displayAttribute } from "@/lib/attribute-scale";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PlayerPublic } from "@kagz/shared";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { mockAttributeTraining } from "@/mocks/attribute-training";
import { MOCK_PASSWORD, mockUser, playersByClub } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AttributeTrainingSection, abilityLabel, trainableGroups } from "./AttributeTraining";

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
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const clubId = mockUser.clubId!;

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AttributeTrainingSection clubId={clubId} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("özellik antrenmanı: kurallar", () => {
  it("saha oyuncusu kalecilik çalışmaz; 20'deki özellik listede yok", () => {
    const outfield = playersByClub.get(clubId)!.find((p) => p.position !== "GK")!;
    const p: PlayerPublic = structuredClone(outfield);
    p.attributes.physical.pace = 20;
    const groups = trainableGroups(p);
    expect(groups.map((g) => g.label)).toEqual(["Teknik", "Zihinsel", "Fiziksel"]);
    expect(groups.find((g) => g.label === "Fiziksel")!.keys).not.toContain("pace");
    const keeper = playersByClub.get(clubId)!.find((p) => p.position === "GK")!;
    expect(trainableGroups(keeper).map((g) => g.label)).toContain("Kalecilik");
  });

  it("puan ve oyuncu sınırı, kalecilik ve başka kulüp sunucudaki gibi reddedilir", async () => {
    const busy = new Set(mockAttributeTraining(clubId).programs.map((x) => x.playerId));
    const [a, b, c] = playersByClub
      .get(clubId)!
      .filter((p) => p.position !== "GK" && !busy.has(p.id));
    // Başta 3 puan kullanımda (mock'taki hazır antrenman).
    await expect(
      api.saveAttributeTraining({
        params: { clubId, playerId: a!.id },
        body: { attribute: "passing", points: 4 },
      }),
    ).rejects.toMatchObject({ status: 409, code: "not_enough_points" });
    await expect(
      api.saveAttributeTraining({
        params: { clubId, playerId: a!.id },
        body: { attribute: "reflexes", points: 1 },
      }),
    ).rejects.toMatchObject({ status: 409, code: "goalkeeping_attribute" });
    await api.saveAttributeTraining({
      params: { clubId, playerId: a!.id },
      body: { attribute: "passing", points: 2 },
    });
    await api.saveAttributeTraining({
      params: { clubId, playerId: b!.id },
      body: { attribute: "vision", points: 1 },
    });
    await expect(
      api.saveAttributeTraining({
        params: { clubId, playerId: c!.id },
        body: { attribute: "pace", points: 1 },
      }),
    ).rejects.toMatchObject({ status: 409, code: "too_many_players" });
    await expect(api.getAttributeTraining({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("özellik antrenmanı ekranı", () => {
  it("hazır antrenman: ilerleme, kalan gün, boşta puan", async () => {
    const state = mockAttributeTraining(clubId);
    const program = state.programs[0]!;
    renderSection();
    expect(await screen.findByText("Boşta 3/6 puan · 1/3 oyuncu")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByText(`%40 · ${program.daysLeft} antrenman günü kaldı`)).toBeInTheDocument();
    expect(program.daysLeft).toBe(34);
    // Artış gün gün gelir: özelliğin şu anki değeri ve antrenmanın şimdiye kadar verdiği puan.
    expect(screen.getByText(String(displayAttribute(program.value)))).toBeInTheDocument();
    expect(screen.getByText("(antrenmandan +2/+5)")).toBeInTheDocument();
    expect(screen.getByText("Son bitenler")).toBeInTheDocument();
    // Antrenmandaki oyuncunun gücü ve potansiyel aralığı (açık aralık, gizli değer değil).
    const player = playersByClub.get(clubId)!.find((p) => p.id === program.playerId)!;
    expect(
      await screen.findByText(`· ${abilityLabel(player)}`, { exact: false }),
    ).toBeInTheDocument();
  });

  it("oyuncu, özellik ve puan seçilip başlatılır; puan artırılır; antrenman bitirilir", async () => {
    renderSection();
    const form = await screen.findByRole("form", { name: "Özellik antrenmanı başlat" });
    const playerSelect = within(form).getByRole("combobox", { name: "Oyuncu" });
    const option = within(playerSelect).getAllByRole("option")[1] as HTMLOptionElement;
    const picked = playersByClub.get(clubId)!.find((p) => p.id === option.value)!;
    // Seçenekte ve seçince altında MY ile potansiyel aralığı görünür.
    expect(option.textContent).toContain(abilityLabel(picked));
    fireEvent.change(playerSelect, { target: { value: option.value } });
    expect(within(form).getByText(/Potansiyel/).textContent).toBe(
      `MY ${picked.currentAbility} · Potansiyel ${picked.potentialRange.min}–${picked.potentialRange.max}`,
    );
    const attrSelect = within(form).getByRole("combobox", { name: "Özellik" });
    fireEvent.change(attrSelect, { target: { value: "vision" } });
    fireEvent.change(within(form).getByRole("combobox", { name: "Puan" }), {
      target: { value: "2" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Başlat" }));
    expect(await screen.findByText("Boşta 1/6 puan · 2/3 oyuncu")).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(2);

    fireEvent.click(screen.getAllByRole("button", { name: "Puanı artır" })[0]!);
    expect(await screen.findByText("Boşta 0/6 puan · 2/3 oyuncu")).toBeInTheDocument();
    expect(screen.getByText(/Bütün puanlar kullanımda/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /antrenmanını bitir/ })[0]!);
    await waitFor(() => expect(screen.getAllByRole("progressbar")).toHaveLength(1));
  });
});
