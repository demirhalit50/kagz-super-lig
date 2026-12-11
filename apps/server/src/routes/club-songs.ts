import { CLUB_SONG_KINDS, contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { clubSongPath } from "../domain/club-songs";
import { HttpError, notFound } from "../http/errors";
import { API_PREFIX, registerRoute } from "../http/route";
import { clubSongFile, clubSongs, removeClubSong, setClubSong } from "../league/club-songs";

/** Kulüp marşı ve gol müziği uçları (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği). */
export function clubSongRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.getClubSongs, async ({ params }) => clubSongs(db, params.clubId));

  // Şemaya uymayan gövde (ör. boyut sınırını aşan dosya) de sözleşmedeki kodla döner.
  registerRoute(
    app,
    contract.setClubSong,
    async ({ params, body, user }) => {
      if (!user?.clubId) throw new HttpError(409, "no_club", "Kulübün yok");
      return setClubSong(db, { clubId: user.clubId, kind: params.kind, actor: user, body });
    },
    { badBody: () => new HttpError(400, "bad_club_song", "Dosya bilgisi geçersiz") },
  );

  registerRoute(app, contract.adminRemoveClubSong, async ({ params, body, user }) => {
    await removeClubSong(db, {
      clubId: params.clubId,
      kind: params.kind,
      actor: user!,
      reason: body.reason,
    });
    return { ok: true as const };
  });

  /**
   * Yüklenen MP3 (sözleşme dışı; `ClubSong.url` buraya işaret eder). Herkese açıktır. Adres
   * sürümlüdür (`?v=`): güncel sürüm uzun süre önbelleğe alınır, eski ya da sürümsüz istek her
   * seferinde sorar. Tarayıcı içeriği yalnızca ses olarak yorumlar (`nosniff`).
   */
  for (const kind of CLUB_SONG_KINDS) {
    app.get(API_PREFIX + clubSongPath(":clubId", kind), async (req, reply) => {
      const { clubId } = req.params as { clubId: string };
      const file = await clubSongFile(db, clubId, kind);
      if (!file) throw notFound("Dosya");
      const current = (req.query as { v?: string }).v === String(file.version);
      return reply
        .header("content-type", "audio/mpeg")
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "default-src 'none'")
        .header(
          "cache-control",
          current ? "public, max-age=31536000, immutable" : "public, no-cache",
        )
        .send(file.mp3);
    });
  }
}
