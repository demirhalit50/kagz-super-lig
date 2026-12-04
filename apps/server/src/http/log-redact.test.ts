import { Writable } from "node:stream";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { redactTokens, requestLogSerializer } from "./log-redact";

describe("istek kaydında gizli kod", () => {
  it("davet, grup daveti ve şifre sıfırlama kodları gizlenir", () => {
    expect(redactTokens("/api/auth/password-resets/abcDEF_123-xyz")).toBe(
      "/api/auth/password-resets/***",
    );
    expect(redactTokens("/api/auth/invites/tok123/accept")).toBe("/api/auth/invites/***/accept");
    expect(redactTokens("/api/auth/group-invites/tok123/join?x=1")).toBe(
      "/api/auth/group-invites/***/join?x=1",
    );
  });

  it("kod taşımayan adresler değişmez", () => {
    for (const url of ["/api/auth/password-resets", "/api/auth/login", "/api/admin/invites"]) {
      expect(redactTokens(url)).toBe(url);
    }
  });
});

it("Fastify istek kaydına kod yazılmaz", async () => {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  const app = Fastify({
    logger: { level: "info", stream, serializers: { req: requestLogSerializer } },
  });
  app.get("/api/auth/password-resets/:token", async () => ({ ok: true }));
  await app.inject({ method: "GET", url: "/api/auth/password-resets/gizli-kod-1234567890" });
  await app.close();
  const log = lines.join("");
  expect(log).toContain("/api/auth/password-resets/***");
  expect(log).not.toContain("gizli-kod");
});
