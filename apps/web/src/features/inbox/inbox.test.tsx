import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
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
    expect(await screen.findByRole("link", { name: "Mesajlar (3 okunmamış)" })).toBeInTheDocument();
  });

  it("mesajlar listelenir; dokununca okundu olur; hepsi okundu yapılır", async () => {
    renderWith(<InboxPage />);
    const list = await screen.findByRole("list", { name: "Mesajlar" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(within(list).getAllByLabelText("Okunmadı")).toHaveLength(3);
    expect(screen.getByText(/3 okunmamış mesaj/)).toBeInTheDocument();

    fireEvent.click(within(list).getByRole("link", { name: /Antrenman raporu/ }));
    await waitFor(() => expect(within(list).getAllByLabelText("Okunmadı")).toHaveLength(2));

    fireEvent.click(screen.getByRole("button", { name: "Hepsini okundu yap" }));
    await waitFor(() => expect(within(list).queryAllByLabelText("Okunmadı")).toHaveLength(0));
    expect((await api.getInboxUnread()).unread).toBe(0);
  });

  it("mesaj silinir; okunanların hepsi silinir", async () => {
    renderWith(<InboxPage />);
    const list = await screen.findByRole("list", { name: "Mesajlar" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(within(list).getByRole("button", { name: /Sil: .*Antrenman raporu/ }));
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(3));

    // Kendi onay penceremiz: önce Vazgeç (hiçbir şey silinmez), sonra Sil.
    fireEvent.click(screen.getByRole("button", { name: "Okunanları sil" }));
    const dialog = screen.getByRole("dialog", { name: "Okunan mesajlar silinsin mi?" });
    expect(within(dialog).getByText(/Geri alınamaz/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Okunanları sil" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sil" }));
    await waitFor(() =>
      expect(within(list).getAllByLabelText("Okunmadı")).toHaveLength(
        within(list).getAllByRole("listitem").length,
      ),
    );
    expect(screen.queryByRole("button", { name: "Okunanları sil" })).not.toBeInTheDocument();
  });

  it("troll botun mesajına bir kez cevap yazılır", async () => {
    renderWith(<InboxPage />);
    const list = await screen.findByRole("list", { name: "Mesajlar" });
    expect(within(list).getByText("Troll")).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: /Cevap yaz/ }));
    fireEvent.change(within(list).getByLabelText("Cevabın"), {
      target: { value: "Sen önce kendi takımına bak" },
    });
    fireEvent.click(within(list).getByRole("button", { name: "Gönder" }));
    expect(await within(list).findByText("Sen önce kendi takımına bak")).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: /Cevap yaz/ })).not.toBeInTheDocument();
    const again = await api
      .replyInbox({ params: { id: "1" }, body: { text: "tekrar" } })
      .catch((e: Error) => e);
    expect(again).toBeInstanceOf(Error);
  });
});

it("okunmamış ve arama süzgeçleri mesajları okundu yapmaz", async () => {
  renderWith(<InboxPage />);
  const list = await screen.findByRole("list", { name: "Mesajlar" });
  fireEvent.click(screen.getByRole("button", { name: /Okunmamış/ }));
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  fireEvent.change(screen.getByLabelText("Mesajlarda ara"), {
    target: { value: "antrenman raporu" },
  });
  expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  expect((await api.getInboxUnread()).unread).toBe(3);
});
