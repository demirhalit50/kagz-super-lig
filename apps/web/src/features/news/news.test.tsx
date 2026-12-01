import { NEWS_PAGE_SIZE, NewsPageSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { NewsPage } from "@/pages/NewsPage";
import { relativeTime } from "./NewsCard";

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

describe("haber uçları (mock)", () => {
  it("en yeniden eskiye; imleçle sayfalar çakışmaz", async () => {
    const first = await api.listNews({ query: {} });
    expect(NewsPageSchema.safeParse(first).success).toBe(true);
    const dates = first.items.map((n) => n.publishedAt);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(first.items.length).toBeLessThanOrEqual(NEWS_PAGE_SIZE);
    if (first.nextCursor) {
      const second = await api.listNews({ query: { cursor: first.nextCursor } });
      const ids = new Set(first.items.map((n) => n.id));
      expect(second.items.some((n) => ids.has(n.id))).toBe(false);
    }
  });

  it("kulüp ve tür süzgeci; gizli değer sızmaz", async () => {
    const own = await api.listNews({ query: { clubId: mockUser.clubId! } });
    expect(own.items.length).toBeGreaterThan(0);
    expect(own.items.every((n) => n.clubIds.includes(mockUser.clubId!))).toBe(true);
    const reports = await api.listNews({ query: { kind: "matchReport" } });
    expect(reports.items.every((n) => n.kind === "matchReport" && n.fixtureId)).toBe(true);
    expect(JSON.stringify(reports)).not.toMatch(/potential|growth/i);
  });
});

describe("haber ekranı", () => {
  it("tür süzgeci ve devamını oku", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/news"]}>
          <NewsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const feed = await screen.findByRole("list", { name: "Haber akışı" });
    expect(within(feed).getAllByRole("article").length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole("radio", { name: "Maç raporu" }));
    expect(await screen.findAllByText("Maç raporu", { selector: "span" })).toBeTruthy();
    await vi.waitFor(() => {
      const articles = within(screen.getByRole("list", { name: "Haber akışı" })).getAllByRole(
        "article",
      );
      expect(articles.every((a) => within(a).queryByText("Maç raporu"))).toBe(true);
    });
    expect(screen.getAllByText(/yapay zeka/).length).toBeGreaterThan(0);
  });

  it("göreli zaman", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(relativeTime("2026-12-01T11:30:00Z", now)).toBe("30 dk önce");
    expect(relativeTime("2026-12-01T09:00:00Z", now)).toBe("3 sa önce");
    expect(relativeTime("2026-11-30T09:00:00Z", now)).toBe("dün");
  });
});
