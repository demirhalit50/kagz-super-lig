import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BugReportsCard, bugReportText } from "@/features/admin/BugReports";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { ReportBug } from "./ReportBug";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
});
afterEach(cleanup);
afterAll(() => {
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});

const show = (element: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );

describe("Hata bildir", () => {
  it("dokunulan anı saklar, tür seçilince gönderir; admin o anı açıp çözüldü der", async () => {
    const bug = { fixtureId: "fx-1", view: "3d" as const };
    const view = show(<ReportBug {...bug} second={725.4} minute="12:05" />);
    fireEvent.click(screen.getByRole("button", { name: "Hata bildir" }));
    expect(screen.getByRole("dialog", { name: "Hata bildir · 12:05" })).toBeTruthy();
    const send = screen.getByRole("button", { name: "Gönder" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Top" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Top kaydı" } });
    fireEvent.click(send);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    view.unmount();

    const [report] = await api.adminListBugReports();
    expect(report).toMatchObject({ second: 725.4, kind: "ball", note: "Top kaydı", done: false });
    expect(bugReportText([report!], "https://x")).toContain("12:05 · Top (3d): Top kaydı");

    show(<BugReportsCard />);
    const link = await screen.findByRole("link", { name: "O anı aç" });
    expect(link.getAttribute("href")).toBe("/matches/fx-1?t=715");
    fireEvent.click(screen.getByRole("button", { name: "Çözüldü" }));
    expect(await screen.findByRole("button", { name: "Yeniden aç" })).toBeTruthy();
  });
});
