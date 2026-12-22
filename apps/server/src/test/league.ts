import { createHash } from "node:crypto";
import { Rng, generateBalancedSquads } from "@kagz/engine";
import type { FixtureStatus } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config";
import { hashPassword } from "../auth/password";
import { SESSION_COOKIE } from "../auth/sessions";
import type { Db } from "../db/client";
import { clubs, fixtures, players, users } from "../db/schema";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { DEV_GAME_SEED_SECRET } from "../domain/secret-seed";

export const TEST_PASSWORD = "test-sifre-123";

export const testConfig: AppConfig = {
  NODE_ENV: "test",
  PORT: 0,
  HOST: "127.0.0.1",
  DATABASE_URL: "postgres://unused@localhost:5432/unused",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "test-secret-test-secret",
  GAME_SEED_SECRET: DEV_GAME_SEED_SECRET,
  WEB_ORIGIN: "http://localhost:5173",
  ENABLE_SCHEDULER: false,
  TRUST_PROXY: false,
  ADMIN_TOTP_REQUIRED: false,
  SMTP_PORT: 465,
  SEED_ADMIN_EMAIL: "admin@kagz.local",
  SEED_ADMIN_PASSWORD: "admin12345",
};

export interface TestClub {
  id: string;
  email: string;
  /** A takım oyuncuları (forma sırasıyla). */
  first: string[];
  /** PAF oyuncusu (A takımda değil). */
  paf: string;
}

/**
 * Test oyuncusunun sabit id'si (UUID biçiminde; kulüp ve kadro sırasından). Oyuncunun günlük formu
 * maç tohumu ile oyuncu id'sinden hesaplanır (`domain/day-form.ts`): id rastgele olursa tohumlar
 * sabitken bile (`setup.ts`) maçlar her koşuda başka oynanır ve sonucu maça bağlı test ara sıra
 * kırılır.
 */
export function testPlayerId(club: number, n: number): string {
  const h = createHash("sha256").update(`kagz-test-player:${club}:${n}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Test ligi: her kulübün bir sahibi (kullanıcı), 20 A takım oyuncusu ve 1 PAF oyuncusu var.
 * Kadrolar ve oyuncu id'leri her koşuda aynıdır.
 * Fikstür eklenmez (testler `addFixture` ya da `startSeason` ile kendi maçlarını kurar).
 * Sonradan kulüp eklemek için `first` ile numaralandırma kaydırılır.
 */
export async function seedTestLeague(db: Db, count = 2, first = 0): Promise<TestClub[]> {
  const passwordHash = await hashPassword(TEST_PASSWORD);
  const squads = generateBalancedSquads(new Rng(`server-test:${first}`), count);
  const out: TestClub[] = [];
  for (let k = 0; k < count; k++) {
    const i = first + k;
    const email = `sahip${i + 1}@test.local`;
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash, displayName: `Sahip ${i + 1}` })
      .returning({ id: users.id });
    const [club] = await db
      .insert(clubs)
      .values({
        name: `Test Kulübü ${i + 1}`,
        shortName: `TK${i + 1}`,
        primaryColor: "#4C9AFF",
        secondaryColor: "#FFFFFF",
        stadiumName: `Arena ${i + 1}`,
        ownerUserId: user!.id,
        isBot: false,
      })
      .returning({ id: clubs.id });
    const squad = squads[k]!;
    const rows = await db
      .insert(players)
      .values(
        [...squad, squad[squad.length - 1]!].map((p, n) => ({
          id: testPlayerId(i, n),
          clubId: club!.id,
          squad: n < squad.length ? ("first" as const) : ("paf" as const),
          firstName: p.firstName,
          lastName: n < squad.length ? p.lastName : `${p.lastName} (PAF)`,
          // PAF oyuncusu genç olmalı (21 yaş kuralı sezon sonunda büyükleri A takıma alır).
          age: n < squad.length ? p.age : Math.min(p.age, 19),
          position: p.position,
          shirtNumber: n + 1,
          attributes: p.attributes,
          currentAbility: p.currentAbility,
          personality: p.personality,
          potential: p.potential,
          growthRate: p.growthRate,
          agingProfile: p.agingProfile,
        })),
      )
      .returning({ id: players.id, squad: players.squad, shirtNumber: players.shirtNumber });
    rows.sort((a, b) => (a.shirtNumber ?? 0) - (b.shirtNumber ?? 0));
    out.push({
      id: club!.id,
      email,
      first: rows.filter((r) => r.squad === "first").map((r) => r.id),
      paf: rows.find((r) => r.squad === "paf")!.id,
    });
  }
  return out;
}

/** Maç ekler (maç saati şu andan `inMinutes` sonra). */
export async function addFixture(
  db: Db,
  home: string,
  away: string,
  inMinutes: number,
  status: FixtureStatus = "scheduled",
  round = 1,
  /** Verilirse maç bu seed'le oynanır (sonucu belirli testler için). */
  seed = generateMatchSeed(),
): Promise<string> {
  const [row] = await db
    .insert(fixtures)
    .values({
      season: 1,
      round,
      homeClubId: home,
      awayClubId: away,
      scheduledAt: new Date(Date.now() + inMinutes * 60_000),
      status: status as "scheduled",
      seed,
      seedHash: hashSeed(seed),
    })
    .returning({ id: fixtures.id });
  return row!.id;
}

/** Giriş yapar, oturum çerezini (`cookie` başlığı için) döner. */
export async function login(
  app: FastifyInstance,
  email: string,
  password = TEST_PASSWORD,
): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email, password },
  });
  if (res.statusCode !== 200) throw new Error(`Giriş başarısız: ${res.statusCode} ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
  if (!cookie) throw new Error("Oturum çerezi yok");
  return `${SESSION_COOKIE}=${cookie.value}`;
}

/** Admin kullanıcı ekler (kulüpsüz); e-postasını döner. Şifre `TEST_PASSWORD`. */
export async function addAdmin(db: Db, email = "yonetici@test.local"): Promise<string> {
  await db.insert(users).values({
    email,
    passwordHash: await hashPassword(TEST_PASSWORD),
    displayName: "Lig Yöneticisi",
    role: "admin",
  });
  return email;
}
