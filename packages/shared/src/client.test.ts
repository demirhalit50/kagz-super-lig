import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, buildPath, createApiClient } from "./client";

describe("buildPath", () => {
  it("parametreleri yerleştirir ve kodlar", () => {
    expect(buildPath("/clubs/:clubId/tactic", { clubId: "a b" })).toBe("/clubs/a%20b/tactic");
  });
  it("eksik parametrede hata verir", () => {
    expect(() => buildPath("/clubs/:clubId", {})).toThrow();
  });
});

describe("createApiClient", () => {
  it("yanıtı şemayla doğrular", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ status: "ok", db: "ok", time: "2026-01-01T00:00:00Z" }),
    );
    const api = createApiClient({ baseUrl: "/api/", fetch: fetchMock as typeof fetch });
    const res = await api.health();
    expect(res.status).toBe("ok");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/health",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("şemaya uymayan yanıtı reddeder", async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: "nope" }));
    const api = createApiClient({ baseUrl: "/api", fetch: fetchMock as typeof fetch });
    await expect(api.health()).rejects.toThrow();
  });

  it("API hatasını ApiRequestError olarak fırlatır", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ error: { code: "not_found", message: "Yok" } }, { status: 404 }),
    );
    const api = createApiClient({ baseUrl: "/api", fetch: fetchMock as typeof fetch });
    await expect(api.getClub({ params: { clubId: "x" } })).rejects.toBeInstanceOf(ApiRequestError);
  });
});
