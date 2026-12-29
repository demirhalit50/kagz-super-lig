import {
  LiveMessageSchema,
  liveEndMs,
  liveMatchTime,
  liveSpeedAt,
  shootoutView,
  type ConditionSample,
  type LiveState,
  type LiveTime,
  type MatchEvent,
  type PositionFrame,
  type ShootoutView,
} from "@kagz/shared";

/** Canlı odadan biriken veri. */
export interface LiveStore {
  state: LiveState | null;
  events: MatchEvent[];
  frames: PositionFrame[];
  /** Açılmış dakikaların kondisyon örnekleri (sunucu gönderiyorsa). */
  condition: ConditionSample[];
  /** Sunucu saati − cihaz saati (ms). Ortak saati sunucuya göre hesaplamak için. */
  offsetMs: number;
}

export const emptyLiveStore: LiveStore = {
  state: null,
  events: [],
  frames: [],
  condition: [],
  offsetMs: 0,
};

/** Ölçülen saat farkı bundan fazla düşerse (ms) eskisi bırakılır. */
const OFFSET_DROP_MS = 2000;

/**
 * SSE mesajını depoya işler (saf). Geçersiz mesaj yok sayılır. Olaylar `seq`e göre tekilleşir;
 * yeniden bağlanınca sunucu baştan gönderse de çift kayıt olmaz. Konumlar `from` sırasına yazılır.
 */
export function applyLiveMessage(store: LiveStore, raw: unknown, deviceNow: number): LiveStore {
  const parsed = LiveMessageSchema.safeParse(raw);
  if (!parsed.success) return store;
  const msg = parsed.data;
  switch (msg.type) {
    case "state": {
      // Saat farkı: mesaj geciktikçe fark küçük çıkar. Gecikmesi en az olan (en büyük fark)
      // tutulur; yoksa her durum mesajında saat bir anlık geri gider (ses ve olaylar takılır).
      // Fark 2 sn'den fazla düşerse (ör. cihaz saati değişti) yeni fark alınır.
      const measured = Date.parse(msg.state.serverNow) - deviceNow;
      const keep =
        store.state !== null &&
        measured < store.offsetMs &&
        store.offsetMs - measured <= OFFSET_DROP_MS;
      return { ...store, state: msg.state, offsetMs: keep ? store.offsetMs : measured };
    }
    case "events": {
      const last = store.events.at(-1)?.seq ?? -1;
      const fresh = msg.events.filter((e) => e.seq > last);
      return fresh.length ? { ...store, events: [...store.events, ...fresh] } : store;
    }
    case "frames": {
      if (msg.from > store.frames.length) return store; // boşluk: sonraki tam gönderimi bekle
      const frames = store.frames.slice(0, msg.from).concat(msg.frames);
      return frames.length > store.frames.length ? { ...store, frames } : store;
    }
    case "condition": {
      const last = store.condition.at(-1)?.minute ?? -1;
      const fresh = msg.samples.filter((c) => c.minute > last);
      return fresh.length ? { ...store, condition: [...store.condition, ...fresh] } : store;
    }
  }
}

/** Ortak saate göre şu anki maç zamanı; açılmış gollerle (lookahead sayesinde yaklaşanlar dahil). */
export function liveTimeNow(store: LiveStore, deviceNow: number): LiveTime | null {
  const s = store.state;
  if (!s) return null;
  const realMs = deviceNow + store.offsetMs - Date.parse(s.clock.startedAt);
  const goals = store.events.filter((e) => e.type === "goal").map((e) => e.t);
  return liveMatchTime(s.clock, realMs, goals);
}

/** Penaltı atışları sürüyorsa ekranda ne olduğu (sunucu atışları sırayla açar); yoksa null. */
export function liveShootoutNow(store: LiveStore, deviceNow: number): ShootoutView | null {
  const s = store.state;
  if (!s?.shootout) return null;
  const goals = store.events.filter((e) => e.type === "goal").map((e) => e.t);
  const endMs = liveEndMs(s.clock, goals);
  const elapsed = deviceNow + store.offsetMs - Date.parse(s.clock.startedAt) - endMs;
  return shootoutView(s.shootout, elapsed, liveSpeedAt(s.clock.speedChanges, endMs));
}

/** Bekleyen 2x isteğinin kalan süresi (sn), sunucu saatine göre. */
export function requestSecondsLeft(store: LiveStore, deviceNow: number): number | null {
  const req = store.state?.speedRequest;
  if (!req) return null;
  const left = (Date.parse(req.expiresAt) - (deviceNow + store.offsetMs)) / 1000;
  return Math.max(0, Math.ceil(left));
}

export type SpeedControlView =
  | { kind: "spectator" }
  | { kind: "ask" }
  | { kind: "waiting" }
  | { kind: "answer" }
  | { kind: "fast" }
  | { kind: "locked"; speed: LiveState["speed"] };

/** Hız kontrolünde ne gösterileceği (GAME_DESIGN > Maç izleme kuralları). */
export function speedControlView(state: LiveState): SpeedControlView {
  // Admin o günün hızını 1x dışında seçtiyse herkes aynı şeyi görür; istek düğmeleri yok.
  if (state.adminSpeed !== undefined && state.adminSpeed !== 1) {
    return { kind: "locked", speed: state.adminSpeed };
  }
  if (state.role === "spectator") return { kind: "spectator" };
  if (state.speed > 1) return { kind: "fast" };
  if (!state.speedRequest) return { kind: "ask" };
  return state.speedRequest.by === state.role ? { kind: "waiting" } : { kind: "answer" };
}
