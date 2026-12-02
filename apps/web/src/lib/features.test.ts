import { contract } from "@kagz/shared";
import { describe, expect, it, vi } from "vitest";
import {
  FEATURES,
  guardApiClient,
  isComingSoonError,
  isEndpointPending,
  isFeatureReady,
  type FeatureKey,
} from "./features";

describe("özellik listesi", () => {
  it("mock modunda her şey hazır, gerçek modda listedeki durum geçerli", () => {
    expect(isFeatureReady("betting", "mock")).toBe(true);
    expect(isFeatureReady("betting", "real")).toBe(FEATURES.betting.ready);
    expect(isEndpointPending("login", "real")).toBe(false);
  });

  it("listedeki her uç sözleşmede var ve tek bir özelliğe ait", () => {
    const seen = new Set<string>();
    for (const f of Object.keys(FEATURES) as FeatureKey[]) {
      for (const e of FEATURES[f].endpoints) {
        expect(contract).toHaveProperty(e);
        expect(seen.has(e)).toBe(false);
        seen.add(e);
      }
    }
  });
});

describe("guardApiClient", () => {
  // Ucu olan ilk hazır olmayan özellik (ucu olmayan bayraklar, ör. taktik paket 2, atlanır).
  const pending = (Object.keys(FEATURES) as FeatureKey[]).find(
    (f) => !FEATURES[f].ready && FEATURES[f].endpoints.length > 0,
  );

  it.runIf(pending)(
    "gerçek modda hazır olmayan uç istek atmadan Yakında hatası verir",
    async () => {
      const name = FEATURES[pending!].endpoints[0] as string;
      const call = vi.fn(() => Promise.resolve("sunucu"));
      const login = vi.fn(() => Promise.resolve("ok"));
      const client = guardApiClient({ [name]: call, login } as Record<string, typeof call>, "real");
      const err: unknown = await client[name]!().catch((e: unknown) => e);
      expect(isComingSoonError(err)).toBe(true);
      expect(call).not.toHaveBeenCalled();
      await expect(client.login!()).resolves.toBe("ok");
    },
  );

  it("mock modunda istemciye dokunmaz", () => {
    const client = { getWallet: vi.fn() };
    expect(guardApiClient(client, "mock")).toBe(client);
  });
});
