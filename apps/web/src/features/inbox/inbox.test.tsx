import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { InboxPage } from "@/pages/InboxPage";
import { InboxHeaderLink } from "./InboxUi";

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

function renderWith(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("mesaj kutusu", () => {
  it("zarf okunmamış sayısını gösterir", async () => {
    renderWith(<InboxHeaderLink />);
    expect(await screen.findByRole("link", { name: "Mesajlar (2 okunmamış)" })).toBeInTheDocument();
  });

  it("mesajlar listelenir; dokununca okundu olur; hepsi okundu yapılır", async () => {
    renderWith(<InboxPage />);
    const list = await screen.findByRole("list", { name: "Mesajlar" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getAllByLabelText("Okunmadı")).toHaveLength(2);
    expect(screen.getByText(/2 okunmamış mesaj/)).toBeInTheDocument();

    fireEvent.click(within(list).getByRole("link", { name: /Antrenman raporu/ }));
    await waitFor(() => expect(within(list).getAllByLabelText("Okunmadı")).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: "Hepsini okundu yap" }));
    await waitFor(() => expect(within(list).queryAllByLabelText("Okunmadı")).toHaveLength(0));
    expect((await api.getInboxUnread()).unread).toBe(0);
  });
});
