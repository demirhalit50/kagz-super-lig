import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { focusDescription, TrainingPage } from "@/pages/TrainingPage";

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

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TrainingPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("antrenman odağı", () => {
  it("açıklamalar özellik adlarını listeler", () => {
    expect(focusDescription("physical")).toBe("Hız, Kondisyon, Güç, Çeviklik");
    expect(focusDescription("balanced")).toMatch(/eşit/);
  });

  it("başta Dengeli seçili; Teknik seçilip kaydedilince şu anki odak olur", async () => {
    renderPage();
    const balanced = await screen.findByRole("radio", { name: /Dengeli/ });
    expect(balanced).toHaveAttribute("aria-checked", "true");
    const save = screen.getByRole("button", { name: /Kaydet/ });
    expect(save).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /Teknik/ }));
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Teknik/ })).toHaveTextContent("(şu anki)"),
    );
    expect(save).toBeDisabled();
    expect(screen.getByText(/Son değişiklik/)).toBeInTheDocument();
    expect(await api.getTraining({ params: { clubId: mockUser.clubId! } })).toMatchObject({
      focus: "technical",
    });
  });

  it("başka kulübün antrenmanı görülemez ve değiştirilemez", async () => {
    await expect(api.getTraining({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      api.saveTraining({ params: { clubId: "club-2" }, body: { focus: "mental" } }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
