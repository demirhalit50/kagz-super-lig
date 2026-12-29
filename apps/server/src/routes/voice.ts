import { contract } from "@kagz/shared";
import { and, eq, ne } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import { clubs, users } from "../db/schema";
import { forbidden } from "../http/errors";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { liveKitFromConfig } from "../voice/livekit";
import {
  joinVoiceRoom,
  kickVoiceParticipant,
  listVoiceRooms,
  stopVoiceShare,
} from "../voice/rooms";

/** Sesli lobiler (GAME_DESIGN › Sesli lobiler). LiveKit tanımlı değilse odalar kapalı görünür. */
export function voiceRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const backend = deps.voice !== undefined ? deps.voice : liveKitFromConfig(deps.config);
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.listManagerActivity, async ({ user }) => {
    if (!user || user.role === "guest") throw forbidden();
    const rows = await db
      .select({ clubId: clubs.id, seen: users.lastSeenAt, hidden: users.lastSeenHidden })
      .from(clubs)
      .innerJoin(users, eq(clubs.ownerUserId, users.id))
      .where(and(activeClub(), eq(clubs.isBot, false), ne(users.role, "guest")));
    const now = clock().getTime();
    return rows.map(({ clubId, seen, hidden }) => ({
      clubId,
      minutesAgo: seen && !hidden ? Math.max(0, Math.floor((now - seen.getTime()) / 60_000)) : null,
      hidden: hidden && clubId === user.clubId,
    }));
  });

  registerRoute(app, contract.setLastSeenHidden, async ({ body, user }) => {
    if (!user || user.role === "guest") throw forbidden();
    await db.update(users).set({ lastSeenHidden: body.hidden }).where(eq(users.id, user.id));
    return { hidden: body.hidden };
  });

  registerRoute(app, contract.listVoiceRooms, async () => listVoiceRooms(db, backend, clock()));

  registerRoute(app, contract.joinVoiceRoom, async ({ params, user }) =>
    joinVoiceRoom(db, backend, user!, params.roomId, clock()),
  );

  registerRoute(app, contract.adminKickVoiceParticipant, async ({ params, body, user }) => {
    await kickVoiceParticipant(db, backend, user!, params.roomId, body, clock());
    return { ok: true as const };
  });

  registerRoute(app, contract.adminStopVoiceShare, async ({ params, body, user }) => {
    await stopVoiceShare(db, backend, user!, params.roomId, body);
    return { ok: true as const };
  });
}
