import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { blockedOf, financeDetail, financeSummaries } from "../league/finance";

export function financeRoutes(app: FastifyInstance, { db }: AppDeps) {
  /**
   * Her kulübün bütçesi ve maaş toplamı / tavanı (lig üyelerine açık; Halit kararı). Bloke tutar
   * burada yoktur: açık artırmada kimin önde olduğunu ele verirdi.
   */
  registerRoute(app, contract.listFinances, async () => financeSummaries(db));

  /**
   * Kulübün finans ayrıntısı: gelir-gider dökümü, oyuncu maaşları ve bütçe hareketleri. Yalnızca
   * kulübün sahibi görür.
   */
  registerRoute(app, contract.getClubFinance, async ({ params, user }) => {
    const detail = await financeDetail(db, params.clubId, 0);
    if (!detail) throw notFound("Kulüp");
    if (user?.clubId !== params.clubId) {
      throw forbidden("Finans ayrıntısını yalnızca kulübün sahibi görür");
    }
    const blocked = await blockedOf(db, params.clubId);
    return {
      ...detail,
      blocked,
      available: Math.max(0, detail.summary.budget - blocked),
    };
  });
}
