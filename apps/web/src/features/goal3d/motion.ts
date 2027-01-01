import { mirrorAir } from "./aerial";
import { runOff } from "./shot-kinds";
import { planCover } from "./cover";
import { planFootwork } from "./duels";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { eventCountAt, mirrorFrame, frameTime } from "../match/replay";
import { careActions } from "./care";
import { finaleActions } from "./finale";
import { partyActions } from "./party";
import { playFrame, trackOf, type PlayFrame } from "./play-track";
import { completeKicks } from "./reach";
import { overWall, wallActions } from "./wall";
import { ACTION_LEAD, ballHeight, clipActions, shotFlights } from "./clip";

// Hareket zamanları sunucunun gönderdiği kısa tamponda hesaplanır. Skor, ses ve tribün
// tepkisi için bu tampon değil, MatchStage'in ortak saate kadar açtığı olaylar kullanılır.
export function motionWindow(
  events: MatchEvent[],
  initial: MatchLineups | null,
  frames: PositionFrame[],
  interval: number,
  second: number,
  swapped: boolean,
) {
  // Geriye doğru bekleyen duran toplar ve kadro değişiklikleri de hesaba katılır.
  const start = second - 10;
  const end = second + 5;
  const { actions, contacts } = planFootwork(
    events,
    initial,
    frames,
    interval,
    start,
    end,
    completeKicks(
      clipActions(events, initial, { start, end }),
      trackOf(frames, interval).legs,
      (t) => playFrame(frames, t, interval)!,
      start,
      end,
    ),
    true,
  );
  const { parties, walls, cares, finale, stage } = trackOf(frames, interval);
  // Sakatlanan oyuncunun düşüşü uzun sahnenin parçasıdır.
  for (let i = actions.length - 1; i >= 0; i--) {
    const a = actions[i]!;
    if (
      a.kind === "trip" &&
      cares.some((c) => c.side === a.side && c.slot === a.slot && Math.abs(c.t - a.t) < 1)
    )
      actions.splice(i, 1);
  }
  actions.push(...careActions(cares, start, end), ...finaleActions(finale, start, end));
  // Sevinen takımın hareketleri sahnesinden gelir: golcü koşarken yerinde sevinmesin.
  const seqs = new Set(parties.map((p) => p.seq));
  for (let i = actions.length - 1; i >= 0; i--)
    if (actions[i]!.kind === "celebrate" && seqs.has(actions[i]!.variant ?? -1))
      actions.splice(i, 1);
  actions.push(...partyActions(parties, start, end), ...wallActions(walls, start, end));
  const recent = events.slice(
    Math.max(0, eventCountAt(events, start) - 1),
    eventCountAt(events, end + 2),
  );
  // Duran santra topunun ilk dokunuşu ve taçla biten müdahale.
  for (const { kind, side, slot, at, x, z } of stage?.touches ?? []) {
    if (
      at < second - 2 ||
      at > second + 2 ||
      actions.some((a) => a.side === side && a.slot === slot && Math.abs(a.t - at) < 0.65)
    )
      continue;
    actions.push({
      kind,
      side,
      slot,
      t: at - ACTION_LEAD[kind],
      toward: { x, z },
      ...(kind === "kick" ? { kick: { foot: 1, power: 0.28, height: 0 } } : {}),
    });
  }
  const flights = shotFlights(recent, actions);
  if (swapped) {
    for (const a of actions) {
      if (a.air) a.air = mirrorAir(a.air);
      if (a.stance)
        a.stance = { ...a.stance, x: -a.stance.x, z: -a.stance.z, yaw: a.stance.yaw + Math.PI };
      if (a.saveOrigin) a.saveOrigin = { x: -a.saveOrigin.x, z: -a.saveOrigin.z };
      if (a.toward) a.toward = { x: -a.toward.x, z: -a.toward.z };
    }
  }
  return {
    actions,
    cover: planCover(events, initial, frames, interval, second),
    contacts,
    // Tam maç ve özet aynı kayıt örneğini, devre geçişini ve savunma hareketini kullanır.
    frameAt(t: number, periods: Parameters<typeof frameTime>[1]) {
      const f = playFrame(frames, frameTime(t, periods, interval), interval);
      return f && this.cover(swapped ? mirrorFrame(f) : f, t, swapped);
    },
    height(t: number, frame: PositionFrame) {
      const plain = this.flight(t, frame);
      return (
        plain +
        overWall(walls, t, (at) => this.flight(at, playFrame(frames, at, interval) ?? frame))
      );
    },
    /** Baraj sayılmadan topun yüksekliği (m). */
    flight(t: number, frame: PositionFrame): number {
      const recorded = (frame as PlayFrame).loft?.height ?? (frame.ballHeight ?? 0) / 10;
      for (const [release, end, path] of flights.values())
        if (
          path &&
          t >= (path.cross?.start ?? release) &&
          (t <= end || (path.missed && runOff(path, t - end)))
        )
          return ballHeight(recent, t, recorded, flights);
      const i = eventCountAt(recent, t) - 1;
      const e = recent[i];
      const next = recent[i + 1];
      if (next?.type === "shot" && t >= (flights.get(next.seq)?.[0] ?? Infinity))
        return ballHeight(recent, t, recorded, flights);
      if (!e) return recorded;
      if (
        (e.type === "shot" && recent[i + 1]) ||
        (recent[i - 1]?.type === "shot" &&
          (e.type === "goal" || (e.type === "save" && !(frame as PlayFrame).loft)))
      ) {
        return ballHeight(recent, t, recorded, flights);
      }
      return recorded;
    },
  };
}
