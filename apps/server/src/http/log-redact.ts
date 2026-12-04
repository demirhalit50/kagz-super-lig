import type { FastifyRequest } from "fastify";

/**
 * Yolunda gizli kod taşıyan uçlar: davet, grup daveti, şifre sıfırlama. Kod bağlantının kendisidir;
 * isteğin kaydına (log) düşerse kayıtları okuyan biri hesabı ele geçirebilir.
 */
const TOKEN_PATH = /(\/auth\/(?:invites|group-invites|password-resets)\/)[^/?#]+/g;

/** Adresteki gizli kodu `***` ile değiştirir. */
export const redactTokens = (url: string) => url.replace(TOKEN_PATH, "$1***");

/** Fastify'ın istek kaydı; varsayılanla aynı, yalnızca adresteki kod gizlenir. */
export function requestLogSerializer(req: FastifyRequest) {
  return {
    method: req.method,
    url: redactTokens(req.url),
    host: req.host,
    remoteAddress: req.ip,
    remotePort: req.socket?.remotePort,
  };
}
