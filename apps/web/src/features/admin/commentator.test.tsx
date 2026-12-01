import { CommentatorStateSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { CommentatorAdmin } from "./CommentatorAdmin";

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

describe("spiker ayarları uçları (mock)", () => {
  it("anahtar yok, yalnızca tanımlı mı; değişiklik işlem kaydına gerekçeyle düşer", async () => {
    const state = await api.adminGetCommentator();
    expect(CommentatorStateSchema.safeParse(state).success).toBe(true);
    expect(JSON.stringify(state)).not.toMatch(/sk-|apiKey|secret/i);
    const settings = { ...state.settings, monthlyBudgetUsd: 35 };
    const saved = await api.adminUpdateCommentator({
      body: { settings, reason: "Bütçe artırıldı" },
    });
    expect(saved.settings.monthlyBudgetUsd).toBe(35);
    const log = await api.getAuditLog({ query: {} });
    const entry = log.entries.find((e) => e.action === "commentator.update")!;
    expect(entry.before).toEqual({ monthlyBudgetUsd: 20 });
    expect(entry.after).toMatchObject({ monthlyBudgetUsd: 35, reason: "Bütçe artırıldı" });
  });

  it("anahtarı olmayan sağlayıcıyla açılamaz; değişiklik yoksa 400", async () => {
    const { settings } = await api.adminGetCommentator();
    await expect(
      api.adminUpdateCommentator({
        body: { settings: { ...settings, provider: "gpt" }, reason: "GPT deneyelim" },
      }),
    ).rejects.toMatchObject({ code: "provider_key_missing" });
    await expect(
      api.adminUpdateCommentator({ body: { settings, reason: "Hiçbir şey yok" } }),
    ).rejects.toMatchObject({ code: "no_changes" });
  });
});

describe("spiker ayarları ekranı", () => {
  it("bütçe değişir, gerekçeyle kaydedilir; anahtarsız sağlayıcıda kaydet kapalı", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CommentatorAdmin />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const save = await screen.findByRole("button", { name: "Kaydet" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("list", { name: "API anahtarları" }).textContent).toMatch(
      /anahtar yok/,
    );

    fireEvent.click(screen.getByRole("radio", { name: "GPT (OpenAI)" }));
    expect(screen.getByText(/anahtarı sunucuda yok/)).toBeTruthy();
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Claude (Anthropic)" }));

    fireEvent.change(screen.getByLabelText(/Aylık bütçe \(USD\)/), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Gerekçe/), {
      target: { value: "Sezon ortası bütçe artışı" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await vi.waitFor(async () =>
      expect((await api.adminGetCommentator()).settings.monthlyBudgetUsd).toBe(50),
    );
  });
});
