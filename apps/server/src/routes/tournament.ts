import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import {
  joinTournament,
  leaveTournament,
  tournamentById,
  tournamentHistory,
  tournamentOverview,
} from "../league/tournament";

/** Salı Turnuvası uçları (GAME_DESIGN › Salı Turnuvası; shared `tournament.ts`). */
export function tournamentRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) {
      throw forbidden("Salı Turnuvası'na kulübü yalnızca sahibi yazdırır");
    }
  };

  /** Kaydı açık ya da oynanan turnuva, son biten turnuva ve kurallar. */
  registerRoute(app, contract.getTournament, async () => tournamentOverview(db));

  /** Oynanmış turnuvalar, yeniden eskiye. */
  registerRoute(app, contract.listTournaments, async () => tournamentHistory(db));

  /** Bir turnuvanın eşleşmeleri ve kurası. */
  registerRoute(app, contract.getTournamentById, async ({ params }) =>
    tournamentById(db, params.tournamentId),
  );

  /** "Katıl": kayıt kapanana kadar. 409 `TOURNAMENT_ERROR_CODES`. */
  registerRoute(app, contract.joinTournament, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return joinTournament(db, { clubId: params.clubId, now: clock() });
  });

  /** "Vazgeç": kayıt kapanana kadar. */
  registerRoute(app, contract.leaveTournament, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return leaveTournament(db, { clubId: params.clubId, now: clock() });
  });
}
