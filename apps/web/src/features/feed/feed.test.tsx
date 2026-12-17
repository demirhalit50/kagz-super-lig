import { FeedPageSchema, FeedPostSchema } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { NewsPage } from "@/pages/NewsPage";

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

function renderSocial() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/news?sekme=sosyal"]}>
        <NewsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("sosyal akış uçları (mock)", () => {
  it("en yeniden eskiye; akışta ilk iki yorum, ayrıntıda hepsi; süzgeçler", async () => {
    const page = FeedPageSchema.parse(await api.listFeed({ query: {} }));
    expect(page.items.length).toBeGreaterThan(0);
    const dates = page.items.map((p) => p.createdAt);
    expect([...dates].sort().reverse()).toEqual(dates);
    const busy = page.items.find((p) => p.commentCount > 2)!;
    expect(busy.comments).toHaveLength(2);
    const full = FeedPostSchema.parse(await api.getFeedPost({ params: { postId: busy.id } }));
    expect(full.comments).toHaveLength(busy.commentCount);
    const tables = await api.listFeed({ query: { kind: "table" } });
    expect(tables.items.every((p) => p.kind === "table")).toBe(true);
    const records = await api.listFeed({ query: { kind: "record" } });
    expect(records.items.length).toBeGreaterThan(0);
    expect(records.items.every((p) => p.kind === "record")).toBe(true);
    const goals = await api.listFeed({ query: { kind: "seasonGoal" } });
    expect(goals.items.length).toBeGreaterThan(0);
    expect(goals.items.every((p) => p.kind === "seasonGoal")).toBe(true);
    const own = await api.listFeed({ query: { clubId: mockUser.clubId! } });
    expect(own.items.every((p) => p.clubIds.includes(mockUser.clubId!))).toBe(true);
  });
});

describe("sosyal akış ekranı", () => {
  it("Haberler ve Sosyal sekmeleri; paylaşım kartında hesap, beğeni ve yorum sayısı", async () => {
    renderSocial();
    expect(screen.getByRole("tab", { name: "Sosyal" })).toHaveAttribute("aria-selected", "true");
    const feed = await screen.findByRole("list", { name: "Sosyal akış" });
    const first = within(feed).getAllByRole("article")[0]!;
    expect(within(first).getAllByText(/^@/).length).toBeGreaterThan(0);
    expect(within(first).getByRole("button", { name: /^Beğen \(\d+\)$/ })).toBeInTheDocument();
    expect(
      screen.getByText(/paylaşımlarını ve ilk yorumlarını yapay zeka yazar/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Haberler" }));
    expect(await screen.findByRole("list", { name: "Haber akışı" })).toBeInTheDocument();
  });

  it("beğen ve geri al", async () => {
    renderSocial();
    const feed = await screen.findByRole("list", { name: "Sosyal akış" });
    const post = within(feed).getAllByRole("article")[0]!;
    const button = within(post).getByRole("button", { name: /^Beğen/ });
    const before = Number(/\((\d+)\)/.exec(button.getAttribute("aria-label")!)![1]);
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    await vi.waitFor(() => {
      expect(within(post).getByRole("button", { name: `Beğen (${before + 1})` })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
    fireEvent.click(within(post).getByRole("button", { name: `Beğen (${before + 1})` }));
    await vi.waitFor(() => {
      expect(within(post).getByRole("button", { name: `Beğen (${before})` })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });
  });

  it("yorum yaz, art arda yazınca uyarı, kendi yorumunu sil", async () => {
    renderSocial();
    const feed = await screen.findByRole("list", { name: "Sosyal akış" });
    const post = within(feed).getAllByRole("article")[1]!;
    fireEvent.click(within(post).getByRole("button", { name: /^Yorumlar/ }));
    const box = within(post).getByRole("textbox", { name: "Yorum yaz" });
    fireEvent.change(box, { target: { value: "Bu sene farklı lan" } });
    fireEvent.click(within(post).getByRole("button", { name: "Gönder" }));
    const thread = await within(post).findByRole("list", { name: "Yorumlar" });
    const mine = await within(thread).findByText("Bu sene farklı lan");
    await vi.waitFor(() => expect(box).toHaveValue(""));

    fireEvent.change(box, { target: { value: "Bir daha" } });
    fireEvent.click(within(post).getByRole("button", { name: "Gönder" }));
    expect(await within(post).findByRole("alert")).toHaveTextContent("Biraz yavaş kanka");

    const item = mine.closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: "Yorumumu sil" }));
    await vi.waitFor(() => expect(within(post).queryByText("Bu sene farklı lan")).toBeNull());
  });

  it("admin paylaşımı gerekçeyle kaldırır", async () => {
    renderSocial();
    const feed = await screen.findByRole("list", { name: "Sosyal akış" });
    const post = within(feed).getAllByRole("article")[0]!;
    const text = within(post).getAllByText(/./, { selector: "p" })[0]!.textContent!;
    fireEvent.click(within(post).getByRole("button", { name: "Paylaşımı kaldır" }));
    const dialog = screen.getByRole("dialog", { name: "Paylaşımı kaldır" });
    const submit = within(dialog).getByRole("button", { name: "Kaldır" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "Kural dışı paylaşım" },
    });
    fireEvent.click(submit);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await vi.waitFor(() => {
      const list = screen.getByRole("list", { name: "Sosyal akış" });
      expect(within(list).queryByText(text)).toBeNull();
    });
  });
});
