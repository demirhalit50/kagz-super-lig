import { contract, type User } from "@kagz/shared";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import type { AdminAccess } from "../auth/sessions";
import { registerErrorHandler } from "./errors";
import { registerRoute } from "./route";

function makeApp(user: User | null, adminAccess: AdminAccess = "ok") {
  const app = Fastify();
  app.decorateRequest("user", null);
  app.decorateRequest("sessionId", null);
  app.decorateRequest("adminAccess", null);
  app.addHook("onRequest", async (req) => {
    req.user = user;
    req.adminAccess = user?.role === "admin" ? adminAccess : null;
  });
  registerErrorHandler(app);
  return app;
}

const attributes = {
  technical: {
    passing: 10,
    shooting: 10,
    dribbling: 10,
    crossing: 10,
    firstTouch: 10,
    heading: 10,
    tackling: 10,
  },
  mental: { vision: 10, positioning: 10, decisions: 10, composure: 10, workRate: 10 },
  physical: { pace: 10, stamina: 10, strength: 10, agility: 10 },
  goalkeeping: { reflexes: 2, gkPositioning: 2, handling: 2, rushingOut: 2 },
};
const club = {
  id: "c1",
  name: "Test SK",
  shortName: "TST",
  ownerName: null,
  isBot: true,
  primaryColor: "#4C9AFF",
  secondaryColor: "#FFFFFF",
  stadiumName: "Test Arena",
};
const publicPlayer = {
  id: "p1",
  clubId: "c1",
  firstName: "Ali",
  lastName: "Kaya",
  age: 24,
  position: "CM" as const,
  shirtNumber: 8,
  attributes,
  currentAbility: 50,
  personality: "professional" as const,
  potentialRange: { min: 55, max: 70 },
};

const admin: User = { id: "u1", email: "a@b.co", displayName: "A", role: "admin", clubId: null };
const player: User = { ...admin, role: "player" };

describe("registerRoute", () => {
  it("geçerli yanıtı döner", async () => {
    const app = makeApp(null);
    registerRoute(app, contract.getClub, async () => ({ club, players: [publicPlayer] }));
    const res = await app.inject({ method: "GET", url: "/api/clubs/c1" });
    expect(res.statusCode).toBe(200);
    expect(res.json().players[0].potentialRange).toEqual({ min: 55, max: 70 });
  });

  it("gizli alan sızarsa yanıtı engeller (500)", async () => {
    const app = makeApp(null);
    registerRoute(app, contract.getClub, async () => ({
      club,
      players: [{ ...publicPlayer, potential: 64 }],
    }));
    const res = await app.inject({ method: "GET", url: "/api/clubs/c1" });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("64");
  });

  it("geçersiz gövdeyi 400 ile reddeder", async () => {
    const app = makeApp(player);
    registerRoute(app, contract.saveTactic, async () => {
      throw new Error("çağrılmamalı");
    });
    const res = await app.inject({
      method: "PUT",
      url: "/api/clubs/c1/tactic",
      payload: { formation: "9-9-9" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("bad_request");
  });

  it("giriş gerektiren uç: anonim → 401", async () => {
    const app = makeApp(null);
    registerRoute(app, contract.getTactic, async () => ({
      tactic: null,
      matchTactic: null,
      familiarity: { matchesNeeded: 1, window: 10, formations: [] },
    }));
    const res = await app.inject({ method: "GET", url: "/api/clubs/c1/tactic" });
    expect(res.statusCode).toBe(401);
  });

  it("admin uçları: oyuncu → 403, admin → 200", async () => {
    const handler = async () => [];
    const asPlayer = makeApp(player);
    registerRoute(asPlayer, contract.adminListSettings, handler);
    expect((await asPlayer.inject({ method: "GET", url: "/api/admin/settings" })).statusCode).toBe(
      403,
    );

    const asAdmin = makeApp(admin);
    registerRoute(asAdmin, contract.adminListSettings, handler);
    expect((await asAdmin.inject({ method: "GET", url: "/api/admin/settings" })).statusCode).toBe(
      200,
    );
  });

  it("admin uçları: kod doğrulanmamış admin → 403 (kurulum yoksa ayrı kod)", async () => {
    const handler = async () => [];
    for (const access of ["totp_required", "totp_setup_required"] as const) {
      const app = makeApp(admin, access);
      registerRoute(app, contract.adminListSettings, handler);
      const res = await app.inject({ method: "GET", url: "/api/admin/settings" });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe(access);
    }
  });
});
