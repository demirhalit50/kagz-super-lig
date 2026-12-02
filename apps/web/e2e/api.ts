import { expect, type APIRequestContext } from "@playwright/test";
import { loadRootEnv } from "./env";

loadRootEnv();

/** Vite proxy'si üzerinden `/api` çağrısı; çerezler isteği yapan bağlamda kalır. */
export async function call<T>(
  request: APIRequestContext,
  method: "GET" | "POST" | "PUT",
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await request.fetch(`/api${path}`, { method, data });
  expect(res.ok(), `${method} ${path} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

export async function loginAsAdmin(request: APIRequestContext) {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD .env'de yok");
  await call(request, "POST", "/auth/login", { email, password });
}

export interface ClubLite {
  id: string;
  name: string;
  shortName: string;
}

/** Admin davet üretir (kulüp verilirse o kulübün menajeri olur). */
export async function createInvite(
  request: APIRequestContext,
  body: { email: string; displayName: string; clubId?: string },
) {
  await loginAsAdmin(request);
  const inv = await call<{ token: string }>(request, "POST", "/admin/invites", body);
  await call(request, "POST", "/auth/logout");
  return inv.token;
}
