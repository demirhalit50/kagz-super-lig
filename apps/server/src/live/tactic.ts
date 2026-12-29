import { liveRatings, simulateMatch } from "@kagz/engine";
import {
  LiveTacticStatusSchema,
  liveConditionAt,
  liveFirstHalfEnd,
  liveOrderMinute,
  liveOrderTime,
  liveTacticLeadSeconds,
  liveTacticProblem,
  liveTacticStatus,
  liveTeamAt,
  type LiveTacticChange,
  type LiveTacticOrder,
  type LiveTacticStatus,
  type MatchEvent,
  type MatchInput,
  type MatchLineups,
  type Side,
  type User,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matchInputs, matches } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { teamStaff } from "../league/coach-effects";
import { getSetting } from "../settings/service";
import type { LiveRoom, LiveRooms } from "./rooms";
import { rememberTactics } from "./scout";

/**
 * Canlı taktik değişikliği (GAME_DESIGN › Canlı taktik değişikliği; sözleşme: shared
 * `live-tactic.ts`).
 *
 * Menajerin değişikliği bir emre çevrilir (devreye gireceği dakika + değişiklik). Maç aynı seed
 * ve o ana kadarki bütün emirlerle baştan yeniden simüle edilir; motor deterministik olduğu için
 * emrin dakikasından önceki her şey aynı kalır. Yayında gönderilmiş kısım yine de denetlenir:
 * farklıysa hiçbir şey kaydedilmez. Sonra maç kaydı, olaylar ve canlı oda yenisiyle değişir.
 */

const EVENT_BATCH = 500;

interface Loaded {
  room: LiveRoom;
  side: Side;
  seed: string;
  scheduledAt: Date;
  clubId: string;
  input: MatchInput;
  orders: LiveTacticOrder[];
  /** Maç kadrosu (ilk 11'in sırası kondisyon örneğindeki sıradır). */
  lineups: MatchLineups;
}

interface Rules {
  windows: number;
  lead: number;
}

const closed = (reason: string) =>
  new HttpError(409, "live_tactic_closed", `Şu an taktik değiştirilemez (${reason})`);
const invalid = (message: string) => new HttpError(400, "invalid_live_tactic", message);

async function load(rooms: LiveRooms, db: Db, fixtureId: string, user: Pick<User, "clubId">) {
  const room = await rooms.open(fixtureId);
  if (room === "not_found") throw notFound("Maç");
  if (room === "not_live") throw new HttpError(409, "match_not_live", "Maç canlı değil");
  const role = rooms.roleOf(room, user);
  if (role === "spectator") {
    throw new HttpError(403, "not_match_manager", "Taktiği yalnızca maçın menajerleri değiştirir");
  }
  return loadSide(db, room, role);
}

async function loadSide(db: Db, room: LiveRoom, role: Side): Promise<Loaded> {
  const { fixtureId } = room;
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  const [locked] = await db
    .select({ input: matchInputs.input })
    .from(matchInputs)
    .where(eq(matchInputs.fixtureId, fixtureId));
  const [match] = await db
    .select({ liveOrders: matches.liveOrders, lineups: matches.lineups })
    .from(matches)
    .where(eq(matches.fixtureId, fixtureId));
  if (!fixture || !locked || !match) throw new Error(`Canlı maçın kaydı eksik: ${fixtureId}`);
  const loaded: Loaded = {
    room,
    side: role,
    seed: fixture.seed,
    scheduledAt: fixture.scheduledAt,
    clubId: role === "home" ? fixture.homeClubId : fixture.awayClubId,
    input: locked.input,
    orders: match.liveOrders,
    lineups: match.lineups,
  };
  return loaded;
}

/** Bütün emirlerle maçı yeniden simüle eder, gönderilmiş kısmı denetler, kaydeder ve odayı yeniler. */
async function resimulate(rooms: LiveRooms, db: Db, l: Loaded, orders: LiveTacticOrder[]) {
  const fixtureId = l.room.fixtureId;
  const result = simulateMatch(l.input.home, l.input.away, l.seed, l.input.config, orders);

  // Yayında gösterilmiş (ve önden gönderilmiş) an değişmemeli.
  if (!samePrefix(l.room.events, result.events, rooms.revealed(l.room))) {
    throw new Error(`Canlı taktik geçmişi değiştirdi: ${fixtureId}`);
  }

  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await tx
      .update(matches)
      .set({
        homeScore: result.score.home,
        awayScore: result.score.away,
        stats: result.stats,
        lineups: result.lineups,
        positions: result.frames,
        condition: result.condition,
        ratings: result.ratings,
        playerOfTheMatchId: result.playerOfTheMatchId,
        extraTime: result.extraTime,
        penaltiesHome: result.penalties?.home ?? null,
        penaltiesAway: result.penalties?.away ?? null,
        shootout: result.shootout.length > 0 ? result.shootout : null,
        aftermath: {
          injuries: result.injuries.map((i) => ({ playerId: i.playerId, matches: i.matches })),
          finalCondition: result.finalCondition,
        },
        liveOrders: orders,
      })
      .where(eq(matches.fixtureId, fixtureId));
    await tx.delete(matchEvents).where(eq(matchEvents.fixtureId, fixtureId));
    for (let i = 0; i < result.events.length; i += EVENT_BATCH) {
      await tx.insert(matchEvents).values(
        result.events.slice(i, i + EVENT_BATCH).map((e) => ({
          fixtureId,
          seq: e.seq,
          t: e.t,
          minute: e.minute,
          added: e.added ?? null,
          type: e.type,
          side: e.side,
          playerId: e.playerId,
          targetPlayerId: e.targetPlayerId,
          zone: e.zone,
          xg: e.xg,
          difficulty: e.difficulty ?? null,
          shotKind: e.shotKind ?? null,
          woodwork: e.woodwork ?? null,
          snapshot: e.snapshot,
        })),
      );
    }
  });
  rooms.replaceMatch(l.room, result.events, result.frames, result.condition, result.shootout);
  rememberTactics(l.room, result.tactics);
}

async function rules(db: Db): Promise<Rules> {
  return {
    windows: await getSetting(db, "live.tacticWindows"),
    lead: await getSetting(db, "live.tacticLeadSeconds"),
  };
}

function status(rooms: LiveRooms, l: Loaded, r: Rules): LiveTacticStatus {
  const now = rooms.clock(l.room).matchSeconds;
  return LiveTacticStatusSchema.parse({
    ...liveTacticStatus({
      fixtureId: l.room.fixtureId,
      side: l.side,
      tactic: l.input[l.side].tactic,
      orders: l.orders,
      events: l.room.events,
      now,
      live: rooms.isLive(l.room),
      endMatchSeconds: l.room.endMatchSeconds,
      windows: r.windows,
      // Hızlı yayında önden gönderilen kısım uzar; değişiklik ondan sonra devreye girer
      // (Hamıbıra kararı, 2026-12-04).
      leadSeconds: liveTacticLeadSeconds(
        r.lead,
        rooms.revealed(l.room) - now,
        rooms.speedOf(l.room),
      ),
    }),
    // Değişiklik panelinde yorulanı görmek için: yalnızca yayında gösterilen dakikaya kadar.
    condition: liveConditionAt({
      side: l.side,
      starters: l.lineups[l.side],
      players: l.input[l.side].players,
      events: l.room.events,
      samples: l.room.condition,
      now,
    }),
    // Taktik penceresinde kimin nasıl oynadığını görmek için: "Puanlar" panelindeki canlı puan,
    // yalnızca yayında gösterilen ana kadarki olaylardan.
    rating: liveRatingAt(l.room.events, l.lineups, l.side, now),
  });
}

/**
 * Bir takımın oyuncularının `now` (maç saniyesi) anındaki maç puanı: oyuncu kimliği → 1–10
 * (`LiveTacticStatus.rating`). Yalnızca o ana kadarki olaylar kullanılır; gelecek sızmaz.
 */
export function liveRatingAt(
  events: readonly MatchEvent[],
  lineups: MatchLineups,
  side: Side,
  now: number,
): Record<string, number> {
  const shown = events.filter((e) => e.t <= now);
  return Object.fromEntries(liveRatings(shown, lineups)[side].map((r) => [r.playerId, r.rating]));
}

/** Olay listelerinin yayında gönderilmiş kısmı aynı mı (konum kaydı hariç). */
function samePrefix(before: readonly MatchEvent[], after: readonly MatchEvent[], until: number) {
  const key = (e: MatchEvent) =>
    JSON.stringify([e.seq, e.t, e.type, e.side, e.playerId, e.targetPlayerId, e.zone, e.xg]);
  const a = before.filter((e) => e.t <= until);
  const b = after.filter((e) => e.t <= until);
  return a.length === b.length && a.every((e, i) => key(e) === key(b[i]!));
}

export async function getLiveTactic(
  rooms: LiveRooms,
  db: Db,
  fixtureId: string,
  user: Pick<User, "clubId">,
): Promise<LiveTacticStatus> {
  const l = await load(rooms, db, fixtureId, user);
  return status(rooms, l, await rules(db));
}

export async function submitLiveTactic(
  rooms: LiveRooms,
  db: Db,
  fixtureId: string,
  user: Pick<User, "clubId">,
  change: LiveTacticChange,
): Promise<LiveTacticStatus> {
  const first = await load(rooms, db, fixtureId, user);
  return rooms.exclusive(first.room, async () => {
    // Sıradayken başka bir değişiklik kaydedilmiş olabilir: güncel hali yeniden okunur.
    const l = await load(rooms, db, fixtureId, user);
    const r = await rules(db);
    const before = status(rooms, l, r);
    if (!before.open) throw closed(before.closedReason ?? "");
    const now = rooms.clock(l.room).matchSeconds;
    const problem = liveTacticProblem(
      liveTeamAt(l.input[l.side].tactic, l.side, l.orders, l.room.events, now),
      change,
    );
    if (problem) throw invalid(problem);

    const tactic = l.input[l.side].tactic;
    let unfamiliarity: number | undefined;
    if (change.shape) {
      unfamiliarity =
        change.shape.formation === tactic.formation
          ? l.input[l.side].staff?.unfamiliarity
          : (
              await teamStaff(
                db,
                l.clubId,
                { id: fixtureId, scheduledAt: l.scheduledAt },
                change.shape.formation,
              )
            )?.unfamiliarity;
    }
    const order: LiveTacticOrder = {
      side: l.side,
      minute: before.nextMinute,
      change,
      ...(unfamiliarity ? { unfamiliarity } : {}),
    };
    const orders = [...l.orders, order];
    await resimulate(rooms, db, l, orders);
    return status(rooms, { ...l, orders }, r);
  });
}

/** Bir maçta bir taraf için yazılabilecek en çok izleme emri (bağlantı gidip gelirse sınır). */
const MAX_PRESENCE_ORDERS = 20;

/**
 * Menajerin canlı izleme durumunu motora yazar (Halit kararı, 2026-12-06): menajer izlerken antrenör
 * otomatik oyuncu değişikliği ve senaryo geçişi yapmaz; izlemiyorsa yapar. Durum değiştiyse
 * değişiklikle aynı kurala göre (sıradaki dakika) bir izleme emri eklenir ve maç yeniden simüle
 * edilir. Dönüş: `done` (yazıldı ya da durum zaten aynı), `early` (yayın henüz başlamadı; sonra
 * yeniden denenir), `closed` (yayın bitti, çok geç ya da sınır doldu: antrenör olduğu gibi kalır).
 */
export async function setManagerWatching(
  rooms: LiveRooms,
  db: Db,
  fixtureId: string,
  side: Side,
  watching: boolean,
): Promise<"done" | "early" | "closed"> {
  const room = await rooms.open(fixtureId);
  if (room === "not_found" || room === "not_live" || room.bot[side]) return "closed";
  return rooms.exclusive(room, async () => {
    if (rooms.clock(room).matchSeconds <= 0 && !rooms.isLive(room)) return "early";
    if (!rooms.isLive(room)) return "closed";
    const l = await loadSide(db, room, side);
    const mine = l.orders.filter((o) => o.side === side && o.managerWatching !== undefined);
    const current = [...mine].sort((a, b) => a.minute - b.minute).at(-1)?.managerWatching ?? false;
    if (current === watching) return "done";
    if (mine.length >= MAX_PRESENCE_ORDERS) return "closed";
    const r = await rules(db);
    const now = rooms.clock(room).matchSeconds;
    // Emrin dakikası oyun saatidir: ilk yarının eklenen süresi devre arasına denk gelir.
    const firstHalfEnd = liveFirstHalfEnd(room.events);
    const minute = liveOrderMinute(
      now,
      liveTacticLeadSeconds(r.lead, rooms.revealed(room) - now, rooms.speedOf(room)),
      firstHalfEnd,
    );
    if (liveOrderTime({ minute }, firstHalfEnd) >= room.endMatchSeconds || minute > 130) {
      return "closed";
    }
    const order: LiveTacticOrder = { side, minute, managerWatching: watching };
    await resimulate(rooms, db, l, [...l.orders, order]);
    return "done";
  });
}
