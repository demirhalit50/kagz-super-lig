import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { backupFromDeps } from "../backup/pre-risky";
import { badRequest } from "../http/errors";
import { registerRoute } from "../http/route";
import { resetLeague } from "../league/league-reset";
import {
  admitJoiningClubs,
  cancelFixture,
  cancelSeason,
  joiningClubsStatus,
  restartSeason,
} from "../league/match-controls";
import { dayIn } from "../league/season-redraw";
import { previewReschedule, rescheduleSeason } from "../league/season-reschedule";
import { currentSeason } from "../league/service";
import { closeTransferWindow, openTransferWindow } from "../league/transfer-window";
import { getSetting } from "../settings/service";
import { toFixture } from "./matches";

/**
 * Admin maç ve lig kontrolleri: maç iptali (oynanmamış ya da hükmen), ligi iptal et, ligi yeniden
 * başlat, ligi sıfırla, transfer dönemini aç / kapat (GAME_DESIGN › Maç iptali, Ligi iptal et, Ligi
 * yeniden başlat, Ligi sıfırla, Transfer › Admin aç/kapat). Kurallar `league/match-controls.ts`,
 * `league/league-reset.ts` ve `league/transfer-window.ts`'te; işlem kaydı orada aynı
 * transaction'da yazılır.
 */
export function matchControlRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, now } = deps;
  const clock = () => now?.() ?? new Date();
  // Ligin tamamını değiştiren işlemlerden önce veritabanı yedeği (backup/pre-risky.ts).
  const backup = backupFromDeps(deps, (msg, err) => app.log.error({ err }, msg));

  registerRoute(app, contract.adminCancelFixture, async ({ params, body, user }) => {
    const { fixture, score } = await cancelFixture(db, params.fixtureId, body, user, clock());
    return toFixture(fixture, score);
  });

  registerRoute(app, contract.adminCancelSeason, async ({ body, user }) => {
    await backup?.run("sezon-iptal");
    return cancelSeason(db, body.season, body.reason, user, clock());
  });

  registerRoute(app, contract.adminResetLeague, async ({ body, user }) => {
    await backup?.run("lig-sifirla");
    return resetLeague(db, body.reason, user, clock());
  });

  registerRoute(app, contract.adminRestartSeason, async ({ body, user }) => {
    const at = clock();
    // Geçmiş bir günden başlatılırsa ilk haftalar anında oynanırdı.
    if (body.startsOn < dayIn(await getSetting(db, "league.timezone"), at)) {
      throw badRequest("Lig geçmiş bir günden başlatılamaz");
    }
    await backup?.run("sezon-yeniden");
    return restartSeason(
      db,
      {
        season: body.season,
        startsOn: body.startsOn,
        reason: body.reason,
        ...(body.divisions ? { divisions: body.divisions } : {}),
      },
      user,
      at,
    );
  });

  registerRoute(app, contract.adminJoiningClubs, async () => joiningClubsStatus(db, clock()));

  registerRoute(app, contract.adminAdmitJoiningClubs, async ({ body, user }) =>
    admitJoiningClubs(db, { season: body.season, reason: body.reason }, user, clock()),
  );

  registerRoute(app, contract.adminSeasonReschedulePreview, async () =>
    previewReschedule(db, await currentSeason(db), clock()),
  );

  registerRoute(app, contract.adminSeasonReschedule, async ({ body, user }) => {
    await backup?.run("takvim-tasima");
    return rescheduleSeason(db, { season: body.season, reason: body.reason }, user, clock());
  });

  registerRoute(app, contract.adminOpenTransferWindow, async ({ body, user }) =>
    openTransferWindow(db, { actor: user, reason: body.reason, now: clock() }),
  );

  registerRoute(app, contract.adminCloseTransferWindow, async ({ body, user }) =>
    closeTransferWindow(db, { actor: user, reason: body.reason, now: clock() }),
  );
}
