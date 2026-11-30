import type { ApiError } from "@kagz/shared";
import type { FastifyInstance } from "fastify";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Kayıt") => new HttpError(404, "not_found", `${what} bulunamadı`);
export const forbidden = (msg = "Bu işlem için yetkin yok") => new HttpError(403, "forbidden", msg);
export const unauthorized = () => new HttpError(401, "unauthorized", "Giriş yapmalısın");
export const badRequest = (msg: string, details?: unknown) =>
  new HttpError(400, "bad_request", msg, details);

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      const body: ApiError = {
        error: { code: err.code, message: err.message, details: err.details },
      };
      return reply.status(err.status).send(body);
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply
        .status(e.statusCode)
        .send({ error: { code: "bad_request", message: e.message ?? "Geçersiz istek" } });
    }
    req.log.error(err);
    return reply
      .status(500)
      .send({ error: { code: "internal", message: "Sunucu hatası" } } satisfies ApiError);
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: "not_found", message: "Uç bulunamadı" } }),
  );
}
