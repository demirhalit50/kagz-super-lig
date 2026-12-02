import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { crestImagePath } from "../domain/crest";
import { HttpError, notFound } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import { crestImage, crestStatus, removeCrest, setCrest } from "../league/crest";

/** Kulüp arması uçları (GAME_DESIGN › Kulüp arması; Halit kararı, 2026-12-02). */
export function crestRoutes(app: FastifyInstance, { db }: AppDeps) {
  const ownClub = (clubId: string | null | undefined) => {
    if (!clubId) throw new HttpError(409, "no_club", "Kulübün yok");
    return clubId;
  };

  registerRoute(app, contract.getCrestStatus, async ({ user }) =>
    crestStatus(db, ownClub(user?.clubId)),
  );

  // Şemaya uymayan gövde (ör. 300 KB sınırını aşan görsel) de sözleşmedeki kodla döner.
  registerRoute(
    app,
    contract.setClubCrest,
    async ({ body, user }) => setCrest(db, { clubId: ownClub(user?.clubId), actor: user!, body }),
    { badBody: () => new HttpError(400, "bad_crest_image", "Arma bilgisi geçersiz") },
  );

  registerRoute(app, contract.adminRemoveCrest, async ({ params, body, user }) => {
    await removeCrest(db, { clubId: params.clubId, actor: user!, reason: body.reason });
    return { ok: true as const };
  });

  /**
   * Yüklenen arma görseli (sözleşme dışı; `Club.crest.url` buraya işaret eder). Herkese açıktır.
   * Adres sürümlüdür (`?v=`): güncel sürüm uzun süre önbelleğe alınır, eski ya da sürümsüz istek
   * her seferinde sorar. Tarayıcı içeriği yalnızca görsel olarak yorumlar (`nosniff`).
   */
  app.get(API_PREFIX + crestImagePath(":clubId"), async (req, reply) => {
    const { clubId } = req.params as { clubId: string };
    const image = await crestImage(db, clubId);
    if (!image) throw notFound("Arma");
    const current = (req.query as { v?: string }).v === String(image.version);
    return reply
      .header("content-type", "image/png")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'")
      .header("cache-control", current ? "public, max-age=31536000, immutable" : "public, no-cache")
      .send(image.png);
  });
}
