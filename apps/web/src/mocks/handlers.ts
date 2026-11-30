import {
  AUDIT_PAGE_SIZE,
  type AuditEntry,
  computeStandings,
  contract,
  type Endpoint,
  type InviteInfo,
  type SavedTactic,
  type Setting,
  type User,
} from "@kagz/shared";
import { DEFAULT_ENGINE_CONFIG } from "@kagz/engine";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import type { z } from "zod";
import {
  clubs,
  fixtures,
  fixturesWithScores,
  matchDetail,
  matchReplay,
  MOCK_PASSWORD,
  mockUser,
  playersByClub,
} from "./data";
import { liveHandlers, resetLiveRooms } from "./live";

/**
 * MSW mock API. Yollar ve şemalar @kagz/shared sözleşmesinden gelir.
 * Her yanıt, gerçek sunucu gibi, yanıt şemasıyla parse edilir; böylece mock'lar sözleşmeden sapamaz.
 * Backend'de henüz olmayan bir uç için: önce shared'a ekle, sonra buraya handler yaz.
 */

const API = "/api";
const tactics = new Map<string, SavedTactic>();
const settings: Setting[] = [
  // Motor ayarlarının varsayılanı motordan okunur (sunucu da öyle yapıyor).
  { key: "engine.homeAdvantage", value: DEFAULT_ENGINE_CONFIG.homeAdvantage, isDefault: true },
  { key: "engine.xgMultiplier", value: DEFAULT_ENGINE_CONFIG.xgMultiplier, isDefault: true },
  { key: "league.matchdayCron", value: "0 21 * * 2,5", isDefault: true },
  { key: "league.tacticLockMinutes", value: 60, isDefault: true },
];

/** Mock hesaplar (e-posta → kullanıcı + şifre). Davetle açılan hesaplar buraya eklenir. */
const accounts = new Map<string, { user: User; password: string }>();

/**
 * Mock oturum: giriş yapan kullanıcının id'si. Gerçek sunucudaki çerezli oturumun yerine geçer.
 * Bellekte tutulur; tarayıcıda sayfa yenilenince korunsun diye ayrıca localStorage'a yazılır.
 */
const SESSION_KEY = "kagz-mock-session";
function readStored(): string | null {
  try {
    return globalThis.localStorage?.getItem(SESSION_KEY) ?? null;
  } catch {
    return null;
  }
}
let sessionUserId: string | null = null;
const session = {
  user(): User | null {
    if (!sessionUserId) return null;
    for (const a of accounts.values()) if (a.user.id === sessionUserId) return a.user;
    return null;
  },
  set(userId: string | null) {
    sessionUserId = userId;
    try {
      if (userId) globalThis.localStorage?.setItem(SESSION_KEY, userId);
      else globalThis.localStorage?.removeItem(SESSION_KEY);
    } catch {
      // depolama yoksa oturum yalnızca bu sayfa yüklemesinde yaşar
    }
  },
};

/** Mock davetler. Süre gerçek sunucuda `settings` > `auth.inviteTtlHours` (varsayılan 24). */
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
type MockInvite = InviteInfo & { used: boolean };
const invites = new Map<string, MockInvite>();

/** Mock modda elle denemek için sabit bağlantılar: /invite/<kod> */
export const DEMO_INVITE_TOKEN = "demo-davet-baglantisi-0001";
export const DEMO_EXPIRED_TOKEN = "demo-suresi-dolmus-00001";

/**
 * Mock işlem kaydı (gerçekte append-only `audit_log`). En yeni sonda tutulur.
 * Sayfalamayı denemek için başlangıçta bir sayfadan fazla örnek kayıt üretilir.
 */
const audit: AuditEntry[] = [];
function writeAudit(
  actor: User | null,
  action: string,
  target: string | null,
  before: unknown = null,
  after: unknown = null,
  at = new Date(),
) {
  audit.push({
    id: audit.length + 1,
    createdAt: at.toISOString(),
    actor: actor && { userId: actor.id, displayName: actor.displayName },
    action,
    target,
    before: before as AuditEntry["before"],
    after: after as AuditEntry["after"],
  });
}

/** Örnek geçmiş: seed, sezon, ayar değişiklikleri, maç günleri, bir erteleme. */
function seedAudit() {
  audit.length = 0;
  const DAY = 24 * 60 * 60 * 1000;
  const start = Date.now() - 40 * DAY;
  const at = (d: number, h = 21) => new Date(start + d * DAY + h * 60 * 60 * 1000);
  writeAudit(null, "seed", null, null, { clubs: 12, players: 240 }, at(0, 10));
  writeAudit(mockUser, "season.start", "1", null, { season: 1, clubs: 12 }, at(0, 11));
  writeAudit(mockUser, "fixture.generate", "1", null, { rounds: 22 }, at(0, 11));
  writeAudit(
    mockUser,
    "settings.update",
    "engine.homeAdvantage",
    { value: 0.02 },
    { value: 0.015 },
    at(1, 18),
  );
  for (let d = 2; d < 38; d++) {
    writeAudit(null, "matchday.run", `hafta-${d - 1}`, null, { fixtures: 6 }, at(d));
    if (d % 6 === 0) {
      writeAudit(mockUser, "invite.create", "Yeni Üye", null, { kind: "new" }, at(d, 15));
    }
    if (d % 5 === 0) {
      const v = 60 + (d % 3) * 15;
      writeAudit(
        mockUser,
        "settings.update",
        "league.tacticLockMinutes",
        { value: 60 },
        { value: v },
        at(d, 16),
      );
    }
    if (d === 20) {
      writeAudit(
        mockUser,
        "fixture.postpone",
        "fx-61",
        { scheduledAt: at(20).toISOString() },
        { scheduledAt: at(23).toISOString() },
        at(d, 19),
      );
    }
  }
}

/** Testler için (ve modül yüklenince): hesapları, davetleri, taktikleri ve oturumu başa döndürür. */
export function resetMockSession() {
  accounts.clear();
  accounts.set(mockUser.email, { user: mockUser, password: MOCK_PASSWORD });
  invites.clear();
  tactics.clear();
  seedAudit();
  resetLiveRooms();
  const future = new Date(Date.now() + INVITE_TTL_MS).toISOString();
  invites.set(DEMO_INVITE_TOKEN, {
    kind: "new",
    email: "yeni.uye@kagz.local",
    displayName: "Yeni Üye",
    expiresAt: future,
    used: false,
  });
  invites.set(DEMO_EXPIRED_TOKEN, {
    kind: "reset",
    email: mockUser.email,
    displayName: mockUser.displayName,
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
    used: false,
  });
  session.set(null);
}
{
  // Yenilemeden önceki oturumu koru (reset depoyu da temizler).
  const stored = readStored();
  resetMockSession();
  session.set(stored);
}

/** Geçerli daveti döner ya da 404/410 yanıtı. */
function findInvite(token: string | undefined): MockInvite | Response {
  const inv = token ? invites.get(token) : undefined;
  if (!inv || inv.used)
    return error(404, "invite_not_found", "Bağlantı geçersiz ya da kullanılmış");
  if (Date.parse(inv.expiresAt) <= Date.now()) {
    return error(410, "invite_expired", "Bağlantının süresi dolmuş");
  }
  return inv;
}

const error = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status });

function handle<E extends Endpoint>(
  ep: E,
  resolver: (args: {
    params: Record<string, string>;
    url: URL;
    body: unknown;
  }) => z.input<E["response"]> | Response | Promise<z.input<E["response"]> | Response>,
) {
  const method = ep.method.toLowerCase() as "get" | "post" | "put" | "delete";
  const handler: HttpResponseResolver = async ({ request, params }) => {
    const body = ep.method === "GET" ? undefined : await request.json().catch(() => undefined);
    const result = await resolver({
      params: params as Record<string, string>,
      url: new URL(request.url),
      body,
    });
    if (result instanceof Response) return result;
    return HttpResponse.json(ep.response.parse(result));
  };
  return http[method](API + ep.path, handler);
}

export const handlers = [
  handle(contract.health, () => ({
    status: "ok" as const,
    db: "ok" as const,
    time: new Date().toISOString(),
  })),

  handle(contract.me, () => ({ user: session.user() })),
  handle(contract.login, ({ body }) => {
    const b = body as { email?: string; password?: string } | undefined;
    const account = accounts.get(b?.email?.toLowerCase() ?? "");
    if (!account || account.password !== b?.password) {
      return error(401, "invalid_credentials", "E-posta ya da şifre hatalı");
    }
    session.set(account.user.id);
    return { user: account.user };
  }),
  handle(contract.logout, () => {
    session.set(null);
    return { ok: true };
  }),
  handle(contract.getInvite, ({ params }) => {
    const inv = findInvite(params.token);
    if (inv instanceof Response) return inv;
    const { used: _used, ...info } = inv;
    return info;
  }),
  handle(contract.acceptInvite, ({ params, body }) => {
    const inv = findInvite(params.token);
    if (inv instanceof Response) return inv;
    const parsed = contract.acceptInvite.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Şifre en az 8 karakter olmalı");
    const existing = accounts.get(inv.email);
    const user: User = existing?.user ?? {
      id: `user-${accounts.size + 1}`,
      email: inv.email,
      displayName: inv.displayName,
      role: "player",
      clubId: null,
    };
    accounts.set(inv.email, { user, password: parsed.data.password });
    inv.used = true;
    session.set(user.id);
    return { user };
  }),

  handle(contract.listClubs, () => clubs),
  handle(contract.getClub, ({ params }) => {
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club) return error(404, "not_found", "Kulüp bulunamadı");
    return { club, players: playersByClub.get(club.id) ?? [] };
  }),
  handle(contract.getTactic, ({ params }) => {
    // Sunucudaki gibi: taktik yalnızca kulübün sahibine görünür (rakibin ilk 11'i gizli).
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün taktiğini görebilirsin");
    }
    return { tactic: tactics.get(params.clubId!) ?? null };
  }),
  handle(contract.saveTactic, ({ params, body }) => {
    const parsed = contract.saveTactic.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz taktik");
    const saved = {
      clubId: params.clubId!,
      tactic: parsed.data,
      updatedAt: new Date().toISOString(),
    };
    tactics.set(saved.clubId, saved);
    return saved;
  }),

  handle(contract.listFixtures, ({ url }) => {
    const round = url.searchParams.get("round");
    const clubId = url.searchParams.get("clubId");
    return fixturesWithScores().filter(
      (f) =>
        (!round || f.round === Number(round)) &&
        (!clubId || f.homeClubId === clubId || f.awayClubId === clubId),
    );
  }),
  handle(contract.getStandings, () => ({
    season: fixtures[0]?.season ?? 1,
    rows: computeStandings(
      clubs.map((c) => c.id),
      fixturesWithScores(),
    ),
  })),
  handle(contract.getMatch, ({ params }) => {
    const f = fixtures.find((x) => x.id === params.fixtureId);
    return f ? matchDetail(f) : error(404, "not_found", "Maç bulunamadı");
  }),
  handle(contract.getMatchReplay, ({ params }) => {
    const f = fixtures.find((x) => x.id === params.fixtureId);
    if (f?.status === "live")
      return error(409, "match_live", "Maç canlı yayında; tekrar bitince açılır");
    if (!f || f.status !== "played") return error(404, "not_found", "Maç tekrarı yok");
    return matchReplay(f);
  }),

  handle(contract.getAuditLog, ({ url }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const q = contract.getAuditLog.query.parse(Object.fromEntries(url.searchParams));
    const limit = q.limit ?? AUDIT_PAGE_SIZE;
    const older = [...audit].reverse().filter((e) => q.cursor === undefined || e.id < q.cursor);
    const entries = older.slice(0, limit);
    const last = entries.at(-1);
    return { entries, nextCursor: older.length > limit && last ? last.id : null };
  }),

  handle(contract.adminListSettings, () => settings),
  handle(contract.adminUpdateSetting, ({ params, body }) => {
    const s = settings.find((x) => x.key === params.key);
    if (!s) return error(404, "not_found", "Ayar bulunamadı");
    const before = { value: s.value };
    s.value = (body as { value: unknown }).value;
    s.isDefault = false;
    writeAudit(session.user(), "settings.update", s.key, before, { value: s.value });
    return s;
  }),
  handle(contract.adminCreateInvite, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCreateInvite.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçerli bir e-posta gir");
    const { email, displayName } = parsed.data;
    const existing = accounts.get(email);
    if (!existing && !displayName) {
      return error(400, "display_name_required", "Yeni hesap için ad gerekli");
    }
    const token = crypto.randomUUID().replaceAll("-", "");
    const invite: MockInvite = {
      kind: existing ? "reset" : "new",
      email,
      displayName: existing?.user.displayName ?? displayName!,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      used: false,
    };
    invites.set(token, invite);
    // Kod ve e-posta kayda yazılmaz; yalnızca kime ve hangi tür.
    writeAudit(session.user(), "invite.create", invite.displayName, null, { kind: invite.kind });
    const { used: _used, ...info } = invite;
    return { token, ...info };
  }),
  handle(contract.adminRunMatchday, () => {
    const jobId = `mock-${Date.now()}`;
    writeAudit(session.user(), "matchday.run", jobId);
    return { jobId };
  }),

  ...liveHandlers(() => session.user()),
];
