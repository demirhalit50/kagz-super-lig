import { AUDIT_PAGE_SIZE } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AuditLogPage } from "@/pages/AuditLogPage";
import { actionLabel, auditChanges } from "./audit-format";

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

const login = () => api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AuditLogPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("işlem kaydı", () => {
  it("giriş yapmayan göremez", async () => {
    await expect(api.getAuditLog({ query: {} })).rejects.toMatchObject({ status: 401 });
  });

  it("en yeni üstte; 'Daha eski kayıtlar' sonraki sayfayı ekler", async () => {
    await login();
    renderPage();
    const items = async () => (await screen.findAllByRole("listitem")).length;
    expect(await items()).toBe(AUDIT_PAGE_SIZE);
    fireEvent.click(screen.getByRole("button", { name: "Daha eski kayıtlar" }));
    await waitFor(async () => expect(await items()).toBeGreaterThan(AUDIT_PAGE_SIZE));
    expect(screen.queryByRole("button", { name: "Daha eski kayıtlar" })).toBeNull();
    // En eski kayıt (seed) en altta, sistem işi olarak.
    const all = screen.getAllByRole("listitem");
    expect(all.at(-1)).toHaveTextContent("Başlangıç verisi yüklendi");
    expect(all.at(-1)).toHaveTextContent("Sistem");
  });

  it("admin davet üretince kayda düşer; kod ve e-posta yazılmaz", async () => {
    await login();
    const invite = await api.adminCreateInvite({
      body: { email: "biri@kagz.local", displayName: "Biri" },
    });
    const { entries } = await api.getAuditLog({ query: { limit: 1 } });
    const top = entries[0]!;
    expect(top.action).toBe("invite.create");
    expect(top.actor?.displayName).toBe(mockUser.displayName);
    expect(JSON.stringify(top)).not.toContain(invite.token);
    expect(JSON.stringify(top)).not.toContain("biri@kagz.local");
  });

  it("transfer dönemi: otomatik kapanış ile adminin erken kapatması ayrı adlandırılır", () => {
    expect(actionLabel("auction.close", { sold: 3 })).toBe("Transfer dönemi kapandı");
    expect(actionLabel("auction.close", { early: true, reason: "x" })).toBe(
      "Transfer dönemi erken kapatıldı",
    );
    expect(actionLabel("auction.close")).toBe("Transfer dönemi kapandı");
    expect(actionLabel("bilinmeyen.islem")).toBe("bilinmeyen.islem");
  });

  it("değişiklikleri alan alan çıkarır", () => {
    expect(auditChanges({ before: { value: 60 }, after: { value: 90 } })).toEqual([
      { field: null, before: "60", after: "90" },
    ]);
    expect(auditChanges({ before: null, after: { rounds: 22, season: 1 } })).toEqual([
      { field: "Hafta", before: null, after: "22" },
      { field: "Sezon", before: null, after: "1" },
    ]);
    expect(auditChanges({ before: null, after: { kind: "reset" } })[0]?.after).toBe(
      "şifre yenileme",
    );
    // Forma görseli: hangi forma, hangi yüz.
    expect(actionLabel("club.kit.image")).toBe("Forma görseli yükledi");
    expect(auditChanges({ before: null, after: { kind: "away", side: "back" } })).toEqual([
      { field: "Tür", before: null, after: "deplasman forması" },
      { field: "Yüz", before: null, after: "arka yüz" },
    ]);
  });
});
