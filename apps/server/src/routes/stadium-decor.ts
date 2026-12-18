import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { HttpError, notFound } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import {
  adminClearDecor,
  decorImage,
  decorImagePath,
  decorStatus,
  matchDecorOf,
  saveDecor,
  uploadDecorImage,
} from "../social/stadium-decor";

/** Stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri; Halit kararı, 2026-12-18). */
export function stadiumDecorRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.getStadiumDecor, async ({ user }) => decorStatus(db, user!, clock()));
  registerRoute(app, contract.saveStadiumDecor, async ({ body, user }) =>
    saveDecor(db, user!, body.decor, clock()),
  );
  // Şemaya uymayan gövde (ör. 300 KB sınırını aşan görsel) de sözleşmedeki kodla döner.
  registerRoute(
    app,
    contract.uploadDecorImage,
    async ({ body, user }) => uploadDecorImage(db, user!, body, clock()),
    { badBody: () => new HttpError(400, "bad_decor_image", "Görsel bilgisi geçersiz") },
  );
  registerRoute(app, contract.getMatchDecor, async ({ params }) =>
    matchDecorOf(db, params.fixtureId),
  );
  registerRoute(app, contract.adminClearDecor, async ({ params, body, user }) => {
    await adminClearDecor(db, user!, params.clubId, body);
    return { ok: true as const };
  });

  /**
   * Yüklenen özel pankart görseli (sözleşme dışı; `customBannerUrl` buraya işaret eder). Herkese
   * açıktır; arma görseliyle aynı önbellek ve güvenlik başlıkları.
   */
  app.get(API_PREFIX + decorImagePath(":clubId"), async (req, reply) => {
    const { clubId } = req.params as { clubId: string };
    const image = await decorImage(db, clubId);
    if (!image) throw notFound("Pankart görseli");
    const current = (req.query as { v?: string }).v === String(image.version);
    return reply
      .header("content-type", image.mime)
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'")
      .header("cache-control", current ? "public, max-age=31536000, immutable" : "public, no-cache")
      .send(image.bytes);
  });
}
