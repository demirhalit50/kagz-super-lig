import {
  FRAME_INTERVAL_SECONDS,
  LiveMessageSchema,
  liveEndMs,
  liveMatchTime,
  liveRevealedSeconds,
  liveSpeedAt,
  shootoutDurationMs,
  shootoutRevealed,
  type ConditionSample,
  type LiveMessage,
  type LiveRole,
  type LiveSpeed,
  type LiveSpeedAction,
  type LiveState,
  type LiveTime,
  type MatchEvent,
  type PositionFrame,
  type Side,
  type ShootoutKick,
  type SpeedChange,
  type SpeedRequest,
  type User,
} from "@kagz/shared";
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchEvents, matches } from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { finishLiveFixture } from "../jobs/matchday";
import { toMatchEvent } from "../routes/matches";
import { getSetting } from "../settings/service";
import { broadcastSpeedOf, withSpeed } from "./matchday-speed";
import { activeRequest, applySpeedAction, currentSpeed } from "./speed";
import { setManagerWatching } from "./tactic";

/** Odaların durumu bu sıklıkla (gerçek ms) yeniden hesaplanıp izleyenlere gönderilir. */
const TICK_MS = 500;
/** Bağlantı bu kadar sessiz kalırsa boş bir satır gönderilir (vekil sunucular kapatmasın). */
const HEARTBEAT_MS = 15_000;
/** Bir mesajdaki en fazla konum örneği: geç bağlananın birikmiş örnekleri parça parça gider. */
const FRAME_CHUNK = 1200;
/**
 * Menajerin bağlantısı koptuktan sonra bu kadar (gerçek ms) yeniden bağlanmazsa izlemiyor sayılır
 * ve antrenör devralır (telefon ekranı kapanınca ya da ağ gidip gelince hemen devretmesin).
 */
const WATCH_GRACE_MS = 60_000;

/** Bir maçta bir menajerin izleme durumu (oda kapansa da tutulur: ayrılış süre dolunca yazılır). */
interface Presence {
  fixtureId: string;
  side: Side;
  /** Bağlı bağlantı sayısı. */
  connections: number;
  /** Son bağlantının koptuğu an (ms). */
  leftAt: number;
  /** Motora en son yazılan / yazılmakta olan durum (bilinmiyorsa undefined). */
  synced: boolean | undefined;
  /** Süren yazma işi. */
  busy: Promise<void> | null;
}

/** Bir izleyicinin bağlantısı (SSE). `send` ham SSE metni yazar. */
export interface LiveSink {
  send(chunk: string): void;
  close(): void;
}

interface Connection {
  role: LiveRole;
  sink: LiveSink;
  sentEvents: number;
  sentFrames: number;
  sentCondition: number;
  lastState: string;
  lastWrite: number;
}

export interface LiveRoom {
  fixtureId: string;
  clubIds: Record<Side, string>;
  /** Menajeri olmayan taraf (bot ya da sahipsiz kulüp). */
  bot: Record<Side, boolean>;
  /** Ortak saatin sıfırı (ms). */
  startedAt: number;
  speedChanges: SpeedChange[];
  speedRequest: SpeedRequest | null;
  /**
   * Adminin maç günü hızı (Salı Turnuvası maçında turnuvanın sabit hızı); 1x dışındaysa menajer
   * hız işlemleri kapalıdır.
   */
  adminSpeed: LiveSpeed;
  /** Hız maç gününden değil turnuvadan geliyor (Salı Turnuvası). */
  fixedSpeed: boolean;
  events: MatchEvent[];
  frames: PositionFrame[];
  /** Dakika başına iki ilk 11'in kondisyonu (`matches.condition`). */
  condition: ConditionSample[];
  goals: { t: number; side: Side | null }[];
  endMatchSeconds: number;
  /** Penaltı atışları (yoksa boş); yayında sırayla açılır. */
  shootout: ShootoutKick[];
  connections: Set<Connection>;
  /** Yayın bitti ve sonuç kesinleşti (`played`). */
  finished: boolean;
  finishing: Promise<void> | null;
  /** Hız işlemleri sırayla uygulanır. */
  queue: Promise<unknown>;
}

export interface LiveRoomsDeps {
  db: Db;
  now: () => Date;
  log?: { error: (o: unknown, m?: string) => void };
  /** Zamanlayıcı aralığı; 0 ise zamanlayıcı kurulmaz (testler `tick()` çağırır). */
  tickMs?: number;
  /** Menajerin izleme durumu motora yazılsın mı (varsayılan evet). */
  watchPresence?: boolean;
}

const sse = (message: LiveMessage) => `data: ${JSON.stringify(message)}\n\n`;

/**
 * Canlı maç odaları (GAME_DESIGN › Maç izleme kuralları; sözleşme: shared `live.ts`).
 *
 * Maç önceden simüle edilmiştir; oda sonucu yalnızca **ortak saatle** açar. Saat sunucuda ve
 * istemcide aynı fonksiyonla (`liveMatchTime`) hesaplanır: başlangıç + hız değişiklikleri; gol
 * duraklamaları formülün içindedir. Her izleyiciye saatin en çok önden gönderme süresi kadar
 * ilerisindeki olaylar ve konumlar gider (shared `liveRevealedSeconds`; 1x–5x'te 30 maç saniyesi,
 * hızlı yayında gerçek zamanda 2 saniye); bundan fazlası (sonuç) hiçbir zaman gönderilmez.
 *
 * Hız değişiklikleri veritabanındadır (`matches.live_speed_changes`): sunucu yeniden başlasa da
 * saat kaymaz. Bekleyen 2x isteği ve bağlantılar bellektedir (tek sunucu kopyası varsayılır).
 */
export class LiveRooms {
  private readonly rooms = new Map<string, LiveRoom>();
  private readonly loading = new Map<string, Promise<LiveRoom | "not_found" | "not_live">>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly presence = new Map<string, Presence>();

  constructor(private readonly deps: LiveRoomsDeps) {}

  /** Canlı maçın odası (gerekirse veritabanından yüklenir). */
  async open(fixtureId: string): Promise<LiveRoom | "not_found" | "not_live"> {
    const cached = this.rooms.get(fixtureId);
    if (cached && !cached.finished) return cached;
    let pending = this.loading.get(fixtureId);
    if (!pending) {
      pending = this.load(fixtureId).finally(() => this.loading.delete(fixtureId));
      this.loading.set(fixtureId, pending);
    }
    return pending;
  }

  private async load(fixtureId: string): Promise<LiveRoom | "not_found" | "not_live"> {
    const { db } = this.deps;
    const [fixture] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId));
    if (!fixture) return "not_found";
    if (fixture.status !== "live") return "not_live";
    const [match] = await db
      .select({
        liveStartedAt: matches.liveStartedAt,
        liveSpeedChanges: matches.liveSpeedChanges,
        positions: matches.positions,
        condition: matches.condition,
        shootout: matches.shootout,
      })
      .from(matches)
      .where(eq(matches.fixtureId, fixtureId));
    if (!match) return "not_live";
    const events = (
      await db
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.fixtureId, fixtureId))
        .orderBy(asc(matchEvents.seq))
    ).map(toMatchEvent);
    const owners = await db
      .select({ id: clubs.id, isBot: clubs.isBot, ownerUserId: clubs.ownerUserId })
      .from(clubs)
      .where(inArray(clubs.id, [fixture.homeClubId, fixture.awayClubId]));
    const isBot = (clubId: string) => {
      const club = owners.find((c) => c.id === clubId);
      return !club || club.isBot || club.ownerUserId === null;
    };
    const room: LiveRoom = {
      fixtureId,
      clubIds: { home: fixture.homeClubId, away: fixture.awayClubId },
      bot: { home: isBot(fixture.homeClubId), away: isBot(fixture.awayClubId) },
      startedAt: (match.liveStartedAt ?? fixture.scheduledAt).getTime(),
      speedChanges: match.liveSpeedChanges,
      speedRequest: null,
      adminSpeed: await broadcastSpeedOf(db, fixture),
      fixedSpeed: fixture.competition === "tournament",
      events,
      frames: match.positions,
      condition: match.condition ?? [],
      goals: events.filter((e) => e.type === "goal").map((e) => ({ t: e.t, side: e.side })),
      endMatchSeconds: events.at(-1)?.t ?? 0,
      shootout: match.shootout ?? [],
      connections: new Set(),
      finished: false,
      finishing: null,
      queue: Promise.resolve(),
    };
    this.rooms.set(fixtureId, room);
    return room;
  }

  /** İzleyenin rolü: maçın iki menajeri hız seçebilir, diğer lig üyeleri seyircidir. */
  roleOf(room: LiveRoom, user: Pick<User, "clubId">): LiveRole {
    if (user.clubId && user.clubId === room.clubIds.home) return "home";
    if (user.clubId && user.clubId === room.clubIds.away) return "away";
    return "spectator";
  }

  private time(room: LiveRoom, now: number): LiveTime {
    return liveMatchTime(
      { speedChanges: room.speedChanges, endMatchSeconds: room.endMatchSeconds },
      now - room.startedAt,
      room.goals.map((g) => g.t),
    );
  }

  /** İzleyicilere o ana kadar önden gönderilmiş en ileri an (maç saniyesi). */
  revealed(room: LiveRoom, now = this.deps.now().getTime()): number {
    return liveRevealedSeconds(
      { speedChanges: room.speedChanges, endMatchSeconds: room.endMatchSeconds },
      now - room.startedAt,
      room.goals.map((g) => g.t),
    );
  }

  /**
   * Penaltı atışları: saat son düdüğe vardıysa o ana kadar açılmış atışlar ve hepsinin yayını bitti
   * mi. Maç sürerken ya da atış yoksa null (penaltılara gittiği de önceden belli olmaz).
   */
  private shootout(room: LiveRoom, now: number): { kicks: ShootoutKick[]; over: boolean } | null {
    if (room.shootout.length === 0 || !this.time(room, now).finished) return null;
    const endMs = liveEndMs(
      { speedChanges: room.speedChanges, endMatchSeconds: room.endMatchSeconds },
      room.goals.map((g) => g.t),
    );
    const speed = liveSpeedAt(room.speedChanges, endMs);
    const elapsed = now - room.startedAt - endMs;
    const total = room.shootout.length;
    return {
      kicks: room.shootout.slice(0, shootoutRevealed(elapsed, speed, total)),
      over: elapsed >= shootoutDurationMs(total, speed),
    };
  }

  /** Odanın şu anki hızı. */
  speedOf(room: LiveRoom): LiveSpeed {
    return currentSpeed(room.speedChanges);
  }

  /** Odanın bu role görünen durumu. Skor yalnızca saatin vardığı gollerden hesaplanır. */
  state(room: LiveRoom, role: LiveRole, now = this.deps.now().getTime()): LiveState {
    const time = this.time(room, now);
    room.speedRequest = activeRequest(room.speedRequest, now);
    const shootout = this.shootout(room, now);
    const shown = room.goals.filter((g) => g.t <= time.matchSeconds);
    const connected = (side: Side) =>
      room.bot[side] || [...room.connections].some((c) => c.role === side);
    return {
      fixtureId: room.fixtureId,
      // "finished" yalnızca sonuç kesinleşince (maç `played`) bildirilir: istemci o anda raporu ister.
      phase: room.finished ? "finished" : now < room.startedAt ? "waiting" : "live",
      serverNow: new Date(now).toISOString(),
      clock: {
        startedAt: new Date(room.startedAt).toISOString(),
        speedChanges: room.speedChanges,
        endMatchSeconds: room.endMatchSeconds,
      },
      speed: currentSpeed(room.speedChanges),
      speedRequest: room.speedRequest,
      adminSpeed: room.adminSpeed,
      connected: { home: connected("home"), away: connected("away") },
      role,
      score: {
        home: shown.filter((g) => g.side === "home").length,
        away: shown.filter((g) => g.side === "away").length,
      },
      ...(shootout ? { shootout: shootout.kicks } : {}),
    };
  }

  /** İzleyiciyi odaya ekler; dönen fonksiyon bağlantıyı kapatır. İlk durum hemen gönderilir. */
  subscribe(room: LiveRoom, role: LiveRole, sink: LiveSink): () => void {
    const connection: Connection = {
      role,
      sink,
      sentEvents: 0,
      sentFrames: 0,
      sentCondition: 0,
      lastState: "",
      lastWrite: 0,
    };
    room.connections.add(connection);
    this.startTimer();
    const presence =
      role === "spectator" || room.bot[role] || this.deps.watchPresence === false
        ? null
        : this.presenceOf(room, role);
    if (presence) {
      presence.connections++;
      this.syncPresence(presence);
    }
    // Menajer bağlandı: diğerleri de görsün.
    this.tickRoom(room);
    return () => {
      if (!room.connections.delete(connection)) return;
      if (presence) {
        presence.connections--;
        if (presence.connections === 0) presence.leftAt = this.deps.now().getTime();
      }
      if (room.connections.size === 0) this.rooms.delete(room.fixtureId);
      else this.tickRoom(room);
    };
  }

  /**
   * Hız işlemi (2x iste / kabul / ret / 1x'e dön). Kurallar `applySpeedAction`'ta. Değişen hız
   * önce veritabanına yazılır, sonra odadaki herkese bildirilir. Yanıt odanın yeni durumudur.
   */
  async speed(
    fixtureId: string,
    user: Pick<User, "clubId">,
    action: LiveSpeedAction,
  ): Promise<LiveState> {
    const room = await this.open(fixtureId);
    if (room === "not_found") throw notFound("Maç");
    if (room === "not_live") throw new HttpError(409, "match_not_live", "Maç canlı değil");
    const role = this.roleOf(room, user);
    const run = async (): Promise<LiveState> => {
      const now = this.deps.now().getTime();
      const live = !room.finished && now >= room.startedAt && !this.time(room, now).finished;
      if (role !== "spectator" && !live) {
        throw new HttpError(409, "match_not_live", "Maç canlı değil");
      }
      if (role !== "spectator" && room.adminSpeed !== 1) {
        throw new HttpError(
          409,
          "speed_locked",
          room.fixedSpeed
            ? `Salı Turnuvası maçları ${room.adminSpeed}x hızla yayınlanır`
            : `Bugünkü maçların hızını admin seçti (${room.adminSpeed}x)`,
        );
      }
      const opponent: Side = role === "away" ? "home" : "away";
      const outcome = applySpeedAction(
        { speedChanges: room.speedChanges, speedRequest: room.speedRequest },
        role,
        action,
        {
          now,
          startedAt: room.startedAt,
          requestTtlMs: (await getSetting(this.deps.db, "live.speedRequestTtlSeconds")) * 1000,
          opponentAutoAccepts:
            room.bot[opponent] && (await getSetting(this.deps.db, "live.botAcceptsSpeed")),
        },
      );
      if (!outcome.ok) throw new HttpError(outcome.status, outcome.code, outcome.message);
      if (outcome.speedChanged) {
        await this.deps.db
          .update(matches)
          .set({ liveSpeedChanges: outcome.state.speedChanges })
          .where(eq(matches.fixtureId, fixtureId));
      }
      room.speedChanges = outcome.state.speedChanges;
      room.speedRequest = outcome.state.speedRequest;
      this.tickRoom(room);
      if (room.connections.size === 0) this.rooms.delete(fixtureId);
      return this.state(room, role);
    };
    const result = room.queue.then(run, run);
    room.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Adminin maç günü (ya da Salı Turnuvası) hızı değişti (`live/matchday-speed.ts`): maç sürüyorsa hemen yeni hıza geçer,
   * bekleyen 2x isteği düşer. Hız önce veritabanına yazılır, sonra odadaki herkese bildirilir.
   */
  async applyAdminSpeed(fixtureId: string, speed: LiveSpeed): Promise<void> {
    const room = await this.open(fixtureId);
    if (typeof room === "string") return;
    await this.exclusive(room, async () => {
      const now = this.deps.now().getTime();
      room.adminSpeed = speed;
      room.speedRequest = null;
      if (!room.finished && !this.time(room, now).finished) {
        const realMs = Math.max(0, Math.round(now - room.startedAt));
        const changes = withSpeed(room.speedChanges, realMs, speed);
        if (changes !== room.speedChanges) {
          await this.deps.db
            .update(matches)
            .set({ liveSpeedChanges: [...changes] })
            .where(eq(matches.fixtureId, fixtureId));
          room.speedChanges = [...changes];
        }
      }
      this.tickRoom(room);
      if (room.connections.size === 0) this.rooms.delete(fixtureId);
    });
  }

  /** Odanın şu anki ortak saati (maç saniyesi, bitti mi). */
  clock(room: LiveRoom, now = this.deps.now().getTime()): LiveTime {
    return this.time(room, now);
  }

  /** Yayın sürüyor mu (başladı, saat sona varmadı, sonuç kesinleşmedi). */
  isLive(room: LiveRoom, now = this.deps.now().getTime()): boolean {
    return !room.finished && now >= room.startedAt && !this.time(room, now).finished;
  }

  /** İşi odanın sırasında çalıştırır (hız ve taktik işlemleri birbirini beklemez, çakışmaz). */
  exclusive<T>(room: LiveRoom, run: () => Promise<T>): Promise<T> {
    const result = room.queue.then(run, run);
    room.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * Maç yeniden simüle edildi (canlı taktik): odanın olayları ve konumları yenisiyle değişir.
   * Çağıran, izleyicilere gönderilmiş kısmın aynı kaldığını denetlemiştir; bağlantılar kaldıkları
   * yerden yeni veriyle devam eder.
   */
  replaceMatch(
    room: LiveRoom,
    events: MatchEvent[],
    frames: PositionFrame[],
    condition: ConditionSample[],
    shootout: ShootoutKick[],
  ): void {
    room.events = events;
    room.frames = frames;
    room.condition = condition;
    room.shootout = shootout;
    room.goals = events.filter((e) => e.type === "goal").map((e) => ({ t: e.t, side: e.side }));
    room.endMatchSeconds = events.at(-1)?.t ?? 0;
    this.tickRoom(room);
  }

  /** Bütün odaları bir adım ilerletir (zamanlayıcı çağırır; testler doğrudan çağırabilir). */
  tick(): void {
    for (const room of this.rooms.values()) this.tickRoom(room);
    for (const presence of this.presence.values()) this.syncPresence(presence);
    if (this.rooms.size === 0 && this.presence.size === 0) this.stopTimer();
  }

  /** Bekleyen kesinleştirmeler bitene kadar bekler (testler için). */
  async settled(): Promise<void> {
    await Promise.all([...this.presence.values()].map((p) => p.busy));
    await Promise.all([...this.rooms.values()].map((r) => r.finishing ?? r.queue));
  }

  private presenceOf(room: LiveRoom, side: Side): Presence {
    const key = `${room.fixtureId}:${side}`;
    let p = this.presence.get(key);
    if (!p) {
      p = {
        fixtureId: room.fixtureId,
        side,
        connections: 0,
        leftAt: 0,
        synced: undefined,
        busy: null,
      };
      this.presence.set(key, p);
    }
    return p;
  }

  /**
   * Menajer izliyor mu (bağlı ya da kopalı `WATCH_GRACE_MS` olmadı); motordaki durumdan farklıysa
   * yazılır (`setManagerWatching`; aynıysa o da bir şey yapmaz). İzlemiyor yazılınca kayıt silinir.
   */
  private syncPresence(p: Presence): void {
    if (p.busy) return;
    const now = this.deps.now().getTime();
    const watching = p.connections > 0 || now - p.leftAt < WATCH_GRACE_MS;
    if (watching === p.synced) return;
    const key = `${p.fixtureId}:${p.side}`;
    p.busy = setManagerWatching(this, this.deps.db, p.fixtureId, p.side, watching)
      .then(
        (outcome) => {
          // Yayın başlamadıysa sonraki adımda yeniden denenir.
          if (outcome === "early") return;
          p.synced = watching;
          // Yayın bitti ya da menajer ayrıldı: kayıt gerekmez (antrenör olduğu gibi kalır).
          if (outcome === "closed" || (!watching && p.connections === 0)) {
            this.presence.delete(key);
          }
        },
        (err: unknown) => {
          // Yazılamadı (geçmiş değişirdi…): kayıt bırakılır, motordaki durum olduğu gibi kalır.
          this.deps.log?.error({ err, fixtureId: p.fixtureId }, "İzleme durumu yazılamadı");
          this.presence.delete(key);
        },
      )
      .finally(() => {
        p.busy = null;
      });
  }

  private tickRoom(room: LiveRoom): void {
    const now = this.deps.now().getTime();
    const time = this.time(room, now);
    const over = time.finished && (this.shootout(room, now)?.over ?? true);
    if (over && !room.finished && !room.finishing) {
      room.finishing = this.finish(room).finally(() => {
        room.finishing = null;
      });
    }
    for (const connection of room.connections) this.push(room, connection, now);
    if (room.finished) {
      for (const connection of room.connections) connection.sink.close();
      room.connections.clear();
      this.rooms.delete(room.fixtureId);
    }
  }

  /** Yayın bitti: sonucu kesinleştirir (maç günü işiyle aynı fonksiyon), sonra `finished` bildirir. */
  private async finish(room: LiveRoom): Promise<void> {
    try {
      const done = await finishLiveFixture(this.deps.db, room.fixtureId, this.deps.now());
      if (done === "not_due") return;
      if (done === null) {
        // Maç günü işi tam o sırada işliyor olabilir: `played` olana kadar beklenir.
        const [fixture] = await this.deps.db
          .select({ status: fixtures.status })
          .from(fixtures)
          .where(eq(fixtures.id, room.fixtureId));
        if (fixture?.status === "live") return;
      }
      room.finished = true;
      this.tickRoom(room);
    } catch (err) {
      this.deps.log?.error({ err, fixtureId: room.fixtureId }, "Canlı maç kesinleştirilemedi");
    }
  }

  private push(room: LiveRoom, c: Connection, now: number): void {
    const write = (chunk: string) => {
      c.sink.send(chunk);
      c.lastWrite = now;
    };
    const state = this.state(room, c.role, now);
    // Saat her an değişir; yalnızca geri kalanı değişince gönderilir.
    const key = JSON.stringify({ ...state, serverNow: "" });
    if (key !== c.lastState) {
      c.lastState = key;
      // Yanıtlar gibi akış mesajı da şemadan geçer (şemada olmayan alan gidemez).
      write(sse(LiveMessageSchema.parse({ type: "state", state })));
    }
    // Hızlı yayında daha ileri gönderilir; hız düşse de gönderilmiş an geri alınmaz.
    const horizon = this.revealed(room, now);
    let eventEnd = c.sentEvents;
    while (eventEnd < room.events.length && room.events[eventEnd]!.t <= horizon) eventEnd++;
    if (eventEnd > c.sentEvents) {
      write(
        sse(
          LiveMessageSchema.parse({
            type: "events",
            events: room.events.slice(c.sentEvents, eventEnd),
          }),
        ),
      );
      c.sentEvents = eventEnd;
    }
    const frameEnd = Math.min(room.frames.length, Math.floor(horizon / FRAME_INTERVAL_SECONDS) + 1);
    // Konumlar motor çıktısıdır (yalnızca koordinat); boyutu nedeniyle yeniden doğrulanmaz.
    while (c.sentFrames < frameEnd) {
      const to = Math.min(frameEnd, c.sentFrames + FRAME_CHUNK);
      write(
        sse({ type: "frames", from: c.sentFrames, frames: room.frames.slice(c.sentFrames, to) }),
      );
      c.sentFrames = to;
    }
    // Kondisyon: açılmış dakikaların örnekleri (Kadrolar paneli), öncekilerin devamı.
    let conditionEnd = c.sentCondition;
    while (
      conditionEnd < room.condition.length &&
      room.condition[conditionEnd]!.minute * 60 <= horizon
    ) {
      conditionEnd++;
    }
    if (conditionEnd > c.sentCondition) {
      write(
        sse(
          LiveMessageSchema.parse({
            type: "condition",
            samples: room.condition.slice(c.sentCondition, conditionEnd),
          }),
        ),
      );
      c.sentCondition = conditionEnd;
    }
    if (now - c.lastWrite >= HEARTBEAT_MS) write(": ping\n\n");
  }

  private startTimer(): void {
    const every = this.deps.tickMs ?? TICK_MS;
    if (this.timer || every <= 0) return;
    this.timer = setInterval(() => this.tick(), every);
    this.timer.unref();
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Sunucu kapanırken: bağlantılar kapatılır, zamanlayıcı durur. */
  close(): void {
    this.stopTimer();
    for (const room of this.rooms.values()) {
      for (const connection of room.connections) connection.sink.close();
      room.connections.clear();
    }
    this.rooms.clear();
  }
}
