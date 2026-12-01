import type { Endpoint, User } from "@kagz/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";
import { HttpError, badRequest, forbidden, unauthorized } from "./errors";

export const API_PREFIX = "/api";

export interface RouteContext<E extends Endpoint> {
  params: z.output<E["params"]>;
  query: z.output<E["query"]>;
  body: z.output<E["body"]>;
  /** Erişimi "user" veya "admin" olan uçlarda her zaman dolu. */
  user: User | null;
  req: FastifyRequest;
  reply: FastifyReply;
}

/**
 * Sözleşmedeki bir uç noktayı Fastify'a kaydeder.
 * - Erişim kontrolü (public / user / admin)
 * - params, query, body Zod ile doğrulanır
 * - İşleyicinin dönüşü YANIT ŞEMASIYLA parse edilir: şemada olmayan alan (ör. gizli
 *   oyuncu değerleri) yanıta asla giremez; uyumsuzlukta 500 döner ve loglanır.
 */
export function registerRoute<E extends Endpoint>(
  app: FastifyInstance,
  endpoint: E,
  handler: (ctx: RouteContext<E>) => Promise<z.input<E["response"]>>,
) {
  app.route({
    method: endpoint.method,
    url: API_PREFIX + endpoint.path,
    handler: async (req, reply) => {
      const user = req.user;
      if (endpoint.access !== "public" && !user) throw unauthorized();
      if (endpoint.access === "admin") {
        if (user?.role !== "admin") throw forbidden("Bu uç yalnızca adminler içindir");
        // Admin girişi iki faktörlüdür: oturum TOTP ile doğrulanmış olmalı (auth/sessions.ts).
        if (req.adminAccess !== "ok") {
          throw req.adminAccess === "totp_setup_required"
            ? new HttpError(
                403,
                "totp_setup_required",
                "Admin paneli için önce iki faktörlü doğrulamayı kurmalısın",
              )
            : new HttpError(403, "totp_required", "Admin paneli için doğrulama kodunu gir");
        }
      }

      const parse = <S extends z.ZodTypeAny>(schema: S, value: unknown, part: string) => {
        const r = schema.safeParse(value ?? {});
        if (!r.success) throw badRequest(`Geçersiz ${part}`, r.error.flatten());
        return r.data as z.output<S>;
      };
      const params = parse(endpoint.params, req.params, "yol parametresi");
      const query = parse(endpoint.query, req.query, "sorgu");
      const body = parse(endpoint.body, req.body, "gövde");

      const result = await handler({ params, query, body, user, req, reply });
      const out = endpoint.response.safeParse(result);
      if (!out.success) {
        req.log.error(
          { issues: out.error.issues, path: endpoint.path },
          "Yanıt sözleşmeye uymuyor (sızıntı engellendi)",
        );
        throw new HttpError(500, "response_contract", "Sunucu yanıtı sözleşmeye uymuyor");
      }
      return reply.send(out.data);
    },
  });
}
