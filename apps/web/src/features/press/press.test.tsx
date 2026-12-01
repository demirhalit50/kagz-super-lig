import { PressConferenceSchema, type PressConference } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { moraleOf } from "@/mocks/press";
import { PressConferenceCard } from "./PressConferenceCard";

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
const get = async () => (await api.getPressConference({ params: { clubId } }))!;

describe("basın toplantısı uçları (mock)", () => {
  it("3 soru, her birinde sakin/sert/trol; sakin 0 puan, cevap değiştirilemez", async () => {
    const pc = await get();
    expect(PressConferenceSchema.safeParse(pc).success).toBe(true);
    expect(pc.open).toBe(true);
    expect(pc.questions.map((q) => q.options.map((o) => o.tone))).toEqual([
      ["calm", "harsh", "troll"],
      ["calm", "harsh", "troll"],
      ["calm", "harsh", "troll"],
    ]);
    expect(pc.rules).toEqual({
      harshSuccessChance: 0.7,
      trollSuccessChance: 0.5,
      threshold: 2,
      effect: 0.25,
    });
    const q = pc.questions[0]!;
    const after = await api.answerPressQuestion({
      params: { clubId },
      body: { fixtureId: pc.fixtureId, questionId: q.id, tone: "calm" },
    });
    expect(after.questions[0]!.answer).toEqual({ tone: "calm", delta: 0 });
    expect(after.total).toBe(0);
    await expect(
      api.answerPressQuestion({
        params: { clubId },
        body: { fixtureId: pc.fixtureId, questionId: q.id, tone: "troll" },
      }),
    ).rejects.toMatchObject({ code: "already_answered" });
  });

  it("sert ve trol ±1; toplam moralı belirler; cevap haber akışına düşer", async () => {
    const pc = await get();
    let last: PressConference = pc;
    for (const [i, tone] of (["harsh", "troll", "harsh"] as const).entries()) {
      last = await api.answerPressQuestion({
        params: { clubId },
        body: { fixtureId: pc.fixtureId, questionId: pc.questions[i]!.id, tone },
      });
    }
    for (const q of last.questions) expect(Math.abs(q.answer!.delta)).toBe(1);
    expect(last.total).toBe(last.questions.reduce((s, q) => s + q.answer!.delta, 0));
    expect(last.morale).toBe(moraleOf(last.total, last.rules));
    const news = await api.listNews({ query: { clubId, kind: "interview" } });
    expect(news.items.filter((n) => n.id.startsWith("news-press-"))).toHaveLength(3);
    // Haberde puan ya da moral yazmaz.
    expect(JSON.stringify(news.items)).not.toMatch(/moral|\+1|−1/i);
  });

  it("moral eşiği: ±2 ve ötesi değişir, arası normal", () => {
    const rules = { harshSuccessChance: 0.7, trollSuccessChance: 0.5, threshold: 2, effect: 0.25 };
    expect([-3, -2, -1, 0, 1, 2, 3].map((t) => moraleOf(t, rules))).toEqual([
      -1, -1, 0, 0, 0, 1, 1,
    ]);
  });

  it("başka kulübün basın toplantısı 403", async () => {
    const other = (await api.listClubs()).find((c) => c.id !== clubId)!;
    await expect(api.getPressConference({ params: { clubId: other.id } })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("basın toplantısı kartı", () => {
  it("cevap seçilip verilir, sonuç ve kalan sorular görünür", async () => {
    const pc = await get();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["press", clubId], pc);
    function Wrapper() {
      return (
        <PressConferenceCard clubId={clubId} pc={qc.getQueryData(["press", clubId])!} clubs={[]} />
      );
    }
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Wrapper />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("0/3 cevap", { exact: false })).toBeTruthy();
    const first = screen.getAllByRole("group")[0]!;
    const give = within(first).getByRole("button", { name: "Cevabı ver" });
    expect((give as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(first).getByRole("radio", { name: /Sakin/ }));
    fireEvent.click(give);
    await vi.waitFor(() =>
      expect(qc.getQueryData<PressConference>(["press", clubId])!.questions[0]!.answer).not.toBe(
        null,
      ),
    );
    rerender(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Wrapper />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText("1/3 cevap", { exact: false })).toBeTruthy();
    expect(screen.getByText(/olay çıkmadı/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Cevabı ver" })).toHaveLength(2);
  });
});
