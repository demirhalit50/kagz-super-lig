import { liveRatings } from "@kagz/engine/ratings";
import {
  computeStandings,
  contract,
  DEFAULT_LIVE_TACTIC_LEAD_SECONDS,
  DEFAULT_LIVE_TACTIC_WINDOWS,
  FRAME_INTERVAL_SECONDS,
  liveConditionAt,
  liveTacticProblem,
  liveTacticStatus,
  liveTeamAt,
  type LiveAdviceRules,
  type LiveTacticOrder,
  LIVE_SPEEDS,
  liveLookaheadSeconds,
  liveRevealedSeconds,
  MATCHDAY_SPEED_DAYS,
  type MatchdaySpeed,
  type MatchdaySpeeds,
  liveEndMs,
  liveMatchTime,
  liveSpeedAt,
  shootoutDurationMs,
  shootoutRevealed,
  liveRoundState,
  liveStandingRows,
  type Fixture,
  type LiveMessage,
  type LiveRound,
  type LiveRole,
  type LiveSpeed,
  type LiveSpeedAction,
  type LiveState,
  type Side,
  type SpeedChange,
  type SpeedRequest,
  type User,
} from "@kagz/shared";
import { http, HttpResponse } from "msw";
import { analystOf, revealMock } from "./analyst";
import {
  addLiveOrder,
  fixtures,
  fixturesWithScores,
  getResult,
  leagueClubIds,
  liveOrdersOf,
  matchTactic,
  quickResult,
} from "./data";

/**
 * Mock canlı oda (gerçekte sunucu, Faz 2 [B] "Canlı maç yayını"). Ortak saat shared'daki
 * `liveMatchTime` ile hesaplanır. Rakip menajer bir bottur: 2x isteğini 3 saniye sonra kabul eder,
 * kendisi hiç istek yapmaz. İstek süresi gerçekte `settings` › `live.speedRequestTtlSeconds`.
 */
const SPEED_REQUEST_TTL_MS = 30_000;
const BOT_ACCEPT_MS = 3_000;
const TICK_MS = 500;

interface Room {
  speedChanges: SpeedChange[];
  speedRequest: SpeedRequest | null;
  botTimer: ReturnType<typeof setTimeout> | null;
  listeners: Set<() => void>;
}
const rooms = new Map<string, Room>();
/** Açık akışların kapatıcıları (testlerde bağlantı kapanışı mock'a ulaşmayabiliyor). */
const openStreams = new Set<() => void>();

function room(fixtureId: string): Room {
  let r = rooms.get(fixtureId);
  if (!r) {
    r = { speedChanges: [], speedRequest: null, botTimer: null, listeners: new Set() };
    rooms.set(fixtureId, r);
  }
  return r;
}

/**
 * Adminin maç günü hızları (gerçekte sunucu, `live/matchday-speed.ts`). Anahtar maçın İstanbul
 * takvim günü; seçilmeyen gün 1x. Hız maç sırasında da değişir: yayındaki maçlar hemen geçer.
 */
const matchdaySpeeds = new Map<string, LiveSpeed>();

const istanbulDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** ISO zaman → İstanbul günü ("2026-12-05"). */
export const istanbulDate = (iso: string | number) => istanbulDay.format(new Date(iso));

const daySpeed = (day: string) => matchdaySpeeds.get(day) ?? 1;

/** Günün maçları (ertelenen ve iptal edilenler hariç). */
const dayFixtures = (day: string) =>
  fixtures.filter(
    (f) =>
      f.status !== "cancelled" && f.status !== "postponed" && istanbulDate(f.scheduledAt) === day,
  );

function dayView(day: string): MatchdaySpeed {
  const list = dayFixtures(day);
  return {
    day,
    speed: daySpeed(day),
    firstKickoff: list.map((f) => f.scheduledAt).sort()[0]!,
    fixtures: list.length,
    live: list.filter((f) => f.status === "live").length,
    played: list.filter((f) => f.status === "played").length,
  };
}

/** Bitmemiş maçı olan günler, tarihe göre. */
export function listMatchdaySpeeds(): MatchdaySpeeds {
  const days = new Set(
    fixtures
      .filter((f) => f.status === "scheduled" || f.status === "locked" || f.status === "live")
      .map((f) => istanbulDate(f.scheduledAt)),
  );
  return {
    speeds: [...LIVE_SPEEDS],
    days: [...days].sort().slice(0, MATCHDAY_SPEED_DAYS).map(dayView),
  };
}

/**
 * Admin bir günün hızını seçer. Yayındaki maçlar hemen yeni hıza geçer (bekleyen 2x isteği düşer),
 * başlamamış olanlar bu hızla başlar.
 */
export function setMatchdaySpeed(
  day: string,
  speed: LiveSpeed,
):
  | { error: "not_found" | "matchday_finished" }
  | { before: LiveSpeed; day: MatchdaySpeed; live: number } {
  const list = dayFixtures(day);
  if (!list.length) return { error: "not_found" };
  if (list.every((f) => f.status === "played")) return { error: "matchday_finished" };
  const before = daySpeed(day);
  if (speed === 1) matchdaySpeeds.delete(day);
  else matchdaySpeeds.set(day, speed);
  let live = 0;
  for (const f of list) {
    if (f.status === "live") {
      setSpeed(f.id, speed);
      notify(f.id);
      live++;
    } else if (f.status !== "played") {
      room(f.id).speedChanges = speed === 1 ? [] : [{ realMs: 0, speed }];
    }
  }
  return { before, day: dayView(day), live };
}

/** Testler için: odaları başa döndürür. */
export function resetLiveRooms() {
  matchdaySpeeds.clear();
  for (const stop of [...openStreams]) stop();
  for (const r of rooms.values()) if (r.botTimer) clearTimeout(r.botTimer);
  rooms.clear();
}

const fixtureOf = (id: string) => fixtures.find((f) => f.id === id);

function roleOf(user: User | null, fixtureId: string): LiveRole {
  const f = fixtureOf(fixtureId);
  if (user?.clubId && f?.homeClubId === user.clubId) return "home";
  if (user?.clubId && f?.awayClubId === user.clubId) return "away";
  return "spectator";
}

function snapshot(fixtureId: string, role: LiveRole, now = Date.now()) {
  const f = fixtureOf(fixtureId)!;
  const r = room(fixtureId);
  const result = getResult(f);
  const goals = result.events.filter((e) => e.type === "goal");
  const startedMs = Date.parse(f.scheduledAt);
  const endMatchSeconds = result.events.at(-1)?.t ?? 0;
  const adminSpeed = daySpeed(istanbulDate(f.scheduledAt));
  const speedChanges = r.speedChanges;
  const clock = { startedAt: f.scheduledAt, speedChanges, endMatchSeconds };
  const time = liveMatchTime(
    clock,
    now - startedMs,
    goals.map((g) => g.t),
  );
  if (r.speedRequest && Date.parse(r.speedRequest.expiresAt) <= now) r.speedRequest = null;
  // Penaltı atışları: son düdükten sonra sırayla açılır (sunucudaki `LiveRooms.shootout`).
  const endMs = liveEndMs(
    clock,
    goals.map((g) => g.t),
  );
  const endSpeed = liveSpeedAt(speedChanges, endMs);
  const elapsed = now - startedMs - endMs;
  const phase =
    now < startedMs
      ? "waiting"
      : time.finished && elapsed >= shootoutDurationMs(result.shootout.length, endSpeed)
        ? "finished"
        : "live";
  // Yayın bitince maç "oynandı" olur; tam rapor ve tekrar normal uçlardan açılır.
  if (phase === "finished" && f.status === "live") f.status = "played";
  const shown = goals.filter((g) => g.t <= time.matchSeconds);
  const opponent: Side = role === "away" ? "home" : "away";
  const state: LiveState = {
    fixtureId,
    phase,
    serverNow: new Date(now).toISOString(),
    clock,
    speed: speedChanges.at(-1)?.speed ?? 1,
    speedRequest: r.speedRequest,
    adminSpeed,
    // Bot her zaman odada; kullanıcı yalnızca kendi tarafındaysa sayılır.
    connected: {
      home: opponent === "home" || role === "home",
      away: opponent === "away" || role === "away",
    },
    role,
    score: {
      home: shown.filter((g) => g.side === "home").length,
      away: shown.filter((g) => g.side === "away").length,
    },
    ...(time.finished && result.shootout.length > 0
      ? {
          shootout: result.shootout.slice(
            0,
            shootoutRevealed(elapsed, endSpeed, result.shootout.length),
          ),
        }
      : {}),
  };
  return { state, time, result, startedMs };
}

/** Canlı iddia için: maçın evresi ve şu anki maç saniyesi (ortak saatle). */
export function liveNow(fixtureId: string, now = Date.now()) {
  const { state, time } = snapshot(fixtureId, "spectator", now);
  return {
    phase: state.phase,
    matchSeconds: time.matchSeconds,
    lookahead: liveLookaheadSeconds(state.speed),
  };
}

function notify(fixtureId: string) {
  for (const l of room(fixtureId).listeners) l();
}

function setSpeed(fixtureId: string, speed: LiveSpeed) {
  const f = fixtureOf(fixtureId)!;
  const r = room(fixtureId);
  r.speedRequest = null;
  if (r.botTimer) clearTimeout(r.botTimer);
  r.botTimer = null;
  if ((r.speedChanges.at(-1)?.speed ?? 1) === speed) return;
  r.speedChanges.push({ realMs: Math.max(0, Date.now() - Date.parse(f.scheduledAt)), speed });
}

const error = (status: number, code: string, message: string) =>
  HttpResponse.json({ error: { code, message } }, { status });

/** Hız işlemi kuralları (shared `LiveSpeedBodySchema` açıklaması). */
function applySpeedAction(
  fixtureId: string,
  role: LiveRole,
  action: LiveSpeedAction,
): Response | null {
  if (role === "spectator") return error(403, "forbidden", "Yalnızca maçın menajerleri hız seçer");
  const r = room(fixtureId);
  const { state } = snapshot(fixtureId, role);
  if (state.adminSpeed !== undefined && state.adminSpeed !== 1)
    return error(409, "speed_locked", "Bugünkü maçların hızını admin belirledi");
  if (state.phase !== "live") return error(409, "match_not_live", "Maç canlı değil");
  const conflict = (m: string) => error(409, "speed_conflict", m);

  if (action === "request") {
    if (state.speed === 2 || r.speedRequest) return conflict("Zaten 2x ya da bekleyen istek var");
    r.speedRequest = {
      by: role,
      speed: 2,
      expiresAt: new Date(Date.now() + SPEED_REQUEST_TTL_MS).toISOString(),
    };
    r.botTimer = setTimeout(() => {
      if (!r.speedRequest) return;
      setSpeed(fixtureId, 2);
      notify(fixtureId);
    }, BOT_ACCEPT_MS);
  } else if (action === "accept" || action === "decline") {
    if (!r.speedRequest || r.speedRequest.by === role) return conflict("Yanıtlanacak istek yok");
    if (action === "accept") setSpeed(fixtureId, 2);
    else r.speedRequest = null;
  } else {
    setSpeed(fixtureId, 1);
  }
  return null;
}

/** Canlı taktik durumu (kurallar shared `liveTacticStatus`; ayarlar varsayılan). */
function tacticStatus(fixtureId: string, side: Side) {
  const f = fixtureOf(fixtureId)!;
  const { state, time, result } = snapshot(fixtureId, side);
  return {
    ...liveTacticStatus({
      fixtureId,
      side,
      tactic: matchTactic(side === "home" ? f.homeClubId : f.awayClubId),
      orders: liveOrdersOf(fixtureId),
      events: result.events,
      now: time.matchSeconds,
      live: state.phase === "live",
      endMatchSeconds: result.events.at(-1)?.t ?? 0,
      windows: DEFAULT_LIVE_TACTIC_WINDOWS,
      leadSeconds: DEFAULT_LIVE_TACTIC_LEAD_SECONDS,
    }),
    // Mock'ta motor girdisinde kondisyon yok: yedekler 100, sahadakiler motorun örneğinden.
    condition: liveConditionAt({
      side,
      starters: result.lineups[side],
      players: [...result.lineups[side], ...(result.lineups.bench?.[side] ?? [])].map((p) => ({
        id: p.playerId,
      })),
      events: result.events,
      samples: result.condition ?? [],
      now: time.matchSeconds,
    }),
    // Sunucudaki gibi: yalnızca yayında gösterilen ana kadarki olaylardan canlı puan.
    rating: Object.fromEntries(
      liveRatings(
        result.events.filter((e) => e.t <= time.matchSeconds),
        result.lineups,
      )[side].map((r) => [r.playerId, r.rating]),
    ),
  };
}

/** Ortak kontroller: giriş, maç, canlılık ve menajerlik; sorun varsa hata yanıtı. */
function tacticAccess(user: User | null, fixtureId: string): Response | Side {
  if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
  const f = fixtureOf(fixtureId);
  if (!f) return error(404, "not_found", "Maç bulunamadı");
  if (f.status !== "live") return error(409, "match_not_live", "Maç canlı değil");
  const role = roleOf(user, fixtureId);
  if (role === "spectator") {
    return error(403, "not_match_manager", "Taktiği yalnızca maçın menajerleri değiştirir");
  }
  return role;
}

/** Danışman kuralları (gerçekte `settings` › `liveAdvice.rules`; sunucu varsayılanıyla aynı). */
const MOCK_LIVE_ADVICE_RULES: LiveAdviceRules = {
  readMinuteBest: 15,
  readMinutePerPoint: 1,
  concreteFrom: 8,
  boldFrom: 15,
  tiredBelow: 55,
  bookedFrom: 60,
};

/**
 * Diğer maçlar ve canlı puan durumu (gerçekte sunucu `live/round.ts`). Mock'ta yalnızca bir maç
 * canlıdır: aynı haftanın diğer maçları onunla aynı anda 1x başlamış sayılır (konumsuz hızlı
 * simülasyonla; fikstür listesinde "oynanacak" görünmeye devam ederler).
 */
function liveRound(f: Fixture, now = Date.now()): LiveRound {
  const competition = f.competition ?? "league";
  const startedAtMs = Date.parse(f.scheduledAt);
  const same = fixtures.filter(
    (x) =>
      x.season === f.season &&
      x.round === f.round &&
      (x.competition ?? "league") === competition &&
      x.status !== "postponed" &&
      x.status !== "cancelled",
  );
  const matches = same.map((x) => {
    const watched = x.id === f.id;
    const result = watched ? getResult(x) : quickResult(x);
    return {
      fixtureId: x.id,
      homeClubId: x.homeClubId,
      awayClubId: x.awayClubId,
      ...liveRoundState({
        startedAtMs,
        nowMs: now,
        speedChanges: watched ? room(x.id).speedChanges : [],
        endMatchSeconds: result.events.at(-1)?.t ?? 0,
        events: result.events,
      }),
    };
  });
  matches.sort((a, b) => Number(b.fixtureId === f.id) - Number(a.fixtureId === f.id));
  if (competition !== "league") return { fixtureId: f.id, competition, matches };

  const byId = new Map(matches.map((m) => [m.fixtureId, m]));
  const league = fixturesWithScores().filter((x) => (x.competition ?? "league") === "league");
  const notPlayed = (x: Fixture): Fixture => ({ ...x, status: "scheduled", score: null });
  const before = league.map((x) => (byId.has(x.id) ? notPlayed(x) : x));
  const current = league.map((x) => {
    const m = byId.get(x.id);
    if (!m) return x;
    return m.phase === "waiting"
      ? notPlayed(x)
      : { ...x, status: "played" as const, score: m.score };
  });
  const playing = new Set(
    matches.filter((m) => m.phase === "live").flatMap((m) => [m.homeClubId, m.awayClubId]),
  );
  return {
    fixtureId: f.id,
    competition,
    matches,
    standings: {
      rows: liveStandingRows(
        computeStandings(leagueClubIds(), before),
        computeStandings(leagueClubIds(), current),
        playing,
      ),
    },
  };
}

const sse = (msg: LiveMessage) => `data: ${JSON.stringify(msg)}\n\n`;

/** `getUser`: handlers.ts'teki mock oturumu (döngüsel içe aktarmayı önlemek için dışarıdan). */
export function liveHandlers(getUser: () => User | null) {
  return [
    http.post(`/api${contract.liveSpeed.path}`, async ({ request, params }) => {
      const user = getUser();
      if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
      const id = String(params.fixtureId);
      if (!fixtureOf(id)) return error(404, "not_found", "Maç bulunamadı");
      const body = contract.liveSpeed.body.safeParse(await request.json().catch(() => null));
      if (!body.success) return error(400, "bad_request", "Geçersiz işlem");
      const role = roleOf(user, id);
      const fail = applySpeedAction(id, role, body.data.action);
      if (fail) return fail;
      notify(id);
      return HttpResponse.json(contract.liveSpeed.response.parse(snapshot(id, role).state));
    }),

    http.get(`/api${contract.getLiveTactic.path}`, ({ params }) => {
      const id = String(params.fixtureId);
      const side = tacticAccess(getUser(), id);
      if (side instanceof Response) return side;
      return HttpResponse.json(contract.getLiveTactic.response.parse(tacticStatus(id, side)));
    }),

    http.get(`/api${contract.getLiveRound.path}`, ({ params }) => {
      if (!getUser()) return error(401, "unauthorized", "Giriş yapmalısın");
      const f = fixtureOf(String(params.fixtureId));
      if (!f) return error(404, "not_found", "Maç bulunamadı");
      // Yayın bitti mi (bitince maç "oynandı" olur).
      snapshot(f.id, "spectator");
      if (f.status !== "live") return error(409, "match_not_live", "Maç canlı değil");
      return HttpResponse.json(contract.getLiveRound.response.parse(liveRound(f)));
    }),

    // Maç içi danışman (gerçekte sunucu `live/scout.ts`). Mock'ta rakibin o an geçerli taktiği
    // asıl taktik + devreye girmiş canlı emirlerdir (senaryolar mock'ta yok sayılır).
    http.get(`/api${contract.getLiveScout.path}`, ({ params }) => {
      const id = String(params.fixtureId);
      const side = tacticAccess(getUser(), id);
      if (side instanceof Response) return side;
      const f = fixtureOf(id)!;
      const analyst = analystOf(side === "home" ? f.homeClubId : f.awayClubId);
      const scout = (() => {
        if (!analyst) return null;
        const { time, result } = snapshot(id, side);
        const at = Math.max(0, Math.floor(time.matchSeconds));
        const them = side === "home" ? "away" : "home";
        const team = liveTeamAt(
          matchTactic(them === "home" ? f.homeClubId : f.awayClubId),
          them,
          liveOrdersOf(id),
          result.events,
          at,
        );
        return {
          analystId: analyst.id,
          at,
          revealed: revealMock(team, analyst.attributes.observation),
        };
      })();
      return HttpResponse.json(
        contract.getLiveScout.response.parse({
          fixtureId: id,
          rules: MOCK_LIVE_ADVICE_RULES,
          scout,
        }),
      );
    }),

    http.post(`/api${contract.liveTactic.path}`, async ({ params, request }) => {
      const id = String(params.fixtureId);
      const side = tacticAccess(getUser(), id);
      if (side instanceof Response) return side;
      const body = contract.liveTactic.body.safeParse(await request.json().catch(() => null));
      if (!body.success) return error(400, "bad_request", "Geçersiz değişiklik");
      const before = tacticStatus(id, side);
      if (!before.open) {
        return error(409, "live_tactic_closed", "Şu an taktik değiştirilemez");
      }
      const f = fixtureOf(id)!;
      const { time, result } = snapshot(id, side);
      const team = liveTeamAt(
        matchTactic(side === "home" ? f.homeClubId : f.awayClubId),
        side,
        liveOrdersOf(id),
        result.events,
        time.matchSeconds,
      );
      const problem = liveTacticProblem(team, body.data);
      if (problem) return error(400, "invalid_live_tactic", problem);
      // Mock'ta alışma kaybı yok (gerçeği sunucuda antrenöre göre).
      const order: LiveTacticOrder = { side, minute: before.nextMinute, change: body.data };
      // Maç emirlerle yeniden simüle edilir; emrin dakikasından önceki her şey aynı kalır.
      addLiveOrder(f, order);
      notify(id);
      return HttpResponse.json(contract.liveTactic.response.parse(tacticStatus(id, side)));
    }),

    http.get("/api/matches/:fixtureId/live", ({ params, request }) => {
      const id = String(params.fixtureId);
      const f = fixtureOf(id);
      if (!f) return error(404, "not_found", "Maç bulunamadı");
      if (f.status !== "live") return error(409, "match_not_live", "Maç canlı değil");
      const role = roleOf(getUser(), id);
      const enc = new TextEncoder();
      let sentEvents = 0;
      let sentFrames = 0;
      let sentConditionMinute = -1;
      let lastState = "";
      let stop = () => {};

      const stream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          const send = (m: LiveMessage) => ctrl.enqueue(enc.encode(sse(m)));
          const tick = () => {
            const { state, result, startedMs } = snapshot(id, role);
            // Durum değiştiyse (saat dışında) gönder.
            const key = JSON.stringify({ ...state, serverNow: 0 });
            if (key !== lastState) {
              lastState = key;
              send({ type: "state", state });
            }
            // Hızlı yayında saatin daha ilerisi gönderilir (shared `liveRevealedSeconds`).
            const horizon = liveRevealedSeconds(
              state.clock,
              Date.now() - startedMs,
              result.events.filter((e) => e.type === "goal").map((e) => e.t),
            );
            const events = result.events.slice(sentEvents).filter((e) => e.t <= horizon);
            if (events.length) {
              sentEvents += events.length;
              send({ type: "events", events });
            }
            const frameEnd = Math.min(
              result.frames.length,
              Math.floor(horizon / FRAME_INTERVAL_SECONDS) + 1,
            );
            if (frameEnd > sentFrames) {
              send({
                type: "frames",
                from: sentFrames,
                frames: result.frames.slice(sentFrames, frameEnd),
              });
              sentFrames = frameEnd;
            }
            const samples = (result.condition ?? []).filter(
              (c) => c.minute > sentConditionMinute && c.minute * 60 <= horizon,
            );
            if (samples.length) {
              sentConditionMinute = samples.at(-1)!.minute;
              send({ type: "condition", samples });
            }
            if (state.phase === "finished") stop();
          };
          const timer = setInterval(tick, TICK_MS);
          const listeners = room(id).listeners;
          listeners.add(tick);
          stop = () => {
            openStreams.delete(stop);
            clearInterval(timer);
            listeners.delete(tick);
            try {
              ctrl.close();
            } catch {
              // zaten kapalı
            }
          };
          openStreams.add(stop);
          request.signal.addEventListener("abort", () => stop());
          tick();
        },
        cancel() {
          stop();
        },
      });
      return new HttpResponse(stream, {
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
      });
    }),
  ];
}
