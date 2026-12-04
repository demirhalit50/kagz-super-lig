import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { mascotImagePath } from "../domain/mascot";
import { HttpError, notFound } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import {
  mascotImage,
  mascotStatus,
  removeMascot,
  removeSlogan,
  setMascot,
  setSlogan,
} from "../league/mascot";

/** Kulüp maskotu ve sloganı uçları (GAME_DESIGN › Kulüp maskotu ve sloganı; Halit kararı, 2026-12-04). */
export function mascotRoutes(app: FastifyInstance, { db }: AppDeps) {
  const ownClub = (clubId: string | null | undefined) => {
    if (!clubId) throw new HttpError(409, "no_club", "Kulübün yok");
    return clubId;
  };

  registerRoute(app, contract.getMascotStatus, async ({ user }) =>
    mascotStatus(db, ownClub(user?.clubId)),
  );

  // Şemaya uymayan gövde (ör. 300 KB sınırını aşan görsel) de sözleşmedeki kodla döner.
  registerRoute(
    app,
    contract.setClubMascot,
    async ({ body, user }) => setMascot(db, { clubId: ownClub(user?.clubId), actor: user!, body }),
    { badBody: () => new HttpError(400, "bad_mascot_image", "Maskot bilgisi geçersiz") },
  );

  registerRoute(app, contract.setClubSlogan, async ({ body, user }) =>
    setSlogan(db, { clubId: ownClub(user?.clubId), actor: user!, slogan: body.slogan }),
  );

  registerRoute(app, contract.adminRemoveMascot, async ({ params, body, user }) => {
    await removeMascot(db, { clubId: params.clubId, actor: user!, reason: body.reason });
    return { ok: true as const };
  });

  registerRoute(app, contract.adminRemoveSlogan, async ({ params, body, user }) => {
    await removeSlogan(db, { clubId: params.clubId, actor: user!, reason: body.reason });
    return { ok: true as const };
  });

  /** Yüklenen maskot görseli (sözleşme dışı; `Club.mascot.url` buraya işaret eder). Herkese açık. */
  app.get(API_PREFIX + mascotImagePath(":clubId"), async (req, reply) => {
    const { clubId } = req.params as { clubId: string };
    const image = await mascotImage(db, clubId);
    if (!image) throw notFound("Maskot");
    const current = (req.query as { v?: string }).v === String(image.version);
    return reply
      .header("content-type", "image/png")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'")
      .header("cache-control", current ? "public, max-age=31536000, immutable" : "public, no-cache")
      .send(image.png);
  });
}
