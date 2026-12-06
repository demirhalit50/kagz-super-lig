import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { forbidden } from "../http/errors";
import { registerRoute } from "../http/route";
import {
  acceptFriendly,
  closeFriendly,
  clubFriendlies,
  proposeFriendly,
  publicFriendlies,
} from "../league/friendlies";

/** Dostluk maçı uçları (GAME_DESIGN › Dostluk maçı; shared `friendly.ts`). */
export function friendlyRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const clock = () => deps.now?.() ?? new Date();

  const assertOwner = (userClubId: string | null | undefined, clubId: string) => {
    if (userClubId !== clubId) {
      throw forbidden("Dostluk maçı tekliflerini yalnızca kulübün sahibi yönetir");
    }
  };

  /** Herkese açık: yaklaşan, canlı ve son oynanan dostluk maçları. */
  registerRoute(app, contract.listFriendlies, async () => publicFriendlies(db, clock()));

  /** Kulübün gelen ve giden teklifleri ile maçları (yalnızca sahibine). */
  registerRoute(app, contract.listClubFriendlies, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return clubFriendlies(db, params.clubId, clock());
  });

  /** Teklif gönder. 409 `FRIENDLY_ERROR_CODES`. */
  registerRoute(app, contract.proposeFriendly, async ({ params, body, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return proposeFriendly(db, { clubId: params.clubId, body, now: clock() });
  });

  /** Gelen teklifi kabul et: maç takvime girer. */
  registerRoute(app, contract.acceptFriendly, async ({ params, user }) => {
    assertOwner(user?.clubId, params.clubId);
    return acceptFriendly(db, {
      clubId: params.clubId,
      friendlyId: params.friendlyId,
      now: clock(),
    });
  });

  for (const [ep, action] of [
    [contract.rejectFriendly, "reject"],
    [contract.withdrawFriendly, "withdraw"],
  ] as const) {
    registerRoute(app, ep, async ({ params, user }) => {
      assertOwner(user?.clubId, params.clubId);
      return closeFriendly(db, {
        clubId: params.clubId,
        friendlyId: params.friendlyId,
        action,
        now: clock(),
      });
    });
  }
}
