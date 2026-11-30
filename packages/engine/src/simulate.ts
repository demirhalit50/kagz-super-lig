import type { LineupEntry, MatchEvent, PositionFrame, Side } from "@kagz/shared";
import { kickoff, step } from "./actions";
import { createContext, emit, keyframe, recordCondition, tickMinutes } from "./context";
import { createPositionSampler } from "./positions";
import { cyrb128 } from "./rng";
import { buildTeam, refreshTeam, type TeamState } from "./team";
import {
  DEFAULT_ENGINE_CONFIG,
  ENGINE_VERSION,
  type EngineConfig,
  type EngineTeam,
  type MatchResult,
} from "./types";

export { PITCH_L, PITCH_W } from "./positions";

/**
 * Maç motoru (Faz 1).
 *
 * Model: top her an bir takımda ve o takımın hücum yönüne göre 5 bant × 3 koridorluk bir bölgede
 * (`zones.ts`). Her adımda topa sahip oyuncu için bir aksiyon (pas, uzun top, çalım, orta, şut)
 * seçilir (`selector.ts`); aksiyonun sonucu (`actions.ts`) oyuncu özellikleri, takım talimatları
 * ve rollerin olasılık çarpanlarıyla (`modifiers.ts`, katsayılar `model.ts`) belirlenir.
 *
 * Kurallar:
 * - Tüm rastgelelik seed'li `rng` (olaylar) ve `vis` / `seedHash` (görsel) üzerinden gelir.
 * - Oyunculara yuva indeksiyle erişilir; id/isim yalnızca çıktıya yazılır (adalet).
 * - Sonucu etkileyen hesaplarda yalnızca dört işlem kullanılır (platformlar arası birebir aynı).
 */
export function simulateMatch(
  homeInput: EngineTeam,
  awayInput: EngineTeam,
  seed: string,
  configOverrides: Partial<EngineConfig> = {},
): MatchResult {
  const cfg: EngineConfig = { ...DEFAULT_ENGINE_CONFIG, ...configOverrides };
  const teams: Record<Side, TeamState> = {
    home: buildTeam(homeInput, "home"),
    away: buildTeam(awayInput, "away"),
  };
  const c = createContext(cfg, seed, teams);
  const half = c.end / 2;

  const play = () => {
    tickMinutes(c, refreshTeam);
    step(c);
  };

  recordCondition(c);
  kickoff(c, "home");
  while (c.t < half) play();
  tickMinutes(c, refreshTeam);
  emit(c, "halfTime", null, null, { at: half });
  c.limit = c.end;
  kickoff(c, "away");
  while (c.t < c.end) play();
  tickMinutes(c, refreshTeam);
  keyframe(c);
  emit(c, "fullTime", null, null, { at: c.end });

  const stats = c.stats;
  const totalPos = c.possessionTime.home + c.possessionTime.away || 1;
  stats.possession.home = Math.round((100 * c.possessionTime.home) / totalPos);
  stats.possession.away = 100 - stats.possession.home;

  // --- Konumlar (yalnızca görsel) ---
  const sampler = createPositionSampler(c.keyframes, teams, cyrb128(seed)[0]);
  const frames: PositionFrame[] = [];
  if (cfg.recordFrames) {
    const count = Math.floor(c.end / cfg.frameIntervalSeconds);
    for (let i = 0; i <= count; i++) frames.push(sampler(i * cfg.frameIntervalSeconds));
  }

  const idOf = (side: Side | null, slot: number | null) =>
    side && slot !== null ? teams[side].players[slot]!.id : null;

  const events: MatchEvent[] = c.pending.map((e, seq) => ({
    seq,
    t: Math.round(e.t * 10) / 10,
    minute: Math.min(90, Math.floor(e.t / 60) + (e.type === "fullTime" ? 0 : 1)),
    type: e.type,
    side: e.side,
    playerId: idOf(e.playerSide ?? e.side, e.player),
    targetPlayerId: idOf(e.targetSide, e.target),
    zone: e.zone,
    xg: e.xg,
    snapshot: sampler(e.t),
  }));

  const lineup = (team: TeamState): LineupEntry[] =>
    team.players.map((p, slot) => ({
      slot,
      playerId: p.id,
      shirtNumber: p.shirtNumber,
      name: p.name,
      position: team.slots[slot]!.position,
    }));

  return {
    meta: {
      home: homeInput.meta ?? null,
      away: awayInput.meta ?? null,
      seed,
      engineVersion: ENGINE_VERSION,
    },
    score: c.score,
    stats,
    lineups: { home: lineup(teams.home), away: lineup(teams.away) },
    events,
    frames,
    condition: c.condition,
    injuries: c.injuries.map((x) => ({
      side: x.side,
      playerId: teams[x.side].players[x.slot]!.id,
      minute: x.minute,
      matches: x.matches,
    })),
  };
}
