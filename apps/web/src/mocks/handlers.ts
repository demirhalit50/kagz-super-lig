import { contract, type Endpoint, type SavedTactic, type Setting } from "@kagz/shared";
import { http, HttpResponse, type HttpResponseResolver } from "msw";
import type { z } from "zod";
import {
  clubs,
  fixtures,
  fixturesWithScores,
  matchDetail,
  matchReplay,
  mockUser,
  playersByClub,
} from "./data";

/**
 * MSW mock API. Yollar ve şemalar @kagz/shared sözleşmesinden gelir.
 * Her yanıt, gerçek sunucu gibi, yanıt şemasıyla parse edilir; böylece mock'lar sözleşmeden sapamaz.
 * Backend'de henüz olmayan bir uç için: önce shared'a ekle, sonra buraya handler yaz.
 */

const API = "/api";
const tactics = new Map<string, SavedTactic>();
const settings: Setting[] = [
  { key: "engine.homeAdvantage", value: 0.015, isDefault: true },
  { key: "engine.xgMultiplier", value: 0.92, isDefault: true },
  { key: "league.matchdayCron", value: "0 21 * * 2,5", isDefault: true },
  { key: "league.tacticLockMinutes", value: 60, isDefault: true },
];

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

  handle(contract.me, () => ({ user: mockUser })),
  handle(contract.login, () => ({ user: mockUser })),
  handle(contract.logout, () => ({ ok: true })),

  handle(contract.listClubs, () => clubs),
  handle(contract.getClub, ({ params }) => {
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club) return error(404, "not_found", "Kulüp bulunamadı");
    return { club, players: playersByClub.get(club.id) ?? [] };
  }),
  handle(contract.getTactic, ({ params }) => ({ tactic: tactics.get(params.clubId!) ?? null })),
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
  handle(contract.getMatch, ({ params }) => {
    const f = fixtures.find((x) => x.id === params.fixtureId);
    return f ? matchDetail(f) : error(404, "not_found", "Maç bulunamadı");
  }),
  handle(contract.getMatchReplay, ({ params }) => {
    const f = fixtures.find((x) => x.id === params.fixtureId);
    if (!f || f.status !== "played") return error(404, "not_found", "Maç tekrarı yok");
    return matchReplay(f);
  }),

  handle(contract.adminListSettings, () => settings),
  handle(contract.adminUpdateSetting, ({ params, body }) => {
    const s = settings.find((x) => x.key === params.key);
    if (!s) return error(404, "not_found", "Ayar bulunamadı");
    s.value = (body as { value: unknown }).value;
    s.isDefault = false;
    return s;
  }),
  handle(contract.adminRunMatchday, () => ({ jobId: `mock-${Date.now()}` })),
];
