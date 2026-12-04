import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import { clubFacilities, upgradeFacility } from "../league/facilities";

/** Tesis uçları (GAME_DESIGN › Stadyum ve ekonomi): stadyum, altyapı ve scout ağı. */
export function facilityRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  /** Tesis seviyeleri ve inşaatlar (herkese açık); kullanılabilir bütçe yalnızca sahibine. */
  registerRoute(app, contract.getClubFacilities, async ({ params, user }) =>
    clubFacilities(db, params.clubId, {
      isOwner: user?.clubId === params.clubId,
      now: clock(),
    }),
  );

  /** Bir seviye yükseltme başlat (bedel peşin). Hatalar 409 `UPGRADE_FACILITY_ERROR_CODES`. */
  registerRoute(app, contract.upgradeFacility, async ({ params, user }) => {
    if (user?.clubId !== params.clubId) {
      throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
    }
    const now = clock();
    await upgradeFacility(db, { clubId: params.clubId, kind: params.kind, now });
    return clubFacilities(db, params.clubId, { isOwner: true, now });
  });

  /** Scout ağını bir seviye yükselt (stadyum ve altyapıyla aynı kurallar ve hatalar). */
  registerRoute(app, contract.upgradeScoutNetwork, async ({ params, user }) => {
    if (user?.clubId !== params.clubId) {
      throw forbidden("Bu işlemi yalnızca kulübün sahibi yapabilir");
    }
    const now = clock();
    await upgradeFacility(db, { clubId: params.clubId, kind: "scoutNetwork", now });
    return clubFacilities(db, params.clubId, { isOwner: true, now });
  });
}
