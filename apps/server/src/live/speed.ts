import type { LiveRole, LiveSpeed, LiveSpeedAction, SpeedChange, SpeedRequest } from "@kagz/shared";

/** Odanın hız durumu (GAME_DESIGN › Maç izleme kuralları). */
export interface SpeedState {
  speedChanges: SpeedChange[];
  speedRequest: SpeedRequest | null;
}

export interface SpeedContext {
  /** Şu an (ms) ve yayının başlangıcı (ms). */
  now: number;
  startedAt: number;
  /** 2x isteğinin geçerlilik süresi (ms). */
  requestTtlMs: number;
  /**
   * İsteği yapanın rakibi bot mu ve bot isteği kendiliğinden kabul ediyor mu. Botun yanıt
   * verecek menajeri yoktur.
   */
  opponentAutoAccepts: boolean;
}

export type SpeedOutcome =
  | { ok: true; state: SpeedState; speedChanged: boolean }
  | { ok: false; status: 403 | 409; code: "forbidden" | "speed_conflict"; message: string };

export const currentSpeed = (changes: readonly SpeedChange[]): LiveSpeed =>
  changes.at(-1)?.speed ?? 1;

/** Süresi dolmuş istek düşer. */
export const activeRequest = (request: SpeedRequest | null, now: number): SpeedRequest | null =>
  request && Date.parse(request.expiresAt) > now ? request : null;

const conflict = (message: string): SpeedOutcome => ({
  ok: false,
  status: 409,
  code: "speed_conflict",
  message,
});

/**
 * Hız işlemi (shared `LiveSpeedBodySchema` kuralları):
 * - `request`: hız 1 ve bekleyen istek yokken 2x ister.
 * - `accept` / `decline`: yalnızca isteği yapmayan taraf; kabulde hız hemen 2 olur.
 * - `reset`: her iki taraf da her an; hız 1'e döner, bekleyen istek düşer.
 * Seyirci hız seçemez. Saf fonksiyon: yeni durumu döner, girdiyi değiştirmez.
 */
export function applySpeedAction(
  state: SpeedState,
  role: LiveRole,
  action: LiveSpeedAction,
  ctx: SpeedContext,
): SpeedOutcome {
  if (role === "spectator") {
    return {
      ok: false,
      status: 403,
      code: "forbidden",
      message: "Yalnızca maçın menajerleri hız seçer",
    };
  }
  const speed = currentSpeed(state.speedChanges);
  const request = activeRequest(state.speedRequest, ctx.now);
  const setSpeed = (next: LiveSpeed): SpeedOutcome => {
    if (speed === next) {
      return { ok: true, state: { ...state, speedRequest: null }, speedChanged: false };
    }
    const realMs = Math.max(0, Math.round(ctx.now - ctx.startedAt));
    return {
      ok: true,
      state: { speedChanges: [...state.speedChanges, { realMs, speed: next }], speedRequest: null },
      speedChanged: true,
    };
  };

  switch (action) {
    case "request":
      if (speed === 2 || request) return conflict("Zaten 2x ya da bekleyen istek var");
      if (ctx.opponentAutoAccepts) return setSpeed(2);
      return {
        ok: true,
        state: {
          ...state,
          speedRequest: {
            by: role,
            speed: 2,
            expiresAt: new Date(ctx.now + ctx.requestTtlMs).toISOString(),
          },
        },
        speedChanged: false,
      };
    case "accept":
    case "decline":
      if (!request || request.by === role) return conflict("Yanıtlanacak istek yok");
      return action === "accept"
        ? setSpeed(2)
        : { ok: true, state: { ...state, speedRequest: null }, speedChanged: false };
    case "reset":
      return setSpeed(1);
  }
}
