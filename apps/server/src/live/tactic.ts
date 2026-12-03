import { simulateMatch } from "@kagz/engine";
import {
  FORMATION_LAYOUTS,
  HALF_TIME_MINUTE,
  LIVE_LOOKAHEAD_MATCH_SECONDS,
  LiveTacticStatusSchema,
  MAX_SUBSTITUTIONS,
  POSITION_ROLES,
  liveOrderMinute,
  type Formation,
  type LineupSlot,
  type LiveTacticChange,
  type LiveTacticOrder,
  type LiveTacticStatus,
  type MatchEvent,
  type MatchInput,
  type PlayerInstruction,
  type Side,
  type TeamInstructions,
  type User,
} from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { fixtures, matchEvents, matchInputs, matches } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { teamStaff } from "../league/coach-effects";
import { getSetting } from "../settings/service";
import type { LiveRoom, LiveRooms } from "./rooms";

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
}

interface Rules {
  windows: number;
  lead: number;
}

/** Menajerin o an bildiği hali: sahadakiler, yedekler, talimatlar. */
interface TeamNow {
  formation: Formation;
  lineup: LineupSlot[];
  bench: string[];
  sentOff: string[];
  subsUsed: number;
  instructions: TeamInstructions;
  playerInstructions: PlayerInstruction[];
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
  const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
  const [locked] = await db
    .select({ input: matchInputs.input })
    .from(matchInputs)
    .where(eq(matchInputs.fixtureId, fixtureId));
  const [match] = await db
    .select({ liveOrders: matches.liveOrders })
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
  };
  return loaded;
}

async function rules(db: Db): Promise<Rules> {
  return {
    windows: await getSetting(db, "live.tacticWindows"),
    lead: await getSetting(db, "live.tacticLeadSeconds"),
  };
}

/** Emrin devreye girdiği an (motor emri bu andan sonraki ilk dakika kontrolünde uygular). */
const orderTime = (o: LiveTacticOrder) => o.minute * 60;

/**
 * Takımın `now` anındaki hali: maç öncesi taktik, devreye girmiş emirler (diziliş ve talimatlar)
 * ve yayında görünen olaylar (oyuncu değişiklikleri, kırmızı kartlar) zaman sırasıyla.
 * Senaryoların formasyon ve talimatları burada görünmez (menajerin kendi verdiği taktik esas).
 */
function teamAt(
  input: MatchInput,
  side: Side,
  orders: readonly LiveTacticOrder[],
  events: readonly MatchEvent[],
  now: number,
): TeamNow {
  const tactic = input[side].tactic;
  let formation = tactic.formation;
  let lineup: LineupSlot[] = tactic.lineup.map((s) => ({ ...s }));
  let instructions = tactic.instructions;
  let personal = tactic.playerInstructions ?? [];
  const usedBench = new Set<string>();
  const sentOff: string[] = [];
  let subsUsed = 0;

  type Step = { t: number; order?: LiveTacticOrder; event?: MatchEvent };
  const steps: Step[] = [
    ...orders
      .filter((o) => o.side === side && orderTime(o) <= now)
      .map((order) => ({
        t: orderTime(order),
        order,
      })),
    ...events
      .filter((e) => e.side === side && e.t <= now)
      .filter((e) => e.type === "substitution" || e.type === "redCard")
      .map((event) => ({ t: event.t, event })),
  ];
  // Aynı anda emir önce: emrin dizilişi değişiklikten sonraki kadroyu zaten içerir.
  steps.sort((a, b) => a.t - b.t || (a.order ? -1 : 0) - (b.order ? -1 : 0));
  for (const step of steps) {
    if (step.order) {
      const { change } = step.order;
      if (change.shape) {
        formation = change.shape.formation;
        lineup = change.shape.lineup.map((s) => ({ ...s }));
      }
      if (change.instructions) instructions = change.instructions;
      if (change.playerInstructions) personal = change.playerInstructions;
      for (const sub of change.substitutions ?? []) usedBench.add(sub.inPlayerId);
      continue;
    }
    const e = step.event!;
    if (e.type === "substitution") {
      subsUsed++;
      if (e.playerId) usedBench.add(e.playerId);
      const slot = lineup.find((s) => s.playerId === e.targetPlayerId);
      if (slot && e.playerId && !lineup.some((s) => s.playerId === e.playerId)) {
        slot.playerId = e.playerId;
      }
    } else if (e.playerId) {
      sentOff.push(e.playerId);
      lineup = lineup.filter((s) => s.playerId !== e.playerId);
    }
  }
  const onPitch = new Set(lineup.map((s) => s.playerId));
  return {
    formation,
    lineup: lineup.sort((a, b) => a.slot - b.slot),
    bench: tactic.bench.filter((id) => !usedBench.has(id)),
    sentOff,
    subsUsed,
    instructions,
    playerInstructions: personal.filter((p) => onPitch.has(p.playerId)),
  };
}

function status(rooms: LiveRooms, l: Loaded, r: Rules, nowMs?: number): LiveTacticStatus {
  const time = rooms.clock(l.room, nowMs);
  const now = time.matchSeconds;
  const mine = l.orders.filter((o) => o.side === l.side);
  const pending = mine.find((o) => orderTime(o) > now) ?? null;
  const applied = mine.filter((o) => orderTime(o) <= now);
  const used = mine.filter((o) => o.minute !== HALF_TIME_MINUTE).length;
  const halfTimeUsed = mine.some((o) => o.minute === HALF_TIME_MINUTE);
  const nextMinute = liveOrderMinute(now, r.lead);
  const team = teamAt(l.input, l.side, l.orders, l.room.events, now);
  let closedReason: LiveTacticStatus["closedReason"] = null;
  if (!rooms.isLive(l.room, nowMs)) closedReason = "notLive";
  else if (pending) closedReason = "pending";
  else if (nextMinute * 60 >= l.room.endMatchSeconds) closedReason = "tooLate";
  else if (nextMinute === HALF_TIME_MINUTE ? halfTimeUsed : used >= r.windows) {
    closedReason = "noWindows";
  }
  return LiveTacticStatusSchema.parse({
    fixtureId: l.room.fixtureId,
    side: l.side,
    open: closedReason === null,
    closedReason,
    nextMinute,
    windows: { used, total: r.windows },
    halfTimeUsed,
    substitutions: { used: team.subsUsed, max: MAX_SUBSTITUTIONS },
    pending,
    applied,
    formation: team.formation,
    lineup: team.lineup,
    bench: team.bench,
    sentOff: team.sentOff,
    instructions: team.instructions,
    playerInstructions: team.playerInstructions,
  });
}

/** Değişikliği takımın o anki haline göre denetler (motor geçersiz parçaları yok sayardı). */
function validate(team: TeamNow, change: LiveTacticChange): void {
  const onPitch = new Set(team.lineup.map((s) => s.playerId));
  const subs = change.substitutions ?? [];
  if (team.subsUsed + subs.length > MAX_SUBSTITUTIONS) {
    throw invalid(`Oyuncu değişikliği hakkı yetmiyor (en fazla ${MAX_SUBSTITUTIONS})`);
  }
  const keeper = team.lineup.find((s) => s.slot === 0)?.playerId ?? null;
  let newKeeper = keeper;
  const bench = new Set(team.bench);
  for (const sub of subs) {
    if (!onPitch.has(sub.outPlayerId)) throw invalid("Çıkan oyuncu sahada değil");
    if (!bench.has(sub.inPlayerId)) throw invalid("Giren oyuncu yedeklerde değil");
    onPitch.delete(sub.outPlayerId);
    bench.delete(sub.inPlayerId);
    onPitch.add(sub.inPlayerId);
    if (sub.outPlayerId === keeper) newKeeper = sub.inPlayerId;
  }
  if (change.shape) {
    const layout = FORMATION_LAYOUTS[change.shape.formation];
    const ids = change.shape.lineup.map((s) => s.playerId);
    if (ids.length !== onPitch.size || ids.some((id) => !onPitch.has(id))) {
      throw invalid("Dizilişte sahadaki oyuncuların hepsi bir kez yer almalı");
    }
    for (const s of change.shape.lineup) {
      const at = layout[s.slot];
      if (!at) throw invalid("Formasyonda olmayan yuva");
      if (!POSITION_ROLES[at.position].includes(s.role)) throw invalid("Rol bu mevkiye uymuyor");
    }
    const goal = change.shape.lineup.find((s) => s.slot === 0)?.playerId ?? null;
    // Kaleci kalede kalır; kaleci atıldıysa kale yuvası boş kalır (motorla aynı kural).
    if (goal !== newKeeper) throw invalid("Kaleci kale yuvasında kalmalı");
  }
  if (change.playerInstructions) {
    const ids = change.playerInstructions.map((p) => p.playerId);
    if (new Set(ids).size !== ids.length) throw invalid("Bir oyuncuya iki talimat verilemez");
    if (ids.some((id) => !onPitch.has(id) || id === newKeeper)) {
      throw invalid("Talimat yalnızca sahadaki oyunculara verilir (kaleci hariç)");
    }
    if (change.playerInstructions.filter((p) => p.freeRole).length > 1) {
      throw invalid("Serbest dolaşan en fazla 1 oyuncu olabilir");
    }
  }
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
    validate(teamAt(l.input, l.side, l.orders, l.room.events, now), change);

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
    const result = simulateMatch(l.input.home, l.input.away, l.seed, l.input.config, orders);

    // Yayında gösterilmiş (ve önden gönderilmiş) an değişmemeli.
    if (!samePrefix(l.room.events, result.events, now + LIVE_LOOKAHEAD_MATCH_SECONDS)) {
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
            type: e.type,
            side: e.side,
            playerId: e.playerId,
            targetPlayerId: e.targetPlayerId,
            zone: e.zone,
            xg: e.xg,
            difficulty: e.difficulty ?? null,
            snapshot: e.snapshot,
          })),
        );
      }
    });
    rooms.replaceMatch(l.room, result.events, result.frames);
    return status(rooms, { ...l, orders }, r);
  });
}
