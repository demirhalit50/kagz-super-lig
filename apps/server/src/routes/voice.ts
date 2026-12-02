import { contract } from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { registerRoute } from "../http/route";
import { liveKitFromConfig } from "../voice/livekit";
import { joinVoiceRoom, kickVoiceParticipant, listVoiceRooms } from "../voice/rooms";

/** Sesli lobiler (GAME_DESIGN › Sesli lobiler). LiveKit tanımlı değilse odalar kapalı görünür. */
export function voiceRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db } = deps;
  const backend = deps.voice !== undefined ? deps.voice : liveKitFromConfig(deps.config);
  const clock = () => deps.now?.() ?? new Date();

  registerRoute(app, contract.listVoiceRooms, async ({ user }) =>
    listVoiceRooms(db, backend, user!, clock()),
  );

  registerRoute(app, contract.joinVoiceRoom, async ({ params, user }) =>
    joinVoiceRoom(db, backend, user!, params.roomId, clock()),
  );

  registerRoute(app, contract.adminKickVoiceParticipant, async ({ params, body, user }) => {
    await kickVoiceParticipant(db, backend, user!, params.roomId, body, clock());
    return { ok: true as const };
  });
}
