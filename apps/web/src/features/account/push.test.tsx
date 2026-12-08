import { DEFAULT_PUSH_PREFERENCES } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { PushNotificationsCard } from "./PushNotificationsCard";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/test-device";

/** Tarayıcının bildirim sistemi (jsdom'da yok): izin ve cihaz kaydı taklit edilir. */
function fakeBrowserPush(permission: NotificationPermission = "default") {
  let current: { endpoint: string } | null = null;
  const sub = {
    endpoint: ENDPOINT,
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: "p256", auth: "auth" } }),
    unsubscribe: async () => {
      current = null;
      return true;
    },
  };
  const requestPermission = vi.fn(async () => "granted" as const);
  setGlobal("Notification", { permission, requestPermission });
  setGlobal("PushManager", function PushManager() {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: async () => ({
        pushManager: {
          getSubscription: async () => current,
          subscribe: async () => {
            current = sub;
            return sub;
          },
        },
      }),
    },
  });
  return { requestPermission };
}

function setGlobal(name: string, value: unknown) {
  Object.defineProperty(window, name, { configurable: true, writable: true, value });
}

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
  delete (window as { Notification?: unknown }).Notification;
  delete (window as { PushManager?: unknown }).PushManager;
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
});
afterAll(() => {
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PushNotificationsCard />
    </QueryClientProvider>,
  );
}

describe("telefon bildirimi (mock)", () => {
  it("desteklemeyen tarayıcı söylenir; tür tercihleri yine kaydedilir", async () => {
    renderCard();
    expect(await screen.findByText("Bu tarayıcı bildirim desteklemiyor.")).toBeTruthy();
    const troll = screen.getByRole("switch", { name: "Trol" });
    expect(troll.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(troll);
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Trol" }).getAttribute("aria-checked")).toBe(
        "false",
      ),
    );
    expect((await api.getPushSettings()).preferences).toEqual({
      ...DEFAULT_PUSH_PREFERENCES,
      troll: false,
    });
  });

  it("izin yalnızca düğmeyle sorulur; cihaz kaydedilir ve kapatılır", async () => {
    const { requestPermission } = fakeBrowserPush();
    renderCard();
    const on = await screen.findByRole("button", { name: /Bu cihazda aç/ });
    expect(requestPermission).not.toHaveBeenCalled();
    fireEvent.click(on);
    expect(await screen.findByText("Bu cihazda bildirim açık.")).toBeTruthy();
    expect(requestPermission).toHaveBeenCalledOnce();
    expect((await api.getPushSettings()).devices).toBe(1);
    expect(await screen.findByText("Kayıtlı cihaz sayın: 1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Kapat/ }));
    expect(await screen.findByText("Bu cihazda bildirim kapalı.")).toBeTruthy();
    expect((await api.getPushSettings()).devices).toBe(0);
  });

  it("izin engellenmişse ve iPhone'da ana ekrana eklenmemişse açıklama", async () => {
    fakeBrowserPush("denied");
    renderCard();
    expect(await screen.findByText(/Bildirim izni verilmedi/)).toBeTruthy();
    cleanup();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    );
    renderCard();
    expect(await screen.findByText(/siteyi önce ana ekrana ekle/)).toBeTruthy();
  });
});
