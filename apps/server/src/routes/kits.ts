import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { parseKitImageFile } from "../domain/kits";
import { HttpError, notFound } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import { kitImage, kitStatus, removeKitImage, setKitImage, setKits } from "../league/kits";

/** Kulüp kimliği (uuid); başka bir şey veritabanına gitmeden 404 olur. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Kulüp formaları uçları (GAME_DESIGN › Forma tasarımı; Halit kararı, 2026-12-04). */
export function kitRoutes(app: FastifyInstance, { db }: AppDeps) {
  const ownClub = (clubId: string | null | undefined) => {
    if (!clubId) throw new HttpError(409, "no_club", "Kulübün yok");
    return clubId;
  };

  registerRoute(app, contract.getKitStatus, async ({ user }) =>
    kitStatus(db, ownClub(user?.clubId)),
  );

  registerRoute(app, contract.setClubKits, async ({ body, user }) =>
    setKits(db, { clubId: ownClub(user?.clubId), actor: user!, body }),
  );

  // Şemaya uymayan gövde (ör. 300 KB sınırını aşan görsel) de sözleşmedeki kodla döner.
  registerRoute(
    app,
    contract.setKitImage,
    async ({ params, body, user }) =>
      setKitImage(db, {
        clubId: ownClub(user?.clubId),
        actor: user!,
        kind: params.kind,
        side: body.side,
        pngBase64: body.pngBase64,
      }),
    { badBody: () => new HttpError(400, "bad_kit_image", "Forma görseli geçersiz") },
  );

  registerRoute(app, contract.removeKitImage, async ({ params, query, user }) =>
    removeKitImage(db, {
      clubId: ownClub(user?.clubId),
      actor: user!,
      kind: params.kind,
      side: query.side,
    }),
  );

  registerRoute(app, contract.adminRemoveKitImage, async ({ params, body, user }) => {
    await removeKitImage(db, {
      clubId: params.clubId,
      actor: user!,
      kind: params.kind,
      side: body.side,
      reason: body.reason,
    });
    return { ok: true as const };
  });

  /**
   * Yüklenen forma görseli (sözleşme dışı; `KitDesign.imageUrl` ve `backImageUrl` buraya işaret
   * eder: `home.png`, `home-back.png`…). Herkese açıktır. Adres sürümlüdür (`?v=`): güncel sürüm
   * uzun süre önbelleğe alınır, eski ya da sürümsüz istek her seferinde sorar. Tarayıcı içeriği
   * yalnızca görsel olarak yorumlar (`nosniff`).
   */
  app.get(API_PREFIX + "/clubs/:clubId/kits/:file", async (req, reply) => {
    const { clubId, file } = req.params as { clubId: string; file: string };
    const which = parseKitImageFile(file);
    if (!UUID.test(clubId) || !which) throw notFound("Forma görseli");
    const image = await kitImage(db, clubId, which.kind, which.side);
    if (!image) throw notFound("Forma görseli");
    const current = (req.query as { v?: string }).v === String(image.version);
    return reply
      .header("content-type", "image/png")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'")
      .header("cache-control", current ? "public, max-age=31536000, immutable" : "public, no-cache")
      .send(image.png);
  });
}
