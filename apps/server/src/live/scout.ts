import { simulateMatch, type TacticSnapshot } from "@kagz/engine";
import { LiveScoutSchema, type LiveScout, type MatchEvent, type User } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { analysts, fixtures, matchInputs, matches } from "../db/schema";
import { revealTactic } from "../domain/analyst-report";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import type { LiveRoom, LiveRooms } from "./rooms";

/**
 * Maç içi danışman (GAME_DESIGN › Analist › Maç içi danışman; sözleşme shared `live-scout.ts`).
 *
 * Analist rakibin o an geçerli taktiğini (asıl taktik + devreye girmiş canlı değişiklikler + o an
 * etkin senaryo) Gözlem'i kadar görür. O an geçerli taktik motorun taktik geçmişinden
 * (`MatchResult.tactics`) okunur; "o an" yayının saatidir (izleyiciye gösterilen an), ilerisi
 * hiçbir zaman dönmez. Yalnızca maçın iki menajeri; analisti olmayan kulübe `scout: null`.
 */

/**
 * Odanın taktik geçmişi, odanın olay listesine bağlı: canlı taktik maçı yeniden simüle edince
 * olaylar değişir ve geçmiş yeniden hesaplanır (ya da `rememberTactics` ile hemen yazılır).
 */
const logs = new WeakMap<LiveRoom, { events: readonly MatchEvent[]; tactics: TacticSnapshot[] }>();

/** Yeniden simülasyonun taktik geçmişi (canlı taktik çağırır; olaylar odaya yazıldıktan sonra). */
export function rememberTactics(room: LiveRoom, tactics: TacticSnapshot[]): void {
  logs.set(room, { events: room.events, tactics });
}

/** Maç aynı seed, girdi ve canlı emirlerle (konum kaydı olmadan) yeniden oynatılır. */
async function tacticLog(db: Db, room: LiveRoom): Promise<TacticSnapshot[]> {
  const cached = logs.get(room);
  if (cached && cached.events === room.events) return cached.tactics;
  const events = room.events;
  const { fixtureId } = room;
  const [fixture] = await db
    .select({ seed: fixtures.seed })
    .from(fixtures)
    .where(eq(fixtures.id, fixtureId));
  const [locked] = await db
    .select({ input: matchInputs.input })
    .from(matchInputs)
    .where(eq(matchInputs.fixtureId, fixtureId));
  const [match] = await db
    .select({ liveOrders: matches.liveOrders })
    .from(matches)
    .where(eq(matches.fixtureId, fixtureId));
  if (!fixture || !locked || !match) throw new Error(`Canlı maçın kaydı eksik: ${fixtureId}`);
  const { input } = locked;
  const result = simulateMatch(
    input.home,
    input.away,
    fixture.seed,
    { ...input.config, recordFrames: false },
    match.liveOrders,
  );
  // Bu arada maç yeniden simüle edildiyse (olaylar değişti) önbelleğe yazılmaz.
  if (room.events === events) logs.set(room, { events, tactics: result.tactics });
  return result.tactics;
}

export async function getLiveScout(
  rooms: LiveRooms,
  db: Db,
  fixtureId: string,
  user: Pick<User, "clubId">,
): Promise<LiveScout> {
  const room = await rooms.open(fixtureId);
  if (room === "not_found") throw notFound("Maç");
  if (room === "not_live") throw new HttpError(409, "match_not_live", "Maç canlı değil");
  const side = rooms.roleOf(room, user);
  if (side === "spectator") {
    throw new HttpError(403, "not_match_manager", "Danışman yalnızca maçın menajerlerine görünür");
  }
  const rules = await getSetting(db, "liveAdvice.rules");
  const [analyst] = await db
    .select({ id: analysts.id, attributes: analysts.attributes })
    .from(analysts)
    .where(eq(analysts.clubId, room.clubIds[side]));
  if (!analyst) return LiveScoutSchema.parse({ fixtureId, rules, scout: null });

  // Yayının saati (izleyiciye gösterilen an); önden gönderilen kısım bile kullanılmaz.
  const at = Math.max(0, Math.floor(rooms.clock(room).matchSeconds));
  const opponent = side === "home" ? "away" : "home";
  const current =
    (await tacticLog(db, room)).filter((s) => s.side === opponent && s.t <= at).at(-1) ?? null;
  const revealed = revealTactic(
    current,
    analyst.attributes.observation,
    await getSetting(db, "analyst.observation"),
  );
  return LiveScoutSchema.parse({
    fixtureId,
    rules,
    scout: { analystId: analyst.id, at, revealed },
  });
}
